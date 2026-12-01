// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsQuery.repository.js — list / getById / summary         ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE } from './marketingAds.constants.js';
import { normalizeDate } from './marketingAds.sanitizers.js';
import { ensureTable } from './marketingAdsSchema.repository.js';

// Nomes em camelCase: a tela (e o googleAdsDashboard antigo) leem assim.
const SELECT_COLUMNS = `
  id,
  platform,
  campaign_name                    AS "campaignName",
  channel,
  status,
  to_char(entry_date, 'YYYY-MM-DD') AS "date",
  impressions::float8              AS impressions,
  reach::float8                    AS reach,
  clicks::float8                   AS clicks,
  cost::float8                     AS cost,
  leads,
  conversations,
  conversions::float8              AS conversions,
  conv_value::float8               AS "convValue",
  notes,
  source,
  created_at                       AS "createdAt",
  updated_at                       AS "updatedAt"
`;

function buildWhere({ platform, date_from, date_to, campaign, status }) {
  const where = [];
  const params = [];

  if (platform) {
    params.push(platform);
    where.push(`platform = $${params.length}`);
  }
  const from = normalizeDate(date_from);
  if (from) {
    params.push(from);
    where.push(`entry_date >= $${params.length}`);
  }
  const to = normalizeDate(date_to);
  if (to) {
    params.push(to);
    where.push(`entry_date <= $${params.length}`);
  }
  if (campaign) {
    params.push(String(campaign).trim());
    where.push(`campaign_name = $${params.length}`);
  }
  if (status) {
    params.push(String(status).trim().toUpperCase());
    where.push(`status = $${params.length}`);
  }

  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function list(platform, filters = {}) {
  await ensureTable();
  const { sql, params } = buildWhere({ ...filters, platform });
  const { rows } = await pool.query(
    `SELECT ${SELECT_COLUMNS} FROM ${TABLE} ${sql} ORDER BY entry_date DESC, id DESC LIMIT 5000`,
    params,
  );
  return rows;
}

export async function getById(platform, id) {
  await ensureTable();
  const { rows } = await pool.query(
    `SELECT ${SELECT_COLUMNS} FROM ${TABLE} WHERE platform = $1 AND id = $2`,
    [platform, id],
  );
  return rows[0] || null;
}

/** Totais por plataforma no período (resumo consolidado do topo da tela). */
export async function summary(filters = {}) {
  await ensureTable();
  const { sql, params } = buildWhere({ date_from: filters.date_from, date_to: filters.date_to });
  const { rows } = await pool.query(
    `SELECT platform,
            COUNT(DISTINCT campaign_name)::int AS campaigns,
            COALESCE(SUM(impressions), 0)::float8 AS impressions,
            COALESCE(SUM(reach), 0)::float8       AS reach,
            COALESCE(SUM(clicks), 0)::float8      AS clicks,
            COALESCE(SUM(cost), 0)::float8        AS cost,
            COALESCE(SUM(leads), 0)::int          AS leads,
            COALESCE(SUM(conversations), 0)::int  AS conversations,
            COALESCE(SUM(conversions), 0)::float8 AS conversions,
            COALESCE(SUM(conv_value), 0)::float8  AS "convValue"
       FROM ${TABLE} ${sql}
      GROUP BY platform
      ORDER BY platform`,
    params,
  );
  return rows;
}
