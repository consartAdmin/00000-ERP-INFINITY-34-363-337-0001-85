// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsBudget.repository.js — controle de gasto dos anúncios  ║
// ║ public."marketingAdsSettings": configurações (ex.: teto diário).   ║
// ║ public."marketingAdsChangeLog": histórico de alterações enviadas   ║
// ║ às plataformas (orçamento, pausar/ativar), com quem e quando.      ║
// ║ Também guarda a conexão do Google Ads (token cifrado).             ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';

const TB_SETTINGS = 'public."marketingAdsSettings"';
const TB_LOG = 'public."marketingAdsChangeLog"';

let ready = null;

async function createTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TB_SETTINGS} (
      key         VARCHAR(60)  PRIMARY KEY,
      value       JSONB        NOT NULL DEFAULT '{}'::jsonb,
      updated_by  INTEGER,
      updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS ${TB_LOG} (
      id           BIGSERIAL    PRIMARY KEY,
      platform     VARCHAR(20)  NOT NULL,
      object_type  VARCHAR(20)  NOT NULL,
      object_id    VARCHAR(40)  NOT NULL,
      object_name  VARCHAR(300),
      action       VARCHAR(30)  NOT NULL,
      old_value    TEXT,
      new_value    TEXT,
      ok           BOOLEAN      NOT NULL DEFAULT true,
      error        TEXT,
      user_id      INTEGER,
      user_name    VARCHAR(200),
      created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS "marketingAdsChangeLog_created_idx" ON ${TB_LOG} (created_at DESC);
  `);
}

function ensureBudgetTables() {
  if (!ready) {
    ready = createTables().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const META_KEY = 'meta_budget';

/** { dailyCap: number|null } — teto da soma dos orçamentos diários ligados. */
export async function getMetaBudgetSettings() {
  await ensureBudgetTables();
  const { rows } = await pool.query(`SELECT value, updated_at FROM ${TB_SETTINGS} WHERE key = $1`, [META_KEY]);
  const v = rows[0]?.value || {};
  return {
    dailyCap: v.dailyCap > 0 ? Number(v.dailyCap) : null,
    updatedAt: rows[0]?.updated_at || null,
  };
}

export async function saveMetaBudgetSettings({ dailyCap }, userId) {
  await ensureBudgetTables();
  const value = { dailyCap: dailyCap > 0 ? Math.round(Number(dailyCap) * 100) / 100 : null };
  await pool.query(
    `INSERT INTO ${TB_SETTINGS} (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [META_KEY, JSON.stringify(value), userId],
  );
  return getMetaBudgetSettings();
}

export async function logChange(entry) {
  await ensureBudgetTables();
  await pool.query(
    `INSERT INTO ${TB_LOG}
       (platform, object_type, object_id, object_name, action, old_value, new_value, ok, error, user_id, user_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      entry.platform, entry.objectType, entry.objectId, entry.objectName?.slice(0, 300) || null,
      entry.action, entry.oldValue ?? null, entry.newValue ?? null,
      entry.ok !== false, entry.error || null, entry.userId || null, entry.userName?.slice(0, 200) || null,
    ],
  );
}

export async function listChanges({ platform, limit = 30 }) {
  await ensureBudgetTables();
  const { rows } = await pool.query(
    `SELECT l.id, l.object_type AS "objectType", l.object_id AS "objectId", l.object_name AS "objectName",
            l.action, l.old_value AS "oldValue", l.new_value AS "newValue", l.ok, l.error,
            l.user_id AS "userId", l.user_name AS "userName", l.created_at AS "createdAt"
       FROM ${TB_LOG} l
      WHERE l.platform = $1
      ORDER BY l.created_at DESC
      LIMIT $2`,
    [platform, Math.min(Math.max(Number(limit) || 30, 1), 200)],
  );
  return rows;
}

// ── Configurações genéricas (ex.: conexão Google Ads, estado do OAuth) ──

export async function getSetting(key) {
  await ensureBudgetTables();
  const { rows } = await pool.query(`SELECT value, updated_at FROM ${TB_SETTINGS} WHERE key = $1`, [key]);
  return rows[0] ? { value: rows[0].value || {}, updatedAt: rows[0].updated_at } : null;
}

export async function saveSetting(key, value, userId = null) {
  await ensureBudgetTables();
  await pool.query(
    `INSERT INTO ${TB_SETTINGS} (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(value || {}), userId],
  );
}

/** Apaga e devolve o valor (uso único, ex.: state do OAuth). */
export async function takeSetting(key) {
  await ensureBudgetTables();
  const { rows } = await pool.query(`DELETE FROM ${TB_SETTINGS} WHERE key = $1 RETURNING value, updated_at`, [key]);
  return rows[0] ? { value: rows[0].value || {}, updatedAt: rows[0].updated_at } : null;
}

/** Remove chaves antigas por prefixo (ex.: states de OAuth não usados). */
export async function purgeSettings(prefix, olderThanMinutes) {
  await ensureBudgetTables();
  await pool.query(
    `DELETE FROM ${TB_SETTINGS} WHERE key LIKE $1 AND updated_at < now() - make_interval(mins => $2)`,
    [`${prefix}%`, olderThanMinutes],
  );
}
