// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsPayableMutation.repository.js — create / update / remove   ║
// ║ Tabela: public."accountsPayable"                                   ║
// ╚════════════════════════════════════════════════════════════════════╝

import { TB_FULL } from './accountsPayable.constants.js';
import { q, toNumber } from './accountsPayable.utils.js';
import { normalizeGroupKey } from './accountsPayable.groups.js';
import { onlyDigits } from '../../utils/boletoCode.js';
import { nextDocumentNumber } from '../../services/documentNumbering/documentNumbering.service.js';

/** Linha digitável só com dígitos ('' / inválida = null) */
export function normalizeDigitableLine(value) {
  const d = onlyDigits(value);
  return d.length >= 44 && d.length <= 48 ? d : null;
}

export async function create(payload) {
  const {
    supplier_id,
    invoice_number,
    issue_date,
    due_date,
    payment_date,
    payment_method_id,
    description,
    category_id,
    subcategory_id,
    document_number,
    total_value,
    amount_paid,
    status,
    notes,
    attachment_url,
    source_type,
    source_id,
    chart_account_id,
    document_type_id
  } = payload || {};

  const sql = `
    INSERT INTO ${TB_FULL} (
      supplier_id,
      invoice_number,
      issue_date,
      due_date,
      payment_date,
      payment_method_id,
      description,
      category_id,
      subcategory_id,
      document_number,
      total_value,
      amount_paid,
      status,
      notes,
      attachment_url,
      source_type,
      source_id,
      chart_account_id,
      document_type_id,
      group_override,
      digitable_line,
      created_at,
      updated_at
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15,
      $16, $17, $18,
      -- sem tipo informado, usa o padrão do fornecedor
      COALESCE($19::integer, (SELECT s.document_type_id FROM public.suppliers s WHERE s.supplier_id = $1::integer)),
      $20,
      $21,
      NOW(), NOW()
    )
    RETURNING *
  `;

  const params = [
    supplier_id,
    invoice_number || null,
    issue_date,
    due_date,
    payment_date || null,
    payment_method_id || null,
    description || null,
    category_id || null,
    subcategory_id || null,
    document_number || null,
    toNumber(total_value, 0),
    toNumber(amount_paid, 0),
    status || 'PENDING',
    notes || null,
    attachment_url || null,
    source_type || null,
    source_id ?? null,
    chart_account_id || null,
    Number(document_type_id) > 0 ? Number(document_type_id) : null,
    normalizeGroupKey(payload?.group_override),
    normalizeDigitableLine(payload?.digitable_line)
  ];

  // ⚙ Numeração: Nº do documento em branco (e sem NF-e) → próximo número
  if (!String(document_number ?? '').trim() && !String(invoice_number ?? '').trim()) {
    const generated = await nextDocumentNumber('ACCOUNTS_PAYABLE');
    if (generated) params[9] = generated;
  }

  const res = await q(sql, params);
  return res.rows[0];
}

export async function update(id, payload) {
  const {
    supplier_id,
    invoice_number,
    issue_date,
    due_date,
    payment_date,
    payment_method_id,
    description,
    category_id,
    subcategory_id,
    document_number,
    total_value,
    amount_paid,
    status,
    notes,
    attachment_url,
    chart_account_id,
    document_type_id
  } = payload || {};

  const sql = `
    UPDATE ${TB_FULL}
    SET
      supplier_id       = $1,
      invoice_number    = $2,
      issue_date        = $3,
      due_date          = $4,
      payment_date      = $5,
      payment_method_id = $6,
      description       = $7,
      category_id       = $8,
      subcategory_id    = $9,
      document_number   = $10,
      total_value       = $11,
      amount_paid       = $12,
      status            = $13,
      notes             = $14,
      attachment_url    = $15,
      chart_account_id  = CASE WHEN $17::boolean THEN $18::integer ELSE chart_account_id END,
      document_type_id  = CASE WHEN $19::boolean THEN $20::integer ELSE document_type_id END,
      group_override    = CASE WHEN $21::boolean THEN $22::varchar ELSE group_override END,
      digitable_line    = CASE WHEN $23::boolean THEN $24::varchar ELSE digitable_line END,
      updated_at        = NOW()
    WHERE id = $16
    RETURNING *
  `;

  const params = [
    supplier_id,
    invoice_number || null,
    issue_date,
    due_date,
    payment_date || null,
    payment_method_id || null,
    description || null,
    category_id || null,
    subcategory_id || null,
    document_number || null,
    toNumber(total_value, 0),
    toNumber(amount_paid, 0),
    status || 'PENDING',
    notes || null,
    attachment_url || null,
    id,
    // a conta só muda quando o payload traz o campo (telas antigas não apagam)
    Object.prototype.hasOwnProperty.call(payload || {}, 'chart_account_id'),
    chart_account_id || null,
    Object.prototype.hasOwnProperty.call(payload || {}, 'document_type_id'),
    Number(document_type_id) > 0 ? Number(document_type_id) : null,
    // grupo só muda quando o payload traz o campo ('' = volta ao automático)
    Object.prototype.hasOwnProperty.call(payload || {}, 'group_override'),
    normalizeGroupKey(payload?.group_override),
    // linha digitável só muda quando o payload traz o campo
    Object.prototype.hasOwnProperty.call(payload || {}, 'digitable_line'),
    normalizeDigitableLine(payload?.digitable_line)
  ];

  const res = await q(sql, params);
  if (!res.rowCount) return null;
  return res.rows[0];
}

/** Grava só a linha digitável (app Financeiro lê o código de barras pela câmera) */
export async function setDigitableLine(id, value) {
  const res = await q(
    `UPDATE ${TB_FULL} SET digitable_line = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
    [normalizeDigitableLine(value), id]
  );
  return res.rows[0] || null;
}

export async function remove(id) {
  const sql = `DELETE FROM ${TB_FULL} WHERE id = $1`;
  const res = await q(sql, [id]);
  return res.rowCount > 0;
}
