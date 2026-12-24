// ╔════════════════════════════════════════════════════════════════════╗
// ║ debtsQuery.repository.js — list / getById / getSummary             ║
// ║ Tabelas: public.debts, public.debt_payments                        ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { ensureCashCategoryColumns } from '../cashCategories/cashCategoryLink.repository.js';

// Categoria/Subcategoria do Caixa: NULL se as colunas ainda não existirem
const cashColumnsSql = ({ columns } = {}) => (columns
  ? 'cash_category_id,\n        cash_subcategory_id,'
  : 'NULL::integer AS cash_category_id,\n        NULL::integer AS cash_subcategory_id,');
import { TB_DEBTS, TB_PAYMENTS } from './debts.constants.js';
import { normalizeDate, normalizePaging } from './debts.utils.js';

// Filtros da tela (lista e totais do rodapé usam o mesmo WHERE)
function buildDebtsWhere(filters = {}) {
  const {
    q,
    status,
    debt_type,
    creditor_name,
    due_date_from,
    due_date_to,
    only_overdue,
    only_open
  } = filters;

  const where = [];
  const params = [];
  let p = 1;

  if (q) {
    // CNPJ/CPF digitado com ou sem máscara (11.222.333/0001-81) acha o documento do credor
    const qDigits = String(q).replace(/\D/g, '');
    const digitsSql = qDigits.length >= 3
      ? `OR REGEXP_REPLACE(COALESCE(creditor_document, ''), '\\D', '', 'g') LIKE $${p + 1}`
      : '';
    where.push(`
      (
        code ILIKE $${p}
        OR description ILIKE $${p}
        OR creditor_name ILIKE $${p}
        OR document_number ILIKE $${p}
        OR reference_number ILIKE $${p}
        ${digitsSql}
      )
    `);
    params.push(`%${String(q).trim()}%`);
    p++;
    if (digitsSql) {
      params.push(`%${qDigits}%`);
      p++;
    }
  }

  if (status) {
    where.push(`status = $${p}`);
    params.push(String(status).trim().toUpperCase());
    p++;
  }

  if (debt_type) {
    where.push(`debt_type = $${p}`);
    params.push(String(debt_type).trim());
    p++;
  }

  if (creditor_name) {
    where.push(`creditor_name ILIKE $${p}`);
    params.push(`%${String(creditor_name).trim()}%`);
    p++;
  }

  if (due_date_from) {
    where.push(`due_date >= $${p}`);
    params.push(normalizeDate(due_date_from));
    p++;
  }

  if (due_date_to) {
    where.push(`due_date <= $${p}`);
    params.push(normalizeDate(due_date_to));
    p++;
  }

  if (String(only_overdue) === 'true') {
    where.push(`due_date < CURRENT_DATE AND open_amount > 0`);
  }

  if (String(only_open) === 'true') {
    where.push(`open_amount > 0`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  return { whereSql, params, nextParam: p };
}

export async function list(filters = {}) {
  const cashColumns = cashColumnsSql(await ensureCashCategoryColumns(TB_DEBTS));
  const {
    page = 1,
    limit = 20
  } = filters;

  const { safePage, safeLimit, offset } = normalizePaging(page, limit);

  const { whereSql, params, nextParam: p } = buildDebtsWhere(filters);

  const countRes = await pool.query(
    `
      SELECT COUNT(*)::int AS total
      FROM ${TB_DEBTS}
      ${whereSql}
    `,
    params
  );

  const total = countRes.rows[0]?.total || 0;

  params.push(safeLimit, offset);

  const rowsRes = await pool.query(
    `
      SELECT
        id,
        code,
        description,
        creditor_name,
        creditor_document,
        debt_type,
        category,
        ${cashColumns}
        cost_center,
        company_name,
        document_number,
        reference_number,
        issue_date,
        due_date,
        agreement_closed_at,
        first_installment_due_at,
        competence_month,
        competence_year,
        original_amount,
        interest_amount,
        fine_amount,
        discount_amount,
        updated_amount,
        paid_amount,
        open_amount,
        status,
        notes,
        is_installment,
        parent_debt_id,
        installment_number,
        installment_total,
        created_at,
        updated_at
      FROM ${TB_DEBTS}
      ${whereSql}
      ORDER BY
        CASE WHEN open_amount > 0 THEN 0 ELSE 1 END,
        due_date ASC NULLS LAST,
        id DESC
      LIMIT $${p} OFFSET $${p + 1}
    `,
    params
  );

  return {
    page: safePage,
    limit: safeLimit,
    total,
    pages: Math.ceil(total / safeLimit),
    rows: rowsRes.rows
  };
}

export async function getById(id) {
  const cashColumns = cashColumnsSql(await ensureCashCategoryColumns(TB_DEBTS));
  const res = await pool.query(
    `
      SELECT
        id,
        code,
        description,
        creditor_name,
        creditor_document,
        debt_type,
        category,
        ${cashColumns}
        cost_center,
        company_name,
        document_number,
        reference_number,
        issue_date,
        due_date,
        agreement_closed_at,
        first_installment_due_at,
        competence_month,
        competence_year,
        original_amount,
        interest_amount,
        fine_amount,
        discount_amount,
        updated_amount,
        paid_amount,
        open_amount,
        status,
        notes,
        is_installment,
        parent_debt_id,
        installment_number,
        installment_total,
        created_at,
        updated_at
      FROM ${TB_DEBTS}
      WHERE id = $1
      LIMIT 1
    `,
    [id]
  );

  return res.rows[0] || null;
}

export async function getSummary(filters = {}) {
  // Mesmos filtros da lista (pesquisa, status, tipo, credor, vencimento, só abertos/vencidos)
  const { whereSql, params } = buildDebtsWhere(filters);

  const res = await pool.query(
    `
      WITH base AS (
        SELECT
          d.*,
          COALESCE(NULLIF(d.installment_total, 0), 1) AS total_parcelas,
          COALESCE(d.first_installment_due_at, d.due_date) AS primeira_parcela,
          COALESCE(NULLIF(d.due_day, 0), 31) AS dia_vencimento
        FROM ${TB_DEBTS} d
        ${whereSql}
      ),

      parcelas AS (
        SELECT
          b.id AS debt_id,
          gs.parcela AS installment_number,

          (
            DATE_TRUNC('month', b.primeira_parcela)
            + ((gs.parcela - 1) * INTERVAL '1 month')
            + (
              LEAST(
                b.dia_vencimento,
                EXTRACT(
                  DAY FROM (
                    DATE_TRUNC('month', b.primeira_parcela)
                    + ((gs.parcela) * INTERVAL '1 month')
                    - INTERVAL '1 day'
                  )
                )::int
              ) - 1
            ) * INTERVAL '1 day'
          )::date AS installment_due_date,

          ROUND((b.original_amount / b.total_parcelas)::numeric, 2) AS installment_amount,

          EXISTS (
            SELECT 1
            FROM ${TB_PAYMENTS} p
            WHERE p.debt_id = b.id
              AND p.installment_number = gs.parcela
          ) AS is_paid
        FROM base b
        CROSS JOIN LATERAL generate_series(1, b.total_parcelas) AS gs(parcela)
      )

      SELECT
        COUNT(*)::int AS total_debts,

        COALESCE(SUM(b.original_amount), 0)::numeric(14,2) AS total_original,
        COALESCE(SUM(b.updated_amount), 0)::numeric(14,2) AS total_updated,
        COALESCE(SUM(b.paid_amount), 0)::numeric(14,2) AS total_paid,
        COALESCE(SUM(b.open_amount), 0)::numeric(14,2) AS total_open,

        COALESCE((
          SELECT SUM(p.installment_amount)
          FROM parcelas p
          WHERE p.installment_due_date < CURRENT_DATE
            AND p.is_paid = false
        ), 0)::numeric(14,2) AS total_overdue,

        COALESCE((
          SELECT SUM(p.installment_amount)
          FROM parcelas p
          WHERE p.installment_due_date = CURRENT_DATE
            AND p.is_paid = false
        ), 0)::numeric(14,2) AS due_today,

        COALESCE(SUM(b.paid_amount), 0)::numeric(14,2) AS total_fully_paid,

        COUNT(*) FILTER (WHERE b.open_amount > 0)::int AS count_open,
        COUNT(*) FILTER (WHERE b.status = 'PARCIAL')::int AS count_partial,
        COUNT(*) FILTER (WHERE b.open_amount <= 0)::int AS count_paid,

        COALESCE((
          SELECT COUNT(*)
          FROM parcelas p
          WHERE p.installment_due_date < CURRENT_DATE
            AND p.is_paid = false
        ), 0)::int AS count_overdue

      FROM base b
    `,
    params
  );

  return res.rows[0];
}
