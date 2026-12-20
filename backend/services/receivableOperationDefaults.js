// ╔══════════════════════════════════════════════════════════════════════╗
// ║ receivableOperationDefaults.js — Financeiro por operação             ║
// ║ Plano de contas, tipo de documento e banco dos títulos do Contas a  ║
// ║ Receber gerados pelo orçamento/pedido (Venda Direta e NF-e).        ║
// ║ Configurado em ⚙ Parâmetros globais do orçamento                    ║
// ║ (budgetSettings.receivable_by_operation).                           ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
// Formato salvo:
// {
//   direct_sale: { chart_account_id, document_type_id, bank_account_id },
//   nfe_default: { chart_account_id, document_type_id, bank_account_id },
//   operations: { "<operation_type_id>": { chart_account_id, document_type_id, bank_account_id } }
// }

import pool from '../config/db.js';

const FIELDS = Object.freeze(['chart_account_id', 'document_type_id', 'bank_account_id']);

export const DIRECT_SALE_LABEL = 'Venda Direta';

function optionalId(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseJson(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }
  return typeof value === 'object' ? value : {};
}

function normalizeEntry(entry) {
  const src = entry && typeof entry === 'object' ? entry : {};
  const out = {};
  for (const field of FIELDS) out[field] = optionalId(src[field]);
  return out;
}

function hasAny(entry) {
  return FIELDS.some((field) => entry[field] != null);
}

export function normalizeReceivableByOperation(value) {
  const src = parseJson(value);
  const operations = {};
  const ops = src.operations && typeof src.operations === 'object' ? src.operations : {};

  for (const [key, entry] of Object.entries(ops)) {
    const id = optionalId(key);
    if (!id) continue;
    const normalized = normalizeEntry(entry);
    if (hasAny(normalized)) operations[String(id)] = normalized;
  }

  return {
    direct_sale: normalizeEntry(src.direct_sale),
    nfe_default: normalizeEntry(src.nfe_default),
    operations,
  };
}

// Valores que valem para um título: Venda Direta usa a linha própria;
// NF-e usa a linha da operação e, campo a campo, cai no "Nota Fiscal — padrão".
export function resolveReceivableDefaults(config, { operationTypeId, isDirectSale } = {}) {
  const cfg = normalizeReceivableByOperation(config);

  if (isDirectSale) return { ...cfg.direct_sale };

  const op = cfg.operations[String(optionalId(operationTypeId))] || {};
  const out = {};
  for (const field of FIELDS) out[field] = op[field] ?? cfg.nfe_default[field] ?? null;
  return out;
}

let schemaChecked = false;

async function loadConfig() {
  try {
    if (!schemaChecked) {
      await pool.query(`
        ALTER TABLE public."budgetSettings"
          ADD COLUMN IF NOT EXISTS receivable_by_operation jsonb NOT NULL DEFAULT '{}'::jsonb
      `);
      schemaChecked = true;
    }
    const { rows } = await pool.query(
      `SELECT receivable_by_operation FROM public."budgetSettings" WHERE setting_id = 1 LIMIT 1`,
    );
    return rows[0]?.receivable_by_operation || {};
  } catch (error) {
    console.warn('[RECEIVABLE DEFAULTS] parâmetros indisponíveis:', error?.message || error);
    return {};
  }
}

// Preenche no título só o que estiver vazio (o banco escolhido no pagamento
// do orçamento continua valendo). Nunca derruba a geração do título.
export async function applyReceivableOperationDefaults(client, arId, {
  operationTypeId = null,
  documentLabel = 'NF-e',
} = {}) {
  const id = optionalId(arId);
  if (!id) return null;

  try {
    const defaults = resolveReceivableDefaults(await loadConfig(), {
      operationTypeId,
      isDirectSale: String(documentLabel || '').trim() === DIRECT_SALE_LABEL,
    });
    if (!hasAny(defaults)) return defaults;

    // SAVEPOINT: chamado dentro da transação do título; um erro aqui não
    // pode abortar a transação (o título é gravado mesmo assim).
    await client.query('SAVEPOINT receivable_operation_defaults');
    try {
      await client.query(
        `
          UPDATE public."accountsReceivable"
             SET chart_account_id = COALESCE(chart_account_id, $2),
                 document_type_id = COALESCE(document_type_id, $3),
                 bank_account_id  = COALESCE(bank_account_id, $4)
           WHERE id = $1
        `,
        [id, defaults.chart_account_id, defaults.document_type_id, defaults.bank_account_id],
      );
      await client.query('RELEASE SAVEPOINT receivable_operation_defaults');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT receivable_operation_defaults').catch(() => {});
      throw error;
    }
    return defaults;
  } catch (error) {
    console.warn('[RECEIVABLE DEFAULTS] não aplicado:', { arId: id, error: error?.message || error });
    return null;
  }
}

export default {
  normalizeReceivableByOperation,
  resolveReceivableDefaults,
  applyReceivableOperationDefaults,
};
