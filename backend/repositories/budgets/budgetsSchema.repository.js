// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetsSchema.repository.js — ensureTables                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

// ----------------------------------------------------------------------
// Ensure tables
// ----------------------------------------------------------------------
export async function ensureTables() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query(DDL.budgets);
    await client.query(DDL.budget_items);
    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK');
    return { ok: false, error: String(err?.message || err) };
  } finally {
    client.release();
  }
}

// ----------------------------------------------------------------------
// Pedido de compra do cliente (NF-e xPed) no orçamento
// Roda no boot: BUDGET_SELECT já lê a coluna.
// ----------------------------------------------------------------------
export async function ensureBudgetCustomerOrderColumn() {
  await pool.query(`
    ALTER TABLE public."budgets"
      ADD COLUMN IF NOT EXISTS customer_order_number VARCHAR(15)
  `);
  // Por item: pedido (xPed) e item do pedido (nItemPed) do cliente
  await pool.query(`
    ALTER TABLE public."budgetsItems"
      ADD COLUMN IF NOT EXISTS customer_order_number VARCHAR(15),
      ADD COLUMN IF NOT EXISTS customer_order_item VARCHAR(6)
  `);
  return { ok: true };
}
