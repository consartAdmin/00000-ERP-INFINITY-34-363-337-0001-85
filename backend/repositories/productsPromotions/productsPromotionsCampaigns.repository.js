// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotionsCampaigns.repository.js — Campanhas de promoção    ║
// ║ Tabela: public."productsPromotionsCampaigns"                         ║
// ║                                                                      ║
// ║ A campanha junta várias promoções (ex.: Black Friday) com nome,      ║
// ║ período e desconto padrão. Cada promoção continua com o próprio      ║
// ║ preço e datas (productsPromotions.campaign_id).                      ║
// ║                                                                      ║
// ║ Situação (calculada): ENDED / SCHEDULED / ENDING / ACTIVE            ║
// ║ Totais (produtos, vendido, faturado, lucro) vêm de listPromotions,   ║
// ║ com a mesma regra de venda da aba "Em promoção".                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  TB_CAMPAIGNS,
  TB_PROMOTIONS,
  ensurePromotionsSchema,
} from './productsPromotions.schema.js';
import {
  badRequest,
  dateOnly,
  isoDate,
  listPromotions,
  loadSettings,
  round2,
  syncPromotionalFlags,
  toNum,
} from './productsPromotions.repository.js';

const STATUS_FILTERS = new Set(['OPEN', 'ACTIVE', 'SCHEDULED', 'ENDING', 'ENDED', 'ALL']);

function campaignStatus(c, endingSoonDays, today) {
  const ends = dateOnly(c.ends_at);
  const starts = dateOnly(c.starts_at);
  if (c.ended_at || (ends && ends < today)) return 'ENDED';
  if (starts && starts > today) return 'SCHEDULED';
  if (ends) {
    const days = Math.round((new Date(`${ends}T12:00:00`) - new Date(`${today}T12:00:00`)) / 86400000);
    if (days <= endingSoonDays) return 'ENDING';
  }
  return 'ACTIVE';
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysLeft(ends, today) {
  if (!ends) return null;
  return Math.round((new Date(`${ends}T12:00:00`) - new Date(`${today}T12:00:00`)) / 86400000);
}

function readCampaignFields(data = {}) {
  const name = String(data.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!name) throw badRequest('Informe o nome da campanha.');
  const description = String(data.description ?? '').trim().slice(0, 2000) || null;
  const starts_at = isoDate(data.starts_at) || localToday();
  const ends_at = isoDate(data.ends_at);
  if (ends_at && ends_at < starts_at) throw badRequest('A data de fim não pode ser antes do início.');

  const value = toNum(data.discount_value, NaN);
  const hasDiscount = Number.isFinite(value) && value > 0;
  const discount_type = hasDiscount ? (String(data.discount_type || '').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENT') : null;
  if (hasDiscount && discount_type === 'PERCENT' && value >= 100) throw badRequest('O desconto em % deve ser menor que 100.');
  return { name, description, starts_at, ends_at, discount_type, discount_value: hasDiscount ? value : null };
}

async function assertUniqueName(name, exceptId = null) {
  const { rows } = await pool.query(
    `SELECT 1 FROM ${TB_CAMPAIGNS}
      WHERE lower(name) = lower($1) AND ended_at IS NULL
        AND ($2::bigint IS NULL OR campaign_id <> $2::bigint)
      LIMIT 1`,
    [name, exceptId],
  );
  if (rows.length) throw badRequest(`Já existe uma campanha aberta com o nome "${name}".`);
}

function mapCampaign(c, settings, today) {
  const status = campaignStatus(c, settings.ending_soon_days, today);
  const ends = dateOnly(c.ends_at);
  return {
    campaign_id: Number(c.campaign_id),
    name: c.name,
    description: c.description,
    discount_type: c.discount_type,
    discount_value: c.discount_value === null ? null : toNum(c.discount_value),
    starts_at: dateOnly(c.starts_at),
    ends_at: ends,
    ended_at: c.ended_at,
    status,
    days_left: status === 'ENDED' ? null : daysLeft(ends, today),
    created_at: c.created_at,
  };
}

// ----------------------------------------------------------------------
// Lista
//  light = só os dados da campanha (para os selects da tela)
// ----------------------------------------------------------------------

export async function listCampaigns({ q = '', status = 'OPEN', light = false } = {}) {
  await ensurePromotionsSchema();
  const settings = await loadSettings();
  const today = localToday();

  const { rows } = await pool.query(`SELECT * FROM ${TB_CAMPAIGNS} ORDER BY starts_at DESC, name LIMIT 2000`);
  let campaigns = rows.map((c) => mapCampaign(c, settings, today));

  const term = String(q || '').trim().toLowerCase();
  if (term) campaigns = campaigns.filter((c) => `${c.name} ${c.description || ''}`.toLowerCase().includes(term));
  const st = STATUS_FILTERS.has(String(status).toUpperCase()) ? String(status).toUpperCase() : 'OPEN';

  const filtered = (list) => {
    if (st === 'ALL') return list;
    if (st === 'OPEN') return list.filter((c) => c.status !== 'ENDED');
    if (st === 'ACTIVE') return list.filter((c) => c.status === 'ACTIVE' || c.status === 'ENDING');
    return list.filter((c) => c.status === st);
  };

  if (light) return { data: filtered(campaigns), settings };

  // Totais pelas promoções de cada campanha (mesma regra da aba Em promoção)
  const { data: promos } = await listPromotions({ status: 'ALL' });
  const byCampaign = new Map();
  promos.forEach((p) => {
    if (!p.campaign_id) return;
    if (!byCampaign.has(p.campaign_id)) byCampaign.set(p.campaign_id, []);
    byCampaign.get(p.campaign_id).push(p);
  });

  const all = campaigns.map((c) => {
    const list = byCampaign.get(c.campaign_id) || [];
    const open = list.filter((p) => p.status === 'ACTIVE' || p.status === 'ENDING' || p.status === 'SCHEDULED');
    const withMargin = open.filter((p) => p.margin_pct !== null);
    const soldRevenue = round2(list.reduce((t, p) => t + p.sold_revenue, 0));
    const soldCost = list.reduce((t, p) => t + p.sold_qty * p.cost_price, 0);
    const discountGiven = list.reduce((t, p) => (
      p.regular_price > 0 ? t + Math.max(0, p.sold_qty * p.regular_price - p.sold_revenue) : t
    ), 0);
    const grossProfit = round2(soldRevenue - soldCost);
    return {
      ...c,
      products_total: new Set(list.map((p) => p.product_code)).size,
      products_open: open.length,
      below_min_margin: open.filter((p) => p.below_min_margin).length,
      sold_qty: round2(list.reduce((t, p) => t + p.sold_qty, 0)),
      sold_revenue: soldRevenue,
      gross_profit: grossProfit,
      discount_given: round2(discountGiven),
      margin_pct: soldRevenue > 0 ? round2((grossProfit / soldRevenue) * 100) : null,
      avg_promo_margin_pct: withMargin.length
        ? round2(withMargin.reduce((t, p) => t + p.margin_pct, 0) / withMargin.length)
        : null,
    };
  });

  const data = filtered(all);
  const summary = {
    total: data.length,
    active: all.filter((c) => c.status === 'ACTIVE' || c.status === 'ENDING').length,
    scheduled: all.filter((c) => c.status === 'SCHEDULED').length,
    ending: all.filter((c) => c.status === 'ENDING').length,
    ended: all.filter((c) => c.status === 'ENDED').length,
    products_open: data.reduce((t, c) => t + c.products_open, 0),
    sold_revenue: round2(data.reduce((t, c) => t + c.sold_revenue, 0)),
    gross_profit: round2(data.reduce((t, c) => t + c.gross_profit, 0)),
    discount_given: round2(data.reduce((t, c) => t + c.discount_given, 0)),
  };
  summary.margin_pct = summary.sold_revenue > 0 ? round2((summary.gross_profit / summary.sold_revenue) * 100) : null;

  return { data, summary, settings };
}

export async function getCampaign(id) {
  await ensurePromotionsSchema();
  const cid = Number(id);
  if (!Number.isInteger(cid) || cid <= 0) return null;
  const settings = await loadSettings();
  const { rows } = await pool.query(`SELECT * FROM ${TB_CAMPAIGNS} WHERE campaign_id = $1`, [cid]);
  return rows[0] ? mapCampaign(rows[0], settings, localToday()) : null;
}

// ----------------------------------------------------------------------
// Criar / alterar / encerrar / excluir
// ----------------------------------------------------------------------

export async function createCampaign(data = {}, userId = null) {
  await ensurePromotionsSchema();
  const f = readCampaignFields(data);
  await assertUniqueName(f.name);
  const { rows } = await pool.query(
    `INSERT INTO ${TB_CAMPAIGNS} (name, description, discount_type, discount_value, starts_at, ends_at, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING campaign_id`,
    [f.name, f.description, f.discount_type, f.discount_value, f.starts_at, f.ends_at, userId],
  );
  return getCampaign(rows[0].campaign_id);
}

// apply_dates = true: as promoções abertas da campanha passam a ter o mesmo período
export async function updateCampaign(id, data = {}, userId = null) {
  await ensurePromotionsSchema();
  const current = await getCampaign(id);
  if (!current) throw badRequest('Campanha não encontrada.');
  const f = readCampaignFields(data);
  await assertUniqueName(f.name, current.campaign_id);
  const applyDates = data.apply_dates === true || data.apply_dates === 'true' || data.apply_dates === 1;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE ${TB_CAMPAIGNS}
          SET name = $2, description = $3, discount_type = $4, discount_value = $5,
              starts_at = $6, ends_at = $7, user_id = $8, updated_at = NOW()
        WHERE campaign_id = $1`,
      [current.campaign_id, f.name, f.description, f.discount_type, f.discount_value, f.starts_at, f.ends_at, userId],
    );
    let promotionsUpdated = 0;
    if (applyDates) {
      const res = await client.query(
        `UPDATE ${TB_PROMOTIONS}
            SET starts_at = $2, ends_at = $3, user_id = COALESCE($4, user_id), updated_at = NOW()
          WHERE campaign_id = $1 AND ended_at IS NULL
            AND (ends_at IS NULL OR ends_at >= CURRENT_DATE)`,
        [current.campaign_id, f.starts_at, f.ends_at, userId],
      );
      promotionsUpdated = res.rowCount;
      await syncPromotionalFlags(client);
    }
    await client.query('COMMIT');
    return { campaign: await getCampaign(current.campaign_id), promotions_updated: promotionsUpdated };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Encerra a campanha e todas as promoções abertas dela
export async function endCampaign(id, userId = null) {
  await ensurePromotionsSchema();
  const current = await getCampaign(id);
  if (!current) throw badRequest('Campanha não encontrada.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE ${TB_CAMPAIGNS} SET ended_at = COALESCE(ended_at, NOW()), user_id = COALESCE($2, user_id), updated_at = NOW()
        WHERE campaign_id = $1`,
      [current.campaign_id, userId],
    );
    const res = await client.query(
      `UPDATE ${TB_PROMOTIONS} SET ended_at = NOW(), user_id = COALESCE($2, user_id), updated_at = NOW()
        WHERE campaign_id = $1 AND ended_at IS NULL`,
      [current.campaign_id, userId],
    );
    await syncPromotionalFlags(client);
    await client.query('COMMIT');
    return { ended: true, promotions_ended: res.rowCount };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Reabre uma campanha encerrada (as promoções encerradas continuam no histórico)
export async function reopenCampaign(id, userId = null) {
  await ensurePromotionsSchema();
  const current = await getCampaign(id);
  if (!current) throw badRequest('Campanha não encontrada.');
  await assertUniqueName(current.name, current.campaign_id);
  await pool.query(
    `UPDATE ${TB_CAMPAIGNS}
        SET ended_at = NULL,
            ends_at = CASE WHEN ends_at IS NOT NULL AND ends_at < CURRENT_DATE THEN NULL ELSE ends_at END,
            user_id = COALESCE($2, user_id), updated_at = NOW()
      WHERE campaign_id = $1`,
    [current.campaign_id, userId],
  );
  return getCampaign(current.campaign_id);
}

// Só exclui campanha sem promoção; com promoção, o caminho é encerrar
export async function deleteCampaign(id) {
  await ensurePromotionsSchema();
  const current = await getCampaign(id);
  if (!current) throw badRequest('Campanha não encontrada.');
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM ${TB_PROMOTIONS} WHERE campaign_id = $1`,
    [current.campaign_id],
  );
  if (rows[0].n > 0) {
    throw badRequest(`A campanha tem ${rows[0].n} ${rows[0].n === 1 ? 'promoção' : 'promoções'} no histórico. Use "Encerrar" em vez de excluir.`);
  }
  await pool.query(`DELETE FROM ${TB_CAMPAIGNS} WHERE campaign_id = $1`, [current.campaign_id]);
  return { deleted: true };
}

export default {
  listCampaigns,
  getCampaign,
  createCampaign,
  updateCampaign,
  endCampaign,
  reopenCampaign,
  deleteCampaign,
};
