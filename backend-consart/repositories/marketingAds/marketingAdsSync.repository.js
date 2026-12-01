// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsSync.repository.js — upsert dos dados vindos das APIs  ║
// ║ Chave: (platform, external_campaign_id, entry_date)                ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE } from './marketingAds.constants.js';
import { ensureTable } from './marketingAdsSchema.repository.js';

const FIELDS = [
  'platform', 'external_campaign_id', 'campaign_name', 'channel', 'status', 'entry_date',
  'impressions', 'reach', 'clicks', 'cost', 'leads', 'conversations', 'conversions', 'conv_value', 'source',
];

const UPDATABLE = FIELDS.filter((f) => !['platform', 'external_campaign_id', 'entry_date'].includes(f));

/** Grava (insere ou atualiza) os registros numa transação. Retorna { inserted, updated }. */
export async function upsertExternal(rows, userId = null) {
  await ensureTable();
  if (!rows.length) return { inserted: 0, updated: 0 };

  const client = await pool.connect();
  let inserted = 0;
  let updated = 0;

  try {
    await client.query('BEGIN');

    for (const row of rows) {
      const values = [...FIELDS.map((f) => row[f]), userId];
      const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
      const { rows: res } = await client.query(
        `INSERT INTO ${TABLE} (${FIELDS.join(', ')}, created_by)
         VALUES (${placeholders})
         ON CONFLICT (platform, external_campaign_id, entry_date)
           WHERE external_campaign_id IS NOT NULL
         DO UPDATE SET ${UPDATABLE.map((f) => `${f} = EXCLUDED.${f}`).join(', ')},
                       updated_by = EXCLUDED.created_by,
                       updated_at = now()
         RETURNING (xmax = 0) AS inserted`,
        values,
      );
      if (res[0]?.inserted) inserted += 1;
      else updated += 1;
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  return { inserted, updated };
}
