// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotions.schema.js — Painel de Promoções (DDL)             ║
// ║ Tabelas:                                                             ║
// ║   public."productsPromotions"         uma linha por promoção         ║
// ║   public."productsPromotionsSettings" parâmetros (linha única id=1)  ║
// ║ Criadas na primeira chamada da API (ensurePromotionsSchema).         ║
// ║                                                                      ║
// ║ Situação da promoção (calculada, não gravada):                       ║
// ║   ENDED     ended_at preenchido ou ends_at < hoje                    ║
// ║   SCHEDULED starts_at > hoje                                         ║
// ║   ACTIVE    no período                                               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

export const TB_PROMOTIONS = 'public."productsPromotions"';
export const TB_PROMO_SETTINGS = 'public."productsPromotionsSettings"';

export const TB_PRODUCTS = 'public."products"';
export const TB_GROUPS = 'public."productsGroups"';
export const TB_STOCK = 'public."productsStock"';
export const TB_LOTS = 'public."productsStockLots"';
export const TB_PRICES = 'public."productsPrices"';

export const DEFAULT_SETTINGS = Object.freeze({
  min_margin_pct: 10,
  stale_days: 90,
  expiring_days: 60,
  ending_soon_days: 7,
});

let ensured = null;

async function createSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TB_PROMOTIONS} (
      promotion_id   BIGSERIAL PRIMARY KEY,
      product_code   VARCHAR(50) NOT NULL,
      discount_type  VARCHAR(10) NOT NULL DEFAULT 'PERCENT',
      discount_value NUMERIC(14,4) NOT NULL DEFAULT 0,
      regular_price  NUMERIC(14,2) NULL,
      promo_price    NUMERIC(14,2) NOT NULL,
      starts_at      DATE NOT NULL DEFAULT CURRENT_DATE,
      ends_at        DATE NULL,
      reason         VARCHAR(30) NULL,
      notes          TEXT NULL,
      ended_at       TIMESTAMP WITHOUT TIME ZONE NULL,
      user_id        INTEGER NULL,
      created_at     TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT ck_products_promotions_type CHECK (discount_type IN ('PERCENT', 'FIXED')),
      CONSTRAINT ck_products_promotions_price CHECK (promo_price >= 0),
      CONSTRAINT ck_products_promotions_dates CHECK (ends_at IS NULL OR ends_at >= starts_at)
    );

    CREATE INDEX IF NOT EXISTS idx_products_promotions_code
      ON ${TB_PROMOTIONS} (product_code);
    CREATE INDEX IF NOT EXISTS idx_products_promotions_open
      ON ${TB_PROMOTIONS} (starts_at, ends_at) WHERE ended_at IS NULL;

    CREATE TABLE IF NOT EXISTS ${TB_PROMO_SETTINGS} (
      settings_id      SMALLINT PRIMARY KEY DEFAULT 1,
      min_margin_pct   NUMERIC(6,2) NOT NULL DEFAULT ${DEFAULT_SETTINGS.min_margin_pct},
      stale_days       INTEGER NOT NULL DEFAULT ${DEFAULT_SETTINGS.stale_days},
      expiring_days    INTEGER NOT NULL DEFAULT ${DEFAULT_SETTINGS.expiring_days},
      ending_soon_days INTEGER NOT NULL DEFAULT ${DEFAULT_SETTINGS.ending_soon_days},
      user_id          INTEGER NULL,
      updated_at       TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT ck_products_promotions_settings_single CHECK (settings_id = 1)
    );

    INSERT INTO ${TB_PROMO_SETTINGS} (settings_id) VALUES (1)
    ON CONFLICT (settings_id) DO NOTHING;
  `);

  // products.is_promotional nasce no boot (ensureProductsFamiliesTable);
  // repetido aqui para a tela não quebrar se o boot ainda não rodou.
  await pool.query(`
    ALTER TABLE ${TB_PRODUCTS} ADD COLUMN IF NOT EXISTS is_promotional BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

export function ensurePromotionsSchema() {
  if (!ensured) {
    ensured = createSchema().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
}

export default { ensurePromotionsSchema };
