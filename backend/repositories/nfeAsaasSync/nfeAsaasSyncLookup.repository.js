// ╔══════════════════════════════════════════════════════════════════╗
// ║ nfeAsaasSyncLookup.repository.js — localiza cobranças            ║
// ║ findLocalLink (ponte local) e findRemotePayment (Asaas)          ║
// ╚══════════════════════════════════════════════════════════════════╝

import * as asaasApi from '../../repositories/asaas/asaas.index.js';
import { TB_BRIDGE } from './nfeAsaasSync.constants.js';

// ============================================================================
// LOCALIZAÇÃO / REUTILIZAÇÃO DE COBRANÇAS
// ============================================================================

export async function findLocalLink(client, externalReference) {
  const result = await client.query(
    `
      SELECT
        asa.accounts_receivable_id,
        asa.asaas_payment_id,
        asa.last_status,
        asa.raw
      FROM ${TB_BRIDGE} asa
      WHERE asa.raw->>'externalReference' = $1
      LIMIT 1
    `,
    [externalReference],
  );

  return result.rows[0] || null;
}

export async function findRemotePayment(externalReference) {
  const result = await asaasApi.listPayments({
    externalReference,
    limit: 1,
    offset: 0,
    sort: 'dueDate',
    order: 'asc',
  });

  return Array.isArray(result?.data) ? (result.data[0] || null) : null;
}

// Cobrança criada à mão no Asaas (tela Cobranças Asaas ou site do Asaas) para
// a mesma parcela: mesmo cliente, em aberto, descrição "NF-e 5777 - Parcela 001"
// e mesmo valor, ainda sem vínculo no ERP.
export async function findManualPayment(client, { asaasCustomerId, nfeNumber, sequence, value, documentLabel = 'NF-e' }) {
  const customer = String(asaasCustomerId || '').trim();
  const number = String(nfeNumber || '').trim();
  if (!customer || !number || number === 'SN') return null;

  const label = String(documentLabel || 'NF-e').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^\\s*${label}\\s+0*${number}\\s*-\\s*Parcela\\s+0*${Number(sequence) || 1}\\s*$`, 'i');
  const cents = (v) => Math.round(Number(v || 0) * 100);

  const found = [];
  for (const status of ['PENDING', 'OVERDUE']) {
    const result = await asaasApi.listPayments({ customer, status, limit: 100, offset: 0 });
    const data = Array.isArray(result?.data) ? result.data : [];
    found.push(...data.filter((p) => p?.id && !p.deleted
      && pattern.test(String(p.description || ''))
      && cents(p.value) === cents(value)));
  }
  if (!found.length) return null;

  const { rows } = await client.query(
    `SELECT asaas_payment_id FROM ${TB_BRIDGE} WHERE asaas_payment_id = ANY($1::text[])`,
    [found.map((p) => p.id)],
  );
  const linked = new Set(rows.map((r) => r.asaas_payment_id));
  return found.find((p) => !linked.has(p.id)) || null;
}
