// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetsDirectSale.repository.js — Orçamento → VENDA DIRETA           ║
// ║ Finaliza o orçamento como venda sem NF-e: baixa estoque, registra    ║
// ║ movimentos, marca VENDA_DIRETA e gera contas a receber pelas formas  ║
// ║ de pagamento. Comprovante = PDF do orçamento "sem valor fiscal".     ║
// ║ Não mexe no fluxo Transformar em Pedido nem na emissão de NF-e.      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { debitBudgetStock } from '../../services/stockFromBudgetsService.js';
import { syncAuthorizedBudgetNfe } from '../nfeAsaasSync/nfeAsaasSync.index.js';

export const DIRECT_SALE_STATUS = 'VENDA_DIRETA';
export const DIRECT_SALE_LABEL = 'Venda Direta';

// Status que já encerraram o orçamento por outro caminho.
const BLOCKED_STATUSES = Object.freeze({
  VENDA_DIRETA: 'Este orçamento já foi finalizado como Venda Direta.',
  FATURADO: 'Este orçamento já foi faturado com NF-e.',
  FATURADA: 'Este orçamento já foi faturado com NF-e.',
  CONVERTIDO: 'Este orçamento já foi transformado em pedido.',
  CONVERTED: 'Este orçamento já foi transformado em pedido.',
  CANCELADO: 'Este orçamento está cancelado.',
  USO_CONSUMO: 'Este orçamento já foi finalizado como uso e consumo.',
});

export function directSaleNumber(budgetId) {
  return `VD-${Number(budgetId)}`;
}

function directSaleError(message, code, status = 409) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

let schemaReady = null;

export function ensureDirectSaleColumns() {
  if (!schemaReady) {
    schemaReady = pool.query(`
      ALTER TABLE public."budgets"
        ADD COLUMN IF NOT EXISTS direct_sale_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS direct_sale_by TEXT,
        ADD COLUMN IF NOT EXISTS direct_sale_received NUMERIC(14,2)
    `).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

// Usado por Salvar / Transformar em Pedido / Emitir NF-e / Excluir:
// orçamento finalizado como Venda Direta não volta a ser editado nem faturado.
export async function assertNotDirectSale(budgetId, db = pool, action = 'alterar') {
  const { rows } = await db.query(
    'SELECT status FROM public."budgets" WHERE budget_id = $1 LIMIT 1',
    [Number(budgetId)],
  );
  const status = String(rows[0]?.status || '').trim().toUpperCase();
  if (status === DIRECT_SALE_STATUS) {
    throw directSaleError(
      `Orçamento finalizado como Venda Direta (${directSaleNumber(budgetId)}). Não é possível ${action}.`,
      'BUDGET_DIRECT_SALE_LOCKED',
    );
  }
}

async function recordDirectSaleMovement(client, {
  budgetId,
  item,
  movement,
  userId,
}) {
  const productCode = String(
    movement?.product_code || item.product_code || '',
  ).trim();
  const qty = Number(movement?.qty || 0);
  if (!productCode || !(qty > 0)) return null;

  const stock = await client.query(
    `SELECT stock_qty FROM public."productsStock" WHERE product_stock_id = $1`,
    [movement.product_stock_id],
  );
  const newStock = Number(stock.rows[0]?.stock_qty || 0);

  const metadata = {
    source: 'budgetsDirectSale',
    budget_id: Number(budgetId),
    budget_item_id: Number(item.budget_item_id) || null,
    direct_sale_number: directSaleNumber(budgetId),
    stock_action: 'APPLY',
    ...(movement?.composite_of ? { composite_of: movement.composite_of } : {}),
  };

  const { rows } = await client.query(
    `INSERT INTO public."productMovements" (
       product_code, movement_type, origin_module, origin_table,
       origin_id, quantity, previous_stock, new_stock, unit,
       lot_code, notes, metadata, user_id
     ) VALUES ($1, 'SAIDA', 'budgets', 'budgets', $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
     RETURNING *`,
    [
      productCode,
      String(budgetId),
      qty,
      newStock + qty,
      newStock,
      String(item.unit_code || 'UN'),
      movement.row?.lot_code ?? null,
      `Baixa de estoque da Venda Direta ${directSaleNumber(budgetId)} (sem NF-e)`,
      JSON.stringify(metadata),
      userId == null ? null : String(userId),
    ],
  );
  return rows[0] || null;
}

export async function finishBudgetAsDirectSale(budgetId, { userId = null, received = null } = {}) {
  const id = Number(budgetId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw directSaleError('ID de orçamento inválido.', 'BAD_REQUEST', 400);
  }

  await ensureDirectSaleColumns();

  const client = await pool.connect();
  let stock = null;
  let budget = null;

  try {
    await client.query('BEGIN');

    const budgetResult = await client.query(
      `SELECT budget_id, status, customer_id, total_amount
         FROM public."budgets"
        WHERE budget_id = $1
        FOR UPDATE`,
      [id],
    );
    budget = budgetResult.rows[0];

    if (!budget) {
      throw directSaleError(`Orçamento ${id} não encontrado.`, 'NOT_FOUND', 404);
    }

    const status = String(budget.status || '').trim().toUpperCase();
    if (BLOCKED_STATUSES[status]) {
      throw directSaleError(BLOCKED_STATUSES[status], 'BUDGET_ALREADY_FINISHED');
    }

    if (!budget.customer_id) {
      throw directSaleError('Selecione o cliente antes de finalizar a Venda Direta.', 'BUDGET_WITHOUT_CUSTOMER', 422);
    }

    // NF-e autorizada (e não cancelada) para este orçamento → já é venda fiscal.
    const nfe = await client.query(
      `SELECT 1
         FROM public."budgetsNfeAttempts"
        WHERE budget_id = $1
          AND authorized_at IS NOT NULL
          AND cancelled_at IS NULL
        LIMIT 1`,
      [id],
    );
    if (nfe.rowCount) {
      throw directSaleError(
        'Este orçamento já tem NF-e autorizada. A Venda Direta é só para vendas sem nota.',
        'BUDGET_HAS_AUTHORIZED_NFE',
      );
    }

    const itemsResult = await client.query(
      `SELECT budget_item_id, product_code, quantity, conversion_factor,
              unit_code, lot_id
         FROM public."budgetsItems"
        WHERE budget_id = $1
        ORDER BY budget_item_id`,
      [id],
    );

    const items = itemsResult.rows.filter(
      (row) => String(row.product_code || '').trim() && Number(row.quantity) > 0,
    );
    if (!items.length) {
      throw directSaleError('O orçamento não possui itens para vender.', 'BUDGET_WITHOUT_ITEMS', 422);
    }

    // Baixa item a item (mesmo serviço da NF-e: unidade × fator, lote e,
    // quando houver, composição do produto industrializado).
    const movements = [];
    for (const item of items) {
      const sourceItem = {
        product_code: item.product_code,
        quantity: Number(item.quantity),
        conversion_factor: Number(item.conversion_factor) > 0 ? Number(item.conversion_factor) : 1,
        unit_code: item.unit_code || 'UN',
        lot_id: item.lot_id ?? null,
      };

      const result = await debitBudgetStock([sourceItem], { client });

      for (const movement of result.movements) {
        await recordDirectSaleMovement(client, { budgetId: id, item, movement, userId });
        movements.push({ ...movement, budget_item_id: item.budget_item_id, row: undefined });
      }
    }

    await client.query(
      `UPDATE public."budgets"
          SET status = $2,
              direct_sale_at = NOW(),
              direct_sale_by = $3,
              direct_sale_received = $4,
              updated_at = NOW()
        WHERE budget_id = $1`,
      [
        id,
        DIRECT_SALE_STATUS,
        userId == null ? null : String(userId),
        // Valor recebido (troco no ticket): só vale se cobrir o total.
        Number(received) > 0 && Number(received) >= Number(budget.total_amount || 0)
          ? Math.round(Number(received) * 100) / 100
          : null,
      ],
    );

    await client.query('COMMIT');
    stock = { ok: true, moved: movements.length, movements };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* mantém o erro original */ }
    throw error;
  } finally {
    client.release();
  }

  // Contas a receber (e boleto Asaas automático, se a forma pedir) depois do
  // COMMIT, igual à NF-e: uma falha aqui não desfaz a venda; volta como aviso.
  let receivables;
  try {
    receivables = await syncAuthorizedBudgetNfe({
      budgetId: id,
      nfeNumber: directSaleNumber(id),
      nfeKey: directSaleNumber(id),
      documentLabel: DIRECT_SALE_LABEL,
    });
  } catch (error) {
    console.error('[BUDGET DIRECT SALE][FINANCE][ERRO]', { budgetId: id, error: error?.message || error });
    receivables = { ok: false, error: error?.message || 'Falha ao gerar contas a receber.' };
  }

  return {
    ok: true,
    budget_id: id,
    status: DIRECT_SALE_STATUS,
    direct_sale_number: directSaleNumber(id),
    total_amount: Number(budget?.total_amount || 0),
    stock,
    receivables,
  };
}

export default {
  finishBudgetAsDirectSale,
  assertNotDirectSale,
  ensureDirectSaleColumns,
  directSaleNumber,
  DIRECT_SALE_STATUS,
};
