// ╔════════════════════════════════════════════════════════════════════╗
// ║ debtsChartAccount.repository.js — Plano de Contas do Compromisso   ║
// ║ Coluna public.debts.chart_account_id → "chartOfAccounts".id        ║
// ║ Usada como sugestão na Saída do Caixa do pagamento e copiada para  ║
// ║ as parcelas do Contas a Pagar.                                     ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_DEBTS } from './debts.constants.js';

let ready = null;

/** Cria a coluna uma vez por processo. Resolve true quando ela existe. */
export function ensureDebtChartAccountColumn() {
  if (!ready) {
    ready = (async () => {
      try {
        await pool.query(`ALTER TABLE ${TB_DEBTS} ADD COLUMN IF NOT EXISTS chart_account_id integer`);
      } catch (error) {
        console.error('[debtsChartAccount] ALTER TABLE falhou:', error?.message || error);
      }
      const { rows } = await pool.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_attribute
            WHERE attrelid = to_regclass($1) AND attname = 'chart_account_id' AND NOT attisdropped
         ) AS ok`,
        [TB_DEBTS]
      );
      const ok = Boolean(rows[0]?.ok);
      if (!ok) ready = null; // tenta de novo na próxima chamada
      return ok;
    })().catch((error) => {
      ready = null;
      console.error('[debtsChartAccount] ensure', error?.message || error);
      return false;
    });
  }
  return ready;
}

function toIdOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Grava o plano de contas só quando o corpo traz chart_account_id */
export async function setDebtChartAccount(id, body = {}, client = pool) {
  if (!Object.prototype.hasOwnProperty.call(body || {}, 'chart_account_id')) return;
  if (!(await ensureDebtChartAccountColumn())) return;
  await client.query(
    `UPDATE ${TB_DEBTS} SET chart_account_id = $1 WHERE id = $2`,
    [toIdOrNull(body.chart_account_id), id]
  );
}

/** Colunas para o SELECT do getById (NULL se a coluna não existir) */
export function chartAccountSelectSql(hasColumn, alias = TB_DEBTS) {
  if (!hasColumn) {
    return `NULL::integer AS chart_account_id,
        NULL::text AS chart_account_code,
        NULL::text AS chart_account_description,`;
  }
  return `chart_account_id,
        (SELECT coa.code::text FROM "chartOfAccounts" coa WHERE coa.id = ${alias}.chart_account_id) AS chart_account_code,
        (SELECT coa.description::text FROM "chartOfAccounts" coa WHERE coa.id = ${alias}.chart_account_id) AS chart_account_description,`;
}
