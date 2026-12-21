// ╔════════════════════════════════════════════════════════════════════╗
// ║ accountsReceivableCashMovement.repository.js — ENTRADA no caixa    ║
// ║ syncReceivableCashMovement → public."cashMoviments"                ║
// ╚════════════════════════════════════════════════════════════════════╝

import {
  TB,
  TB_BRIDGE,
  TB_CUSTOMERS,
  TB_BANK_ACCOUNTS,
  TB_CASH_DOCUMENT_TYPES,
  TB_CASH_MOVEMENTS,
  AR_CASH_MOVEMENT_START_DATE,
} from './accountsReceivable.constants.js';
import { accountBankSql, effectiveBankAccountIdSql } from './accountsReceivable.sql.js';
import { isReceivedStatus, toIsoDate, cut, money } from './accountsReceivable.utils.js';
import { loadReceivableFinancialAccounts } from '../../services/receivableOperationDefaults.js';

// Status do Asaas em que a cobrança foi paga (para tarifa e juros do raw)
const ASAAS_PAID_STATUSES = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

let feeSchemaChecked = false;

/** Coluna da SAÍDA da tarifa do Asaas, ligada ao título (1 por título). */
export async function ensureReceivableFeeSchema(executor) {
  if (feeSchemaChecked) return;
  await executor.query(`
    ALTER TABLE ${TB_CASH_MOVEMENTS}
      ADD COLUMN IF NOT EXISTS receivable_fee_for_id BIGINT NULL
  `);
  await executor.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_cashmoviments_receivable_fee_for_id
      ON ${TB_CASH_MOVEMENTS} (receivable_fee_for_id)
      WHERE receivable_fee_for_id IS NOT NULL
  `);
  feeSchemaChecked = true;
}

/**
 * Tarifa e juros de uma cobrança do Asaas paga (raw da ponte):
 * - tarifa = value - netValue (o título grava o líquido em amount_paid)
 * - juros/multa = value - originalValue (originalValue só vem quando o
 *   cliente pagou valor diferente do original)
 */
function asaasPaidBreakdown(raw, total) {
  const src = raw && typeof raw === 'object' ? raw : {};
  if (!ASAAS_PAID_STATUSES.has(String(src.status || '').toUpperCase())) return { fee: 0, interest: 0 };

  const value = money(src.value);
  const net = money(src.netValue);
  const original = money(src.originalValue);

  let fee = 0;
  // Só quando o título gravou o líquido desta cobrança (evita tarifa errada
  // em baixa manual ou valor editado)
  if (value > 0 && net > 0 && value > net && Math.abs(money(total + (value - net)) - value) < 0.02) {
    fee = money(value - net);
  }
  const interest = original > 0 && value > original ? money(value - original) : 0;
  return { fee, interest };
}

/* ===================================================================
   CAIXA — ENTRADA automática para contas recebidas
   Toda conta a receber recebida (manual ou Asaas) gera 1 movimentação
   em public."cashMoviments", vinculada por accounts_receivable_id
   (índice único ux_cashmoviments_accounts_receivable_id).
   - Estorno (deixa de estar recebida) → movimentação fica is_active = false
   - Contas já recebidas antes deste recurso não geram movimentação:
     cria quando a conta PASSA a recebida ou quando o recebimento é
     a partir de AR_CASH_MOVEMENT_START_DATE (permite reprocessar o Asaas)
   =================================================================== */

/**
 * Cria / reativa / desativa a ENTRADA de caixa de uma conta a receber.
 *
 * @param {object} executor  pool ou client (dentro de transação)
 * @param {number|string} accountId
 * @param {object} [opts]
 * @param {boolean} [opts.isTransition=false] a conta acabou de passar a recebida
 * @param {boolean} [opts.refresh=false] atualiza a movimentação já existente
 * @param {string}  [opts.movementDate] data/hora do recebimento (YYYY-MM-DDTHH:mm)
 * @param {object}  [opts.breakdown] { amount, interest, charges } do recebimento manual
 * @returns {Promise<{ action: string, id?: number }>}
 */
export async function syncReceivableCashMovement(executor, accountId, {
  isTransition = false,
  refresh = false,
  movementDate = null,
  breakdown = null,
} = {}) {
  const { rows: accountRows } = await executor.query(
    `
    SELECT
      ar.id,
      ar.status,
      ar.value,
      ar.amount_paid,
      ar.payment_date,
      ar.description,
      ar.invoice_number,
      ar.document_number,
      ar.category_id,
      ar.subcategory_id,
      ar.chart_account_id,
      COALESCE(
        NULLIF(TRIM(c.trade_name), ''),
        NULLIF(TRIM(c.legal_name), ''),
        asa.asaas_customer_name
      ) AS customer_name,
      ${accountBankSql('ba', 'asa')} AS bank_name,
      ${effectiveBankAccountIdSql('ar', 'asa')} AS effective_bank_account_id,
      dt.name AS document_type_name,
      asa.raw AS asaas_raw,
      (asa.id IS NOT NULL) AS is_asaas,
      -- título importado do Excel já recebido (histórico do sistema antigo):
      -- não gera ENTRADA no Caixa. to_jsonb não quebra se a coluna não existir.
      COALESCE((to_jsonb(ar)->>'excel_import_paid')::boolean, FALSE) AS excel_import_paid
    FROM ${TB} ar
    LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = ar.customer_id
    LEFT JOIN ${TB_BANK_ACCOUNTS} ba ON ba.id = ar.bank_account_id
    LEFT JOIN ${TB_CASH_DOCUMENT_TYPES} dt ON dt.id = ar.document_type_id
    LEFT JOIN LATERAL (
      SELECT b.id, b.asaas_customer_name, b.raw
      FROM ${TB_BRIDGE} b
      WHERE b.accounts_receivable_id = ar.id
      -- PIX vinculado a um título de boleto: a cobrança paga vale mais
      -- que o boleto cancelado
      ORDER BY (UPPER(COALESCE(b.last_status, '')) IN ('CANCELLED', 'DELETED')) ASC, b.id DESC
      LIMIT 1
    ) asa ON TRUE
    WHERE ar.id = $1
    `,
    [accountId]
  );

  const account = accountRows[0];
  if (!account) return { action: 'account-not-found' };

  const { rows: cashRows } = await executor.query(
    `
    SELECT id, is_active
    FROM ${TB_CASH_MOVEMENTS}
    WHERE accounts_receivable_id = $1
    FOR UPDATE
    `,
    [account.id]
  );
  const existing = cashRows[0] || null;

  // Estorno / cancelamento: desativa, mantendo o histórico
  if (!isReceivedStatus(account.status)) {
    // Histórico importado estornado: um novo recebimento já vai para o Caixa
    if (account.excel_import_paid) {
      await executor.query(`UPDATE ${TB} SET excel_import_paid = FALSE WHERE id = $1`, [account.id]);
    }
    await deactivateReceivableFee(executor, account.id);
    if (existing?.is_active) {
      await executor.query(
        `UPDATE ${TB_CASH_MOVEMENTS} SET is_active = FALSE, updated_at = now() WHERE id = $1`,
        [existing.id]
      );
      return { action: 'deactivated', id: Number(existing.id) };
    }
    return { action: 'none' };
  }

  // Recebido no sistema antigo (importado do Excel): o Caixa começa pelo
  // saldo de abertura, sem ENTRADA para o histórico
  if (account.excel_import_paid && !existing) return { action: 'skipped-imported-history' };

  // Asaas RECEIVED_IN_CASH chega com amount_paid = 0 → usa o valor da conta
  const total = money(Number(account.amount_paid) > 0 ? account.amount_paid : account.value);
  if (total <= 0) return { action: 'skipped-zero' };

  // Asaas: a tarifa sai do líquido (vira SAÍDA própria) e a ENTRADA fica
  // com o valor cheio pago pelo cliente
  const asaas = account.is_asaas ? asaasPaidBreakdown(account.asaas_raw, total) : { fee: 0, interest: 0 };
  const gross = money(total + asaas.fee);

  let amount = gross;
  let penalty = 0;
  let interest = 0;
  let charges = 0;
  if (breakdown) {
    penalty = money(breakdown.penalty);
    interest = money(breakdown.interest);
    charges = money(breakdown.charges);
    amount = breakdown.amount != null
      ? money(breakdown.amount)
      : money(gross - penalty - interest - charges);
    // Garante Total do caixa = valor recebido (cheio)
    if (amount < 0 || money(amount + penalty + interest + charges) !== gross) {
      amount = gross;
      penalty = 0;
      interest = 0;
      charges = 0;
    }
  } else if (asaas.interest > 0 && asaas.interest < gross) {
    interest = asaas.interest;
    amount = money(gross - interest);
  }

  const paymentDate = toIsoDate(account.payment_date);
  const movementTimestamp = movementDate
    ? String(movementDate).replace('T', ' ').slice(0, 19)
    : `${paymentDate || toIsoDate(new Date())} 00:00:00`;

  const notes = [
    `Recebimento conta a receber #${account.id}`,
    account.description ? `– ${String(account.description).trim()}` : '',
    account.is_asaas ? '(Asaas)' : '',
  ].filter(Boolean).join(' ');

  const values = [
    movementTimestamp,                                              // $1 movement_date
    cut(account.bank_name, 50) || (account.is_asaas ? 'ASAAS' : 'CAIXA'), // $2 cash_account
    amount,                                                         // $3 amount
    cut(account.document_type_name, 20) || (account.is_asaas ? 'BOLETO' : null), // $4
    cut(account.invoice_number || account.document_number || `CR-${account.id}`, 50), // $5
    cut(account.customer_name, 255),                                // $6 supplier_name
    notes,                                                          // $7 notes
    interest,                                                       // $8 interest_amount
    charges,                                                        // $9 fee_amount
    account.category_id != null ? String(account.category_id) : null,       // $10
    account.subcategory_id != null ? String(account.subcategory_id) : null, // $11
    account.chart_account_id ?? null,                               // $12
    account.id,                                                     // $13
    account.effective_bank_account_id ?? null,                      // $14 bank_account_id
    penalty,                                                        // $15 penalty_amount
  ];

  if (existing) {
    if (!refresh && existing.is_active) return { action: 'unchanged', id: Number(existing.id) };

    await executor.query(
      `
      UPDATE ${TB_CASH_MOVEMENTS}
      SET
        movement_date    = $1,
        movement_type    = 'ENTRADA',
        cash_account     = $2,
        amount           = $3,
        document_type    = $4,
        document_number  = $5,
        supplier_name    = $6,
        notes            = $7,
        penalty_amount   = $15,
        interest_amount  = $8,
        fee_amount       = $9,
        category         = $10,
        subcategory      = $11,
        chart_account_id = $12,
        bank_account_id  = $14,
        is_active        = TRUE,
        updated_at       = now()
      WHERE accounts_receivable_id = $13
      `,
      values
    );
    await syncReceivableFee(executor, account, asaas.fee, movementTimestamp);
    return { action: existing.is_active ? 'updated' : 'reactivated', id: Number(existing.id) };
  }

  const isNewReceipt =
    isTransition || (paymentDate && paymentDate >= AR_CASH_MOVEMENT_START_DATE);
  if (!isNewReceipt) return { action: 'skipped-before-start-date' };

  const { rows: inserted } = await executor.query(
    `
    INSERT INTO ${TB_CASH_MOVEMENTS} (
      movement_date, movement_type, cash_account, amount,
      document_type, document_number, supplier_name, notes,
      penalty_amount, interest_amount, fee_amount,
      category, subcategory, chart_account_id,
      accounts_receivable_id, bank_account_id, is_active
    ) VALUES (
      $1, 'ENTRADA', $2, $3,
      $4, $5, $6, $7,
      $15, $8, $9,
      $10, $11, $12,
      $13, $14, TRUE
    )
    ON CONFLICT (accounts_receivable_id) WHERE accounts_receivable_id IS NOT NULL
    DO NOTHING
    RETURNING id
    `,
    values
  );

  if (inserted[0]) {
    await syncReceivableFee(executor, account, asaas.fee, movementTimestamp);
    console.info('[AR:CAIXA] entrada criada', { accountId: account.id, cashMovementId: inserted[0].id, total });
    return { action: 'created', id: Number(inserted[0].id) };
  }
  return { action: 'already-exists' };
}


/* ===================================================================
   TARIFA DO ASAAS — SAÍDA própria ligada ao título
   (receivable_fee_for_id), no plano de contas "Tarifa do Asaas" do
   ⚙ Financeiro por operação. Erro aqui nunca derruba a ENTRADA.
   =================================================================== */
// SAVEPOINT só existe dentro de transação (client); com o pool roda direto
async function withSavepoint(executor, name, fn) {
  const inTransaction = typeof executor?.release === 'function';
  if (!inTransaction) return fn();
  await executor.query(`SAVEPOINT ${name}`);
  try {
    const result = await fn();
    await executor.query(`RELEASE SAVEPOINT ${name}`);
    return result;
  } catch (error) {
    await executor.query(`ROLLBACK TO SAVEPOINT ${name}`).catch(() => {});
    throw error;
  }
}

async function syncReceivableFee(executor, account, fee, movementTimestamp) {
  try {
    await withSavepoint(executor, 'ar_receivable_fee', async () => {
      await ensureReceivableFeeSchema(executor);
      if (!(fee > 0)) {
        await executor.query(
          `UPDATE ${TB_CASH_MOVEMENTS} SET is_active = FALSE, updated_at = now()
            WHERE receivable_fee_for_id = $1 AND is_active = TRUE`,
          [account.id],
        );
      } else {
        const accounts = await loadReceivableFinancialAccounts(executor);
        const params = [
          movementTimestamp,
          cut(account.bank_name, 50) || 'ASAAS',
          money(fee),
          cut(account.invoice_number || account.document_number || `CR-${account.id}`, 50),
          `Tarifa do Asaas – conta a receber #${account.id}`,
          accounts.asaas_fee?.id ?? null,
          account.id,
          account.effective_bank_account_id ?? null,
        ];
        await executor.query(
          `
          INSERT INTO ${TB_CASH_MOVEMENTS} (
            movement_date, movement_type, cash_account, amount,
            document_type, document_number, supplier_name, notes,
            penalty_amount, interest_amount, fee_amount,
            chart_account_id, receivable_fee_for_id, bank_account_id, is_active
          ) VALUES (
            $1, 'SAIDA', $2, $3,
            'TARIFA', $4, 'Asaas (tarifa)', $5,
            0, 0, 0,
            $6, $7, $8, TRUE
          )
          ON CONFLICT (receivable_fee_for_id) WHERE receivable_fee_for_id IS NOT NULL
          DO UPDATE SET
            movement_date    = EXCLUDED.movement_date,
            cash_account     = EXCLUDED.cash_account,
            amount           = EXCLUDED.amount,
            document_number  = EXCLUDED.document_number,
            notes            = EXCLUDED.notes,
            chart_account_id = COALESCE(EXCLUDED.chart_account_id, ${TB_CASH_MOVEMENTS}.chart_account_id),
            bank_account_id  = EXCLUDED.bank_account_id,
            is_active        = TRUE,
            updated_at       = now()
          `,
          params,
        );
      }
    });
  } catch (error) {
    console.warn('[AR:CAIXA] tarifa do Asaas não lançada:', { accountId: account.id, error: error?.message || error });
  }
}

async function deactivateReceivableFee(executor, accountId) {
  try {
    await withSavepoint(executor, 'ar_receivable_fee_off', async () => {
      await ensureReceivableFeeSchema(executor);
      await executor.query(
        `UPDATE ${TB_CASH_MOVEMENTS} SET is_active = FALSE, updated_at = now()
          WHERE receivable_fee_for_id = $1 AND is_active = TRUE`,
        [accountId],
      );
    });
  } catch (error) {
    console.warn('[AR:CAIXA] tarifa do Asaas não desativada:', { accountId, error: error?.message || error });
  }
}
