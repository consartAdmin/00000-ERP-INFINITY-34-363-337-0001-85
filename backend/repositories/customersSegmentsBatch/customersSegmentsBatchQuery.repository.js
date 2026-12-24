// ╔════════════════════════════════════════════════════════════════════╗
// ║ customersSegmentsBatchQuery.repository.js — listBatch              ║
// ║ Lista clientes com/sem segmento (GET batch-list)                   ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_CUSTOMERS, TB_SEGMENTS } from './customersSegmentsBatch.constants.js';

// Colunas que os cabeçalhos da tela podem ordenar (chave -> SQL fixo).
const NAME_SQL = "LOWER(COALESCE(NULLIF(TRIM(c.trade_name), ''), c.legal_name))";
const SORT_COLUMNS = Object.freeze({
  customer_id: 'c.customer_id',
  name: NAME_SQL,
  tax_id: "NULLIF(REGEXP_REPLACE(COALESCE(c.tax_id, ''), '[^0-9]', '', 'g'), '')",
  email: "LOWER(NULLIF(TRIM(c.email), ''))",
  phone: "COALESCE(NULLIF(TRIM(c.mobile_number), ''), NULLIF(TRIM(c.phone_number), ''))",
  segment: "LOWER(NULLIF(CONCAT_WS(' ', s.segment_code, s.segment_name), ''))",
  has_segment: '(c.segment_id IS NULL)', // asc = com segmento primeiro
});

function orderBySql(sort, dir) {
  const column = SORT_COLUMNS[String(sort || '')] || NAME_SQL;
  const direction = String(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  return `ORDER BY ${column} ${direction} NULLS LAST, c.customer_id ASC`;
}

/* ============================================================================
   LIST BATCH
   - Lista clientes com/sem segmento
============================================================================ */

export async function listBatch({
  q = '',
  hasSegment,
  sort,
  dir,
  limit = 20,
  offset = 0,
} = {}) {

  const params = [];
  const where = [];

  if (q) {
    // CNPJ/CPF digitado com máscara (10.234.567/0001-00) acha o tax_id só com
    // números (sem zero à esquerda: alguns cadastros perderam o zero inicial).
    let digitsSql = '';
    const digits = /[./-]/.test(q) ? q.replace(/[^0-9]/g, '').replace(/^0+/, '') : '';
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      digitsSql = `OR REGEXP_REPLACE(COALESCE(c.tax_id, ''), '[^0-9]', '', 'g') LIKE $${params.length}`;
    }
    params.push(`%${q.toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(
      LOWER(COALESCE(c.trade_name,'')) LIKE ${p}
      OR LOWER(COALESCE(c.legal_name,'')) LIKE ${p}
      OR LOWER(COALESCE(c.tax_id,'')) LIKE ${p}
      OR LOWER(COALESCE(c.email,'')) LIKE ${p}
      OR LOWER(COALESCE(c.phone_number,'')) LIKE ${p}
      OR LOWER(COALESCE(c.mobile_number,'')) LIKE ${p}
      ${digitsSql}
    )`);
  }

  if (hasSegment === true) where.push(`c.segment_id IS NOT NULL`);
  if (hasSegment === false) where.push(`c.segment_id IS NULL`);

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRes = await pool.query(
    `
      SELECT COUNT(*)::int AS total
      FROM ${TB_CUSTOMERS} c
      ${whereSql};
    `,
    params
  );

  const total = countRes.rows?.[0]?.total ?? 0;

  const { rows } = await pool.query(
    `
      SELECT
        c.customer_id,
        c.trade_name,
        c.legal_name,
        c.tax_id,
        c.email,
        c.phone_number,
        c.mobile_number,
        c.segment_id,
        (c.segment_id IS NOT NULL) AS has_segment,
        s.segment_code,
        s.segment_name
      FROM ${TB_CUSTOMERS} c
      LEFT JOIN ${TB_SEGMENTS} s
        ON s.segment_id = c.segment_id
      ${whereSql}
      ${orderBySql(sort, dir)}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `,
    [...params, Number(limit), Number(offset)]
  );

  return {
    rows,
    total,
    limit: Number(limit),
    offset: Number(offset)
  };
}
