// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsFiscalV2Query.repository.js — list / listBatchProducts / getCurrent║
// ╚══════════════════════════════════════════════════════════════════════╝

import db from '../../config/db.js';
import { naturalOrder } from '../../utils/sqlNaturalOrder.js';
import { PRODUCTS_FISCAL_V2_TABLE as TABLE, PRODUCTS_FISCAL_V2_CURRENT_WHERE_SQL as CURRENT_WHERE } from './productsFiscalV2.catalog.js';
import { FISCAL_CLASSIFICATION_V2_TABLE } from '../fiscalClassificationV2/fiscalClassificationV2.catalog.js';
import { FISCAL_PROFILE_V2_TABLE } from '../fiscalProfileV2/fiscalProfileV2.catalog.js';
import { badRequest, parseBoolean, normalizePagination } from './productsFiscalV2.sanitizers.js';
import { FULL_SELECT } from './productsFiscalV2.sql.js';

// ============================================================================
// LISTAR VÍNCULOS FISCAIS
// ============================================================================

// Colunas que a tela Produto Fiscal pode ordenar (chave -> SQL fixo).
const LIST_SORT_COLUMNS = Object.freeze({
  classification_name: 'LOWER(fc.classification_name)',
  ncm_code: 'fc.ncm_code',
  profile_name: 'LOWER(fp.profile_name)',
  icms_cst: 'fp.icms_cst',
  version: 'pf.version',
  updated_at: 'pf.updated_at',
});

function listOrderBy(sort, dir) {
  const direction = String(dir ?? '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  if (sort === 'product_code') {
    return `ORDER BY ${naturalOrder('pf.product_code', direction)}, pf.version DESC`;
  }
  const column = Object.hasOwn(LIST_SORT_COLUMNS, String(sort ?? '')) ? LIST_SORT_COLUMNS[sort] : '';
  return column
    ? `ORDER BY ${column} ${direction} NULLS LAST, pf.product_code, pf.version DESC`
    : 'ORDER BY pf.product_code, pf.version DESC';
}

function listFilters({ productCode, search, current, active }) {
  const values = [];
  const where = [];

  const addCondition = (column, value) => {
    values.push(value);
    where.push(`${column} = $${values.length}`);
  };

  const normalizedProductCode = String(productCode ?? '').trim();
  if (normalizedProductCode) addCondition('pf.product_code', normalizedProductCode);
  if (current !== undefined && current !== null && current !== '') {
    addCondition('pf.is_current', parseBoolean(current, 'current'));
  }
  if (active !== undefined && active !== null && active !== '') {
    addCondition('pf.is_active', parseBoolean(active, 'active'));
  }

  const normalizedSearch = String(search ?? '').trim();
  if (normalizedSearch) {
    values.push(`%${normalizedSearch}%`);
    const position = values.length;
    // NCM e CEST são gravados sem pontuação
    const digits = normalizedSearch.replace(/\D/g, '');
    let digitsSql = '';
    if (digits.length >= 4 && /^[\d.\s-]+$/.test(normalizedSearch)) {
      values.push(`%${digits}%`);
      digitsSql = `OR fc.ncm_code ILIKE $${values.length} OR fc.cest_code ILIKE $${values.length}`;
    }
    where.push(`(
      pf.product_code ILIKE $${position}
      OR fc.classification_name ILIKE $${position}
      OR fc.ncm_code ILIKE $${position}
      OR fp.profile_name ILIKE $${position}
      ${digitsSql}
      OR EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.product_code = pf.product_code
          AND p.description ILIKE $${position}
      )
    )`);
  }

  return { values, whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '' };
}

export async function list({ limit = 100, offset = 0, sort, dir, ...filters } = {}) {
  const pagination = normalizePagination(limit, offset, 100);
  const { values, whereSql } = listFilters(filters);

  values.push(pagination.limit);
  const limitPosition = values.length;

  values.push(pagination.offset);
  const offsetPosition = values.length;

  const result = await db.query(
    `
      ${FULL_SELECT}
      ${whereSql}
      ${listOrderBy(sort, dir)}
      LIMIT $${limitPosition}
      OFFSET $${offsetPosition}
    `,
    values
  );

  return result.rows;
}

/** Total de vínculos do mesmo filtro de list(), para a paginação da tela. */
export async function count(filters = {}) {
  const { values, whereSql } = listFilters(filters);
  const { rows } = await db.query(
    `SELECT COUNT(*)::integer AS total FROM (${FULL_SELECT} ${whereSql}) filtered`,
    values
  );
  return rows[0]?.total ?? 0;
}

// ============================================================================
// LISTAR PRODUTOS PARA A TELA DE VÍNCULO EM LOTE
// ============================================================================

// Colunas que a tela de Vínculos Fiscais pode ordenar (whitelist -> SQL).
const BATCH_SORT_COLUMNS = Object.freeze({
  product_id: 'p.product_id',
  product_code: 'p.product_code',
  description: 'p.description',
  ncm_code: 'fc.ncm_code',
  cest_code: 'fc.cest_code',
  classification_name: 'fc.classification_name',
  profile_name: 'fp.profile_name',
  fiscal_is_linked: '(pf.products_fiscal_id IS NOT NULL)',
});

function batchOrderBy(sort, dir) {
  const column = BATCH_SORT_COLUMNS[String(sort ?? '').trim()] || BATCH_SORT_COLUMNS.product_code;
  const direction = String(dir ?? '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const tieBreak = column === 'p.product_code' ? '' : ', p.product_code ASC';
  return `ORDER BY ${column} ${direction} NULLS LAST${tieBreak}`;
}

export async function listBatchProducts({
  search,
  linked,
  sort,
  dir,
  limit = 20,
  offset = 0,
} = {}) {
  const values = [];
  const pagination = normalizePagination(limit, offset, 20);
  const where = [
    'p.is_active = true',
  ];

  const normalizedSearch = String(search ?? '').trim();
  if (normalizedSearch) {
    values.push(`%${normalizedSearch}%`);

    const position = values.length;

    where.push(`
      (
        p.product_code ILIKE $${position}
        OR p.description ILIKE $${position}
        OR COALESCE(p.barcode, '') ILIKE $${position}
        OR CAST(p.product_id AS TEXT) ILIKE $${position}
        OR COALESCE(fc.ncm_code, '') ILIKE $${position}
        OR COALESCE(fc.cest_code, '') ILIKE $${position}
        OR COALESCE(fc.classification_name, '') ILIKE $${position}
      )
    `);
  }

  const normalizedLinked =
    linked === undefined || linked === null || linked === ''
      ? undefined
      : parseBoolean(linked, 'linked');

  if (normalizedLinked === true) {
    where.push(
      'pf.products_fiscal_id IS NOT NULL'
    );
  }

  if (normalizedLinked === false) {
    where.push(
      'pf.products_fiscal_id IS NULL'
    );
  }

  const whereSql = `
    WHERE ${where.join(' AND ')}
  `;

  const countResult = await db.query(
    `
      SELECT
        COUNT(*)::integer AS total,
        COUNT(pf.products_fiscal_id)::integer AS linked_total

      FROM public.products p

      LEFT JOIN ${TABLE} pf
        ON pf.product_code = p.product_code
       AND ${CURRENT_WHERE}

      LEFT JOIN ${FISCAL_CLASSIFICATION_V2_TABLE} fc
        ON fc.fiscal_classification_id =
           pf.fiscal_classification_id

      ${whereSql}
    `,
    values
  );

  const listValues = [
    ...values,
    pagination.limit,
    pagination.offset,
  ];

  const limitPosition =
    listValues.length - 1;

  const offsetPosition =
    listValues.length;

  const rowsResult = await db.query(
    `
      SELECT
        p.product_id,
        p.product_code,
        p.description AS product_description,
        p.barcode,

        pf.products_fiscal_id,
        pf.fiscal_classification_id,
        pf.version AS fiscal_version,

        fc.classification_name,
        fc.ncm_code,
        fc.cest_code,

        fp.fiscal_profile_id,
        fp.profile_name,

        CASE
          WHEN pf.products_fiscal_id IS NOT NULL
          THEN true
          ELSE false
        END AS fiscal_is_linked

      FROM public.products p

      LEFT JOIN ${TABLE} pf
        ON pf.product_code = p.product_code
       AND ${CURRENT_WHERE}

      LEFT JOIN ${FISCAL_CLASSIFICATION_V2_TABLE} fc
        ON fc.fiscal_classification_id =
           pf.fiscal_classification_id

      LEFT JOIN ${FISCAL_PROFILE_V2_TABLE} fp
        ON fp.fiscal_profile_id =
           fc.fiscal_profile_id

      ${whereSql}

      ${batchOrderBy(sort, dir)}

      LIMIT $${limitPosition}
      OFFSET $${offsetPosition}
    `,
    listValues
  );

  const total = Number(countResult.rows[0]?.total || 0);
  const linkedTotal = Number(countResult.rows[0]?.linked_total || 0);

  return {
    rows: rowsResult.rows,
    total,
    linked_total: linkedTotal,
    unlinked_total: Math.max(total - linkedTotal, 0),
  };
}

// ============================================================================
// CONSULTAR VÍNCULO FISCAL ATUAL
// ============================================================================

export async function getCurrent(productCode) {
  const normalizedProductCode = String(productCode ?? '').trim();
  if (!normalizedProductCode) {
    throw badRequest('productCode é obrigatório.');
  }

  const result = await db.query(
    `
      ${FULL_SELECT}
      WHERE pf.product_code = $1
        AND ${CURRENT_WHERE}
    `,
    [normalizedProductCode]
  );

  return result.rows[0] ?? null;
}
