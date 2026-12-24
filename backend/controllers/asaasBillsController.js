// ╔══════════════════════════════════════════════════════════════════════╗
// ║ asaasBillsController.js — Pagamentos Asaas a conciliar               ║
// ║                                                                      ║
// ║ POST /api/webhooks/asaas/bills          aviso do Asaas (token)       ║
// ║ GET  /api/asaas-bills                   lista (status/busca/período) ║
// ║ GET  /api/asaas-bills/summary           totais do rodapé             ║
// ║ GET  /api/asaas-bills/titles            títulos p/ o modal Vincular  ║
// ║ POST /api/asaas-bills/:id/link          vincular e baixar            ║
// ║ POST /api/asaas-bills/:id/ignore        ignorar / voltar p/ lista    ║
// ║ POST /api/asaas-bills/sync              buscar pagamentos no Asaas   ║
// ║ GET/PUT /api/asaas-bills/settings       conta bancária padrão        ║
// ║ POST /api/asaas-bills/webhook/register  cria o aviso no Asaas        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import jwt from 'jsonwebtoken';
import repo from '../repositories/asaasBills/asaasBills.repository.js';
import service from '../services/asaasBills/asaasBills.service.js';

repo.ensureAsaasBillsTables()
  .then(() => console.log('[asaasBills] tabelas verificadas.'))
  .catch((err) => console.error('[asaasBills] erro ao criar tabelas:', err));

function userName(req) {
  if (req.user) {
    const u = req.user;
    return u.name || u.username || u.email || (u.user_id ? `Usuário #${u.user_id}` : null);
  }
  try {
    const auth = String(req.headers?.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : (req.cookies?.token || '');
    if (!token || !process.env.JWT_SECRET) return null;
    const p = jwt.verify(token, process.env.JWT_SECRET);
    return p.name || p.username || p.email || (p.user_id ? `Usuário #${p.user_id}` : null);
  } catch {
    return null;
  }
}

function fail(res, err, fallback, { noPermission } = {}) {
  const status = err?.statusCode || err?.response?.status || 500;
  const asaasMsg = err?.response?.data?.errors?.map((e) => e.description).join(' ');
  // chave sem permissão (ex.: "não possui permissão para realizar operações de saque via API")
  const denied = /permiss/i.test(asaasMsg || '') || status === 403;
  const message = (denied && noPermission) || asaasMsg || err?.message || fallback;
  console.error('[asaasBills]', fallback, err?.response?.data || err);
  return res.status(status >= 400 && status < 600 ? status : 500).json({ ok: false, error: message, message });
}

const toInt = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Aviso do Asaas (webhook). Responde 200 rápido para o Asaas não penalizar a fila. */
export async function asaasBillWebhook(req, res) {
  try {
    const settings = await repo.getSettings();
    const token = req.headers['asaas-access-token'];
    if (!service.isValidWebhookToken(settings, token)) {
      console.warn('[asaasBills] aviso recusado: código', token ? 'diferente do ERP' : 'ausente');
      service.touchWebhookRejected();
      return res.status(401).json({ ok: false, error: 'Token inválido' });
    }
    const body = req.body || {};
    service.touchWebhook();
    const bill = body.bill;
    if (!bill?.id) return res.json({ ok: true, ignored: 'sem bill' });

    const row = await service.processBill(bill, { source: 'webhook' });
    return res.json({ ok: true, match_status: row?.match_status || null });
  } catch (err) {
    console.error('[asaasBills] webhook erro:', err);
    // 200 mesmo assim: o boleto fica gravado e aparece em "Buscar no Asaas"
    return res.json({ ok: false, error: err?.message || 'erro' });
  }
}

export async function listAsaasBills(req, res) {
  try {
    const { status = 'OPEN', search = '', from = null, to = null, limit, offset } = req.query || {};
    const [rows, totals] = await Promise.all([
      repo.listBills({ status: String(status).toUpperCase(), search, from: from || null, to: to || null, limit, offset }),
      repo.summary(),
    ]);
    res.json({ ok: true, data: rows, summary: totals });
  } catch (err) {
    fail(res, err, 'Erro ao listar pagamentos do Asaas');
  }
}

export async function asaasBillsSummary(req, res) {
  try {
    res.json({ ok: true, data: await repo.summary() });
  } catch (err) {
    fail(res, err, 'Erro ao somar pagamentos do Asaas');
  }
}

export async function searchAsaasBillTitles(req, res) {
  try {
    const rows = await service.searchTitles({
      search: req.query?.search || '',
      billId: toInt(req.query?.bill_id),
      limit: req.query?.limit,
    });
    res.json({ ok: true, data: rows });
  } catch (err) {
    fail(res, err, 'Erro ao buscar títulos');
  }
}

export async function linkAsaasBill(req, res) {
  try {
    const id = toInt(req.params.id);
    const apId = toInt(req.body?.accounts_payable_id);
    if (!id || !apId) return res.status(400).json({ ok: false, error: 'Escolha o título.' });
    const row = await service.linkBill(id, {
      accountsPayableId: apId,
      bankAccountId: toInt(req.body?.bank_account_id),
      categoryId: toInt(req.body?.category_id),
      subcategoryId: toInt(req.body?.subcategory_id),
      userName: userName(req),
    });
    res.json({ ok: true, data: row });
  } catch (err) {
    fail(res, err, 'Erro ao vincular o pagamento');
  }
}

export async function ignoreAsaasBill(req, res) {
  try {
    const id = toInt(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid id' });
    const row = await service.ignoreBill(id, { userName: userName(req), restore: !!req.body?.restore });
    res.json({ ok: true, data: row });
  } catch (err) {
    fail(res, err, 'Erro ao ignorar o pagamento');
  }
}

export async function syncAsaasBills(req, res) {
  try {
    const days = Math.min(Math.max(Number(req.body?.days) || 30, 1), 120);
    const result = await service.syncFromAsaas({ days });
    res.json({ ok: true, ...result });
  } catch (err) {
    fail(res, err, 'Erro ao buscar pagamentos no Asaas', {
      noPermission: 'O "Buscar no Asaas" precisa que a chave da API do Asaas tenha permissão de saque. '
        + 'Não é preciso: com o aviso ativo (⚙ Configurar) os boletos pagos chegam sozinhos.',
    });
  }
}

function publicSettings(s = {}) {
  return {
    bank_account_id: s.bank_account_id ?? null,
    bank_account_name: s.bank_account_name ?? null,
    category_id: s.category_id ?? null,
    subcategory_id: s.subcategory_id ?? null,
    auto_pay: s.auto_pay !== false,
    webhook_id: s.webhook_id ?? null,
    webhook_url: s.webhook_url ?? null,
    webhook_email: s.webhook_email ?? null,
    webhook_active: !!(s.webhook_token && (s.webhook_id || s.webhook_manual)),
    webhook_manual: !!s.webhook_manual,
    last_webhook_at: s.last_webhook_at ?? null,
    last_webhook_rejected_at: s.last_webhook_rejected_at ?? null,
    last_sync_at: s.last_sync_at ?? null,
  };
}

function suggestedWebhookUrl(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0];
  return host ? `${proto === 'http' && !/localhost|127\.0\.0\.1/.test(host) ? 'https' : proto}://${host}/api/webhooks/asaas/bills` : '';
}

export async function getAsaasBillSettings(req, res) {
  try {
    const s = await repo.getSettings();
    res.json({ ok: true, data: { ...publicSettings(s), suggested_webhook_url: suggestedWebhookUrl(req) } });
  } catch (err) {
    fail(res, err, 'Erro ao ler a configuração');
  }
}

export async function updateAsaasBillSettings(req, res) {
  try {
    const b = req.body || {};
    const patch = {};
    if ('bank_account_id' in b) patch.bank_account_id = toInt(b.bank_account_id);
    if ('category_id' in b) patch.category_id = toInt(b.category_id);
    if ('subcategory_id' in b) patch.subcategory_id = toInt(b.subcategory_id);
    if ('auto_pay' in b) patch.auto_pay = !!b.auto_pay;
    const s = await repo.updateSettings(patch);
    res.json({ ok: true, data: publicSettings(s) });
  } catch (err) {
    fail(res, err, 'Erro ao salvar a configuração');
  }
}

export async function registerAsaasBillWebhook(req, res) {
  try {
    const url = String(req.body?.url || suggestedWebhookUrl(req)).trim();
    const email = String(req.body?.email || '').trim();
    const s = await service.registerWebhook({ url, email });
    res.json({ ok: true, data: publicSettings(s) });
  } catch (err) {
    fail(res, err, 'Erro ao criar o aviso no Asaas', {
      noPermission: 'A chave da API do Asaas não pode criar o aviso. '
        + 'Use "Cadastrar no painel do Asaas" e copie a URL e o código para o painel.',
    });
  }
}

/** Aviso cadastrado à mão no painel do Asaas: devolve URL, código e eventos para copiar. */
export async function prepareManualAsaasBillWebhook(req, res) {
  try {
    const url = String(req.body?.url || suggestedWebhookUrl(req)).trim();
    const email = String(req.body?.email || '').trim();
    const regenerate = req.body?.regenerate === true;
    const { settings, token } = await service.prepareManualWebhook({ url, email, regenerate });
    res.json({
      ok: true,
      data: publicSettings(settings),
      manual: { url, token, events: service.WEBHOOK_EVENTS },
    });
  } catch (err) {
    fail(res, err, 'Erro ao preparar o aviso');
  }
}
