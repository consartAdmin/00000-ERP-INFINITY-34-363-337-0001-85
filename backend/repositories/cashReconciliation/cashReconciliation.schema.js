// ╔════════════════════════════════════════════════════════════════════╗
// ║ cashReconciliation.schema.js — Conciliação do extrato com o Caixa  ║
// ║ "bankStatementImports"  — cada arquivo importado                   ║
// ║ "bankStatementLines"    — linhas do extrato (FITID único por conta)║
// ║ "bankStatementMappings" — colunas do Excel/CSV lembradas por conta ║
// ║ "bankStatementCashChecked" — lançamento do Caixa marcado "Está     ║
// ║                              certo" (fora do extrato de propósito) ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

let schemaReady = null;

export function ensureReconciliationSchema() {
  schemaReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS "bankStatementImports" (
      id BIGSERIAL PRIMARY KEY,
      bank_account_id BIGINT NOT NULL,
      file_name TEXT NULL,
      format VARCHAR(10) NOT NULL,
      period_start DATE NOT NULL,
      period_end DATE NOT NULL,
      balance_end NUMERIC(14,2) NULL,
      lines_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS "bankStatementImports_account_idx"
      ON "bankStatementImports" (bank_account_id, period_end DESC);

    CREATE TABLE IF NOT EXISTS "bankStatementLines" (
      id BIGSERIAL PRIMARY KEY,
      import_id BIGINT NULL REFERENCES "bankStatementImports"(id) ON DELETE SET NULL,
      bank_account_id BIGINT NOT NULL,
      fitid VARCHAR(160) NOT NULL,
      line_date DATE NOT NULL,
      description TEXT NULL,
      document_number VARCHAR(80) NULL,
      amount NUMERIC(14,2) NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'PENDING',
      cash_movement_id BIGINT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT "bankStatementLines_fitid_uq" UNIQUE (bank_account_id, fitid)
    );

    CREATE INDEX IF NOT EXISTS "bankStatementLines_period_idx"
      ON "bankStatementLines" (bank_account_id, line_date);

    CREATE INDEX IF NOT EXISTS "bankStatementLines_movement_idx"
      ON "bankStatementLines" (cash_movement_id);

    CREATE TABLE IF NOT EXISTS "bankStatementMappings" (
      bank_account_id BIGINT PRIMARY KEY,
      mapping JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS "bankStatementCashChecked" (
      cash_movement_id BIGINT PRIMARY KEY,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `).catch((error) => {
    schemaReady = null;
    throw error;
  });

  return schemaReady;
}
