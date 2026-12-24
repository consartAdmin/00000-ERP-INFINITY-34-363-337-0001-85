// ╔══════════════════════════════════════════════════════════════════════╗
// ║ asaasBills.service.js — Baixa do Contas a Pagar pelos boletos pagos  ║
// ║ no Asaas (Pague Contas, inclusive os do DDA do app/painel)           ║
// ║                                                                      ║
// ║ Fluxo: webhook BILL_PAID (ou "Buscar no Asaas") → upsert em          ║
// ║ asaasBillPayments → procura o título:                                ║
// ║  1) mesma linha digitável/código de barras → baixa sozinho (AUTO)    ║
// ║  2) mesmo valor + vencimento (±5 dias) e fornecedor parecido, um só  ║
// ║     → baixa sozinho; um só sem fornecedor parecido → SUGGESTED;      ║
// ║     vários → MULTIPLE; nenhum → NONE (lista "a conciliar")           ║
// ║ Baixa = saída no Caixa (conta bancária do Asaas) + pay() do título;  ║
// ║ título de Compromisso Financeiro paga pela parcela (debtPayments).   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import pool from '../../config/db.js';
import repo from '../../repositories/asaasBills/asaasBills.repository.js';
import { getById, pay } from '../../repositories/accountsPayable/accountsPayable.index.js';
import { createMovement } from '../../repositories/cashMoviments/cashMovimentsCreate.repository.js';
import debtPaymentsApi from '../../repositories/debtPayments/debtPayments.index.js';
import { ensureDebtPayableColumns, syncDebtPayables } from '../../repositories/debtsPayables/debtsPayables.index.js';
import { hasSchedule } from '../../repositories/debtsPayables/debtsPayables.schedule.js';
import { asaasClient } from '../../repositories/asaas/asaasClient.repository.js';
import { onlyDigits, toBarcode44, barcodeToDigitableLine, formatDigitableLine } from '../../utils/boletoCode.js';

const TOLERANCE = 0.01;
const DUE_WINDOW_DAYS = 5;

const money = (v) => Math.round((Number(v) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD' de string ISO ou de Date (o pg devolve colunas date como Date local) */
const dateOnly = (v) => {
  if (!v) return null;
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  return String(v).slice(0, 10);
};

function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\b(LTDA|S\/?A|ME|EPP|EIRELI|CIA|COMERCIO|INDUSTRIA|DE|DA|DO|E)\b/g, ' ')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fornecedor do título parecido com o beneficiário do boleto (primeira palavra forte igual) */
function similarName(a, b) {
  const wa = normalizeName(a).split(' ').filter((w) => w.length >= 3);
  const wb = new Set(normalizeName(b).split(' ').filter((w) => w.length >= 3));
  return wa.length > 0 && wa.slice(0, 2).some((w) => wb.has(w));
}

/** Objeto bill do Asaas → colunas de asaasBillPayments */
export function mapAsaasBill(bill = {}) {
  const ident = onlyDigits(bill.identificationField || bill.barCode || '');
  return {
    asaas_bill_id: String(bill.id),
    bill_status: bill.status || null,
    value: money(bill.value),
    discount: money(bill.discount),
    interest: money(bill.interest),
    fine: money(bill.fine),
    fee: money(bill.fee),
    identification_field: ident || null,
    barcode44: toBarcode44(ident),
    due_date: dateOnly(bill.dueDate),
    schedule_date: dateOnly(bill.scheduleDate),
    payment_date: dateOnly(bill.paymentDate) || (bill.status === 'PAID' ? dateOnly(new Date()) : null),
    company_name: bill.companyName || null,
    description: bill.description || null,
    receipt_url: bill.transactionReceiptUrl || null,
    raw: bill,
  };
}

/** Valor do título que o boleto quita (sem juros/multa) */
function principalOf(row) {
  const net = money(row.value - row.interest - row.fine);
  return net > 0 ? net : money(row.value);
}

const OPEN_TITLE_SQL = `
  SELECT ap.id, ap.supplier_id, ap.invoice_number, ap.document_number,
         to_char(ap.due_date, 'YYYY-MM-DD') AS due_date, ap.status,
         ap.total_value, ap.amount_paid, ap.digitable_line, ap.debt_id,
         GREATEST(COALESCE(ap.total_value,0) - COALESCE(ap.amount_paid,0), 0) AS balance,
         s.name AS supplier_name
    FROM public."accountsPayable" ap
    LEFT JOIN public.suppliers s ON s.supplier_id = ap.supplier_id
`;

/** Procura o(s) título(s) do boleto pago */
export async function findCandidates(row) {
  await ensureDebtPayableColumns();

  // 1) linha digitável / código de barras
  if (row.barcode44) {
    const forms = [row.barcode44, barcodeToDigitableLine(row.barcode44)].filter(Boolean);
    const { rows } = await pool.query(
      `${OPEN_TITLE_SQL}
        WHERE ap.digitable_line = ANY($1)
          AND UPPER(COALESCE(ap.status,'')) <> 'CANCELLED'
        ORDER BY ap.due_date, ap.id`,
      [forms]
    );
    if (rows.length) return { by: 'line', rows };
  }

  // 2) valor + vencimento
  const principal = principalOf(row);
  const values = [...new Set([principal, money(principal + row.discount), money(row.value)])];
  const due = dateOnly(row.due_date || row.payment_date);
  const { rows } = await pool.query(
    `${OPEN_TITLE_SQL}
      WHERE UPPER(COALESCE(ap.status,'PENDING')) NOT IN ('PAID','CANCELLED')
        AND EXISTS (
              SELECT 1 FROM unnest($1::numeric[]) AS v(val)
               WHERE ABS(GREATEST(COALESCE(ap.total_value,0) - COALESCE(ap.amount_paid,0), 0) - v.val) <= $2
            )
        AND ($3::date IS NULL OR ap.due_date BETWEEN $3::date - $4::int AND $3::date + $4::int)
      ORDER BY ABS(ap.due_date - COALESCE($3::date, ap.due_date)), ap.id
      LIMIT 20`,
    [values, TOLERANCE, due, DUE_WINDOW_DAYS]
  );
  return { by: 'value', rows };
}

/**
 * Baixa o título com uma saída no Caixa.
 * @returns {{ cash_movement_id: number|null, payable: object }}
 */
export async function payPayable(title, row, { bankAccountId, categoryId, subcategoryId, userName } = {}) {
  const balance = money(title.balance ?? (Number(title.total_value) - Number(title.amount_paid)));
  if (balance <= TOLERANCE) throw new Error(`O título #${title.id} já está pago.`);

  const settings = await repo.getSettings();
  const bankId = Number(bankAccountId || settings.bank_account_id) || null;
  if (!bankId) throw new Error('Escolha a conta bancária do Asaas (⚙ Configurar) antes de baixar.');

  const bank = await pool.query('SELECT id, name FROM "bankAccounts" WHERE id = $1', [bankId]);
  const bankName = bank.rows[0]?.name || 'ASAAS';

  const full = await getById(title.id);
  const fine = money(row.fine);
  const interest = money(row.interest);
  const net = principalOf(row);
  // desconto do boleto (ou diferença de centavos): quita o saldo do título
  const principal = Math.abs(net - balance) <= money(row.discount) + TOLERANCE ? balance : Math.min(net, balance);
  const paymentDate = dateOnly(row.payment_date) || dateOnly(new Date());
  const category = Number(categoryId || full?.category_id || settings.category_id) || null;
  const subcategory = Number(subcategoryId || (categoryId ? null : full?.subcategory_id) || settings.subcategory_id) || null;
  const notes = [
    `Boleto pago no Asaas${row.company_name ? ` — ${row.company_name}` : ''}`,
    row.identification_field ? `Linha: ${formatDigitableLine(row.identification_field)}` : '',
    row.receipt_url ? `Comprovante: ${row.receipt_url}` : '',
    userName ? `Vinculado por ${userName}` : 'Baixa automática',
  ].filter(Boolean).join('\n');

  // Compromisso Financeiro: paga pela parcela (o Caixa sai de lá)
  if (full?.debt_id) {
    const { rows } = await pool.query('SELECT * FROM public.debts WHERE id = $1', [full.debt_id]);
    const debt = rows[0];
    if (!debt) throw new Error('Compromisso Financeiro do título não encontrado.');
    const result = await debtPaymentsApi.createPayment({
      debt_id: debt.id,
      installment_number: hasSchedule(debt) ? full.debt_installment_number : null,
      installment_due_date: dateOnly(full.due_date),
      payment_date: paymentDate,
      amount: principal,
      fine_amount: fine,
      interest_amount: interest,
      payment_method: 'BOLETO',
      receipt_number: row.asaas_bill_id,
      notes,
      cash: {
        bank_account_id: bankId,
        category_id: category ?? '',
        subcategory_id: subcategory ?? '',
        chart_account_id: full.chart_account_id ?? '',
        document_type: 'BOLETO',
      },
    });
    await syncDebtPayables(debt.id);
    return { cash_movement_id: result?.cash_movement_id ?? null, payable: await getById(title.id) };
  }

  const movement = await createMovement({
    movement_date: `${paymentDate}T12:00`,
    movement_type: 'SAÍDA',
    cash_account: bankName,
    bank_account_id: bankId,
    amount: principal,
    document_type: 'BOLETO',
    document_number: full?.invoice_number || full?.document_number || String(title.id),
    supplier_name: full?.supplier_name || row.company_name || '',
    notes,
    penalty_amount: fine,
    interest_amount: interest,
    fee_amount: 0,
    category: category != null ? String(category) : null,
    subcategory: subcategory != null ? String(subcategory) : null,
    chart_account_id: full?.chart_account_id ?? null,
    is_active: true,
  });

  try {
    const payable = await pay(title.id, {
      payment_date: paymentDate,
      paid_increment: principal,
      multa: fine,
      juros: interest,
      encargos: 0,
      observacao: `Asaas ${row.asaas_bill_id}`,
    });
    return { cash_movement_id: movement?.id ?? null, payable };
  } catch (err) {
    // sem baixa, a saída no Caixa não pode ficar sozinha
    if (movement?.id) await pool.query('DELETE FROM "cashMoviments" WHERE id = $1', [movement.id]).catch(() => {});
    throw err;
  }
}

/** Grava o boleto e tenta baixar o título. Retorna o registro atualizado. */
export async function processBill(bill, { source = 'webhook' } = {}) {
  const row = await repo.upsertBill(mapAsaasBill(bill));

  if (row.bill_status !== 'PAID') return row;
  if (['AUTO', 'LINKED', 'IGNORED'].includes(row.match_status)) return row;

  const settings = await repo.getSettings();
  const { by, rows } = await findCandidates(row);
  const open = rows.filter((t) => Number(t.balance) > TOLERANCE);
  const ids = rows.map((t) => Number(t.id));

  if (by === 'line' && rows.length && !open.length) {
    return repo.setMatch(row.id, {
      match_status: 'LINKED',
      accounts_payable_id: ids[0],
      candidate_ids: ids,
      match_note: 'Título da mesma linha digitável já estava pago.',
      linked_at: new Date(),
      linked_by: source,
    });
  }

  let chosen = null;
  if (by === 'line' && open.length === 1) chosen = open[0];
  if (by === 'value' && open.length === 1 && similarName(open[0].supplier_name, row.company_name)) chosen = open[0];

  if (chosen && settings.auto_pay !== false && settings.bank_account_id) {
    try {
      const result = await payPayable(chosen, row, {});
      return repo.setMatch(row.id, {
        match_status: 'AUTO',
        accounts_payable_id: Number(chosen.id),
        cash_movement_id: result.cash_movement_id,
        candidate_ids: ids,
        match_note: by === 'line' ? 'Mesma linha digitável.' : 'Mesmo valor, vencimento e fornecedor.',
        linked_at: new Date(),
        linked_by: source,
      });
    } catch (err) {
      console.error('[asaasBills] baixa automática falhou:', err);
      return repo.setMatch(row.id, {
        match_status: 'SUGGESTED',
        candidate_ids: [Number(chosen.id)],
        match_note: `Baixa automática falhou: ${err.message}`,
      });
    }
  }

  const status = open.length === 0 ? 'NONE' : open.length === 1 ? 'SUGGESTED' : 'MULTIPLE';
  return repo.setMatch(row.id, {
    match_status: status,
    candidate_ids: open.map((t) => Number(t.id)),
    match_note: status === 'NONE' ? 'Nenhum título com a mesma linha, valor e vencimento.' : null,
  });
}

/** Vincular (tela a conciliar): baixa o título escolhido */
export async function linkBill(billId, { accountsPayableId, bankAccountId, categoryId, subcategoryId, userName } = {}) {
  const row = await repo.getBill(billId);
  if (!row) throw Object.assign(new Error('Pagamento do Asaas não encontrado.'), { statusCode: 404 });
  if (['AUTO', 'LINKED'].includes(row.match_status)) {
    throw Object.assign(new Error('Este pagamento já foi vinculado.'), { statusCode: 409 });
  }
  await ensureDebtPayableColumns();
  const { rows } = await pool.query(`${OPEN_TITLE_SQL} WHERE ap.id = $1`, [accountsPayableId]);
  const title = rows[0];
  if (!title) throw Object.assign(new Error('Título não encontrado.'), { statusCode: 404 });

  const result = await payPayable(title, row, { bankAccountId, categoryId, subcategoryId, userName });

  // guarda a linha no título (os próximos do mesmo fornecedor/linha batem sozinhos)
  if (row.identification_field) {
    await pool.query(
      `UPDATE public."accountsPayable" SET digitable_line = COALESCE(digitable_line, $1) WHERE id = $2`,
      [row.identification_field, title.id]
    ).catch(() => {});
  }

  return repo.setMatch(row.id, {
    match_status: 'LINKED',
    accounts_payable_id: Number(title.id),
    cash_movement_id: result.cash_movement_id,
    match_note: null,
    linked_at: new Date(),
    linked_by: userName || 'usuário',
  });
}

export async function ignoreBill(billId, { userName, restore = false } = {}) {
  const row = await repo.getBill(billId);
  if (!row) throw Object.assign(new Error('Pagamento do Asaas não encontrado.'), { statusCode: 404 });
  if (['AUTO', 'LINKED'].includes(row.match_status)) {
    throw Object.assign(new Error('Pagamento já vinculado não pode ser ignorado.'), { statusCode: 409 });
  }
  if (restore) {
    await repo.setMatch(row.id, { match_status: 'PENDING', linked_by: null, linked_at: null });
    return processBill(row.raw || { id: row.asaas_bill_id, status: row.bill_status }, { source: userName || 'usuário' });
  }
  return repo.setMatch(row.id, {
    match_status: 'IGNORED',
    linked_at: new Date(),
    linked_by: userName || 'usuário',
  });
}

/** Títulos para o modal Vincular (busca livre) */
export async function searchTitles({ search = '', billId = null, limit = 30 } = {}) {
  await ensureDebtPayableColumns();
  const params = [];
  const where = [`UPPER(COALESCE(ap.status,'PENDING')) NOT IN ('PAID','CANCELLED')`];
  const term = String(search || '').trim();
  if (term) {
    params.push(`%${term}%`);
    const p = `$${params.length}`;
    const num = Number(term.replace(/\./g, '').replace(',', '.'));
    let byValue = '';
    if (Number.isFinite(num) && num > 0) {
      params.push(num);
      byValue = ` OR ABS(GREATEST(COALESCE(ap.total_value,0) - COALESCE(ap.amount_paid,0), 0) - $${params.length}) <= 0.01`;
    }
    where.push(`(s.name ILIKE ${p} OR ap.invoice_number ILIKE ${p} OR ap.description ILIKE ${p} OR CAST(ap.id AS text) = '${term.replace(/\D+/g, '') || '0'}'${byValue})`);
  }
  let order = 'ap.due_date, ap.id';
  if (billId) {
    const row = await repo.getBill(billId);
    if (row) {
      params.push(principalOf(row));
      params.push(dateOnly(row.due_date || row.payment_date));
      order = `ABS(GREATEST(COALESCE(ap.total_value,0) - COALESCE(ap.amount_paid,0), 0) - $${params.length - 1}), ABS(ap.due_date - COALESCE($${params.length}::date, ap.due_date)), ap.id`;
    }
  }
  params.push(Math.min(Number(limit) || 30, 100));
  const { rows } = await pool.query(
    `${OPEN_TITLE_SQL} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT $${params.length}`,
    params
  );
  return rows;
}

/** "Buscar no Asaas": lê os pagamentos de contas recentes (cobre o que o webhook perdeu) */
export async function syncFromAsaas({ days = 30, maxPages = 5 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  let processed = 0;
  let paid = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const { data } = await asaasClient.get('/bill', { params: { offset: page * 100, limit: 100 } });
    const list = Array.isArray(data?.data) ? data.data : [];
    for (const bill of list) {
      const when = dateOnly(bill.paymentDate || bill.scheduleDate || bill.dueDate);
      if (when && when < since) continue;
      await processBill(bill, { source: 'sync' });
      processed += 1;
      if (bill.status === 'PAID') paid += 1;
    }
    if (!data?.hasMore) break;
  }
  await repo.updateSettings({ last_sync_at: new Date() });
  return { processed, paid };
}

/** Cria/atualiza no Asaas o webhook dos eventos de Pague Contas */
export async function registerWebhook({ url, email }) {
  if (!/^https:\/\//i.test(url || '')) throw new Error('A URL do aviso precisa começar com https://');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '')) throw new Error('Informe um e-mail válido para os avisos de falha.');

  const settings = await repo.getSettings();
  // Enquanto nenhum aviso chegou (painel ainda não cadastrado), gera um código novo a cada clique.
  // Depois do primeiro aviso, mantém o código para não quebrar o aviso já cadastrado.
  const keep = settings.webhook_token && (settings.webhook_id || settings.last_webhook_at);
  const token = keep ? settings.webhook_token : `whsec_${crypto.randomBytes(32).toString('hex')}`;
  const body = {
    name: 'ERP Infinity - Contas a Pagar (Pague Contas)',
    url,
    email,
    enabled: true,
    interrupted: false,
    authToken: token,
    sendType: 'SEQUENTIALLY',
    apiVersion: 3,
    events: ['BILL_PAID', 'BILL_FAILED', 'BILL_CANCELLED', 'BILL_REFUNDED', 'BILL_BANK_PROCESSING'],
  };

  let resp;
  if (settings.webhook_id) {
    resp = await asaasClient.put(`/webhooks/${encodeURIComponent(settings.webhook_id)}`, body).catch((err) => {
      if (err?.response?.status === 404) return null;
      throw err;
    });
  }
  if (!resp) resp = await asaasClient.post('/webhooks', body);

  return repo.updateSettings({
    webhook_id: resp?.data?.id || settings.webhook_id,
    webhook_url: url,
    webhook_email: email,
    webhook_token: resp?.data?.authToken || token,
  });
}

/**
 * Aviso cadastrado à mão no painel do Asaas (Integrações > Webhooks), para
 * chaves de API sem permissão de criar webhook. Gera o código de segurança
 * que o usuário cola no campo "Token de autenticação" do painel.
 */
export async function prepareManualWebhook({ url, email, regenerate = false }) {
  if (!/^https:\/\//i.test(url || '')) throw new Error('A URL do aviso precisa começar com https://');
  const settings = await repo.getSettings();
  // O código fica o mesmo a cada clique (o que já está no painel do Asaas continua valendo).
  // Só muda quando a pessoa pede "Gerar novo código".
  const token = settings.webhook_token && !regenerate
    ? settings.webhook_token
    : `whsec_${crypto.randomBytes(32).toString('hex')}`;
  const saved = await repo.updateSettings({
    webhook_url: url,
    webhook_email: email || settings.webhook_email || null,
    webhook_token: token,
    webhook_manual: true,
  });
  return { settings: saved, token };
}

/** Marca a hora do último aviso válido recebido (mostra que o painel está certo). */
export async function touchWebhookRejected() {
  try { await repo.updateSettings({ last_webhook_rejected_at: new Date() }); } catch { /* só diagnóstico */ }
}

export async function touchWebhook() {
  await repo.updateSettings({ last_webhook_at: new Date() }).catch(() => {});
}

export const WEBHOOK_EVENTS = ['BILL_PAID', 'BILL_FAILED', 'BILL_CANCELLED', 'BILL_REFUNDED', 'BILL_BANK_PROCESSING'];

export function isValidWebhookToken(settings, headerToken) {
  const expected = settings?.webhook_token || process.env.ASAAS_WEBHOOK_TOKEN || '';
  if (!expected || !headerToken) return false;
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(headerToken));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default {
  mapAsaasBill,
  findCandidates,
  payPayable,
  processBill,
  linkBill,
  ignoreBill,
  searchTitles,
  syncFromAsaas,
  registerWebhook,
  isValidWebhookToken,
  prepareManualWebhook,
  touchWebhook,
  touchWebhookRejected,
  WEBHOOK_EVENTS,
};
