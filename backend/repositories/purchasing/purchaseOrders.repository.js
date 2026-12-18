// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseOrders.repository.js — Ordens de compra                      ║
// ║ - criadas pela cotação (1 por fornecedor vencedor) ou à mão          ║
// ║ - status: OPEN (aberta) → SENT (enviada) → PARTIAL / RECEIVED        ║
// ║   (pela Nota de Entrada) | CANCELLED                                 ║
// ║ - baixa: ao lançar a Nota de Entrada do fornecedor (CNPJ do          ║
// ║   emitente = suppliers.tax_id) as quantidades recebidas abatem as    ║
// ║   OCs abertas dele que têm o produto, da mais antiga para a mais     ║
// ║   nova. Também dá para vincular/desvincular uma nota à mão.          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB, ORDER_STATUS, ensurePurchasingSchema, nextNumber } from './purchasingSchema.repository.js';
import { getSuppliersByIds } from './purchasingLookup.repository.js';
import { toNumber, round2 } from '../../public/purchaseQuotations/js/purchaseQuotations.calc.js';

const LOCK_ORDER_NUMBER = 2026121803;
const OPEN_STATUSES = ['OPEN', 'SENT', 'PARTIAL'];

function httpError(status, message) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

const clean = (v, max = 300) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const intOrNull = (v) => {
  const n = Math.trunc(Number(v));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const dateOrNull = (v) => {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null;
};
function isoDate(v) {
  if (!v) return null;
  if (v instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return String(v).slice(0, 10);
}
const userId = (user) => intOrNull(user?.user_id ?? user?.id);
const userName = (user) => clean(user?.name ?? user?.username ?? user?.nome, 150);
const digits = (v) => String(v ?? '').replace(/\D/g, '');

function mapOrder(r) {
  return {
    purchase_order_id: Number(r.purchase_order_id),
    order_number: r.order_number,
    quotation_id: r.quotation_id === null ? null : Number(r.quotation_id),
    quotation_number: r.quotation_number || null,
    supplier_id: Number(r.supplier_id),
    supplier_name: r.supplier_name,
    supplier_tax_id: r.supplier_tax_id,
    supplier_email: r.supplier_email,
    issue_date: isoDate(r.issue_date),
    expected_date: isoDate(r.expected_date),
    payment_terms: r.payment_terms || '',
    freight_type: r.freight_type || 'CIF',
    freight_value: Number(r.freight_value || 0),
    items_total: Number(r.items_total || 0),
    total: Number(r.total || 0),
    status: r.status,
    notes: r.notes || '',
    sent_at: r.sent_at,
    received_at: r.received_at,
    cancelled_at: r.cancelled_at,
    created_by_name: r.created_by_name,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

/* ──────────────────────────────────────────────────────────────
   Criação (dentro de uma transação já aberta)
────────────────────────────────────────────────────────────── */
function normalizeOrderItems(list) {
  const items = (Array.isArray(list) ? list : []).map((it, index) => {
    const quantity = toNumber(it.quantity);
    const price = toNumber(it.unit_price);
    const description = clean(it.description, 300);
    if (!description) throw httpError(400, `Item ${index + 1}: informe a descrição.`);
    if (!(quantity > 0)) throw httpError(400, `Item ${index + 1} (${description}): informe a quantidade.`);
    if (price === null || price < 0) throw httpError(400, `Item ${index + 1} (${description}): informe o preço.`);
    return {
      purchase_order_item_id: intOrNull(it.purchase_order_item_id),
      quotation_item_id: intOrNull(it.quotation_item_id),
      sort_order: index + 1,
      product_id: intOrNull(it.product_id),
      product_code: clean(it.product_code, 100),
      description,
      unit: clean(it.unit, 20) || 'UN',
      quantity,
      unit_price: price,
      total: round2(quantity * price),
    };
  });
  if (!items.length) throw httpError(400, 'A ordem de compra precisa de pelo menos um item.');
  return items;
}

async function updateTotals(client, poId) {
  await client.query(`
    UPDATE ${TB.orders} o SET
      items_total = x.items_total,
      total = x.items_total + CASE WHEN o.freight_type = 'FOB' THEN o.freight_value ELSE 0 END,
      updated_at = now()
      FROM (SELECT COALESCE(SUM(total), 0) AS items_total FROM ${TB.oItems} WHERE purchase_order_id = $1) x
     WHERE o.purchase_order_id = $1`, [poId]);
}

export async function createOrderTx(client, payload = {}, user = null) {
  await ensurePurchasingSchema();
  const supplierId = intOrNull(payload.supplier_id);
  if (!supplierId) throw httpError(400, 'Escolha o fornecedor.');
  const [sup] = await getSuppliersByIds([supplierId]);
  if (!sup) throw httpError(400, 'Fornecedor não encontrado.');
  const items = normalizeOrderItems(payload.items);
  const freightType = String(payload.freight_type || 'CIF').toUpperCase() === 'FOB' ? 'FOB' : 'CIF';
  const freight = freightType === 'FOB' ? Math.max(round2(toNumber(payload.freight_value) || 0), 0) : 0;

  const number = await nextNumber(client, TB.orders, 'order_number', LOCK_ORDER_NUMBER);
  const ins = await client.query(`
    INSERT INTO ${TB.orders}
      (order_number, quotation_id, supplier_id, supplier_name, supplier_tax_id, supplier_email,
       issue_date, expected_date, payment_terms, freight_type, freight_value, notes, status,
       created_by, created_by_name)
    VALUES ($1,$2,$3,$4,$5,$6, COALESCE($7::date, CURRENT_DATE), $8, $9, $10, $11, $12, 'OPEN', $13, $14)
    RETURNING purchase_order_id`,
  [number, intOrNull(payload.quotation_id), supplierId, sup.name, sup.tax_id,
    clean(payload.supplier_email, 200) || sup.email || null,
    dateOrNull(payload.issue_date), dateOrNull(payload.expected_date), clean(payload.payment_terms, 120),
    freightType, freight, clean(payload.notes, 4000), userId(user), userName(user)]);
  const poId = Number(ins.rows[0].purchase_order_id);

  for (const it of items) {
    await client.query(`
      INSERT INTO ${TB.oItems}
        (purchase_order_id, quotation_item_id, sort_order, product_id, product_code, description, unit, quantity, unit_price, total)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [poId, it.quotation_item_id, it.sort_order, it.product_id, it.product_code, it.description,
      it.unit, it.quantity, it.unit_price, it.total]);
  }
  await updateTotals(client, poId);
  const { rows } = await client.query(`SELECT * FROM ${TB.orders} WHERE purchase_order_id = $1`, [poId]);
  return mapOrder(rows[0]);
}

export async function createOrder(payload = {}, user = null) {
  await ensurePurchasingSchema();
  const client = await pool.connect();
  let order;
  try {
    await client.query('BEGIN');
    order = await createOrderTx(client, { ...payload, quotation_id: null }, user);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getOrder(order.purchase_order_id);
}

/* ──────────────────────────────────────────────────────────────
   Lista / leitura
────────────────────────────────────────────────────────────── */
export async function listOrders({ q = '', status = '', from = null, to = null, supplier_id = null } = {}) {
  await ensurePurchasingSchema();
  const where = [];
  const values = [];
  const term = String(q || '').trim();
  if (term) {
    values.push(`%${term}%`);
    const p = `$${values.length}`;
    const d = digits(term);
    let taxCond = '';
    if (d.length >= 3) {
      values.push(`%${d}%`);
      taxCond = ` OR regexp_replace(COALESCE(o.supplier_tax_id, ''), '\\D', '', 'g') LIKE $${values.length}`;
    }
    where.push(`(o.order_number ILIKE ${p} OR o.supplier_name ILIKE ${p} OR qt.quotation_number ILIKE ${p}${taxCond}
      OR EXISTS (SELECT 1 FROM ${TB.oItems} i WHERE i.purchase_order_id = o.purchase_order_id
                 AND (i.description ILIKE ${p} OR i.product_code ILIKE ${p})))`);
  }
  const st = String(status || '').trim().toUpperCase();
  if (st === 'ACTIVE') where.push(`o.status IN ('OPEN', 'SENT', 'PARTIAL')`);
  else if (ORDER_STATUS.includes(st)) { values.push(st); where.push(`o.status = $${values.length}`); }
  const f = dateOrNull(from);
  if (f) { values.push(f); where.push(`o.issue_date >= $${values.length}::date`); }
  const t = dateOrNull(to);
  if (t) { values.push(t); where.push(`o.issue_date <= $${values.length}::date`); }
  const sid = intOrNull(supplier_id);
  if (sid) { values.push(sid); where.push(`o.supplier_id = $${values.length}`); }

  const { rows } = await pool.query(`
    SELECT o.*, qt.quotation_number,
           (SELECT COUNT(*)::int FROM ${TB.oItems} i WHERE i.purchase_order_id = o.purchase_order_id) AS items_count,
           (SELECT COALESCE(SUM(i.quantity), 0) FROM ${TB.oItems} i WHERE i.purchase_order_id = o.purchase_order_id) AS qty_total,
           (SELECT COALESCE(SUM(LEAST(i.received_qty, i.quantity)), 0) FROM ${TB.oItems} i WHERE i.purchase_order_id = o.purchase_order_id) AS qty_received
      FROM ${TB.orders} o
      LEFT JOIN ${TB.quotations} qt ON qt.quotation_id = o.quotation_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY o.purchase_order_id DESC
     LIMIT 2000
  `, values);
  return rows.map((r) => ({
    ...mapOrder(r),
    items_count: r.items_count,
    received_pct: Number(r.qty_total) > 0 ? Math.round((Number(r.qty_received) / Number(r.qty_total)) * 100) : 0,
  }));
}

export async function getOrder(id, client = pool) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  if (!poId) throw httpError(400, 'Ordem de compra inválida.');
  const head = await client.query(`
    SELECT o.*, qt.quotation_number
      FROM ${TB.orders} o
      LEFT JOIN ${TB.quotations} qt ON qt.quotation_id = o.quotation_id
     WHERE o.purchase_order_id = $1`, [poId]);
  if (!head.rows[0]) throw httpError(404, 'Ordem de compra não encontrada.');
  const [items, receipts] = await Promise.all([
    client.query(`SELECT * FROM ${TB.oItems} WHERE purchase_order_id = $1 ORDER BY sort_order, purchase_order_item_id`, [poId]),
    client.query(`
      SELECT r.inbound_id, MAX(r.invoice_number) AS invoice_number, MIN(r.created_at) AS created_at,
             MAX(r.source) AS source, SUM(r.quantity) AS quantity, COUNT(*)::int AS lines
        FROM ${TB.receipts} r
       WHERE r.purchase_order_id = $1
       GROUP BY r.inbound_id
       ORDER BY MIN(r.created_at)`, [poId]),
  ]);
  return {
    ...mapOrder(head.rows[0]),
    items: items.rows.map((i) => ({
      purchase_order_item_id: Number(i.purchase_order_item_id),
      quotation_item_id: i.quotation_item_id === null ? null : Number(i.quotation_item_id),
      product_id: i.product_id === null ? null : Number(i.product_id),
      product_code: i.product_code,
      description: i.description,
      unit: i.unit,
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
      total: Number(i.total),
      received_qty: Number(i.received_qty),
    })),
    receipts: receipts.rows.map((r) => ({
      inbound_id: Number(r.inbound_id),
      invoice_number: r.invoice_number,
      created_at: r.created_at,
      source: r.source,
      quantity: Number(r.quantity),
      lines: r.lines,
    })),
  };
}

/* ──────────────────────────────────────────────────────────────
   Edição / status
────────────────────────────────────────────────────────────── */
export async function updateOrder(id, payload = {}) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  if (!poId) throw httpError(400, 'Ordem de compra inválida.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT * FROM ${TB.orders} WHERE purchase_order_id = $1 FOR UPDATE`, [poId]);
    const order = cur.rows[0];
    if (!order) throw httpError(404, 'Ordem de compra não encontrada.');
    if (['RECEIVED', 'CANCELLED'].includes(order.status)) {
      throw httpError(409, 'Ordem recebida ou cancelada não pode ser alterada.');
    }
    const freightType = String(payload.freight_type || order.freight_type || 'CIF').toUpperCase() === 'FOB' ? 'FOB' : 'CIF';
    const freight = freightType === 'FOB' ? Math.max(round2(toNumber(payload.freight_value) || 0), 0) : 0;
    await client.query(`
      UPDATE ${TB.orders}
         SET expected_date = $2, payment_terms = $3, freight_type = $4, freight_value = $5, notes = $6,
             supplier_email = COALESCE($7, supplier_email), issue_date = COALESCE($8::date, issue_date), updated_at = now()
       WHERE purchase_order_id = $1`,
    [poId, dateOrNull(payload.expected_date), clean(payload.payment_terms, 120), freightType, freight,
      clean(payload.notes, 4000), clean(payload.supplier_email, 200), dateOrNull(payload.issue_date)]);

    if (Array.isArray(payload.items)) {
      const items = normalizeOrderItems(payload.items);
      const { rows: existing } = await client.query(
        `SELECT purchase_order_item_id, received_qty FROM ${TB.oItems} WHERE purchase_order_id = $1`, [poId],
      );
      const keep = new Set(items.map((i) => i.purchase_order_item_id).filter(Boolean));
      const blocked = existing.filter((e) => !keep.has(Number(e.purchase_order_item_id)) && Number(e.received_qty) > 0);
      if (blocked.length) throw httpError(409, 'Não dá para remover um item que já teve recebimento.');
      await client.query(
        `DELETE FROM ${TB.oItems} WHERE purchase_order_id = $1 AND NOT (purchase_order_item_id = ANY($2::int[]))`,
        [poId, [...keep]],
      );
      for (const it of items) {
        let done = false;
        if (it.purchase_order_item_id) {
          const upd = await client.query(`
            UPDATE ${TB.oItems} SET sort_order = $3, product_id = $4, product_code = $5, description = $6, unit = $7,
                   quantity = $8, unit_price = $9, total = $10
             WHERE purchase_order_item_id = $1 AND purchase_order_id = $2`,
          [it.purchase_order_item_id, poId, it.sort_order, it.product_id, it.product_code, it.description,
            it.unit, it.quantity, it.unit_price, it.total]);
          done = upd.rowCount > 0;
        }
        if (!done) {
          await client.query(`
            INSERT INTO ${TB.oItems}
              (purchase_order_id, sort_order, product_id, product_code, description, unit, quantity, unit_price, total)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [poId, it.sort_order, it.product_id, it.product_code, it.description, it.unit, it.quantity, it.unit_price, it.total]);
        }
      }
    }
    await updateTotals(client, poId);
    await refreshOrderStatus(client, poId);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getOrder(poId);
}

/** status: SENT | OPEN | CANCELLED | RECEIVED (fechar manualmente) */
export async function setOrderStatus(id, status) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  const st = String(status || '').toUpperCase();
  if (!poId) throw httpError(400, 'Ordem de compra inválida.');
  if (!['SENT', 'OPEN', 'CANCELLED', 'RECEIVED', 'REOPEN'].includes(st)) throw httpError(400, 'Status inválido.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT status, sent_at FROM ${TB.orders} WHERE purchase_order_id = $1 FOR UPDATE`, [poId]);
    if (!cur.rows[0]) throw httpError(404, 'Ordem de compra não encontrada.');
    const was = cur.rows[0].status;
    if (st === 'CANCELLED') {
      await client.query(`UPDATE ${TB.orders} SET status = 'CANCELLED', cancelled_at = now(), updated_at = now() WHERE purchase_order_id = $1`, [poId]);
    } else if (st === 'RECEIVED') {
      if (was === 'CANCELLED') throw httpError(409, 'Ordem cancelada.');
      await client.query(`UPDATE ${TB.orders} SET status = 'RECEIVED', received_at = now(), updated_at = now() WHERE purchase_order_id = $1`, [poId]);
    } else if (st === 'SENT') {
      if (!['OPEN', 'SENT'].includes(was)) throw httpError(409, 'Só ordens abertas podem ser marcadas como enviadas.');
      await client.query(`UPDATE ${TB.orders} SET status = 'SENT', sent_at = COALESCE(sent_at, now()), updated_at = now() WHERE purchase_order_id = $1`, [poId]);
    } else {
      // OPEN / REOPEN: volta ao status pelo recebimento
      await client.query(`
        UPDATE ${TB.orders} SET status = CASE WHEN sent_at IS NOT NULL THEN 'SENT' ELSE 'OPEN' END,
               cancelled_at = NULL, received_at = NULL, updated_at = now()
         WHERE purchase_order_id = $1`, [poId]);
      await refreshOrderStatus(client, poId);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getOrder(poId);
}

export async function deleteOrder(id) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  if (!poId) throw httpError(400, 'Ordem de compra inválida.');
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM ${TB.receipts} WHERE purchase_order_id = $1`, [poId]);
  if (rows[0].n > 0) throw httpError(409, 'Esta ordem já tem recebimento por Nota de Entrada. Cancele em vez de excluir.');
  const del = await pool.query(`DELETE FROM ${TB.orders} WHERE purchase_order_id = $1 RETURNING quotation_id`, [poId]);
  if (!del.rowCount) throw httpError(404, 'Ordem de compra não encontrada.');
  return { deleted: poId };
}

/* ──────────────────────────────────────────────────────────────
   Recebimento pelas Notas de Entrada
────────────────────────────────────────────────────────────── */

/** Recalcula received_qty dos itens e o status (só OCs não canceladas). */
export async function refreshOrderStatus(client, poId) {
  await client.query(`
    UPDATE ${TB.oItems} i SET received_qty = COALESCE(
      (SELECT SUM(r.quantity) FROM ${TB.receipts} r WHERE r.purchase_order_item_id = i.purchase_order_item_id), 0)
     WHERE i.purchase_order_id = $1`, [poId]);
  await client.query(`
    UPDATE ${TB.orders} o SET
      status = CASE
        WHEN x.qty_total > 0 AND x.qty_received >= x.qty_total - 0.0001 THEN 'RECEIVED'
        WHEN x.qty_received > 0 THEN 'PARTIAL'
        WHEN o.status IN ('PARTIAL', 'RECEIVED') THEN CASE WHEN o.sent_at IS NOT NULL THEN 'SENT' ELSE 'OPEN' END
        ELSE o.status END,
      received_at = CASE
        WHEN x.qty_total > 0 AND x.qty_received >= x.qty_total - 0.0001 THEN COALESCE(o.received_at, now())
        ELSE NULL END,
      updated_at = now()
      FROM (SELECT COALESCE(SUM(quantity), 0) AS qty_total,
                   COALESCE(SUM(LEAST(received_qty, quantity)), 0) AS qty_received
              FROM ${TB.oItems} WHERE purchase_order_id = $1) x
     WHERE o.purchase_order_id = $1 AND o.status <> 'CANCELLED'`, [poId]);
}

let unitsFactorCol;
async function unitFactor(client, unit) {
  if (unitsFactorCol === undefined) {
    const r = await client.query(`
      SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'units'`);
    const set = new Set(r.rows.map((x) => String(x.column_name).toLowerCase()));
    unitsFactorCol = ['factor', 'multiplier', 'multiplicador', 'conversion_factor', 'fator', 'fator_conversao',
      'qtde_base', 'qtd_base', 'quantidade_base'].find((c) => set.has(c)) || null;
  }
  const u = String(unit || '').trim().toUpperCase();
  if (!u || !unitsFactorCol) return 1;
  const r = await client.query(`SELECT ${unitsFactorCol} AS f FROM public."units" WHERE UPPER(unit) = $1 LIMIT 1`, [u]);
  const f = Number(r.rows?.[0]?.f ?? 1);
  return Number.isFinite(f) && f > 0 ? f : 1;
}

/** Itens da nota com produto e quantidade na unidade do produto. */
async function inboundLines(client, inboundId) {
  const inv = await client.query(`
    SELECT inbound_id, issuer, invoice_number, status FROM public."inboundInvoices" WHERE inbound_id = $1`, [inboundId]);
  if (!inv.rows[0]) return null;
  const { rows } = await client.query(`
    SELECT i.inbound_item_id, i.quantity, i.unit, p.product_id, p.product_code
      FROM public."inboundInvoiceItems" i
      LEFT JOIN ${TB.products} p
        ON (i.product_id IS NOT NULL AND p.product_id::text = i.product_id::text)
        OR (i.product_id IS NULL AND i.product_code IS NOT NULL AND p.product_code = i.product_code)
     WHERE i.inbound_id = $1
     ORDER BY i.inbound_item_id`, [inboundId]);
  const lines = [];
  for (const r of rows) {
    if (!r.product_id) continue;
    const qty = Number(r.quantity || 0);
    if (!(qty > 0)) continue;
    lines.push({
      inbound_item_id: Number(r.inbound_item_id),
      product_id: Number(r.product_id),
      product_code: r.product_code,
      qty_base: qty * await unitFactor(client, r.unit),
    });
  }
  return { invoice: inv.rows[0], lines };
}

async function supplierIdsByTaxId(client, taxId) {
  const d = digits(taxId);
  if (!d) return [];
  const { rows } = await client.query(
    `SELECT supplier_id FROM ${TB.suppliers} WHERE regexp_replace(COALESCE(tax_id, ''), '\\D', '', 'g') = $1`, [d],
  );
  return rows.map((r) => Number(r.supplier_id));
}

/**
 * Abate os itens da nota nas OCs. onlyOrderId: vínculo manual a uma OC.
 * Idempotente: linhas já baixadas (mesmo item da nota) não contam de novo.
 */
async function allocateInbound(client, inboundId, { onlyOrderId = null, source = 'AUTO', user = null } = {}) {
  await ensurePurchasingSchema();
  const data = await inboundLines(client, inboundId);
  if (!data || !data.lines.length) return { orders: [], lines: 0 };

  let orderFilter = '';
  const values = [];
  if (onlyOrderId) {
    values.push(onlyOrderId);
    orderFilter = `o.purchase_order_id = $${values.length}`;
  } else {
    const supIds = await supplierIdsByTaxId(client, data.invoice.issuer);
    if (!supIds.length) return { orders: [], lines: 0 };
    values.push(supIds);
    orderFilter = `o.supplier_id = ANY($${values.length}::int[]) AND o.status IN ('OPEN', 'SENT', 'PARTIAL')`;
  }
  values.push(data.lines.map((l) => l.product_id));
  const { rows: openItems } = await client.query(`
    SELECT i.purchase_order_item_id, i.purchase_order_id, i.product_id, i.quantity,
           COALESCE((SELECT SUM(r.quantity) FROM ${TB.receipts} r WHERE r.purchase_order_item_id = i.purchase_order_item_id), 0) AS received
      FROM ${TB.oItems} i
      JOIN ${TB.orders} o ON o.purchase_order_id = i.purchase_order_id
     WHERE ${orderFilter} AND i.product_id = ANY($${values.length}::int[])
     ORDER BY o.issue_date, o.purchase_order_id, i.sort_order
     FOR UPDATE OF i`, values);
  if (!openItems.length) return { orders: [], lines: 0 };

  const { rows: done } = await client.query(
    `SELECT DISTINCT inbound_item_id FROM ${TB.receipts} WHERE inbound_id = $1 ${onlyOrderId ? 'AND purchase_order_id = $2' : ''}`,
    onlyOrderId ? [inboundId, onlyOrderId] : [inboundId],
  );
  const doneLines = new Set(done.map((r) => Number(r.inbound_item_id)));

  const touched = new Set();
  let count = 0;
  for (const line of data.lines) {
    if (doneLines.has(line.inbound_item_id)) continue;
    let remaining = line.qty_base;
    const candidates = openItems.filter((i) => Number(i.product_id) === line.product_id);
    for (let k = 0; k < candidates.length && remaining > 1e-9; k += 1) {
      const it = candidates[k];
      const open = Number(it.quantity) - Number(it.received);
      const isLast = k === candidates.length - 1;
      // a última OC recebe o excedente (entrega a mais fica registrada)
      const take = isLast ? remaining : Math.min(remaining, Math.max(open, 0));
      if (take <= 1e-9) continue;
      await client.query(`
        INSERT INTO ${TB.receipts}
          (purchase_order_id, purchase_order_item_id, inbound_id, inbound_item_id, invoice_number, quantity, source, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [it.purchase_order_id, it.purchase_order_item_id, inboundId, line.inbound_item_id,
        data.invoice.invoice_number, take, source, userId(user)]);
      it.received = Number(it.received) + take;
      remaining -= take;
      touched.add(Number(it.purchase_order_id));
      count += 1;
    }
  }
  for (const poId of touched) await refreshOrderStatus(client, poId);
  return { orders: [...touched], lines: count };
}

/** Chamado ao lançar (postar) a Nota de Entrada, na mesma transação. */
export async function applyInboundInvoiceToPurchaseOrders(client, inboundId) {
  return allocateInbound(client, Number(inboundId), { source: 'AUTO' });
}

/** Chamado ao excluir a Nota de Entrada, na mesma transação. */
export async function removeInboundReceipts(client, inboundId) {
  const reg = await client.query(`SELECT to_regclass('public."purchaseOrderReceipts"') IS NOT NULL AS ok`);
  if (!reg.rows[0]?.ok) return { orders: [] };
  const { rows } = await client.query(
    `DELETE FROM ${TB.receipts} WHERE inbound_id = $1 RETURNING purchase_order_id`, [Number(inboundId)],
  );
  const ids = [...new Set(rows.map((r) => Number(r.purchase_order_id)))];
  for (const poId of ids) await refreshOrderStatus(client, poId);
  return { orders: ids };
}

/** Notas de Entrada lançadas do fornecedor da OC (para vincular à mão). */
export async function inboundCandidates(id) {
  await ensurePurchasingSchema();
  const order = await getOrder(id);
  const d = digits(order.supplier_tax_id);
  if (!d) return [];
  const { rows } = await pool.query(`
    SELECT ii.inbound_id, ii.invoice_number, ii.series, ii.issue_date, ii.total_amount, ii.status,
           EXISTS (SELECT 1 FROM ${TB.receipts} r WHERE r.inbound_id = ii.inbound_id AND r.purchase_order_id = $2) AS linked
      FROM public."inboundInvoices" ii
     WHERE regexp_replace(COALESCE(ii.issuer, ''), '\\D', '', 'g') = $1
     ORDER BY ii.issue_date DESC NULLS LAST, ii.inbound_id DESC
     LIMIT 50`, [d, order.purchase_order_id]);
  return rows.map((r) => ({
    inbound_id: Number(r.inbound_id),
    invoice_number: r.invoice_number,
    series: r.series,
    issue_date: isoDate(r.issue_date),
    total_amount: Number(r.total_amount || 0),
    status: r.status,
    linked: !!r.linked,
  }));
}

export async function linkInbound(id, inboundId, user = null) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  const inId = intOrNull(inboundId);
  if (!poId || !inId) throw httpError(400, 'Informe a ordem e a nota.');
  const client = await pool.connect();
  let result;
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT status FROM ${TB.orders} WHERE purchase_order_id = $1 FOR UPDATE`, [poId]);
    if (!cur.rows[0]) throw httpError(404, 'Ordem de compra não encontrada.');
    if (cur.rows[0].status === 'CANCELLED') throw httpError(409, 'Ordem cancelada.');
    result = await allocateInbound(client, inId, { onlyOrderId: poId, source: 'MANUAL', user });
    if (!result.lines) throw httpError(409, 'Nenhum produto desta nota está na ordem de compra (ou a nota já foi vinculada).');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getOrder(poId);
}

export async function unlinkInbound(id, inboundId) {
  await ensurePurchasingSchema();
  const poId = intOrNull(id);
  const inId = intOrNull(inboundId);
  if (!poId || !inId) throw httpError(400, 'Informe a ordem e a nota.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM ${TB.receipts} WHERE purchase_order_id = $1 AND inbound_id = $2`, [poId, inId]);
    await refreshOrderStatus(client, poId);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  return getOrder(poId);
}

export default {
  createOrderTx, createOrder, listOrders, getOrder, updateOrder, setOrderStatus, deleteOrder,
  refreshOrderStatus, applyInboundInvoiceToPurchaseOrders, removeInboundReceipts,
  inboundCandidates, linkInbound, unlinkInbound, OPEN_STATUSES,
};
