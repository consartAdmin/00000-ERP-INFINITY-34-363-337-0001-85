// ╔════════════════════════════════════════════════════════════════════╗
// ║ productsLmRefQuery.repository.js — findAll / findById              ║
// ║ Tabela: public."productsLmRef"                                     ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE } from './productsLmRef.constants.js';

// Colunas ordenáveis da tela Vínculo Ref. (sortableTable).
const ORDER_COLUMNS = Object.freeze({
  supplier_name: 's.name',
  nf_product_code: 'r.nf_product_code',
  product_code: 'r.product_code',
  product_description: 'p.description',
  description: 'r.description',
  is_active: 'r.is_active',
  updated_at: 'r.updated_at',
  product_lm_ref_id: 'r.product_lm_ref_id',
});

const JOINED_COLUMNS = `
  r.product_lm_ref_id, r.supplier_id, r.nf_product_code, r.product_code,
  r.description, r.is_active, r.created_at, r.updated_at,
  s.name AS supplier_name, s.tax_id AS supplier_tax_id,
  p.description AS product_description
`;

const JOINS = `
  FROM ${TABLE} r
  LEFT JOIN public."suppliers" s ON s.supplier_id = r.supplier_id
  LEFT JOIN public.products p ON p.product_code = r.product_code
`;

/**
 * Lista com nome do fornecedor e descrição do produto do cadastro.
 * Retorna { rows, total, suppliers } (suppliers = fornecedores que têm vínculo, p/ o filtro).
 */
export async function findAllProductsLmRef({
  supplierId,
  isActive,
  search,
  limit = 50,
  offset = 0,
  orderBy = 'supplier_name',
  orderDir = 'asc',
} = {}) {
  const conditions = [];
  const values = [];

  if (supplierId !== undefined) {
    values.push(supplierId);
    conditions.push(`r.supplier_id = $${values.length}`);
  }

  if (isActive !== undefined) {
    values.push(isActive);
    conditions.push(`r.is_active = $${values.length}`);
  }

  if (search) {
    values.push(`%${search}%`);
    const i = values.length;
    const digits = search.replace(/\D/g, '');
    values.push(digits.length >= 6 ? `%${digits}%` : null); // CNPJ do fornecedor
    const d = values.length;
    conditions.push(`(
      r.nf_product_code ILIKE $${i}
      OR r.product_code ILIKE $${i}
      OR r.description ILIKE $${i}
      OR p.description ILIKE $${i}
      OR s.name ILIKE $${i}
      OR ($${d}::text IS NOT NULL AND regexp_replace(COALESCE(s.tax_id, ''), '\\D', '', 'g') LIKE $${d})
    )`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderCol = ORDER_COLUMNS[orderBy] || ORDER_COLUMNS.supplier_name;
  const dir = String(orderDir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const filterValues = [...values];
  values.push(limit, offset);

  const [list, count, suppliers] = await Promise.all([
    pool.query(
      `SELECT ${JOINED_COLUMNS}
       ${JOINS}
       ${whereClause}
       ORDER BY ${orderCol} ${dir} NULLS LAST, r.product_lm_ref_id ASC
       LIMIT $${values.length - 1}
       OFFSET $${values.length}`,
      values,
    ),
    pool.query(`SELECT COUNT(*)::int AS total ${JOINS} ${whereClause}`, filterValues),
    pool.query(
      `SELECT DISTINCT r.supplier_id, s.name, s.tax_id
         FROM ${TABLE} r
         LEFT JOIN public."suppliers" s ON s.supplier_id = r.supplier_id
        ORDER BY s.name NULLS LAST`,
    ),
  ]);

  return { rows: list.rows, total: count.rows[0]?.total ?? 0, suppliers: suppliers.rows };
}

export async function findProductLmRefById(productLmRefId) {
  const { rows } = await pool.query(
    `SELECT ${JOINED_COLUMNS}
     ${JOINS}
     WHERE r.product_lm_ref_id = $1`,
    [productLmRefId],
  );

  return rows[0] ?? null;
}
