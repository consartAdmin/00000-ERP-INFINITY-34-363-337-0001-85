// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsReceivablePixLink.repository.js — PIX no lugar do boleto   ║
// ║ O cliente não paga o boleto e paga por PIX: o PIX (Asaas ou        ║
// ║ entrada do Caixa de outro banco) é vinculado ao título do boleto. ║
// ║ - listPixToLink: PIX recebidos sem título de origem                ║
// ║ - listPixCandidatesForReceivable: os mesmos, ordenados p/ 1 título ║
// ║ - linkPixToReceivable: baixa o título, cancela o boleto no Asaas,  ║
// ║   junta o título criado pelo PIX e deixa 1 ENTRADA no Caixa        ║
// ║ - ignorePix: "Não é de título" (sai da lista)                      ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import * as asaasApi from '../asaas/asaas.index.js';
import {
  TB,
  TB_BRIDGE,
  TB_CUSTOMERS,
  TB_BANK_ACCOUNTS,
  TB_CASH_DOCUMENT_TYPES,
  TB_CASH_MOVEMENTS,
} from './accountsReceivable.constants.js';
import { money, toIsoDate } from './accountsReceivable.utils.js';
import { withTransaction } from './accountsReceivableDb.repository.js';
import {
  syncReceivableCashMovement,
  ensureReceivableFeeSchema,
} from './accountsReceivableCashMovement.repository.js';

const TB_IGNORED = 'public."accountsReceivablePixIgnored"';
const OPEN_STATUSES = ['PENDING', 'OVERDUE'];
const DEFAULT_DAYS = 60;
const SOURCES = new Set(['AR', 'ASAAS', 'CASH']);

let schemaChecked = false;

export async function ensurePixLinkSchema(executor = pool) {
  if (schemaChecked) return;
  await executor.query(`
    ALTER TABLE ${TB}
      ADD COLUMN IF NOT EXISTS pix_link_source TEXT NULL;
    CREATE TABLE IF NOT EXISTS ${TB_IGNORED} (
      source     TEXT NOT NULL,
      ref        TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (source, ref)
    );
  `);
  await ensureReceivableFeeSchema(executor);
  schemaChecked = true;
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function optionalId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function clampDays(value) {
  const days = Number(value);
  return Number.isFinite(days) && days >= 1 && days <= 365 ? Math.floor(days) : DEFAULT_DAYS;
}

function sinceIso(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toIsoDate(d);
}

/* ------------------------------------------------------------------
   Origens dos PIX
------------------------------------------------------------------ */

// 1) Títulos criados pela sincronização a partir de um PIX do Asaas
//    (sem NF-e/fatura) que ainda não pagam nenhum título de origem
async function pixFromReceivables(days, executor) {
  const { rows } = await executor.query(
    `
      SELECT
        ar.id,
        ar.customer_id,
        COALESCE(ar.payment_date, ar.due_date) AS received_at,
        -- valor que o cliente pagou (o título grava o líquido da tarifa)
        COALESCE(
          NULLIF(b.raw->>'value', '')::numeric,
          NULLIF(ar.amount_paid, 0),
          ar.value
        ) AS value,
        COALESCE(NULLIF(TRIM(c.trade_name), ''), NULLIF(TRIM(c.legal_name), ''), b.asaas_customer_name) AS payer,
        b.asaas_payment_id
      FROM ${TB} ar
      JOIN ${TB_BRIDGE} b ON b.accounts_receivable_id = ar.id
      LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
      WHERE UPPER(COALESCE(b.raw->>'billingType', '')) = 'PIX'
        AND ar.status IN ('PAID', 'RECEIVED_IN_CASH')
        AND NULLIF(TRIM(COALESCE(ar.invoice_number, '')), '') IS NULL
        AND ar.pix_link_source IS NULL
        AND COALESCE(ar.payment_date, ar.due_date) >= $1::date
        AND NOT EXISTS (SELECT 1 FROM ${TB_IGNORED} i WHERE i.source = 'AR' AND i.ref = ar.id::text)
        -- título com mais de uma cobrança já é de outro vínculo
        AND (SELECT COUNT(*) FROM ${TB_BRIDGE} b2 WHERE b2.accounts_receivable_id = ar.id) = 1
      ORDER BY received_at DESC, ar.id DESC
    `,
    [sinceIso(days)],
  );
  return rows.map((r) => ({
    source: 'AR',
    ref: String(r.id),
    receivedAt: toIsoDate(r.received_at),
    value: money(r.value),
    payer: r.payer || null,
    customerId: r.customer_id ? Number(r.customer_id) : null,
    origin: 'PIX no Asaas',
    createdReceivableId: Number(r.id),
    asaasPaymentId: r.asaas_payment_id,
  }));
}

// 2) PIX recebidos no Asaas que ainda não entraram no ERP
async function pixFromAsaas(days, executor) {
  const payments = [];
  for (let page = 0; page < 10; page += 1) {
    const result = await asaasApi.listConfirmedPayments({
      dataInicio: sinceIso(days),
      billingType: 'PIX',
      limit: 100,
      offset: page * 100,
      order: 'desc',
    });
    const data = Array.isArray(result?.data) ? result.data : [];
    payments.push(...data.filter((p) => p?.id && !p.deleted));
    if (!result?.hasMore || !data.length) break;
  }
  if (!payments.length) return [];

  const ids = payments.map((p) => p.id);
  const { rows: linked } = await executor.query(
    `SELECT asaas_payment_id FROM ${TB_BRIDGE} WHERE asaas_payment_id = ANY($1::text[])
     UNION
     SELECT ref FROM ${TB_IGNORED} WHERE source = 'ASAAS' AND ref = ANY($1::text[])`,
    [ids],
  );
  const skip = new Set(linked.map((r) => r.asaas_payment_id));
  const pending = payments.filter((p) => !skip.has(p.id));
  if (!pending.length) return [];

  const customerIds = [...new Set(pending.map((p) => p.customer).filter(Boolean))];
  const { rows: customers } = customerIds.length
    ? await executor.query(
      `SELECT customer_id, asaas_id,
              COALESCE(NULLIF(TRIM(trade_name), ''), legal_name) AS name
         FROM ${TB_CUSTOMERS} WHERE asaas_id = ANY($1::text[])`,
      [customerIds],
    )
    : { rows: [] };
  const byAsaas = new Map(customers.map((c) => [c.asaas_id, c]));

  return pending.map((p) => {
    const customer = byAsaas.get(p.customer);
    return {
      source: 'ASAAS',
      ref: p.id,
      receivedAt: toIsoDate(p.paymentDate || p.clientPaymentDate || p.confirmedDate),
      value: money(p.value),
      payer: customer?.name || p.description || null,
      customerId: customer ? Number(customer.customer_id) : null,
      origin: 'PIX no Asaas',
      createdReceivableId: null,
      asaasPaymentId: p.id,
    };
  });
}

// 3) Entradas lançadas no Caixa (outros bancos) como PIX, sem título
async function pixFromCash(days, executor) {
  const { rows } = await executor.query(
    `
      SELECT
        m.id,
        m.movement_date,
        (COALESCE(m.amount, 0) + COALESCE(m.penalty_amount, 0)
          + COALESCE(m.interest_amount, 0) + COALESCE(m.fee_amount, 0)) AS value,
        m.supplier_name,
        COALESCE(ba.name, m.cash_account) AS bank_name,
        c.customer_id
      FROM ${TB_CASH_MOVEMENTS} m
      LEFT JOIN ${TB_BANK_ACCOUNTS} ba ON ba.id = m.bank_account_id
      LEFT JOIN LATERAL (
        SELECT cu.customer_id FROM ${TB_CUSTOMERS} cu
         WHERE NULLIF(TRIM(m.supplier_name), '') IS NOT NULL
           AND (UPPER(TRIM(cu.trade_name)) = UPPER(TRIM(m.supplier_name))
             OR UPPER(TRIM(cu.legal_name)) = UPPER(TRIM(m.supplier_name)))
         ORDER BY cu.customer_id LIMIT 1
      ) c ON TRUE
      WHERE UPPER(COALESCE(m.movement_type, '')) = 'ENTRADA'
        AND COALESCE(m.is_active, TRUE) = TRUE
        AND m.accounts_receivable_id IS NULL
        AND m.transfer_id IS NULL
        AND UPPER(COALESCE(m.document_type, '')) LIKE '%PIX%'
        AND m.movement_date >= $1::date
        AND NOT EXISTS (SELECT 1 FROM ${TB_IGNORED} i WHERE i.source = 'CASH' AND i.ref = m.id::text)
      ORDER BY m.movement_date DESC, m.id DESC
    `,
    [sinceIso(days)],
  );
  return rows.map((r) => ({
    source: 'CASH',
    ref: String(r.id),
    receivedAt: toIsoDate(r.movement_date),
    receivedAtFull: r.movement_date,
    value: money(r.value),
    payer: r.supplier_name || null,
    customerId: r.customer_id ? Number(r.customer_id) : null,
    origin: `Entrada no Caixa · ${r.bank_name || 'sem banco'}`,
    createdReceivableId: null,
    asaasPaymentId: null,
  }));
}

async function collectPix(days, executor = pool) {
  await ensurePixLinkSchema(executor);
  const warnings = [];
  const [fromAr, fromCash] = await Promise.all([
    pixFromReceivables(days, executor),
    pixFromCash(days, executor),
  ]);
  let fromAsaas = [];
  try {
    fromAsaas = await pixFromAsaas(days, executor);
  } catch (error) {
    const detail = error?.response?.data?.errors?.[0]?.description || error?.message || String(error);
    console.warn('[AR:PIX] não foi possível consultar os PIX no Asaas:', detail);
    warnings.push(`Não foi possível consultar os PIX no Asaas agora (${detail}). A lista mostra só os PIX que já estão no ERP.`);
  }
  const items = [...fromAr, ...fromAsaas, ...fromCash]
    .sort((a, b) => String(b.receivedAt || '').localeCompare(String(a.receivedAt || '')));
  return { items, warnings };
}

/* ------------------------------------------------------------------
   Sugestão de título (cliente / valor)
------------------------------------------------------------------ */

async function openReceivables(executor = pool) {
  const { rows } = await executor.query(
    `
      SELECT ar.id, ar.customer_id, ar.invoice_number, ar.description, ar.due_date, ar.value, ar.status,
             COALESCE(NULLIF(TRIM(c.trade_name), ''), c.legal_name) AS customer_name
        FROM ${TB} ar
        LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
       WHERE ar.status = ANY($1::text[])
       ORDER BY ar.due_date ASC NULLS LAST, ar.id ASC
    `,
    [OPEN_STATUSES],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    customerId: r.customer_id ? Number(r.customer_id) : null,
    invoiceNumber: r.invoice_number || null,
    description: r.description || null,
    dueDate: toIsoDate(r.due_date),
    value: money(r.value),
    status: r.status,
    customerName: r.customer_name || null,
  }));
}

// PIX ≥ título (até 30% a mais por multa/juros) ou igual
function valueFits(pixValue, titleValue) {
  return pixValue >= titleValue - 0.01 && pixValue <= titleValue * 1.3 + 0.01;
}

function matchOf(pix, title) {
  const sameCustomer = pix.customerId && title.customerId && pix.customerId === title.customerId;
  const sameValue = Math.abs(pix.value - title.value) < 0.01;
  if (sameCustomer && (sameValue || valueFits(pix.value, title.value))) return { key: 'CUSTOMER_VALUE', rank: 0 };
  if (sameCustomer) return { key: 'CUSTOMER', rank: 1 };
  if (sameValue) return { key: 'VALUE', rank: 2 };
  if (valueFits(pix.value, title.value)) return { key: 'VALUE_FEES', rank: 3 };
  return { key: null, rank: 9 };
}

function suggestTitle(pix, titles) {
  let best = null;
  for (const title of titles) {
    const match = matchOf(pix, title);
    if (match.rank > 3) continue;
    const diff = Math.abs(pix.value - title.value);
    if (!best || match.rank < best.match.rank || (match.rank === best.match.rank && diff < best.diff)) {
      best = { title, match, diff };
    }
  }
  return best ? { ...best.title, match: best.match.key } : null;
}

/** Lista para a tela "PIX a vincular" (com o título sugerido de cada PIX). */
export async function listPixToLink({ days } = {}) {
  const { items, warnings } = await collectPix(clampDays(days));
  const titles = await openReceivables();
  return {
    warnings,
    items: items.map((pix) => ({ ...pix, suggestion: suggestTitle(pix, titles) })),
  };
}

async function getReceivableForLink(arId, executor = pool) {
  const { rows } = await executor.query(
    `
      SELECT ar.id, ar.customer_id, ar.invoice_number, ar.description, ar.due_date, ar.value,
             ar.status, ar.bank_account_id, ar.document_type_id, ar.notes, ar.pix_link_source,
             COALESCE(NULLIF(TRIM(c.trade_name), ''), c.legal_name) AS customer_name,
             ba.name AS bank_name,
             dt.name AS document_type_name
        FROM ${TB} ar
        LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
        LEFT JOIN ${TB_BANK_ACCOUNTS} ba ON ba.id = ar.bank_account_id
        LEFT JOIN ${TB_CASH_DOCUMENT_TYPES} dt ON dt.id = ar.document_type_id
       WHERE ar.id = $1
    `,
    [arId],
  );
  return rows[0] || null;
}

/** PIX que podem pagar um título, do mais provável para o menos provável. */
export async function listPixCandidatesForReceivable(accountsReceivableId, { days } = {}) {
  const arId = optionalId(accountsReceivableId);
  if (!arId) throw httpError(400, 'Conta a receber inválida.');

  await ensurePixLinkSchema();
  const account = await getReceivableForLink(arId);
  if (!account) throw httpError(404, `Conta a receber #${arId} não encontrada.`);

  const title = {
    id: Number(account.id),
    customerId: account.customer_id ? Number(account.customer_id) : null,
    invoiceNumber: account.invoice_number || null,
    description: account.description || null,
    dueDate: toIsoDate(account.due_date),
    value: money(account.value),
    status: account.status,
    customerName: account.customer_name || null,
    bankName: account.bank_name || null,
    documentTypeName: account.document_type_name || null,
  };

  const { items, warnings } = await collectPix(clampDays(days));
  const candidates = items
    .map((pix) => {
      const match = matchOf(pix, title);
      return { ...pix, match: match.key, rank: match.rank, diff: Math.abs(pix.value - title.value) };
    })
    .sort((a, b) => a.rank - b.rank || a.diff - b.diff || String(b.receivedAt).localeCompare(String(a.receivedAt)))
    .map(({ rank, diff, ...rest }) => rest);

  return { title, candidates, warnings };
}

/* ------------------------------------------------------------------
   Ignorar ("Não é de título")
------------------------------------------------------------------ */

export async function ignorePix({ source, ref } = {}) {
  const src = String(source || '').toUpperCase();
  const key = String(ref || '').trim();
  if (!SOURCES.has(src) || !key) throw httpError(400, 'Informe o PIX.');
  await ensurePixLinkSchema();
  await pool.query(
    `INSERT INTO ${TB_IGNORED} (source, ref) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [src, key],
  );
  return { ok: true };
}

/* ------------------------------------------------------------------
   Vincular
------------------------------------------------------------------ */

/** Cancela o boleto em aberto do título no Asaas (o cliente não paga 2 vezes). */
async function cancelOpenBoleto(arId, keepPaymentId) {
  const { rows } = await pool.query(
    `SELECT asaas_payment_id FROM ${TB_BRIDGE}
      WHERE accounts_receivable_id = $1
        AND asaas_payment_id IS DISTINCT FROM $2
        AND UPPER(COALESCE(last_status, '')) NOT IN ('CANCELLED', 'DELETED', 'RECEIVED', 'CONFIRMED', 'REFUNDED')`,
    [arId, keepPaymentId || null],
  );

  const cancelled = [];
  for (const row of rows) {
    const paymentId = row.asaas_payment_id;
    const payment = await asaasApi.getPayment(paymentId);
    const status = String(payment?.status || '').toUpperCase();
    if (payment?.deleted || status === 'CANCELLED') {
      cancelled.push(paymentId);
      continue;
    }
    if (['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'].includes(status)) {
      throw httpError(409, 'O boleto deste título já foi pago no Asaas. Sincronize o Asaas antes de vincular um PIX.');
    }
    await asaasApi.cancelPayment(paymentId);
    cancelled.push(paymentId);
  }
  return cancelled;
}

async function pixDocumentTypeId(client) {
  const { rows } = await client.query(
    `SELECT id FROM ${TB_CASH_DOCUMENT_TYPES}
      WHERE COALESCE(is_active, TRUE) = TRUE AND UPPER(TRIM(name)) LIKE 'PIX%'
      ORDER BY (UPPER(TRIM(name)) = 'PIX') DESC, id ASC LIMIT 1`,
  );
  return rows[0]?.id ?? null;
}

/** Tira do título as ENTRADAS/tarifas antigas (ex.: estornadas) para receber a do PIX. */
async function detachOldCashMovements(client, arId, note) {
  await client.query(
    `UPDATE ${TB_CASH_MOVEMENTS}
        SET accounts_receivable_id = NULL, is_active = FALSE,
            notes = CONCAT_WS(' ', notes, $2::text), updated_at = now()
      WHERE accounts_receivable_id = $1`,
    [arId, note],
  );
  await client.query(
    `UPDATE ${TB_CASH_MOVEMENTS}
        SET receivable_fee_for_id = NULL, is_active = FALSE, updated_at = now()
      WHERE receivable_fee_for_id = $1`,
    [arId],
  );
}

function brMoney(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Vincula o PIX ao título:
 *  - cancela o boleto no Asaas (antes de gravar; se falhar, nada muda)
 *  - título fica Recebido com a data/valor do PIX, multa e juros
 *  - título criado pelo PIX (se houver) é juntado e sai da lista
 *  - o Caixa fica com 1 ENTRADA ligada ao título
 */
export async function linkPixToReceivable({
  accountsReceivableId,
  source,
  ref,
  fine = 0,
  interest = 0,
  userName = null,
} = {}) {
  const arId = optionalId(accountsReceivableId);
  const src = String(source || '').toUpperCase();
  const key = String(ref || '').trim();
  if (!arId) throw httpError(400, 'Conta a receber inválida.');
  if (!SOURCES.has(src) || !key) throw httpError(400, 'Escolha o PIX recebido.');

  await ensurePixLinkSchema();
  const account = await getReceivableForLink(arId);
  if (!account) throw httpError(404, `Conta a receber #${arId} não encontrada.`);
  if (!OPEN_STATUSES.includes(String(account.status || '').toUpperCase())) {
    throw httpError(409, `O título #${arId} não está em aberto (situação ${account.status}).`);
  }

  // PIX escolhido, conferido de novo no servidor
  let pix = null;
  let asaasPayment = null;
  if (src === 'AR') {
    const items = await pixFromReceivables(365, pool);
    pix = items.find((item) => item.ref === key) || null;
    if (pix && Number(pix.createdReceivableId) === arId) pix = null;
  } else if (src === 'CASH') {
    const items = await pixFromCash(365, pool);
    pix = items.find((item) => item.ref === key) || null;
  } else {
    asaasPayment = await asaasApi.getPayment(key);
    const status = String(asaasPayment?.status || '').toUpperCase();
    const { rows } = await pool.query(`SELECT 1 FROM ${TB_BRIDGE} WHERE asaas_payment_id = $1`, [key]);
    if (asaasPayment && !asaasPayment.deleted && ['RECEIVED', 'CONFIRMED'].includes(status) && !rows[0]) {
      pix = {
        source: 'ASAAS',
        ref: key,
        receivedAt: toIsoDate(asaasPayment.paymentDate || asaasPayment.clientPaymentDate || asaasPayment.confirmedDate),
        value: money(asaasPayment.value),
      };
    }
  }
  if (!pix) throw httpError(409, 'Este PIX não está mais disponível (já foi vinculado ou ignorado). Atualize a lista.');

  const finePart = Math.max(0, money(fine));
  const interestPart = Math.max(0, money(interest));
  if (money(finePart + interestPart) >= pix.value) {
    throw httpError(400, 'Multa + juros não podem ser maiores que o valor do PIX.');
  }

  // 1) Boleto cancelado no Asaas antes de gravar
  const keepPaymentId = src === 'ASAAS' ? key : null;
  let cancelledBoletos = [];
  try {
    cancelledBoletos = await cancelOpenBoleto(arId, keepPaymentId);
  } catch (error) {
    if (error?.status) throw error;
    const detail = error?.response?.data?.errors?.[0]?.description || error?.message || String(error);
    throw httpError(502, `Não foi possível cancelar o boleto no Asaas: ${detail}. Nada foi alterado.`);
  }

  const linkSource = `${src}:${key}`;
  const note = `[PIX vinculado ao título #${arId}${userName ? ` por ${userName}` : ''}]`;

  // 2) Título + Caixa na mesma transação
  const result = await withTransaction(async (client) => {
    const { rows: locked } = await client.query(
      `SELECT status FROM ${TB} WHERE id = $1 FOR UPDATE`,
      [arId],
    );
    if (!OPEN_STATUSES.includes(String(locked[0]?.status || '').toUpperCase())) {
      throw httpError(409, `O título #${arId} não está mais em aberto.`);
    }

    if (cancelledBoletos.length) {
      await client.query(
        `UPDATE ${TB_BRIDGE} SET last_status = 'CANCELLED', updated_at = now()
          WHERE asaas_payment_id = ANY($1::text[])`,
        [cancelledBoletos],
      );
    }

    const docTypeId = await pixDocumentTypeId(client);
    let amountPaid = pix.value;
    let paymentDate = pix.receivedAt;
    let movementDate = null;
    let bankAccountId = null;
    let mergedReceivableId = null;

    if (src === 'AR') {
      const pixArId = Number(key);
      const { rows: pixRows } = await client.query(
        `SELECT id, amount_paid, value, payment_date, bank_account_id FROM ${TB} WHERE id = $1 FOR UPDATE`,
        [pixArId],
      );
      const pixAr = pixRows[0];
      if (!pixAr) throw httpError(409, 'O título criado pelo PIX não existe mais. Atualize a lista.');
      amountPaid = money(Number(pixAr.amount_paid) > 0 ? pixAr.amount_paid : pixAr.value);
      paymentDate = toIsoDate(pixAr.payment_date) || paymentDate;
      bankAccountId = pixAr.bank_account_id ?? null;

      await detachOldCashMovements(client, arId, note);
      // Cobrança PIX e a ENTRADA (e tarifa) passam para o título do boleto
      await client.query(
        `UPDATE ${TB_BRIDGE} SET accounts_receivable_id = $1, updated_at = now() WHERE accounts_receivable_id = $2`,
        [arId, pixArId],
      );
      await client.query(
        `UPDATE ${TB_CASH_MOVEMENTS} SET accounts_receivable_id = $1, updated_at = now() WHERE accounts_receivable_id = $2`,
        [arId, pixArId],
      );
      await client.query(
        `UPDATE ${TB_CASH_MOVEMENTS} SET receivable_fee_for_id = $1, updated_at = now() WHERE receivable_fee_for_id = $2`,
        [arId, pixArId],
      );

      // Título duplicado criado pelo PIX: exclui; se algo ainda o usa, cancela
      await client.query('SAVEPOINT ar_pix_merge');
      try {
        await client.query(`DELETE FROM ${TB} WHERE id = $1`, [pixArId]);
        await client.query('RELEASE SAVEPOINT ar_pix_merge');
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT ar_pix_merge');
        console.warn('[AR:PIX] título do PIX não excluído, cancelado:', { pixArId, error: error?.message });
        await client.query(
          `UPDATE ${TB}
              SET status = 'CANCELLED', pix_link_source = $2,
                  description = CONCAT('[Juntado ao título #', $3::text, '] ', COALESCE(description, '')),
                  updated_at = now()
            WHERE id = $1`,
          [pixArId, `MERGED:${arId}`, String(arId)],
        );
      }
      mergedReceivableId = pixArId;
    } else if (src === 'ASAAS') {
      const p = asaasPayment;
      amountPaid = money(Number(p.netValue) > 0 ? p.netValue : p.value);
      await detachOldCashMovements(client, arId, note);
      const { rows: names } = await client.query(
        `SELECT asaas_customer_name FROM ${TB_BRIDGE} WHERE accounts_receivable_id = $1 ORDER BY id DESC LIMIT 1`,
        [arId],
      );
      await client.query(
        `
          INSERT INTO ${TB_BRIDGE} (
            accounts_receivable_id, asaas_payment_id, asaas_customer_id,
            asaas_customer_name, last_status, raw
          ) VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (asaas_payment_id) DO NOTHING
        `,
        [arId, key, p.customer || null, names[0]?.asaas_customer_name || account.customer_name || null, p.status || null, JSON.stringify(p)],
      );
    } else {
      const { rows: cashRows } = await client.query(
        `SELECT id, movement_date, bank_account_id, accounts_receivable_id
           FROM ${TB_CASH_MOVEMENTS} WHERE id = $1 FOR UPDATE`,
        [Number(key)],
      );
      const cash = cashRows[0];
      if (!cash || cash.accounts_receivable_id) {
        throw httpError(409, 'Esta entrada do Caixa já foi vinculada. Atualize a lista.');
      }
      movementDate = cash.movement_date instanceof Date
        ? `${toIsoDate(cash.movement_date)}T${String(cash.movement_date.getHours()).padStart(2, '0')}:${String(cash.movement_date.getMinutes()).padStart(2, '0')}`
        : String(cash.movement_date || '').slice(0, 16);
      bankAccountId = cash.bank_account_id ?? null;
      await detachOldCashMovements(client, arId, note);
      await client.query(
        `UPDATE ${TB_CASH_MOVEMENTS} SET accounts_receivable_id = $1, updated_at = now() WHERE id = $2`,
        [arId, cash.id],
      );
    }

    const extra = [
      note,
      finePart ? `multa ${brMoney(finePart)}` : '',
      interestPart ? `juros ${brMoney(interestPart)}` : '',
    ].filter(Boolean).join(' ');

    await client.query(
      `
        UPDATE ${TB}
           SET status = 'PAID',
               amount_paid = $2,
               payment_date = COALESCE($3::date, CURRENT_DATE),
               fine = $4,
               interest = $5,
               document_type_id = COALESCE($6, document_type_id),
               bank_account_id = COALESCE($7, bank_account_id),
               pix_link_source = $8,
               notes = CONCAT_WS(' ', NULLIF(TRIM(COALESCE(notes, '')), ''), $9::text),
               updated_at = now()
         WHERE id = $1
      `,
      [arId, amountPaid, paymentDate, finePart, interestPart, docTypeId, bankAccountId, linkSource, extra],
    );

    const cash = await syncReceivableCashMovement(client, arId, {
      isTransition: true,
      refresh: true,
      movementDate,
      breakdown: { penalty: finePart, interest: interestPart, charges: 0 },
    });

    return { cash, mergedReceivableId, amountPaid, paymentDate };
  });

  return {
    ok: true,
    accountsReceivableId: arId,
    source: src,
    ref: key,
    value: pix.value,
    fine: finePart,
    interest: interestPart,
    paymentDate: result.paymentDate,
    cancelledBoletos,
    mergedReceivableId: result.mergedReceivableId,
    cashMovementId: result.cash?.id ?? null,
  };
}
