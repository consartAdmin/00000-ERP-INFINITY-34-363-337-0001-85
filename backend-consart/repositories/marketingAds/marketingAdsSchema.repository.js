// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsSchema.repository.js — ensureTable (idempotente)       ║
// ║ Tabela: public."marketingAdsEntries"                               ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE } from './marketingAds.constants.js';

let ready = null;

async function createTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      id            BIGSERIAL      PRIMARY KEY,
      platform      VARCHAR(20)    NOT NULL,
      campaign_name VARCHAR(200)   NOT NULL,
      channel       VARCHAR(40)    NOT NULL DEFAULT 'OTHER',
      status        VARCHAR(20)    NOT NULL DEFAULT 'ENABLED',
      entry_date    DATE           NOT NULL,
      impressions   BIGINT         NOT NULL DEFAULT 0,
      reach         BIGINT         NOT NULL DEFAULT 0,
      clicks        BIGINT         NOT NULL DEFAULT 0,
      cost          NUMERIC(14,2)  NOT NULL DEFAULT 0,
      leads         INTEGER        NOT NULL DEFAULT 0,
      conversions   NUMERIC(14,2)  NOT NULL DEFAULT 0,
      conv_value    NUMERIC(14,2)  NOT NULL DEFAULT 0,
      notes         TEXT,
      source        VARCHAR(20)    NOT NULL DEFAULT 'manual',
      created_by    BIGINT,
      updated_by    BIGINT,
      created_at    TIMESTAMPTZ    NOT NULL DEFAULT now(),
      updated_at    TIMESTAMPTZ    NOT NULL DEFAULT now()
    );
  `);

  // Lançamentos importados das APIs (Meta, ...) guardam o id da campanha na
  // plataforma; o índice único evita duplicar campanha/dia ao sincronizar.
  await pool.query(`
    ALTER TABLE ${TABLE}
      ADD COLUMN IF NOT EXISTS external_campaign_id VARCHAR(60),
      ADD COLUMN IF NOT EXISTS conversations INTEGER NOT NULL DEFAULT 0;
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS "marketingAdsEntries_external_uq"
      ON ${TABLE} (platform, external_campaign_id, entry_date)
      WHERE external_campaign_id IS NOT NULL;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS "marketingAdsEntries_platform_date_idx"
      ON ${TABLE} (platform, entry_date DESC);
  `);
}

/** Cria a tabela uma única vez por processo (as próximas chamadas reaproveitam a promise). */
export function ensureTable() {
  if (!ready) {
    ready = createTable().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
