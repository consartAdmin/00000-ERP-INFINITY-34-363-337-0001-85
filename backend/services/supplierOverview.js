// ╔══════════════════════════════════════════════════════════════════════╗
// ║ supplierOverview.js — listas das abas do cadastro de fornecedor      ║
// ║ - Fiscal: Notas de Entrada com o CNPJ do fornecedor                  ║
// ║ - Classificações: produtos vinculados (productsSuppliers)            ║
// ║ - Financeiro: contas a pagar em aberto                               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import { ensureProductSuppliersReady } from './productSuppliersTab.js';

const DIGITS = (expr) => `regexp_replace(COALESCE(${expr}, ''), '\\D', '', 'g')`;

function httpError(message, status = 400) {
  return Object.assign(new Error(message), { status, statusCode: status });
}

async function loadSupplier(id) {
  const supplierId = Number(id);
  if (!Number.isInteger(supplierId) || supplierId <= 0) throw httpError('Fornecedor inválido.');
  const { rows } = await pool.query(
    `SELECT supplier_id, ${DIGITS('tax_id')} AS doc FROM public."suppliers" WHERE supplier_id = $1`,
    [supplierId],
  );
  if (!rows.length) throw httpError('Fornecedor não encontrado.', 404);
  return rows[0];
}

export async function listSupplierInboundInvoices(id, { limit = 100 } = {}) {
  const sup = await loadSupplier(id);
  if (!sup.doc) return [];
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const { rows } = await pool.query(
    `SELECT ii.inbound_id, ii.invoice_number, ii.series, ii.access_key,
            ii.issue_date, ii.status, ii.total_amount,
            -- XML/DANFE vêm da Gestão DF-e (nfeInbox) pela chave de acesso
            (SELECT ni.id FROM public."nfeInbox" ni
              WHERE ni.chave_nfe = ii.access_key
              ORDER BY ni.id DESC LIMIT 1) AS nfe_inbox_id
       FROM public."inboundInvoices" ii
      WHERE ${DIGITS('ii.issuer')} = $1
      ORDER BY ii.issue_date DESC NULLS LAST, ii.inbound_id DESC
      LIMIT $2`,
    [sup.doc, lim],
  );
  return rows;
}

export async function listSupplierProducts(id) {
  const sup = await loadSupplier(id);
  await ensureProductSuppliersReady();
  const { rows } = await pool.query(
    `SELECT ps.product_id AS product_code,
            p.description AS product_description,
            (p.supplier_id IS NOT NULL AND p.supplier_id = ps.supplier_id) AS is_primary,
            ps.source,
            COALESCE(NULLIF(TRIM(ps.supplier_product_code), ''), last.nf_product_code) AS supplier_product_code,
            last.unit_cost AS last_unit_cost,
            last.purchase_date AS last_purchase_date
       FROM public."productsSuppliers" ps
       LEFT JOIN public."products" p ON p.product_code = ps.product_id
       LEFT JOIN LATERAL (
         SELECT iii.nf_product_code,
                COALESCE(iii.final_unit_cost, iii.unit_price) AS unit_cost,
                COALESCE(ii.entry_date, ii.issue_date) AS purchase_date
           FROM public."inboundInvoiceItems" iii
           JOIN public."inboundInvoices" ii ON ii.inbound_id = iii.inbound_id
          WHERE ii.status = 'POSTED'
            AND iii.product_code = ps.product_id
            AND $2 <> ''
            AND ${DIGITS('ii.issuer')} = $2
          ORDER BY COALESCE(ii.entry_date, ii.issue_date) DESC NULLS LAST, ii.inbound_id DESC
          LIMIT 1
       ) last ON TRUE
      WHERE ps.supplier_id = $1 AND ps.is_active
      ORDER BY is_primary DESC, last.purchase_date DESC NULLS LAST, p.description
      LIMIT 500`,
    [sup.supplier_id, sup.doc || ''],
  );
  return rows;
}

export async function listSupplierOpenPayables(id) {
  const sup = await loadSupplier(id);
  const { rows } = await pool.query(
    `SELECT ap.id, ap.invoice_number, ap.document_number, ap.description,
            ap.due_date, ap.status, ap.total_value,
            GREATEST(COALESCE(ap.total_value, 0) - COALESCE(ap.amount_paid, 0), 0) AS balance,
            cdt.name AS document_type_name
       FROM public."accountsPayable" ap
       LEFT JOIN public."cashDocumentTypes" cdt ON cdt.id = ap.document_type_id
      WHERE ap.supplier_id = $1
        AND COALESCE(ap.status, 'PENDING') NOT IN ('PAID', 'CANCELED', 'CANCELLED')
      ORDER BY ap.due_date ASC NULLS LAST, ap.id
      LIMIT 300`,
    [sup.supplier_id],
  );
  return rows;
}
