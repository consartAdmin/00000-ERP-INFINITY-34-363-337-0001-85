// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseQuotations.repository.js — Cotações de compra                ║
// ║ - lista / cria / lê / salva tudo (itens, fornecedores, preços)       ║
// ║ - status: DRAFT (rascunho) → QUOTING (em cotação) → FINISHED         ║
// ║   (ordens geradas) | CANCELLED                                       ║
// ║ - gerar ordens de compra: 1 OC por fornecedor vencedor               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  TB, QUOTATION_STATUS, ensurePurchasingSchema, getOptionalColumns, nextNumber,
} from './purchasingSchema.repository.js';
import { getSuppliersByIds } from './purchasingLookup.repository.js';
import { createOrderTx } from './purchaseOrders.repository.js';
import { computeComparison, toNumber, round2 } from '../../public/purchaseQuotations/js/purchaseQuotations.calc.js';

const LOCK_QUOTATION_NUMBER = 2026121802;

export function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

const clean = (v, max = 300) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const dateOrNull = (v) => {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null;
};
const intOrNull = (v) => {
  const n = Math.trunc(Number(v));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const userId = (user) => intOrNull(user?.user_id ?? user?.id);
const userName = (user) => clean(user?.name ?? user?.username ?? user?.nome, 150);

/** Data do Postgres (Date à meia-noite local) → 'YYYY-MM-DD'. */
export function isoDate(v) {
  if (!v) return null;
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
}

function mapQuotation(r) {
  return {
    quotation_id: Number(r.quotation_id),
    quotation_number: r.quotation_number,
    title: r.title || '',
    quotation_date: isoDate(r.quotation_date),
    response_due: isoDate(r.response_due),
    status: r.status,
    notes: r.notes || '',
    created_by: r.created_by,
    created_by_name: r.created_by_name,
    finished_at: r.finished_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

/* ──────────────────────────────────────────────────────────────
   Lista
────────────────────────────────────────────────────────────── */
export async function listQuotations({ q = '', status = '', from = null, to = null } = {}) {
  await ensurePurchasingSchema();
  const where = [];
  const values = [];
  const term = String(q || '').trim();
  if (term) {
    values.push(`%${term}%`);
    where.push(`(qt.quotation_number ILIKE $${values.length} OR qt.title ILIKE $${values.length}
      OR EXISTS (SELECT 1 FROM ${TB.qItems} i WHERE i.quotation_id = qt.quotation_id
                 AND (i.description ILIKE $${values.length} OR i.product_code ILIKE $${values.length}))
      OR EXISTS (SELECT 1 FROM ${TB.qSuppliers} s WHERE s.quotation_id = qt.quotation_id
                 AND s.supplier_name ILIKE $${values.length}))`);
  }
  const st = String(status || '').trim().toUpperCase();
  if (st === 'OPEN') where.push(`qt.status IN ('DRAFT', 'QUOTING')`);
  else if (QUOTATION_STATUS.includes(st)) {
    values.push(st);
    where.push(`qt.status = $${values.length}`);
  }
  const f = dateOrNull(from);
  if (f) { values.push(f); where.push(`qt.quotation_date >= $${values.length}::date`); }
  const t = dateOrNull(to);
  if (t) { values.push(t); where.push(`qt.quotation_date <= $${values.length}::date`); }

  const { rows } = await pool.query(`
    SELECT qt.*,
           (SELECT COUNT(*)::int FROM ${TB.qItems} i WHERE i.quotation_id = qt.quotation_id) AS items_count,
           (SELECT COUNT(*)::int FROM ${TB.qSuppliers} s WHERE s.quotation_id = qt.quotation_id) AS suppliers_count,
           (SELECT COUNT(*)::int FROM ${TB.qPrices} p
             WHERE p.quotation_id = qt.quotation_id AND (p.unit_price > 0 OR p.unavailable)) AS prices_count,
           (SELECT COUNT(*)::int FROM ${TB.orders} o
             WHERE o.quotation_id = qt.quotation_id AND o.status <> 'CANCELLED') AS orders_count,
           (SELECT COALESCE(SUM(o.total), 0) FROM ${TB.orders} o
             WHERE o.quotation_id = qt.quotation_id AND o.status <> 'CANCELLED') AS orders_total,
           (SELECT COALESCE(SUM(i.quantity * p.unit_price), 0)
              FROM ${TB.qItems} i
              JOIN ${TB.qPrices} p ON p.item_id = i.item_id AND p.supplier_id = i.winner_supplier_id
             WHERE i.quotation_id = qt.quotation_id AND p.unit_price > 0 AND NOT p.unavailable) AS winners_total
      FROM ${TB.quotations} qt
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY qt.quotation_id DESC
     LIMIT 2000
  `, values);

  return rows.map((r) => ({
    ...mapQuotation(r),
    items_count: r.items_count,
    suppliers_count: r.suppliers_count,
    prices_count: r.prices_count,
    orders_count: r.orders_count,
    orders_total: Number(r.orders_total || 0),
    winners_total: round2(r.winners_total),
  }));
}

/* ──────────────────────────────────────────────────────────────
   Leitura completa
────────────────────────────────────────────────────────────── */
export async function getQuotation(id, client = pool) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  if (!qid) throw httpError(400, 'Cotação inválida.');

  const head = await client.query(`SELECT * FROM ${TB.quotations} WHERE quotation_id = $1`, [qid]);
  if (!head.rows[0]) throw httpError(404, 'Cotação não encontrada.');

  const [items, suppliers, prices, orders] = await Promise.all([
    client.query(`
      SELECT i.*, COALESCE(ps.stock_qty, 0) AS stock_qty, COALESCE(ps.stock_min, 0) AS stock_min,
             COALESCE(ps.stock_max, 0) AS stock_max, p.cost_price AS current_cost
        FROM ${TB.qItems} i
        LEFT JOIN ${TB.products} p ON p.product_id = i.product_id
        LEFT JOIN ${TB.stock} ps ON ps.product_stock_id = p.product_stock_id
       WHERE i.quotation_id = $1
       ORDER BY i.sort_order, i.item_id`, [qid]),
    client.query(`SELECT * FROM ${TB.qSuppliers} WHERE quotation_id = $1 ORDER BY sort_order, quotation_supplier_id`, [qid]),
    client.query(`SELECT * FROM ${TB.qPrices} WHERE quotation_id = $1`, [qid]),
    client.query(`
      SELECT purchase_order_id, order_number, supplier_id, supplier_name, total, status, issue_date, expected_date
        FROM ${TB.orders} WHERE quotation_id = $1 ORDER BY purchase_order_id`, [qid]),
  ]);

  const pricesByItem = new Map();
  prices.rows.forEach((p) => {
    const list = pricesByItem.get(Number(p.item_id)) || [];
    list.push({
      supplier_id: Number(p.supplier_id),
      unit_price: p.unit_price === null ? null : Number(p.unit_price),
      unavailable: !!p.unavailable,
    });
    pricesByItem.set(Number(p.item_id), list);
  });

  const quotation = mapQuotation(head.rows[0]);
  const itemRows = items.rows.map((r) => ({
    item_id: Number(r.item_id),
    sort_order: r.sort_order,
    product_id: r.product_id === null ? null : Number(r.product_id),
    product_code: r.product_code,
    description: r.description,
    unit: r.unit,
    quantity: Number(r.quantity),
    last_cost: r.last_cost === null ? null : Number(r.last_cost),
    current_cost: r.current_cost === null ? null : Number(r.current_cost),
    winner_supplier_id: r.winner_supplier_id === null ? null : Number(r.winner_supplier_id),
    notes: r.notes || '',
    stock_qty: Number(r.stock_qty || 0),
    stock_min: Number(r.stock_min || 0),
    stock_max: Number(r.stock_max || 0),
    prices: pricesByItem.get(Number(r.item_id)) || [],
  }));
  const supplierRows = suppliers.rows.map((s) => ({
    quotation_supplier_id: Number(s.quotation_supplier_id),
    supplier_id: Number(s.supplier_id),
    supplier_name: s.supplier_name,
    supplier_tax_id: s.supplier_tax_id,
    supplier_email: s.supplier_email,
    delivery_days: s.delivery_days,
    payment_terms: s.payment_terms || '',
    freight_type: s.freight_type || 'CIF',
    freight_value: Number(s.freight_value || 0),
    valid_until: isoDate(s.valid_until),
    notes: s.notes || '',
    request_sent_at: s.request_sent_at,
  }));

  return {
    quotation,
    items: itemRows,
    suppliers: supplierRows,
    orders: orders.rows.map((o) => ({
      ...o,
      purchase_order_id: Number(o.purchase_order_id),
      supplier_id: Number(o.supplier_id),
      total: Number(o.total || 0),
      issue_date: isoDate(o.issue_date),
      expected_date: isoDate(o.expected_date),
    })),
    comparison: computeComparison(itemRows, supplierRows),
  };
}

/* ──────────────────────────────────────────────────────────────
   Gravação (itens, fornecedores e preços de uma vez)
────────────────────────────────────────────────────────────── */
function normalizeItems(list) {
  return (Array.isArray(list) ? list : []).map((it, index) => {
    const quantity = toNumber(it.quantity);
    const description = clean(it.description, 300);
    if (!description) throw httpError(400, `Item ${index + 1}: informe a descrição do produto.`);
    if (!(quantity > 0)) throw httpError(400, `Item ${index + 1} (${description}): informe a quantidade.`);
    const lastCost = toNumber(it.last_cost);
    return {
      item_id: intOrNull(it.item_id),
      sort_order: index + 1,
      product_id: intOrNull(it.product_id),
      product_code: clean(it.product_code, 100),
      description,
      unit: clean(it.unit, 20) || 'UN',
      quantity,
      last_cost: lastCost !== null && lastCost >= 0 ? lastCost : null,
      winner_supplier_id: intOrNull(it.winner_supplier_id),
      notes: clean(it.notes, 1000),
      prices: (Array.isArray(it.prices) ? it.prices : []).map((p) => {
        const price = toNumber(p.unit_price);
        return {
          supplier_id: intOrNull(p.supplier_id),
          unit_price: price !== null && price > 0 ? price : null,
          unavailable: !!p.unavailable,
        };
      }).filter((p) => p.supplier_id),
    };
  });
}

function normalizeSuppliers(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((s, index) => {
    const supplierId = intOrNull(s.supplier_id);
    if (!supplierId || seen.has(supplierId)) return null;
    seen.add(supplierId);
    const freightType = String(s.freight_type || 'CIF').toUpperCase() === 'FOB' ? 'FOB' : 'CIF';
    const freight = toNumber(s.freight_value);
    const days = Math.trunc(toNumber(s.delivery_days));
    return {
      supplier_id: supplierId,
      sort_order: index + 1,
      supplier_email: clean(s.supplier_email, 200),
      delivery_days: Number.isFinite(days) && days >= 0 && days <= 999 ? days : null,
      payment_terms: clean(s.payment_terms, 120),
      freight_type: freightType,
      freight_value: freightType === 'FOB' && freight > 0 ? round2(freight) : 0,
      valid_until: dateOrNull(s.valid_until),
      notes: clean(s.notes, 1000),
    };
  }).filter(Boolean);
}

async function lockEditable(client, qid, { allowFinished = false } = {}) {
  const { rows } = await client.query(
    `SELECT status FROM ${TB.quotations} WHERE quotation_id = $1 FOR UPDATE`, [qid],
  );
  if (!rows[0]) throw httpError(404, 'Cotação não encontrada.');
  if (rows[0].status === 'CANCELLED') throw httpError(409, 'Cotação cancelada: reabra antes de alterar.');
  if (rows[0].status === 'FINISHED' && !allowFinished) throw httpError(409, 'Cotação finalizada: reabra antes de alterar.');
  return rows[0].status;
}

async function writeChildren(client, qid, payload, { partial = false } = {}) {
  // Fornecedores
  if (!partial || Array.isArray(payload.suppliers)) {
    const suppliers = normalizeSuppliers(payload.suppliers);
    const details = await getSuppliersByIds(suppliers.map((s) => s.supplier_id));
    const byId = new Map(details.map((d) => [d.supplier_id, d]));
    const missing = suppliers.filter((s) => !byId.has(s.supplier_id));
    if (missing.length) throw httpError(400, `Fornecedor não encontrado (id ${missing.map((m) => m.supplier_id).join(', ')}).`);

    await client.query(
      `DELETE FROM ${TB.qSuppliers} WHERE quotation_id = $1 AND NOT (supplier_id = ANY($2::int[]))`,
      [qid, suppliers.map((s) => s.supplier_id)],
    );
    await client.query(
      `DELETE FROM ${TB.qPrices} WHERE quotation_id = $1 AND NOT (supplier_id = ANY($2::int[]))`,
      [qid, suppliers.map((s) => s.supplier_id)],
    );
    for (const s of suppliers) {
      const d = byId.get(s.supplier_id);
      await client.query(`
        INSERT INTO ${TB.qSuppliers}
          (quotation_id, supplier_id, supplier_name, supplier_tax_id, supplier_email, sort_order,
           delivery_days, payment_terms, freight_type, freight_value, valid_until, notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (quotation_id, supplier_id) DO UPDATE SET
          supplier_name = EXCLUDED.supplier_name, supplier_tax_id = EXCLUDED.supplier_tax_id,
          supplier_email = EXCLUDED.supplier_email, sort_order = EXCLUDED.sort_order,
          delivery_days = EXCLUDED.delivery_days, payment_terms = EXCLUDED.payment_terms,
          freight_type = EXCLUDED.freight_type, freight_value = EXCLUDED.freight_value,
          valid_until = EXCLUDED.valid_until, notes = EXCLUDED.notes`,
      [qid, s.supplier_id, d.name, d.tax_id, s.supplier_email || d.email || null, s.sort_order,
        s.delivery_days, s.payment_terms, s.freight_type, s.freight_value, s.valid_until, s.notes]);
    }
  }

  // Itens + preços
  if (!partial || Array.isArray(payload.items)) {
    const items = normalizeItems(payload.items);
    const { rows: supRows } = await client.query(
      `SELECT supplier_id FROM ${TB.qSuppliers} WHERE quotation_id = $1`, [qid],
    );
    const validSup = new Set(supRows.map((r) => Number(r.supplier_id)));

    const keepIds = items.map((i) => i.item_id).filter(Boolean);
    await client.query(
      `DELETE FROM ${TB.qItems} WHERE quotation_id = $1 AND NOT (item_id = ANY($2::int[]))`,
      [qid, keepIds],
    );

    for (const it of items) {
      const winner = it.winner_supplier_id && validSup.has(it.winner_supplier_id) ? it.winner_supplier_id : null;
      let itemId = it.item_id;
      if (itemId) {
        const upd = await client.query(`
          UPDATE ${TB.qItems} SET sort_order = $3, product_id = $4, product_code = $5, description = $6,
                 unit = $7, quantity = $8, last_cost = $9, winner_supplier_id = $10, notes = $11
           WHERE item_id = $1 AND quotation_id = $2 RETURNING item_id`,
        [itemId, qid, it.sort_order, it.product_id, it.product_code, it.description, it.unit,
          it.quantity, it.last_cost, winner, it.notes]);
        if (!upd.rowCount) itemId = null;
      }
      if (!itemId) {
        const ins = await client.query(`
          INSERT INTO ${TB.qItems}
            (quotation_id, sort_order, product_id, product_code, description, unit, quantity, last_cost, winner_supplier_id, notes)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING item_id`,
        [qid, it.sort_order, it.product_id, it.product_code, it.description, it.unit,
          it.quantity, it.last_cost, winner, it.notes]);
        itemId = Number(ins.rows[0].item_id);
      }

      const prices = it.prices.filter((p) => validSup.has(p.supplier_id));
      await client.query(
        `DELETE FROM ${TB.qPrices} WHERE item_id = $1 AND NOT (supplier_id = ANY($2::int[]))`,
        [itemId, prices.filter((p) => p.unit_price !== null || p.unavailable).map((p) => p.supplier_id)],
      );
      for (const p of prices) {
        if (p.unit_price === null && !p.unavailable) continue;
        await client.query(`
          INSERT INTO ${TB.qPrices} (quotation_id, item_id, supplier_id, unit_price, unavailable, updated_at)
          VALUES ($1,$2,$3,$4,$5, now())
          ON CONFLICT (item_id, supplier_id) DO UPDATE SET
            unit_price = EXCLUDED.unit_price, unavailable = EXCLUDED.unavailable, updated_at = now()
          WHERE ${TB.qPrices}.unit_price IS DISTINCT FROM EXCLUDED.unit_price
             OR ${TB.qPrices}.unavailable IS DISTINCT FROM EXCLUDED.unavailable`,
        [qid, itemId, p.supplier_id, p.unavailable ? null : p.unit_price, p.unavailable]);
      }
    }
  }
}

function headerFrom(payload) {
  return {
    title: clean(payload.title, 200) || '',
    quotation_date: dateOrNull(payload.quotation_date),
    response_due: dateOrNull(payload.response_due),
    notes: clean(payload.notes, 4000),
  };
}

export async function createQuotation(payload = {}, user = null) {
  await ensurePurchasingSchema();
  const client = await pool.connect();
  let id;
  try {
    await client.query('BEGIN');
    const number = await nextNumber(client, TB.quotations, 'quotation_number', LOCK_QUOTATION_NUMBER);
    const h = headerFrom(payload);
    const ins = await client.query(`
      INSERT INTO ${TB.quotations} (quotation_number, title, quotation_date, response_due, notes, status, created_by, created_by_name)
      VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, 'DRAFT', $6, $7)
      RETURNING quotation_id`,
    [number, h.title, h.quotation_date, h.response_due, h.notes, userId(user), userName(user)]);
    id = Number(ins.rows[0].quotation_id);
    await writeChildren(client, id, payload, { partial: true });
    await refreshStatus(client, id);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getQuotation(id);
}

/** DRAFT vira QUOTING quando há preço lançado ou pedido de cotação enviado. */
async function refreshStatus(client, qid) {
  await client.query(`
    UPDATE ${TB.quotations} qt SET status = 'QUOTING', updated_at = now()
     WHERE qt.quotation_id = $1 AND qt.status = 'DRAFT'
       AND (EXISTS (SELECT 1 FROM ${TB.qPrices} p WHERE p.quotation_id = qt.quotation_id)
         OR EXISTS (SELECT 1 FROM ${TB.qSuppliers} s WHERE s.quotation_id = qt.quotation_id AND s.request_sent_at IS NOT NULL))`,
  [qid]);
}

export async function saveQuotation(id, payload = {}) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  if (!qid) throw httpError(400, 'Cotação inválida.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockEditable(client, qid);
    const h = headerFrom(payload);
    await client.query(`
      UPDATE ${TB.quotations}
         SET title = $2, quotation_date = COALESCE($3::date, quotation_date), response_due = $4,
             notes = $5, updated_at = now()
       WHERE quotation_id = $1`,
    [qid, h.title, h.quotation_date, h.response_due, h.notes]);
    await writeChildren(client, qid, payload, { partial: true });
    await refreshStatus(client, qid);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getQuotation(qid);
}

export async function setQuotationStatus(id, status) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  const st = String(status || '').toUpperCase();
  if (!qid) throw httpError(400, 'Cotação inválida.');
  if (!['CANCELLED', 'REOPEN', 'FINISHED'].includes(st)) throw httpError(400, 'Status inválido.');
  if (st === 'REOPEN') {
    await pool.query(`
      UPDATE ${TB.quotations} SET status = 'DRAFT', finished_at = NULL, updated_at = now()
       WHERE quotation_id = $1`, [qid]);
    const client = await pool.connect();
    try { await refreshStatus(client, qid); } finally { client.release(); }
  } else {
    await pool.query(`
      UPDATE ${TB.quotations} SET status = $2::varchar, finished_at = CASE WHEN $2::varchar = 'FINISHED' THEN now() ELSE finished_at END,
             updated_at = now()
       WHERE quotation_id = $1`, [qid, st]);
  }
  return getQuotation(qid);
}

export async function deleteQuotation(id) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  if (!qid) throw httpError(400, 'Cotação inválida.');
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM ${TB.orders} WHERE quotation_id = $1 AND status <> 'CANCELLED'`, [qid],
  );
  if (rows[0].n > 0) throw httpError(409, 'Esta cotação já gerou ordens de compra. Cancele-a em vez de excluir.');
  const del = await pool.query(`DELETE FROM ${TB.quotations} WHERE quotation_id = $1`, [qid]);
  if (!del.rowCount) throw httpError(404, 'Cotação não encontrada.');
  return { deleted: qid };
}

/** Copia a cotação (itens e fornecedores, sem preços) para cotar de novo. */
export async function duplicateQuotation(id, user = null) {
  const data = await getQuotation(id);
  return createQuotation({
    title: data.quotation.title ? `${data.quotation.title} (cópia)` : '',
    notes: data.quotation.notes,
    suppliers: data.suppliers,
    items: data.items.map((i) => ({ ...i, item_id: null, winner_supplier_id: null, prices: [] })),
  }, user);
}

export async function markRequestSent(id, supplierId) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  const sid = intOrNull(supplierId);
  if (!qid || !sid) return;
  const client = await pool.connect();
  try {
    await client.query(
      `UPDATE ${TB.qSuppliers} SET request_sent_at = now() WHERE quotation_id = $1 AND supplier_id = $2`, [qid, sid],
    );
    await refreshStatus(client, qid);
  } finally {
    client.release();
  }
}

/* ──────────────────────────────────────────────────────────────
   Gerar ordens de compra
   body: { orders: [{ supplier_id, expected_date, payment_terms, notes }],
           update_product_suppliers: true, finish: true }
────────────────────────────────────────────────────────────── */
async function linkWinnerToProducts(client, items, supplierId) {
  const cols = await getOptionalColumns();
  if (!cols.psTable) return 0;
  const codes = items.filter((i) => i.product_code).map((i) => String(i.product_code));
  if (!codes.length) return 0;
  // Só inclui o vínculo; quem mantém a tabela é a aba Fornecedores do produto.
  // Vínculo já existente (inclusive desativado na aba) fica como está.
  const res = await client.query(`
    INSERT INTO ${TB.productsSuppliers} (product_id, supplier_id, is_primary${cols.psSource ? ', source' : ''})
    SELECT DISTINCT p.product_code::text, $2::int, false${cols.psSource ? `, 'COMPRA'` : ''}
      FROM ${TB.products} p
     WHERE p.product_code::text = ANY($1::text[])
       AND NOT EXISTS (
             SELECT 1 FROM ${TB.productsSuppliers} x
              WHERE x.supplier_id = $2 AND x.product_id IN (p.product_code::text, p.product_id::text))
    ON CONFLICT DO NOTHING`, [codes, supplierId]);
  return res.rowCount;
}

export async function generateOrders(id, body = {}, user = null) {
  await ensurePurchasingSchema();
  const qid = intOrNull(id);
  if (!qid) throw httpError(400, 'Cotação inválida.');

  const client = await pool.connect();
  const created = [];
  const skipped = [];
  let linked = 0;
  try {
    await client.query('BEGIN');
    await lockEditable(client, qid, { allowFinished: true });

    const data = await getQuotation(qid, client);
    const { comparison } = data;
    const bySupplier = new Map();
    data.items.forEach((item, index) => {
      const row = comparison.rows[index];
      if (!row.winner_supplier_id) return;
      const list = bySupplier.get(row.winner_supplier_id) || [];
      list.push({ item, price: row.winner_price });
      bySupplier.set(row.winner_supplier_id, list);
    });
    if (!bySupplier.size) throw httpError(400, 'Nenhum item tem vencedor com preço. Escolha os vencedores no comparativo.');

    const requested = Array.isArray(body.orders) && body.orders.length
      ? body.orders.map((o) => ({ ...o, supplier_id: intOrNull(o.supplier_id) })).filter((o) => o.supplier_id)
      : [...bySupplier.keys()].map((supplierId) => ({ supplier_id: supplierId }));

    const existing = await client.query(
      `SELECT supplier_id, order_number FROM ${TB.orders} WHERE quotation_id = $1 AND status <> 'CANCELLED'`, [qid],
    );
    const already = new Map(existing.rows.map((r) => [Number(r.supplier_id), r.order_number]));

    for (const req of requested) {
      const lines = bySupplier.get(req.supplier_id);
      const sup = data.suppliers.find((s) => s.supplier_id === req.supplier_id);
      if (!lines || !sup) { skipped.push({ supplier_id: req.supplier_id, reason: 'Sem itens vencidos.' }); continue; }
      if (already.has(req.supplier_id)) {
        skipped.push({ supplier_id: req.supplier_id, supplier_name: sup.supplier_name, reason: `Já tem a ordem ${already.get(req.supplier_id)}.` });
        continue;
      }
      const expected = dateOrNull(req.expected_date)
        || (sup.delivery_days !== null && sup.delivery_days !== undefined
          ? isoDate(new Date(Date.now() + sup.delivery_days * 86400000)) : null);
      const order = await createOrderTx(client, {
        quotation_id: qid,
        supplier_id: req.supplier_id,
        supplier_email: sup.supplier_email,
        expected_date: expected,
        payment_terms: clean(req.payment_terms, 120) || sup.payment_terms || null,
        freight_type: sup.freight_type,
        freight_value: sup.freight_value,
        notes: clean(req.notes, 4000) || clean(sup.notes, 4000),
        items: lines.map(({ item, price }) => ({
          quotation_item_id: item.item_id,
          product_id: item.product_id,
          product_code: item.product_code,
          description: item.description,
          unit: item.unit,
          quantity: item.quantity,
          unit_price: price,
        })),
      }, user);
      created.push(order);
      if (body.update_product_suppliers !== false) {
        linked += await linkWinnerToProducts(client, lines.map((l) => l.item), req.supplier_id);
      }
    }

    if (!created.length) {
      throw httpError(409, skipped.map((s) => `${s.supplier_name || `Fornecedor ${s.supplier_id}`}: ${s.reason}`).join(' ') || 'Nenhuma ordem gerada.');
    }

    if (body.finish !== false) {
      await client.query(
        `UPDATE ${TB.quotations} SET status = 'FINISHED', finished_at = now(), updated_at = now() WHERE quotation_id = $1`,
        [qid],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return { orders: created, skipped, product_links_added: linked, quotation: (await getQuotation(qid)) };
}

export default {
  listQuotations, getQuotation, createQuotation, saveQuotation, setQuotationStatus,
  deleteQuotation, duplicateQuotation, markRequestSent, generateOrders,
};
