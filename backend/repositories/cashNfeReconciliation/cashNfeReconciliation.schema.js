// ╔════════════════════════════════════════════════════════════════════╗
// ║ cashNfeReconciliation.schema.js — Saídas do Caixa x DF-e           ║
// ║ "cashNfeLinks"     — saída(s) do Caixa vinculadas à mão a uma NF-e ║
// ║                      da Gestão DF-e (N saídas ↔ 1 nota e vice-versa)║
// ║ "cashNfeIgnored"   — NF-e que não entra na conciliação (Ignorar)   ║
// ║ "cashNfeNoInvoice" — saída conferida "Sem nota"                    ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

let schemaReady = null;

export function ensureCashNfeSchema() {
  schemaReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS "cashNfeLinks" (
      id BIGSERIAL PRIMARY KEY,
      nfe_inbox_id INTEGER NOT NULL,
      cash_movement_id BIGINT NOT NULL,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (nfe_inbox_id, cash_movement_id)
    );

    CREATE INDEX IF NOT EXISTS "cashNfeLinks_movement_idx" ON "cashNfeLinks" (cash_movement_id);

    CREATE TABLE IF NOT EXISTS "cashNfeIgnored" (
      nfe_inbox_id INTEGER PRIMARY KEY,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "cashNfeNoInvoice" (
      cash_movement_id BIGINT PRIMARY KEY,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch((error) => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}
