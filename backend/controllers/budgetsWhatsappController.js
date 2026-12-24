// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetsWhatsappController.js — Enviar orçamento (PDF) por WhatsApp   ║
// ║ CONSART ERP | ESM                                                    ║
// ║ - GET  /api/budgets/:id/whatsapp-defaults → telefone, prévia, status ║
// ║ - POST /api/budgets/:id/send-whatsapp     → envia o PDF              ║
// ║ - PDF = o mesmo do "Baixar PDF" (buildBudgetPdfAttachment)           ║
// ║ - mode "template" (padrão): modelo aprovado na Meta com cabeçalho de ║
// ║   documento; funciona a qualquer momento.                            ║
// ║ - mode "document": PDF com legenda livre; a Meta só entrega se o     ║
// ║   cliente falou com o número nas últimas 24h.                        ║
// ║ - Cada envio fica registrado em public."whatsappMessages".           ║
// ║ Docs: docs/modules/whatsapp/README.md                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getDisplayFormats, formatSerialSync } from '../services/documentNumbering/documentNumbering.service.js';
import pool from '../config/db.js';
import enterpriseApi from '../repositories/enterprise/enterprise.index.js';
import { buildBudgetPdfAttachment } from './budgetsController.js';
import {
  normalizePhone,
  uploadMedia,
  sendTemplate,
  sendDocument,
  checkPhoneNumber,
  tokenFingerprint,
  WhatsAppApiError,
} from '../services/whatsapp/whatsappCloudClient.js';
import { insertMessage, listByBudget } from '../repositories/whatsappMessages/whatsappMessages.repository.js';
import { resolveWhatsAppConfig } from '../services/whatsapp/whatsappAccountResolver.js';

const MAX_CAPTION = 1024;

function safe(value) {
  return String(value ?? '').trim();
}

function parseBudgetId(req) {
  const id = Number(req.params.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function getUserId(req) {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function fmtMoney(value) {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

// Modelo da conta do painel (por CNPJ) > .env > padrão
export function getBudgetTemplateConfig(env = process.env, config = null) {
  return {
    name: safe(config?.templateName) || safe(env.WHATSAPP_BUDGET_TEMPLATE) || 'orcamento_enviado',
    language: safe(config?.templateLanguage) || safe(env.WHATSAPP_TEMPLATE_LANG) || 'pt_BR',
  };
}

async function loadBudgetWhatsappInfo(budgetId) {
  const { rows } = await pool.query(
    `
      SELECT
        b.budget_id,
        b.customer_id,
        b.customer_name,
        b.total_amount,
        COALESCE(
          NULLIF(TRIM(c.mobile_number), ''),
          NULLIF(TRIM(b.customer_phone), ''),
          NULLIF(TRIM(c.phone_number), '')
        ) AS default_phone
      FROM public.budgets b
      LEFT JOIN public.customers c
        ON c.customer_id = b.customer_id
      WHERE b.budget_id = $1
      LIMIT 1
    `,
    [budgetId],
  );

  return rows[0] || null;
}

async function companyName() {
  try {
    const enterprise = await enterpriseApi.findActive();
    return safe(enterprise?.trade_name || enterprise?.corporate_name);
  } catch {
    return '';
  }
}

/**
 * Variáveis do modelo, na ordem do texto aprovado na Meta:
 * {{1}} cliente, {{2}} nº do orçamento, {{3}} valor, {{4}} empresa
 */
export function buildTemplateParams(info, company) {
  return [
    safe(info.customer_name) || 'cliente',
    String(info.display_number || info.budget_id),
    fmtMoney(info.total_amount),
    company || 'nossa equipe',
  ];
}

export function buildTemplatePreview(params) {
  const [customer, number, total, company] = params;
  return [
    `Olá, ${customer}! Segue o orçamento nº ${number}, no valor de ${total}, enviado por ${company}.`,
    'Se tiver qualquer dúvida, é só responder esta mensagem.',
  ].join(' ');
}

function buildDefaultCaption(info, company) {
  const customer = safe(info.customer_name) || 'cliente';
  return [
    `Olá, ${customer}!`,
    `Segue o orçamento nº ${info.display_number || info.budget_id}, no valor de ${fmtMoney(info.total_amount)}.`,
    'Ficamos à disposição para qualquer dúvida.',
    company ? `\n${company}` : '',
  ].join('\n').trim();
}

export async function getBudgetWhatsappDefaults(req, res) {
  try {
    const budgetId = parseBudgetId(req);
    if (!budgetId) {
      return res.status(400).json({ ok: false, error: 'Orçamento inválido.' });
    }

    const info = await loadBudgetWhatsappInfo(budgetId);

    if (info) info.display_number = formatSerialSync(await getDisplayFormats(), 'BUDGETS', info.budget_id);
    if (!info) {
      return res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
    }

    const company = await companyName();
    const config = await resolveWhatsAppConfig();
    const template = getBudgetTemplateConfig(process.env, config);
    const params = buildTemplateParams(info, company);

    let history = [];
    try {
      history = await listByBudget(budgetId, 5);
    } catch (error) {
      console.warn('[budgetsWhatsapp] histórico indisponível:', error?.message || error);
    }

    return res.json({
      ok: true,
      configured: config.configured,
      account_source: config.source,
      budget_id: info.budget_id,
      customer_name: info.customer_name || '',
      phone: info.default_phone || '',
      template: template.name,
      template_preview: buildTemplatePreview(params),
      caption: buildDefaultCaption(info, company),
      history,
    });
  } catch (error) {
    console.error('[budgetsWhatsappController.getBudgetWhatsappDefaults] erro:', error);
    return res.status(500).json({
      ok: false,
      error: 'Erro ao carregar os dados do WhatsApp.',
      details: error?.message || String(error),
    });
  }
}

// Token recusado (code 190): mostra só começo/fim/tamanho para comparar com o .env
function tokenHint(token, source = 'env') {
  const fp = tokenFingerprint(token);
  if (!fp) return 'O servidor está sem WHATSAPP_TOKEN.';
  const where = source === 'env' ? 'no ENV_FILE' : 'no painel de contas de WhatsApp (CNPJ da empresa)';
  return `A Meta recusou o token (começa com ${fp.starts_with}…, termina com ${fp.ends_with}, `
    + `${fp.length} caracteres). Confira o token ${where}.`;
}

export async function sendBudgetWhatsapp(req, res) {
  const budgetId = parseBudgetId(req);
  if (!budgetId) {
    return res.status(400).json({ ok: false, error: 'Orçamento inválido.' });
  }

  const config = await resolveWhatsAppConfig();
  if (!config.configured) {
    return res.status(400).json({
      ok: false,
      error: 'WhatsApp ainda não configurado neste ERP: cadastre o CNPJ da empresa no painel de contas de WhatsApp '
        + '(ou WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID no .env).',
    });
  }

  let info;
  try {
    info = await loadBudgetWhatsappInfo(budgetId);
  } catch (error) {
    console.error('[budgetsWhatsappController.sendBudgetWhatsapp] load:', error);
    return res.status(500).json({ ok: false, error: 'Erro ao carregar o orçamento.' });
  }
  if (!info) {
    return res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
  }

  const to = normalizePhone(req.body?.to ?? info.default_phone);
  if (!to) {
    return res.status(400).json({
      ok: false,
      error: 'Informe um celular válido, com DDD (ex.: 31 99999-9999).',
    });
  }

  const mode = req.body?.mode === 'document' ? 'document' : 'template';
  const userId = getUserId(req);
  const company = await companyName();
  const template = getBudgetTemplateConfig(process.env, config);
  const params = buildTemplateParams(info, company);
  const caption = safe(req.body?.caption).slice(0, MAX_CAPTION) || buildDefaultCaption(info, company);

  const logBase = {
    phone_number_id: config.phoneNumberId,
    to_phone: to,
    message_type: mode,
    template_name: mode === 'template' ? template.name : null,
    body: mode === 'template' ? buildTemplatePreview(params) : caption,
    customer_id: info.customer_id,
    budget_id: budgetId,
    user_id: userId,
  };

  let step = 'geração do PDF';
  try {
    const pdf = await buildBudgetPdfAttachment(budgetId);
    if (!pdf?.content?.length) {
      return res.status(500).json({ ok: false, error: 'Não foi possível gerar o PDF do orçamento.' });
    }
    logBase.media_filename = pdf.filename;

    step = 'upload do PDF';
    const mediaId = await uploadMedia(
      { buffer: pdf.content, filename: pdf.filename, mimeType: 'application/pdf' },
      { config },
    );

    step = 'envio da mensagem';
    const result = mode === 'template'
      ? await sendTemplate(
        {
          to,
          templateName: template.name,
          language: template.language,
          mediaId,
          filename: pdf.filename,
          bodyParams: params,
        },
        { config },
      )
      : await sendDocument({ to, mediaId, filename: pdf.filename, caption }, { config });

    await insertMessage({ ...logBase, wa_message_id: result.messageId, status: 'sent' })
      .catch((error) => console.error('[budgetsWhatsapp] falha ao registrar envio:', error));

    console.log('[budgets][send-whatsapp]', { budget_id: budgetId, to, mode, user_id: userId });

    return res.json({
      ok: true,
      message: 'Orçamento enviado pelo WhatsApp.',
      budget_id: budgetId,
      to,
      mode,
      messageId: result.messageId,
    });
  } catch (error) {
    const message = `${step}: ${error?.message || String(error)}`;
    console.error('[budgetsWhatsappController.sendBudgetWhatsapp] erro:', message, error?.details || '');

    await insertMessage({ ...logBase, status: 'failed', error_message: message })
      .catch((logError) => console.error('[budgetsWhatsapp] falha ao registrar erro:', logError));

    const isApi = error instanceof WhatsAppApiError;
    const fp = tokenFingerprint(config.token);
    const tokenRejected = isApi && Number(error.code) === 190;
    return res.status(isApi ? 502 : 500).json({
      ok: false,
      error: tokenRejected
        ? `Token recusado: ${fp?.starts_with || '-'}…${fp?.ends_with || '-'} (${fp?.length || 0} car.)`
        : isApi
          ? 'O WhatsApp recusou o envio.'
          : 'Erro ao enviar o orçamento pelo WhatsApp.',
      details: message,
      hint: isApi && Number(error.code) === 190
        ? tokenHint(config.token, config.source)
        : isApi && /template|132001|132000/i.test(`${message} ${error.code}`)
          ? `Confira se o modelo "${template.name}" (${template.language}) está aprovado no WhatsApp Manager.`
          : undefined,
    });
  }
}

/**
 * GET /api/whatsapp/health — diagnóstico (admin logado).
 * Mostra qual token o servidor tem (só começo/fim) e se a Meta aceita
 * esse token para o número configurado.
 */
export async function getWhatsappHealth(req, res) {
  const config = await resolveWhatsAppConfig({ cnpj: req.query?.cnpj || null });
  const base = {
    configured: config.configured,
    source: config.source,
    cnpj: config.cnpj || null,
    api_version: config.apiVersion,
    phone_number_id: config.phoneNumberId || null,
    token: tokenFingerprint(config.token),
    template: getBudgetTemplateConfig(process.env, config),
  };
  if (!config.configured) return res.json({ ok: false, ...base, error: 'WhatsApp não configurado.' });

  try {
    const phone = await checkPhoneNumber({ config });
    return res.json({ ok: true, ...base, phone });
  } catch (error) {
    return res.json({ ok: false, ...base, error: error?.message || String(error), meta: error?.details || null });
  }
}

export default {
  getWhatsappHealth,
  getBudgetWhatsappDefaults,
  sendBudgetWhatsapp,
};
