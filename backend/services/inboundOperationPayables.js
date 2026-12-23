// ╔════════════════════════════════════════════════════════════════════╗
// ║ inboundOperationPayables.js — Operação da Nota de Entrada →        ║
// ║ Contas a Pagar                                                     ║
// ║ Leva o plano de contas, categoria, subcategoria, grupo e tipo de   ║
// ║ documento da operação (engrenagem das Entradas Fiscais) para os    ║
// ║ títulos gerados pelas parcelas da nota.                            ║
// ║ • campo vazio no título → recebe o valor da operação               ║
// ║ • trocou a operação → o que veio da operação anterior é trocado    ║
// ║   (só títulos em aberto); o que foi digitado à mão fica            ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import {
  ensureCostColumns,
  getCostSettings,
} from '../repositories/inboundInvoices/inboundCost.repository.js';
import {
  OPERATION_ID_FIELDS,
  effectiveOperationCode,
  findOperation,
} from '../public/inboundInvoices/js/inboundInvoices.operations.js';

const TB_AP = 'public."accountsPayable"';
const TB_INVOICES = 'public."inboundInvoices"';
const TB_INSTALLMENTS = 'public."inboundInvoiceInstallments"';

// coluna do título → chave na operação
const FIELD_MAP = [
  ...OPERATION_ID_FIELDS.map((f) => ({ column: f, key: f, cast: 'integer' })),
  { column: 'group_override', key: 'payable_group', cast: 'varchar' },
];

// Colunas do Contas a Pagar que existem neste banco (a Demo não tem document_type_id)
let apColumnsPromise = null;
function getPayableColumns() {
  apColumnsPromise ??= pool.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'accountsPayable'`
  ).then((r) => new Set(r.rows.map((row) => row.column_name)))
    .catch((err) => {
      apColumnsPromise = null;
      throw err;
    });
  return apColumnsPromise;
}

/**
 * Aplica a operação da nota aos títulos do Contas a Pagar das parcelas.
 * Nota sem operação gravada recebe a operação padrão dos parâmetros.
 * @param {number} inboundId
 * @param {{ previousCode?: string|null }} [opts] operação anterior (troca na edição)
 * @returns {Promise<{ operation: string|null, updated: number }>}
 */
export async function applyInboundOperationToPayables(inboundId, { previousCode } = {}) {
  const id = Number(inboundId);
  if (!Number.isSafeInteger(id) || id <= 0) return { operation: null, updated: 0 };

  await ensureCostColumns();
  const settings = await getCostSettings();

  const { rows } = await pool.query(
    `SELECT operation_code FROM ${TB_INVOICES} WHERE inbound_id = $1`,
    [id]
  );
  if (!rows[0]) return { operation: null, updated: 0 };

  const code = effectiveOperationCode(rows[0].operation_code, settings);

  // Grava a operação padrão na nota (a nota não muda se o padrão mudar depois).
  if (!rows[0].operation_code && code) {
    await pool.query(
      `UPDATE ${TB_INVOICES} SET operation_code = $2
        WHERE inbound_id = $1 AND operation_code IS NULL`,
      [id, code]
    );
  }

  const op = findOperation(settings, code);
  const prevCode = previousCode === undefined ? '' : effectiveOperationCode(previousCode, settings);
  const prev = prevCode && prevCode !== code ? findOperation(settings, prevCode) : null;
  if (!op && !prev) return { operation: code || null, updated: 0 };

  const apColumns = await getPayableColumns();
  const params = [id];
  const sets = [];
  for (const { column, key, cast } of FIELD_MAP) {
    if (!apColumns.has(column)) continue;
    const next = op?.[key] ?? null;
    const old = prev?.[key] ?? null;
    if (next == null && old == null) continue;
    params.push(next);
    const pNext = `$${params.length}::${cast}`;
    params.push(old);
    const pOld = `$${params.length}::${cast}`;
    sets.push(`${column} = CASE
        WHEN ap.${column} IS NULL THEN ${pNext}
        WHEN ap.status IS DISTINCT FROM 'PAID' AND ${pOld} IS NOT NULL AND ap.${column} = ${pOld} THEN ${pNext}
        ELSE ap.${column}
      END`);
  }
  if (!sets.length) return { operation: code || null, updated: 0 };

  const result = await pool.query(
    `UPDATE ${TB_AP} ap
        SET ${sets.join(',\n            ')},
            updated_at = NOW()
      WHERE (
              ap.source_type = 'INBOUND_INSTALLMENT'
              AND ap.source_id IN (SELECT inbound_installment_id FROM ${TB_INSTALLMENTS} WHERE inbound_id = $1)
            )
         OR ap.id IN (
              SELECT accounts_payable_id FROM ${TB_INSTALLMENTS}
               WHERE inbound_id = $1 AND accounts_payable_id IS NOT NULL
            )`,
    params
  );

  return { operation: code || null, updated: result.rowCount || 0 };
}

/** Versão que nunca derruba o fluxo da nota (só registra o erro). */
export async function applyInboundOperationSafe(inboundId, opts = {}) {
  try {
    return await applyInboundOperationToPayables(inboundId, opts);
  } catch (err) {
    console.warn('[INBOUND][OPERATION][PAYABLES]', { inboundId, message: err?.message || err });
    return { operation: null, updated: 0, error: err?.message || String(err) };
  }
}
