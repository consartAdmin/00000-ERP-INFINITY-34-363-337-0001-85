// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsWrite.repository.js — create / update / remove         ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE } from './marketingAds.constants.js';
import { getById } from './marketingAdsQuery.repository.js';
import { ensureTable } from './marketingAdsSchema.repository.js';

const FIELDS = [
  'platform', 'campaign_name', 'channel', 'status', 'entry_date',
  'impressions', 'reach', 'clicks', 'cost', 'leads', 'conversations',
  'conversions', 'conv_value', 'notes', 'source',
];

export async function create(entry, userId = null) {
  await ensureTable();
  const cols = [...FIELDS, 'created_by', 'updated_by'];
  const values = [...FIELDS.map((f) => entry[f]), userId, userId];
  const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');

  const { rows } = await pool.query(
    `INSERT INTO ${TABLE} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING id`,
    values,
  );
  return getById(entry.platform, rows[0].id);
}

export async function update(id, entry, userId = null) {
  await ensureTable();
  const editable = FIELDS.filter((f) => f !== 'platform');
  const sets = editable.map((f, i) => `${f} = $${i + 1}`);
  const values = editable.map((f) => entry[f]);

  values.push(userId, entry.platform, id);
  const n = values.length;

  const { rowCount } = await pool.query(
    `UPDATE ${TABLE}
        SET ${sets.join(', ')}, updated_by = $${n - 2}, updated_at = now()
      WHERE platform = $${n - 1} AND id = $${n}`,
    values,
  );
  return rowCount ? getById(entry.platform, id) : null;
}

export async function remove(platform, id) {
  await ensureTable();
  const { rowCount } = await pool.query(
    `DELETE FROM ${TABLE} WHERE platform = $1 AND id = $2`,
    [platform, id],
  );
  return rowCount > 0;
}
