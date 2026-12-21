// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetsEmailController.js — Enviar orçamento (PDF) por e-mail        ║
// ║ CONSART ERP | ESM                                                    ║
// ║ - GET  /api/budgets/:id/email-defaults → destinatário, assunto,      ║
// ║        mensagem e contas de envio do usuário                         ║
// ║ - POST /api/budgets/:id/send-email     → envia com o PDF anexado     ║
// ║ - PDF = o mesmo do "Baixar PDF" (buildBudgetPdfAttachment)           ║
// ║ - Conta de envio: contas vinculadas ao usuário com "pode enviar"     ║
// ║   (Configurações > E-mail); sem vínculo usa DEFAULT_EMAIL_ACCOUNT_ID ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getDisplayFormats, formatSerialSync } from '../services/documentNumbering/documentNumbering.service.js';
import pool from '../config/db.js';
import enterpriseApi from '../repositories/enterprise/enterprise.index.js';
import { sendMailByAccount } from '../services/email/sendMailByAccount.js';
import { buildBudgetPdfAttachment } from './budgetsController.js';

const MAX_RECIPIENTS = 20;

function safe(value) {
  return String(value ?? '').trim();
}

function escapeHtml(value) {
  return safe(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseRecipients(value) {
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(
    list
      .flatMap((item) => safe(item).split(/[;,\n]+/))
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )];
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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

async function loadBudgetEmailInfo(budgetId) {
  const { rows } = await pool.query(
    `
      SELECT
        b.budget_id,
        b.customer_id,
        b.customer_name,
        b.total_amount,
        COALESCE(
          NULLIF(TRIM(b.customer_email), ''),
          NULLIF(TRIM(c.invoice_email), ''),
          NULLIF(TRIM(c.email), '')
        ) AS default_email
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

// Contas que o usuário pode usar para enviar (padrão primeiro)
async function loadSendAccounts(userId) {
  if (userId) {
    const { rows } = await pool.query(
      `
        SELECT
          ea.id,
          ea.label,
          ea.email_address,
          COALESCE(uea.is_default, false) AS is_default
        FROM public."userEmailAccounts" uea
        JOIN public."emailAccounts" ea
          ON ea.id = uea.email_account_id
        WHERE uea.user_id = $1
          AND COALESCE(uea.can_send, false) = true
          AND COALESCE(ea.is_active, true) = true
        ORDER BY
          COALESCE(uea.is_default, false) DESC,
          ea.label ASC NULLS LAST,
          ea.id ASC
      `,
      [userId],
    );

    if (rows.length) return rows;
  }

  // Sem vínculo: mesma conta padrão do envio de NF-e por e-mail
  const fallbackId = Number(process.env.DEFAULT_EMAIL_ACCOUNT_ID || 1);
  const { rows } = await pool.query(
    `
      SELECT id, label, email_address, true AS is_default
      FROM public."emailAccounts"
      WHERE id = $1
        AND COALESCE(is_active, true) = true
      LIMIT 1
    `,
    [fallbackId],
  );

  return rows;
}

async function companyName() {
  try {
    const enterprise = await enterpriseApi.findActive();
    return safe(enterprise?.trade_name || enterprise?.corporate_name);
  } catch {
    return '';
  }
}

function buildDefaults(info, company) {
  const number = info.display_number || info.budget_id;
  const customer = safe(info.customer_name) || 'Cliente';
  const signature = company || 'Equipe comercial';

  return {
    subject: `Orçamento nº ${number}${company ? ` - ${company}` : ''}`,
    message: [
      `Olá, ${customer}.`,
      '',
      `Segue em anexo o orçamento nº ${number}, no valor de ${fmtMoney(info.total_amount)}.`,
      '',
      'Ficamos à disposição para qualquer dúvida.',
      '',
      'Atenciosamente,',
      signature,
    ].join('\n'),
  };
}

function textToHtml(text) {
  return safe(text)
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
}

export async function getBudgetEmailDefaults(req, res) {
  try {
    const budgetId = parseBudgetId(req);
    if (!budgetId) {
      return res.status(400).json({ ok: false, error: 'Orçamento inválido.' });
    }

    const info = await loadBudgetEmailInfo(budgetId);

    if (info) info.display_number = formatSerialSync(await getDisplayFormats(), 'BUDGETS', info.budget_id);
    if (!info) {
      return res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
    }

    const [accounts, company] = await Promise.all([
      loadSendAccounts(getUserId(req)),
      companyName(),
    ]);

    return res.json({
      ok: true,
      budget_id: info.budget_id,
      customer_name: info.customer_name || '',
      to: info.default_email || '',
      ...buildDefaults(info, company),
      accounts: accounts.map((acc) => ({
        id: acc.id,
        label: acc.label || acc.email_address,
        email_address: acc.email_address,
        is_default: !!acc.is_default,
      })),
    });
  } catch (error) {
    console.error('[budgetsEmailController.getBudgetEmailDefaults] erro:', error);
    return res.status(500).json({
      ok: false,
      error: 'Erro ao carregar os dados do e-mail.',
      details: error?.message || String(error),
    });
  }
}

export async function sendBudgetEmail(req, res) {
  try {
    const budgetId = parseBudgetId(req);
    if (!budgetId) {
      return res.status(400).json({ ok: false, error: 'Orçamento inválido.' });
    }

    const info = await loadBudgetEmailInfo(budgetId);

    if (info) info.display_number = formatSerialSync(await getDisplayFormats(), 'BUDGETS', info.budget_id);
    if (!info) {
      return res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
    }

    const recipients = parseRecipients(req.body?.to ?? info.default_email);
    if (!recipients.length) {
      return res.status(400).json({
        ok: false,
        error: 'Informe o e-mail do cliente.',
      });
    }

    if (recipients.length > MAX_RECIPIENTS) {
      return res.status(400).json({
        ok: false,
        error: `Informe no máximo ${MAX_RECIPIENTS} e-mails.`,
      });
    }

    const invalid = recipients.filter((email) => !isValidEmail(email));
    if (invalid.length) {
      return res.status(400).json({
        ok: false,
        error: `E-mail inválido: ${invalid.join(', ')}`,
        invalidRecipients: invalid,
      });
    }

    const accounts = await loadSendAccounts(getUserId(req));
    if (!accounts.length) {
      return res.status(400).json({
        ok: false,
        error: 'Nenhuma conta de e-mail configurada para envio. Cadastre em Configurações > E-mail.',
      });
    }

    const requestedId = Number(req.body?.account_id);
    const account = Number.isSafeInteger(requestedId) && requestedId > 0
      ? accounts.find((acc) => Number(acc.id) === requestedId)
      : accounts[0];

    if (!account) {
      return res.status(403).json({
        ok: false,
        error: 'Você não tem permissão para enviar por esta conta de e-mail.',
      });
    }

    const pdf = await buildBudgetPdfAttachment(budgetId);
    if (!pdf?.content?.length) {
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível gerar o PDF do orçamento.',
      });
    }

    const defaults = buildDefaults(info, await companyName());
    const subject = safe(req.body?.subject) || defaults.subject;
    const text = safe(req.body?.message) || defaults.message;

    const info2 = await sendMailByAccount(
      {
        account_id: Number(account.id),
        to: recipients.join(', '),
        subject,
        text,
        html: textToHtml(text),
        attachments: [
          {
            filename: pdf.filename,
            content: pdf.content,
            contentType: 'application/pdf',
          },
        ],
      },
      { pgPool: pool },
    );

    console.log('[budgets][send-email]', {
      budget_id: budgetId,
      to: recipients,
      account_id: account.id,
      user_id: getUserId(req),
    });

    return res.json({
      ok: true,
      message: 'E-mail enviado com sucesso.',
      budget_id: budgetId,
      to: recipients.join(', '),
      from: account.email_address,
      attachment: pdf.filename,
      messageId: info2?.messageId || null,
    });
  } catch (error) {
    console.error('[budgetsEmailController.sendBudgetEmail] erro:', error);
    return res.status(500).json({
      ok: false,
      error: 'Erro ao enviar o orçamento por e-mail.',
      details: error?.message || String(error),
    });
  }
}

export default {
  getBudgetEmailDefaults,
  sendBudgetEmail,
};
