// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsPayableQuery.repository.js — list / getById / getBySource  ║
// ║ Tabela: public."accountsPayable"                                   ║
// ╚════════════════════════════════════════════════════════════════════╝

import { SCHEMA, TB_FULL, TB_ATTACH } from './accountsPayable.constants.js';
import { q } from './accountsPayable.utils.js';
import { parseOrder, effectiveStatusSql } from './accountsPayable.sql.js';
import { payableGroupSql, parseGroups } from './accountsPayable.groups.js';

const GROUP_SQL = payableGroupSql();
const EFFECTIVE_STATUS_SQL = effectiveStatusSql('ap');

const BASE_JOINS = `
    LEFT JOIN ${SCHEMA}.suppliers s
      ON s.supplier_id = ap.supplier_id
    LEFT JOIN ${SCHEMA}."paymentMethods" pm
      ON pm."paymentMethods_id" = ap.payment_method_id
    LEFT JOIN ${SCHEMA}."cashCategories" ec
      ON ec.id = ap.category_id
    LEFT JOIN ${SCHEMA}."cashSubcategories" esc
      ON esc.id = ap.subcategory_id
    LEFT JOIN ${SCHEMA}."cashCategories" sc
      ON sc.id = s.cash_category_id
    LEFT JOIN ${SCHEMA}."chartOfAccounts" coa
      ON coa.id = ap.chart_account_id
`;

export async function list({
  page = 1,
  pageSize = 20,
  search,
  status,
  supplierId,
  fromDueDate,
  toDueDate,
  month,
  year,
  groups,
  orderBy
} = {}) {
  const limit = Math.max(1, Math.min(Number(pageSize) || 20, 200));
  const currentPage = Math.max(1, Number(page) || 1);
  const offset = (currentPage - 1) * limit;

  const where = [];
  const params = [];
  let idx = 1;

  if (search) {
    // CNPJ/CPF do fornecedor digitado com ou sem máscara
    const searchDigits = String(search).replace(/\D/g, '');
    const digitsSql = searchDigits.length >= 3
      ? `OR REGEXP_REPLACE(COALESCE(s.tax_id, ''), '\\D', '', 'g') LIKE $${idx + 1}`
      : '';
    where.push(`(
      ap.invoice_number     ILIKE $${idx}
      OR ap.description     ILIKE $${idx}
      OR s.name             ILIKE $${idx}
      OR ap.document_number ILIKE $${idx}
      OR ap.notes           ILIKE $${idx}
      ${digitsSql}
    )`);
    params.push(`%${String(search).trim()}%`);
    idx++;
    if (digitsSql) {
      params.push(`%${searchDigits}%`);
      idx++;
    }
  }

  if (status) {
    // Filtro Situação segue o mesmo status mostrado na coluna
    where.push(`${EFFECTIVE_STATUS_SQL} = $${idx}`);
    params.push(String(status).trim().toUpperCase());
    idx++;
  }

  if (supplierId != null && supplierId !== '') {
    where.push(`ap.supplier_id = $${idx}`);
    params.push(Number(supplierId));
    idx++;
  }

  if (fromDueDate) {
    where.push(`ap.due_date >= $${idx}`);
    params.push(fromDueDate);
    idx++;
  }

  if (toDueDate) {
    where.push(`ap.due_date <= $${idx}`);
    params.push(toDueDate);
    idx++;
  }

  if (month != null && month !== '') {
    where.push(`EXTRACT(MONTH FROM ap.due_date)::int = $${idx}`);
    params.push(Number(month));
    idx++;
  }

  if (year != null && year !== '') {
    where.push(`EXTRACT(YEAR FROM ap.due_date)::int = $${idx}`);
    params.push(Number(year));
    idx++;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const orderSql = parseOrder(orderBy);

  // Grupo resolvido numa subconsulta para o filtro e a contagem por grupo
  const baseFrom = `
    FROM (
      SELECT ap.*, ${GROUP_SQL} AS payable_group,
             ${EFFECTIVE_STATUS_SQL} AS effective_status,
             s.name   AS supplier_name,
             s.tax_id AS supplier_tax_id,
             pm.name  AS payment_method_name,
             ec.name  AS category_name,
             esc.name AS subcategory_name,
             coa.code AS chart_account_code,
             coa.description AS chart_account_description
      FROM ${TB_FULL} ap
      ${BASE_JOINS}
      ${whereSql}
    ) ap
  `;

  const groupList = parseGroups(groups);
  const groupWhere = groupList.length ? `WHERE ap.payable_group = ANY($${idx}::text[])` : '';
  const listParams = groupList.length ? [...params, groupList] : params;

  // Contagem e somas de todos os títulos do filtro, não só da página
  const countSql = `
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(ap.total_value), 0) AS total_value,
      COALESCE(SUM(ap.amount_paid), 0) AS amount_paid,
      COALESCE(SUM(COALESCE(ap.balance, COALESCE(ap.total_value, 0) - COALESCE(ap.amount_paid, 0))), 0) AS balance
    ${baseFrom}
    ${groupWhere}
  `;

  const groupCountSql = `
    SELECT ap.payable_group, COUNT(*)::integer AS total
    ${baseFrom}
    GROUP BY ap.payable_group
  `;

  const dataSql = `
    SELECT
      ap.*,
      COALESCE(att.attachments_count, 0) AS attachments_count
    ${baseFrom}
    LEFT JOIN (
      SELECT account_payable_id, COUNT(*)::integer AS attachments_count
      FROM ${TB_ATTACH}
      WHERE is_active = TRUE
      GROUP BY account_payable_id
    ) att
      ON att.account_payable_id = ap.id
    ${groupWhere}
    ${orderSql}
    LIMIT ${limit} OFFSET ${offset}
  `;

  const [countRes, dataRes, groupRes] = await Promise.all([
    q(countSql, listParams),
    q(dataSql, listParams),
    q(groupCountSql, params)
  ]);

  const groupCounts = {};
  for (const r of groupRes.rows) groupCounts[r.payable_group] = r.total;

  const summary = countRes.rows[0] || {};
  const total = Number(summary.total || 0);

  return {
    ok: true,
    total,
    page: currentPage,
    pageSize: limit,
    groupCounts,
    totals: {
      total_value: Number(summary.total_value || 0),
      amount_paid: Number(summary.amount_paid || 0),
      balance: Number(summary.balance || 0),
    },
    // stored_status = gravado no banco; status = o que a tela mostra
    rows: dataRes.rows.map((row) => ({
      ...row,
      stored_status: row.status,
      status: row.effective_status
    }))
  };
}

export async function getById(id) {
  const sql = `
    SELECT
      ap.*,
      s.name   AS supplier_name,
      pm.name  AS payment_method_name,
      ec.name  AS category_name,
      esc.name AS subcategory_name,
      coa.code AS chart_account_code,
      coa.description AS chart_account_description,
      ${GROUP_SQL} AS payable_group,
      COALESCE(att.attachments_count, 0) AS attachments_count
    FROM ${TB_FULL} ap
    ${BASE_JOINS}
    LEFT JOIN (
      SELECT account_payable_id, COUNT(*)::integer AS attachments_count
      FROM ${TB_ATTACH}
      WHERE is_active = TRUE
      GROUP BY account_payable_id
    ) att
      ON att.account_payable_id = ap.id
    WHERE ap.id = $1
  `;

  const res = await q(sql, [id]);
  if (!res.rowCount) return null;
  return res.rows[0];
}

export async function getBySource(source_type, source_id) {
  const sql = `
    SELECT *
    FROM ${TB_FULL}
    WHERE source_type = $1
      AND source_id = $2
    LIMIT 1
  `;

  const res = await q(sql, [source_type, source_id]);
  return res.rows[0] || null;
}
