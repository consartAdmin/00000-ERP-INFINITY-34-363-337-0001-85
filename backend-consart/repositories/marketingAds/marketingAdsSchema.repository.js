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
