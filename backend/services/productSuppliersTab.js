// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productSuppliersTab.js — Fornecedores do produto (vários por produto)║
// ║ CONSART ERP — ESM                                                   ║
// ║ - Vínculos em public."productsSuppliers" (product_id = product_code) ║
// ║ - Principal = products.supplier_id (is_primary acompanha)            ║
// ║ - Notas de Entrada lançadas (POSTED) criam o vínculo (source NFE)    ║
// ║ - Último custo / última compra / nº de compras / código no           ║
// ║   fornecedor são calculados das notas (não ficam gravados).         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import { ensureProductsSuppliersTable } from '../repositories/productsSuppliers/productsSuppliers.index.js';
import { ensureCostColumns } from '../repositories/inboundInvoices/inboundCost.repository.js';

const TB = 'public."productsSuppliers"';
const TB_SUP = 'public."suppliers"';
const TB_INV = 'public."inboundInvoices"';
const TB_III = 'public."inboundInvoiceItems"';
const TB_LMREF = 'public."productsLmRef"';
const TB_PROD = 'public."products"';

let ready = null;
export function ensureProductSuppliersReady() {
  if (!ready) {
    ready = (async () => {
      const r = await ensureProductsSuppliersTable();
      if (r && r.ok === false) throw new Error(r.error || 'productsSuppliers indisponível');
      await ensureCostColumns().catch(() => {});
    })().catch((err) => { ready = null; throw err; });
  }
  return ready;
}

function httpError(message, status = 400, code = 'PRODUCT_SUPPLIERS_INVALID') {
  return Object.assign(new Error(message), { status, statusCode: status, code });
}

const DIGITS = (expr) => `regexp_replace(COALESCE(${expr}, ''), '\\D', '', 'g')`;

/* Pares (produto, fornecedor) das notas lançadas */
const INBOUND_PAIRS_SQL = (where) => `
  SELECT DISTINCT iii.product_code AS product_id, s.supplier_id
    FROM ${TB_III} iii
    JOIN ${TB_INV} ii ON ii.inbound_id = iii.inbound_id
    JOIN ${TB_SUP} s ON ${DIGITS('s.tax_id')} = ${DIGITS('ii.issuer')}
                    AND ${DIGITS('ii.issuer')} <> ''
   WHERE ii.status = 'POSTED'
     AND NULLIF(TRIM(iii.product_code), '') IS NOT NULL
     ${where}
`;

/**
 * Cria vínculos a partir das Notas de Entrada lançadas.
 * - productCode: só esse produto (null = todos)
 * - invoiceId: só essa nota; reativa vínculos removidos (nova compra real)
 * Também garante o vínculo do fornecedor principal (products.supplier_id).
 */
export async function syncProductSuppliers({ productCode = null, invoiceId = null } = {}) {
  await ensureProductSuppliersReady();
  const params = [];
  let where = '';
  if (productCode) { params.push(String(productCode)); where += ` AND iii.product_code = $${params.length}`; }
  if (invoiceId) { params.push(Number(invoiceId)); where += ` AND ii.inbound_id = $${params.length}`; }

  const onConflict = invoiceId
    ? `DO UPDATE SET is_active = true, updated_at = now() WHERE ${TB}.is_active = false`
    : 'DO NOTHING';

  const ins = await pool.query(
    `INSERT INTO ${TB} (product_id, supplier_id, is_primary, source)
     SELECT x.product_id, x.supplier_id, false, 'NFE' FROM (${INBOUND_PAIRS_SQL(where)}) x
     ON CONFLICT (product_id, supplier_id) ${onConflict}`,
    params,
  );

  // Fornecedor do campo "Fornecedor" (Dados Gerais) também aparece na aba
  const pParams = [];
  let pWhere = '';
  if (productCode) { pParams.push(String(productCode)); pWhere = `AND p.product_code = $1`; }
  if (!invoiceId) {
    await pool.query(
      `INSERT INTO ${TB} (product_id, supplier_id, is_primary, source)
       SELECT p.product_code, p.supplier_id, true, 'MANUAL'
         FROM ${TB_PROD} p
         JOIN ${TB_SUP} s ON s.supplier_id = p.supplier_id
        WHERE p.supplier_id IS NOT NULL ${pWhere}
       ON CONFLICT (product_id, supplier_id)
       DO UPDATE SET is_active = true WHERE ${TB}.is_active = false`,
      pParams,
    );
  }
  await syncPrimaryFlags(productCode);
  return { inserted: ins.rowCount || 0 };
}

async function syncPrimaryFlags(productCode = null, db = pool) {
  const params = [];
  let w = '';
  if (productCode) { params.push(String(productCode)); w = `AND ps.product_id = $1`; }
  await db.query(
    `UPDATE ${TB} ps
        SET is_primary = (p.supplier_id IS NOT NULL AND p.supplier_id = ps.supplier_id AND ps.is_active)
       FROM ${TB_PROD} p
      WHERE p.product_code = ps.product_id
        AND ps.is_primary IS DISTINCT FROM (p.supplier_id IS NOT NULL AND p.supplier_id = ps.supplier_id AND ps.is_active)
        ${w}`,
    params,
  );
}

async function loadProduct(productCode, db = pool) {
  const { rows } = await db.query(
    `SELECT product_code, supplier_id FROM ${TB_PROD} WHERE product_code = $1 LIMIT 1`,
    [String(productCode)],
  );
  if (!rows.length) throw httpError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');
  return rows[0];
}

/** Lista os fornecedores ativos do produto com dados das notas de entrada. */
export async function listProductSuppliers(productCode) {
  const code = String(productCode || '').trim();
  if (!code) throw httpError('Produto inválido.');
  const product = await loadProduct(code);
  await syncProductSuppliers({ productCode: code });

  const { rows } = await pool.query(
    `SELECT ps.product_supplier_id,
            ps.supplier_id,
            s.name AS supplier_name,
            s.tax_id AS supplier_tax_id,
            ps.source,
            ps.supplier_product_code AS manual_code,
            COALESCE(NULLIF(TRIM(ps.supplier_product_code), ''), last.nf_product_code, lm.nf_product_code) AS supplier_product_code,
            last.unit_cost AS last_unit_cost,
            last.purchase_date AS last_purchase_date,
            last.invoice_number AS last_invoice_number,
            COALESCE(cnt.purchases, 0)::int AS purchases
       FROM ${TB} ps
       JOIN ${TB_SUP} s ON s.supplier_id = ps.supplier_id
       LEFT JOIN LATERAL (
         SELECT iii.nf_product_code,
                COALESCE(iii.final_unit_cost, iii.unit_price) AS unit_cost,
                COALESCE(ii.entry_date, ii.issue_date) AS purchase_date,
                ii.invoice_number
           FROM ${TB_III} iii
           JOIN ${TB_INV} ii ON ii.inbound_id = iii.inbound_id
          WHERE ii.status = 'POSTED'
            AND iii.product_code = ps.product_id
            AND ${DIGITS('ii.issuer')} = ${DIGITS('s.tax_id')}
            AND ${DIGITS('s.tax_id')} <> ''
          ORDER BY COALESCE(ii.entry_date, ii.issue_date) DESC NULLS LAST, ii.inbound_id DESC, iii.inbound_item_id DESC
          LIMIT 1
       ) last ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT ii.inbound_id) AS purchases
           FROM ${TB_III} iii
           JOIN ${TB_INV} ii ON ii.inbound_id = iii.inbound_id
          WHERE ii.status = 'POSTED'
            AND iii.product_code = ps.product_id
            AND ${DIGITS('ii.issuer')} = ${DIGITS('s.tax_id')}
            AND ${DIGITS('s.tax_id')} <> ''
       ) cnt ON TRUE
       LEFT JOIN LATERAL (
         SELECT l.nf_product_code FROM ${TB_LMREF} l
          WHERE l.supplier_id = ps.supplier_id AND l.product_code = ps.product_id
            AND l.is_active IS NOT FALSE
          ORDER BY l.nf_product_code LIMIT 1
       ) lm ON TRUE
      WHERE ps.product_id = $1 AND ps.is_active
      ORDER BY (ps.supplier_id = $2) DESC, last.purchase_date DESC NULLS LAST, s.name`,
    [code, product.supplier_id ?? -1],
  );

  return {
    product_code: code,
    primary_supplier_id: product.supplier_id ?? null,
    items: rows.map((r) => ({
      ...r,
      is_primary: product.supplier_id != null && Number(r.supplier_id) === Number(product.supplier_id),
      last_unit_cost: r.last_unit_cost == null ? null : Number(r.last_unit_cost),
    })),
  };
}

/**
 * Salva a lista da aba: items [{ supplier_id, supplier_product_code, is_primary }].
 * Fornecedores fora da lista ficam inativos. O principal vira products.supplier_id.
 */
export async function saveProductSuppliers(productCode, items = []) {
  const code = String(productCode || '').trim();
  if (!code) throw httpError('Produto inválido.');
  if (!Array.isArray(items)) throw httpError('Lista de fornecedores inválida.');
  await ensureProductSuppliersReady();

  const clean = [];
  const seen = new Set();
  for (const it of items) {
    const sid = Number(it?.supplier_id);
    if (!Number.isInteger(sid) || sid <= 0) throw httpError('Fornecedor inválido na lista.');
    if (seen.has(sid)) throw httpError('Fornecedor repetido na lista.');
    seen.add(sid);
    const sCode = String(it?.supplier_product_code ?? '').trim().slice(0, 60) || null;
    clean.push({ sid, sCode, primary: !!it?.is_primary });
  }
  if (clean.filter((c) => c.primary).length > 1) throw httpError('Marque apenas um fornecedor principal.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await loadProduct(code, client);

    if (clean.length) {
      const { rows } = await client.query(
        `SELECT supplier_id FROM ${TB_SUP} WHERE supplier_id = ANY($1::int[])`,
        [clean.map((c) => c.sid)],
      );
      if (rows.length !== clean.length) throw httpError('Fornecedor não encontrado no cadastro.', 404);
    }

    await client.query(
      `UPDATE ${TB} SET is_active = false, updated_at = now()
        WHERE product_id = $1 AND is_active AND NOT (supplier_id = ANY($2::int[]))`,
      [code, clean.map((c) => c.sid)],
    );

    for (const c of clean) {
      // Código manual: grava só o que o usuário digitou diferente do código da NF-e
      await client.query(
        `INSERT INTO ${TB} (product_id, supplier_id, is_primary, source, supplier_product_code)
         VALUES ($1, $2, $3, 'MANUAL', $4)
         ON CONFLICT (product_id, supplier_id) DO UPDATE
           SET is_active = true,
               supplier_product_code = EXCLUDED.supplier_product_code,
               updated_at = now()`,
        [code, c.sid, c.primary, c.sCode],
      );
    }

    const primary = clean.find((c) => c.primary);
    await client.query(
      `UPDATE ${TB_PROD} SET supplier_id = $2 WHERE product_code = $1`,
      [code, primary ? primary.sid : null],
    );
    await syncPrimaryFlags(code, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return listProductSuppliers(code);
}

/** Depois de lançar uma nota: vincula (best-effort, nunca lança erro). */
export function linkSuppliersFromInvoice(invoiceId) {
  if (!invoiceId) return Promise.resolve();
  return syncProductSuppliers({ invoiceId })
    .catch((err) => console.warn('[productSuppliers] vínculo pela nota falhou:', invoiceId, err?.message));
}
