// ╔════════════════════════════════════════════════════════════════════╗
// ║ inventoryQuery.repository.js — list / getById                      ║
// ║ Tabela: public.inventories                                         ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_INV, TB_ITEMS } from './inventory.constants.js';
import { q } from './inventory.utils.js';
import { rowToInventory } from './inventory.mappers.js';

// Colunas que os cabeçalhos da tela podem ordenar (chave -> SQL fixo).
const SORT_COLUMNS = Object.freeze({
  inventory_id: 'inv.inventory_id',
  code: 'LOWER(inv.code)',
  cost_total: 'COALESCE(cost.cost_total, 0)',
  notes: "LOWER(NULLIF(TRIM(inv.notes), ''))",
  type: 'inv.type',
  status: 'inv.status',
  reference_date: 'inv.reference_date',
});

function orderBySql(sort, dir) {
  const key = String(sort ?? '');
  if (!Object.hasOwn(SORT_COLUMNS, key)) return 'ORDER BY inv.created_at DESC, inv.inventory_id DESC';
  const direction = String(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  return `ORDER BY ${SORT_COLUMNS[key]} ${direction} NULLS LAST, inv.inventory_id DESC`;
}

// ──────────────────────────────────────────────────────────────
// INVENTORIES
// ──────────────────────────────────────────────────────────────
export async function list({ search, status, sort, dir, limit = 50, offset = 0 }) {
  const params = [];
  const where = [];

  if (search) {
    const like = `%${search}%`;
    params.push(like);
    const idx = params.length;
    where.push(`(inv.code ILIKE $${idx} OR inv.description ILIKE $${idx} OR inv.inventory_id::text = btrim($${idx}, '%'))`);
  }

  if (status) {
    params.push(status);
    const idx = params.length;
    where.push(`inv.status = $${idx}`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;

  const sql = `
    SELECT
      inv.inventory_id,
      inv.code,
      inv.description,
      inv.type,
      inv.status,
      inv.reference_date,
      inv.notes,
      inv.created_by,
      inv.finalized_by,
      inv.created_at,
      inv.updated_at,
      cost.cost_total,
      cost.items_without_cost
    FROM ${TB_INV} inv
    -- Custo total do inventário: Σ (contado × fator da unidade × custo do cadastro do produto),
    -- mesma conta da coluna "Custo total" dos itens (listItems)
    LEFT JOIN LATERAL (
      SELECT
        SUM(COALESCE(it.counted_qty, 0) * COALESCE(pu.fator, 1) * prod.cost_price) AS cost_total,
        COUNT(*) FILTER (WHERE prod.cost_price IS NULL)::int AS items_without_cost
      FROM ${TB_ITEMS} it
      LEFT JOIN public."productsBarCode" pu
        ON pu.product_unit_id = it.product_unit_id
       AND pu.product_code = it.product_code
       AND COALESCE(pu.is_active, TRUE) IS TRUE
      LEFT JOIN LATERAL (
        SELECT p.cost_price
          FROM public.products p
         WHERE p.product_code = it.product_code
         LIMIT 1
      ) prod ON TRUE
      WHERE it.inventory_id = inv.inventory_id
    ) cost ON TRUE
    ${whereSql}
    ${orderBySql(sort, dir)}
    LIMIT $${limitIdx}
    OFFSET $${offsetIdx};
  `;

  const countSql = `SELECT COUNT(*)::int AS total FROM ${TB_INV} inv ${whereSql};`;
  const filterParams = [...params];

  params.push(limit, offset);
  const [{ rows }, countRes] = await Promise.all([
    q(pool, 'inventory.list', sql, params),
    q(pool, 'inventory.count', countSql, filterParams),
  ]);
  return { rows, total: countRes.rows[0]?.total ?? rows.length, limit, offset };
}

export async function getById(inventory_id) {
  const { rows } = await q(
    pool,
    'inventory.getById',
    `SELECT * FROM ${TB_INV} WHERE inventory_id = $1;`,
    [inventory_id],
  );
  return rows[0] ? rowToInventory(rows[0]) : null;
}
