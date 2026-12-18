// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchasingLookup.repository.js — buscas da tela de Compras           ║
// ║ - produtos (estoque, mín/máx, último custo, fornecedores do produto) ║
// ║ - fornecedores                                                       ║
// ║ - fornecedores sugeridos para uma lista de produtos                  ║
// ║ - sugestão de compra da Reposição de estoque                         ║
// ║                                                                      ║
// ║ Fornecedores de um produto (sem duplicar):                           ║
// ║   products.supplier_id (★ principal) + productsSuppliers ativos      ║
// ║   (product_id = product_code, ou product_id legado) + productsLmRef  ║
// ║   (vínculos criados pelas Notas de Entrada)                          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB, getOptionalColumns } from './purchasingSchema.repository.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export const SUPPLIER_EMAIL_SQL = (a) => `COALESCE(NULLIF(TRIM(to_jsonb(${a})->>'sales_rep_email'), ''), NULLIF(TRIM(${a}.email), ''))`;

let lmRefExists = null;
async function hasLmRef() {
  if (lmRefExists === null) {
    const { rows } = await pool.query(`SELECT to_regclass('public."productsLmRef"') IS NOT NULL AS ok`);
    lmRefExists = !!rows[0]?.ok;
  }
  return lmRefExists;
}

/** Mapa product_id → [{ supplier_id, name, is_primary }] */
export async function suppliersForProducts(productIds = []) {
  const ids = [...new Set(productIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const map = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return map;

  const cols = await getOptionalColumns();
  const parts = [];
  if (cols.prodSupplierId) {
    parts.push(`
      SELECT p.product_id, NULLIF(to_jsonb(p)->>'supplier_id', '')::int AS supplier_id, true AS is_primary, 1 AS rank
        FROM ${TB.products} p
       WHERE p.product_id = ANY($1::int[]) AND NULLIF(to_jsonb(p)->>'supplier_id', '') IS NOT NULL`);
  }
  if (cols.psTable) {
    parts.push(`
      SELECT p.product_id, x.supplier_id, COALESCE(x.is_primary, false) AS is_primary, 2 AS rank
        FROM ${TB.products} p
        JOIN ${TB.productsSuppliers} x
          ON x.product_id IN (p.product_code::text, p.product_id::text)
       WHERE p.product_id = ANY($1::int[])
         ${cols.psActive ? 'AND x.is_active IS NOT FALSE' : ''}`);
  }
  if (await hasLmRef()) {
    parts.push(`
      SELECT p.product_id, x.supplier_id, false AS is_primary, 3 AS rank
        FROM ${TB.products} p
        JOIN public."productsLmRef" x ON x.product_code = p.product_code
       WHERE p.product_id = ANY($1::int[])
         AND COALESCE(x.is_active, true) = true AND x.supplier_id IS NOT NULL`);
  }
  if (!parts.length) return map;

  const { rows } = await pool.query(`
    WITH links AS (${parts.join(' UNION ALL ')}),
    best AS (
      SELECT DISTINCT ON (product_id, supplier_id) product_id, supplier_id, is_primary, rank
        FROM links
       WHERE supplier_id IS NOT NULL
       ORDER BY product_id, supplier_id, is_primary DESC, rank
    )
    SELECT b.product_id, b.supplier_id, b.is_primary, s.name, s.tax_id
      FROM best b
      JOIN ${TB.suppliers} s ON s.supplier_id = b.supplier_id
     ORDER BY b.product_id, b.is_primary DESC, b.rank, s.name
  `, [ids]);

  rows.forEach((r) => {
    const list = map.get(Number(r.product_id));
    if (list && !list.some((s) => s.supplier_id === Number(r.supplier_id))) {
      list.push({ supplier_id: Number(r.supplier_id), name: r.name, tax_id: r.tax_id, is_primary: !!r.is_primary });
    }
  });
  return map;
}

function productRow(r) {
  return {
    product_id: Number(r.product_id),
    product_code: r.product_code,
    description: r.description,
    unit: r.unit || 'UN',
    cost_price: num(r.cost_price) ?? 0,
    stock_qty: num(r.stock_qty) ?? 0,
    stock_min: num(r.stock_min) ?? 0,
    stock_max: num(r.stock_max) ?? 0,
    barcode: r.barcode || null,
  };
}

const PRODUCT_SELECT = `
  SELECT p.product_id, p.product_code, p.description,
         COALESCE(NULLIF(TRIM(to_jsonb(p)->>'unit'), ''), 'UN') AS unit,
         COALESCE(p.cost_price, 0) AS cost_price,
         COALESCE(ps.stock_qty, 0) AS stock_qty,
         COALESCE(ps.stock_min, 0) AS stock_min,
         COALESCE(ps.stock_max, 0) AS stock_max,
         COALESCE(NULLIF(to_jsonb(p)->>'barcode', ''), NULLIF(to_jsonb(p)->>'ean', ''), NULLIF(to_jsonb(p)->>'gtin', '')) AS barcode
    FROM ${TB.products} p
    LEFT JOIN ${TB.stock} ps ON ps.product_stock_id = p.product_stock_id`;

/** Busca produtos ativos por código, descrição ou código de barras. */
export async function searchProducts(q, { limit = 20 } = {}) {
  const term = String(q || '').trim();
  if (!term) return [];
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const words = term.split(/\s+/).filter(Boolean).slice(0, 6);
  const values = [term];
  const conds = words.map((w) => {
    values.push(`%${w}%`);
    return `(p.description ILIKE $${values.length} OR p.product_code ILIKE $${values.length})`;
  });
  const { rows } = await pool.query(`
    ${PRODUCT_SELECT}
     WHERE COALESCE((to_jsonb(p)->>'is_active')::boolean, true) = true
       AND (
             p.product_code = $1
          OR to_jsonb(p)->>'barcode' = $1 OR to_jsonb(p)->>'ean' = $1 OR to_jsonb(p)->>'gtin' = $1
          OR (${conds.join(' AND ')})
       )
     ORDER BY (p.product_code = $1) DESC, p.description ASC
     LIMIT ${lim}
  `, values);
  const list = rows.map(productRow);
  const sup = await suppliersForProducts(list.map((p) => p.product_id));
  return list.map((p) => ({ ...p, suppliers: sup.get(p.product_id) || [] }));
}

/** Produtos por id (para importar sugestões / recalcular). */
export async function getProductsByIds(ids = []) {
  const clean = [...new Set(ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (!clean.length) return [];
  const { rows } = await pool.query(`${PRODUCT_SELECT} WHERE p.product_id = ANY($1::int[])`, [clean]);
  const list = rows.map(productRow);
  const sup = await suppliersForProducts(list.map((p) => p.product_id));
  return list.map((p) => ({ ...p, suppliers: sup.get(p.product_id) || [] }));
}

/** Produtos ativos com estoque no mínimo ou abaixo (com mínimo definido). */
export async function belowMinimum({ limit = 300 } = {}) {
  const { rows } = await pool.query(`
    ${PRODUCT_SELECT}
     WHERE COALESCE((to_jsonb(p)->>'is_active')::boolean, true) = true
       AND COALESCE(ps.stock_min, 0) > 0
       AND COALESCE(ps.stock_qty, 0) <= COALESCE(ps.stock_min, 0)
     ORDER BY p.description
     LIMIT $1
  `, [Math.min(Math.max(Number(limit) || 300, 1), 1000)]);
  const list = rows.map(productRow).map((p) => ({
    ...p,
    suggestion: Math.max(Math.ceil(Math.max(p.stock_max, p.stock_min) - p.stock_qty), 0),
  }));
  const sup = await suppliersForProducts(list.map((p) => p.product_id));
  return list.map((p) => ({ ...p, suppliers: sup.get(p.product_id) || [] }));
}

/** Sugestão da Reposição de estoque (situação Comprar agora / Zerados com venda). */
export async function replenishmentSuggestions({ supplierId = null } = {}) {
  const repl = await import('../productsStock/productsStockReplenishment.repository.js');
  const filters = { situation: 'NEED' };
  if (supplierId) filters.supplier_id = supplierId;
  const result = await repl.listAllReplenishment(filters, 1000);
  const rows = Array.isArray(result) ? result : (result?.rows || result?.items || []);
  const wanted = rows.filter((r) => Number(r.suggestion) > 0);
  const base = await getProductsByIds(wanted.map((r) => r.product_id));
  const byId = new Map(base.map((p) => [p.product_id, p]));
  return wanted
    .map((r) => {
      const p = byId.get(Number(r.product_id));
      if (!p) return null;
      return { ...p, suggestion: Number(r.suggestion), situation: r.situation };
    })
    .filter(Boolean);
}

/** Busca fornecedores por nome, CNPJ ou e-mail. */
export async function searchSuppliers(q, { limit = 20 } = {}) {
  const term = String(q || '').trim();
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const digits = term.replace(/\D/g, '');
  const values = [`%${term}%`];
  let where = `(s.name ILIKE $1 OR s.email ILIKE $1 OR COALESCE(s.city, '') ILIKE $1)`;
  if (digits.length >= 3) {
    values.push(`%${digits}%`);
    where = `(${where} OR regexp_replace(COALESCE(s.tax_id, ''), '\\D', '', 'g') LIKE $2)`;
  }
  const { rows } = await pool.query(`
    SELECT s.supplier_id, s.name, s.tax_id, ${SUPPLIER_EMAIL_SQL('s')} AS email, s.phone, s.city, s.state,
           NULLIF(to_jsonb(s)->>'lead_time_days', '')::int AS lead_time_days
      FROM ${TB.suppliers} s
     WHERE ${term ? where : 'TRUE'}
     ORDER BY s.name
     LIMIT ${lim}
  `, term ? values : []);
  return rows.map((r) => ({ ...r, supplier_id: Number(r.supplier_id) }));
}

export async function getSuppliersByIds(ids = []) {
  const clean = [...new Set(ids.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (!clean.length) return [];
  const { rows } = await pool.query(`
    SELECT s.supplier_id, s.name, s.tax_id, ${SUPPLIER_EMAIL_SQL('s')} AS email, s.phone,
           NULLIF(to_jsonb(s)->>'lead_time_days', '')::int AS lead_time_days
      FROM ${TB.suppliers} s
     WHERE s.supplier_id = ANY($1::int[])
  `, [clean]);
  return rows.map((r) => ({ ...r, supplier_id: Number(r.supplier_id) }));
}

/** Fornecedores sugeridos para os produtos: quantos itens cada um fornece. */
export async function suggestSuppliers(productIds = []) {
  const map = await suppliersForProducts(productIds);
  const count = new Map();
  for (const list of map.values()) {
    list.forEach((s) => {
      const cur = count.get(s.supplier_id) || { supplier_id: s.supplier_id, name: s.name, tax_id: s.tax_id, items: 0, primary_items: 0 };
      cur.items += 1;
      if (s.is_primary) cur.primary_items += 1;
      count.set(s.supplier_id, cur);
    });
  }
  const details = await getSuppliersByIds([...count.keys()]);
  const byId = new Map(details.map((d) => [d.supplier_id, d]));
  return [...count.values()]
    .map((s) => ({ ...byId.get(s.supplier_id), ...s }))
    .sort((a, b) => b.items - a.items || b.primary_items - a.primary_items || String(a.name).localeCompare(String(b.name)));
}

export default {
  suppliersForProducts, searchProducts, getProductsByIds, belowMinimum,
  replenishmentSuggestions, searchSuppliers, getSuppliersByIds, suggestSuppliers,
};
