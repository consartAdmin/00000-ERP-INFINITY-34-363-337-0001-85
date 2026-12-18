// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productComposition.js — Produto industrializado (composição)        ║
// ║ CONSART ERP — ESM                                                   ║
// ║ - Um produto composto é feito de matérias-primas (outros produtos)  ║
// ║   com uma fração cada (ex.: 0,250 KG).                               ║
// ║ - Custo = Σ (custo da matéria-prima × fração).                       ║
// ║ - Não tem estoque próprio: a baixa/estorno sai das matérias-primas. ║
// ║ Tabela: public."productsComposition"                                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';

const TB = 'public."productsComposition"';
const QTY_SCALE = 1e6;

let ensured = null;

export function ensureProductsCompositionTable() {
  if (!ensured) {
    ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS ${TB} (
        id BIGSERIAL PRIMARY KEY,
        product_code VARCHAR(60) NOT NULL,
        component_code VARCHAR(60) NOT NULL,
        quantity NUMERIC(18,6) NOT NULL CHECK (quantity > 0),
        position INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        CONSTRAINT uq_products_composition UNIQUE (product_code, component_code)
      );
      CREATE INDEX IF NOT EXISTS idx_products_composition_product
        ON ${TB} (product_code);
      CREATE INDEX IF NOT EXISTS idx_products_composition_component
        ON ${TB} (component_code);
    `).catch((error) => {
      ensured = null;
      throw error;
    });
  }
  return ensured;
}

function roundQty(value) {
  return Math.round(Number(value || 0) * QTY_SCALE) / QTY_SCALE;
}

function roundMoney(value, digits = 4) {
  const f = 10 ** digits;
  return Math.round(Number(value || 0) * f) / f;
}

function httpError(message, status = 400, code = 'COMPOSITION_INVALID') {
  return Object.assign(new Error(message), { status, statusCode: status, code });
}

/* Unidade principal do produto (productsBarCode padrão, senão a de menor fator) */
const UNIT_SQL = `
  (SELECT COALESCE(NULLIF(TRIM(b.unit), ''), 'UN')
     FROM public."productsBarCode" b
    WHERE b.product_code = p.product_code
    ORDER BY b.standard DESC NULLS LAST, b.is_active DESC, b.fator ASC NULLS LAST
    LIMIT 1)
`;

/**
 * Mapa product_code → [{ component_code, quantity }] para os códigos
 * informados que são produtos industrializados.
 */
export async function loadCompositionsByCodes(codes = [], db = pool) {
  const list = Array.from(new Set(
    (codes || []).map((c) => String(c ?? '').trim()).filter(Boolean),
  ));
  if (!list.length) return new Map();

  await ensureProductsCompositionTable();

  const { rows } = await db.query(
    `SELECT c.product_code, c.component_code, c.quantity::float AS quantity,
            (SELECT COALESCE(NULLIF(TRIM(b.unit), ''), 'UN')
               FROM public."productsBarCode" b
              WHERE b.product_code = c.component_code
              ORDER BY b.standard DESC NULLS LAST, b.is_active DESC, b.fator ASC NULLS LAST
              LIMIT 1) AS unit
       FROM ${TB} c
      WHERE c.product_code = ANY($1)
      ORDER BY c.product_code, c.position, c.id`,
    [list],
  );

  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.product_code)) map.set(row.product_code, []);
    map.get(row.product_code).push({
      component_code: row.component_code,
      quantity: Number(row.quantity),
      unit: row.unit || 'UN',
    });
  }
  return map;
}

/**
 * Troca itens de produtos industrializados pelas matérias-primas.
 *
 * @param {Array} items   itens em qualquer formato
 * @param {Object} opts
 *   getCode(item) → código do produto
 *   getQty(item)  → quantidade já na unidade base
 *   build(item, component, qty) → novo item da matéria-prima
 *   db            → pool ou client da transação
 */
export async function expandCompositeItems(items = [], { getCode, getQty, build, db = pool } = {}) {
  if (!Array.isArray(items) || !items.length) return items || [];

  const compositions = await loadCompositionsByCodes(items.map(getCode), db);
  if (!compositions.size) return items;

  const out = [];
  for (const item of items) {
    const code = String(getCode(item) ?? '').trim();
    const components = compositions.get(code);

    if (!components?.length) {
      out.push(item);
      continue;
    }

    const qty = Number(getQty(item) || 0);
    for (const component of components) {
      out.push(build(item, component, roundQty(qty * component.quantity), code));
    }
  }
  return out;
}

/* ───────────────────────────── Consultas ───────────────────────────── */

async function loadProduct(code, db = pool) {
  const { rows } = await db.query(
    `SELECT p.product_id, p.product_code, p.description,
            COALESCE(p.cost_price, 0)::float AS cost_price,
            p.product_stock_id,
            ${UNIT_SQL} AS unit,
            COALESCE(ps.stock_qty, 0)::float AS stock_qty
       FROM public.products p
       LEFT JOIN public."productsStock" ps ON ps.product_stock_id = p.product_stock_id
      WHERE p.product_code = $1
      LIMIT 1`,
    [String(code ?? '').trim()],
  );
  return rows[0] || null;
}

/**
 * Lista os produtos industrializados (para a tela do menu Produtos).
 * Antes de listar, alinha o custo de todos com as matérias-primas.
 */
export async function listCompositeProducts() {
  await ensureProductsCompositionTable();
  await recalculateCompositeCosts();

  const { rows } = await pool.query(
    `SELECT c.product_code,
            p.description,
            COALESCE(p.is_active, TRUE) AS is_active,
            COALESCE(p.cost_price, 0)::float AS cost_price,
            COUNT(*)::int AS components,
            STRING_AGG(COALESCE(m.description, c.component_code), ' · ' ORDER BY c.position, c.id) AS components_text,
            GREATEST(0, MIN(
              CASE WHEN c.quantity > 0
                   THEN FLOOR(COALESCE(ps.stock_qty, 0) / c.quantity * 1000) / 1000
                   ELSE 0 END
            ))::float AS available_qty,
            MAX(c.updated_at) AS updated_at
       FROM ${TB} c
       LEFT JOIN public.products p ON p.product_code = c.product_code
       LEFT JOIN public.products m ON m.product_code = c.component_code
       LEFT JOIN public."productsStock" ps ON ps.product_stock_id = m.product_stock_id
      GROUP BY c.product_code, p.description, p.is_active, p.cost_price
      ORDER BY p.description NULLS LAST, c.product_code`,
  );
  return rows;
}

/**
 * Para os códigos informados que são industrializados, devolve
 * product_code → quantidade que dá para produzir com o estoque das matérias-primas.
 */
export async function getCompositeAvailabilityByCodes(codes = [], db = pool) {
  const list = Array.from(new Set(
    (Array.isArray(codes) ? codes : []).map((c) => String(c || '').trim()).filter(Boolean),
  ));
  if (!list.length) return {};
  await ensureProductsCompositionTable();
  const { rows } = await db.query(
    `SELECT c.product_code,
            GREATEST(0, MIN(
              CASE WHEN c.quantity > 0
                   THEN FLOOR(COALESCE(ps.stock_qty, 0) / c.quantity * 1000) / 1000
                   ELSE 0 END
            ))::float AS available_qty
       FROM ${TB} c
       LEFT JOIN public.products m ON m.product_code = c.component_code
       LEFT JOIN public."productsStock" ps ON ps.product_stock_id = m.product_stock_id
      WHERE c.product_code = ANY($1::text[])
      GROUP BY c.product_code`,
    [list],
  );
  return Object.fromEntries(rows.map((r) => [String(r.product_code), Number(r.available_qty || 0)]));
}

/** Dados de um produto para usar como matéria-prima (custo, unidade, estoque). */
export async function getComponentInfo(code) {
  await ensureProductsCompositionTable();
  const product = await loadProduct(code);
  if (!product) throw httpError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');
  const composite = await isComposite(product.product_code, pool);
  return { ...product, is_composite: composite };
}

/** Composição completa de um produto, com custos e estoque das matérias-primas. */
export async function getComposition(productCode, db = pool) {
  await ensureProductsCompositionTable();

  // O custo do produto é sempre o custo calculado pelas matérias-primas
  await recalculateCompositeCosts({ productCode: String(productCode ?? '').trim() }, db);

  const product = await loadProduct(productCode, db);
  if (!product) throw httpError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');

  const { rows } = await db.query(
    `SELECT c.component_code,
            c.quantity::float AS quantity,
            c.position,
            p.product_id,
            p.description,
            COALESCE(p.cost_price, 0)::float AS cost_price,
            ${UNIT_SQL} AS unit,
            COALESCE(ps.stock_qty, 0)::float AS stock_qty,
            (p.product_id IS NOT NULL) AS found
       FROM ${TB} c
       LEFT JOIN public.products p ON p.product_code = c.component_code
       LEFT JOIN public."productsStock" ps ON ps.product_stock_id = p.product_stock_id
      WHERE c.product_code = $1
      ORDER BY c.position, c.id`,
    [product.product_code],
  );

  let totalCost = 0;
  let available = null;

  const items = rows.map((row) => {
    const subtotal = roundMoney(row.cost_price * row.quantity);
    totalCost += subtotal;

    const canMake = row.quantity > 0 ? Math.floor((row.stock_qty / row.quantity) * 1000) / 1000 : 0;
    available = available == null ? canMake : Math.min(available, canMake);

    return {
      product_code: row.component_code,
      product_id: row.product_id,
      description: row.description || '(produto não encontrado)',
      unit: row.unit || 'UN',
      quantity: row.quantity,
      cost_price: row.cost_price,
      subtotal,
      stock_qty: row.stock_qty,
      can_make: canMake,
      found: row.found,
    };
  });

  return {
    product_code: product.product_code,
    description: product.description,
    is_composite: items.length > 0,
    items,
    total_cost: roundMoney(totalCost, 2),
    saved_cost: roundMoney(product.cost_price, 2),
    available_qty: Math.max(0, available ?? 0),
  };
}

/** Se o código é um produto industrializado (usado para impedir composição aninhada). */
async function isComposite(code, db) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM ${TB} WHERE product_code = $1 LIMIT 1`,
    [code],
  );
  return rowCount > 0;
}

/**
 * Grava a composição (substitui a lista inteira) e atualiza o custo do produto.
 * items: [{ product_code, quantity }]. Lista vazia = deixa de ser industrializado.
 */
export async function saveComposition(productCode, items = []) {
  await ensureProductsCompositionTable();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const product = await loadProduct(productCode, client);
    if (!product) throw httpError('Produto não encontrado.', 404, 'PRODUCT_NOT_FOUND');

    const usedBy = await client.query(
      `SELECT product_code FROM ${TB} WHERE component_code = $1 LIMIT 1`,
      [product.product_code],
    );

    const seen = new Set();
    const clean = [];

    for (const raw of Array.isArray(items) ? items : []) {
      const code = String(raw?.product_code ?? raw?.component_code ?? '').trim();
      const qty = roundQty(String(raw?.quantity ?? '').replace(',', '.'));

      if (!code) continue;
      if (!(qty > 0)) throw httpError(`Informe a fração da matéria-prima ${code}.`);
      if (code === product.product_code) throw httpError('O produto não pode ser matéria-prima dele mesmo.');
      if (seen.has(code)) throw httpError(`A matéria-prima ${code} foi informada mais de uma vez.`);

      const component = await loadProduct(code, client);
      if (!component) throw httpError(`Matéria-prima ${code} não encontrada.`, 404);
      if (await isComposite(code, client)) {
        throw httpError(`${code} já é um produto industrializado e não pode ser matéria-prima.`);
      }

      seen.add(code);
      clean.push({ code, qty });
    }

    if (clean.length && usedBy.rowCount) {
      throw httpError(
        `Este produto é matéria-prima do produto ${usedBy.rows[0].product_code} e não pode ser industrializado.`,
      );
    }

    await client.query(`DELETE FROM ${TB} WHERE product_code = $1`, [product.product_code]);

    let position = 0;
    for (const { code, qty } of clean) {
      position += 1;
      await client.query(
        `INSERT INTO ${TB} (product_code, component_code, quantity, position)
         VALUES ($1, $2, $3, $4)`,
        [product.product_code, code, qty, position],
      );
    }

    if (clean.length) {
      await client.query(
        `UPDATE public.products p
            SET cost_price = ROUND(COALESCE((
                  SELECT SUM(COALESCE(m.cost_price, 0) * c.quantity)
                    FROM ${TB} c
                    JOIN public.products m ON m.product_code = c.component_code
                   WHERE c.product_code = p.product_code
                ), 0)::numeric, 2)
          WHERE p.product_code = $1`,
        [product.product_code],
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  return getComposition(productCode);
}

/**
 * Recalcula o custo de todos os industrializados (ou só dos que usam a
 * matéria-prima informada). Retorna quantos produtos foram atualizados.
 */
export async function recalculateCompositeCosts({ componentCode = null, productCode = null } = {}, db = pool) {
  await ensureProductsCompositionTable();

  const { rowCount } = await db.query(
    `UPDATE public.products p
        SET cost_price = x.cost
       FROM (
         SELECT c.product_code,
                ROUND(SUM(COALESCE(m.cost_price, 0) * c.quantity)::numeric, 2) AS cost
           FROM ${TB} c
           LEFT JOIN public.products m ON m.product_code = c.component_code
          WHERE ($1::text IS NULL AND $2::text IS NULL)
             OR c.product_code IN (SELECT product_code FROM ${TB} WHERE component_code = $1)
             OR c.product_code = $2
          GROUP BY c.product_code
       ) x
      WHERE p.product_code = x.product_code
        AND COALESCE(p.cost_price, 0) IS DISTINCT FROM x.cost`,
    [
      componentCode ? String(componentCode).trim() : null,
      productCode ? String(productCode).trim() : null,
    ],
  );
  return rowCount;
}

export default {
  ensureProductsCompositionTable,
  loadCompositionsByCodes,
  expandCompositeItems,
  getComposition,
  saveComposition,
  recalculateCompositeCosts,
};
