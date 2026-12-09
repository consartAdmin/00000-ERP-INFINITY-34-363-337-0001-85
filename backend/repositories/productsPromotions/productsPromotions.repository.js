// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotions.repository.js — Promoções de produtos             ║
// ║ Tabela: public."productsPromotions" (+ Settings)                     ║
// ║                                                                      ║
// ║ - listPromotions: aba "Em promoção" (situação, margem, vendido)      ║
// ║ - productsInfo: custo, preço varejo e estoque para o modal           ║
// ║ - createPromotions / updatePromotion / endPromotions                 ║
// ║ - syncPromotionalFlags: products.is_promotional = promoção ativa     ║
// ║ - loadSettings / saveSettings                                        ║
// ║                                                                      ║
// ║ Preço normal = tabela VAREJO (productsPrices, VAREJO_PRICE_ID).      ║
// ║ Nesta etapa a promoção NÃO muda o preço do orçamento nem do PDV.     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { VAREJO_PRICE_ID } from '../products/products.constants.js';
import {
  DEFAULT_SETTINGS,
  TB_CAMPAIGNS,
  TB_GROUPS,
  TB_PRICES,
  TB_PRODUCTS,
  TB_PROMOTIONS,
  TB_PROMO_SETTINGS,
  TB_STOCK,
  ensurePromotionsSchema,
} from './productsPromotions.schema.js';
import { hasPdvSales, salesLinesCte } from './productsPromotions.sales.js';

export const REASONS = Object.freeze({
  STALE: 'Estoque parado',
  EXPIRING: 'Lote perto do vencimento',
  CURVE_C: 'Curva C',
  ABOVE_MAX: 'Acima do estoque máximo',
  CAMPAIGN: 'Campanha / sazonal',
  OTHER: 'Outro',
});

const STATUS_FILTERS = new Set(['OPEN', 'ACTIVE', 'SCHEDULED', 'ENDING', 'ENDED', 'FLAGGED', 'ALL']);

// ----------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------

export function toNum(v, fallback = 0) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function isoDate(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// DATE do pg chega como Date na meia-noite local: usar os campos locais
export function dateOnly(v) {
  if (!v) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
}

function cleanCodes(list) {
  const arr = Array.isArray(list) ? list : String(list ?? '').split(',');
  return [...new Set(arr.map((c) => String(c ?? '').trim()).filter(Boolean))].slice(0, 2000);
}

function cleanIds(list) {
  const arr = Array.isArray(list) ? list : String(list ?? '').split(',');
  return [...new Set(arr.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))];
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

export function calcPromoPrice({ discount_type, discount_value, regular_price }) {
  const value = toNum(discount_value);
  if (discount_type === 'FIXED') return round2(value);
  return round2(toNum(regular_price) * (1 - value / 100));
}

// Situação: ENDED / SCHEDULED / ENDING (termina em até N dias) / ACTIVE
const STATUS_SQL = `
  CASE
    WHEN pr.ended_at IS NOT NULL OR (pr.ends_at IS NOT NULL AND pr.ends_at < CURRENT_DATE) THEN 'ENDED'
    WHEN pr.starts_at > CURRENT_DATE THEN 'SCHEDULED'
    WHEN pr.ends_at IS NOT NULL AND pr.ends_at - CURRENT_DATE <= $1::int THEN 'ENDING'
    ELSE 'ACTIVE'
  END`;

// ----------------------------------------------------------------------
// Parâmetros
// ----------------------------------------------------------------------

export async function loadSettings() {
  await ensurePromotionsSchema();
  const { rows } = await pool.query(`SELECT * FROM ${TB_PROMO_SETTINGS} WHERE settings_id = 1`);
  const r = rows[0] || {};
  return {
    min_margin_pct: toNum(r.min_margin_pct, DEFAULT_SETTINGS.min_margin_pct),
    stale_days: toNum(r.stale_days, DEFAULT_SETTINGS.stale_days),
    expiring_days: toNum(r.expiring_days, DEFAULT_SETTINGS.expiring_days),
    ending_soon_days: toNum(r.ending_soon_days, DEFAULT_SETTINGS.ending_soon_days),
    updated_at: r.updated_at || null,
  };
}

export async function saveSettings(data = {}, userId = null) {
  await ensurePromotionsSchema();
  const intIn = (v, min, max, def) => {
    const n = Math.round(toNum(v, def));
    return Math.min(max, Math.max(min, n));
  };
  const margin = Math.min(95, Math.max(0, toNum(data.min_margin_pct, DEFAULT_SETTINGS.min_margin_pct)));
  await pool.query(
    `UPDATE ${TB_PROMO_SETTINGS}
        SET min_margin_pct = $1, stale_days = $2, expiring_days = $3, ending_soon_days = $4,
            user_id = $5, updated_at = NOW()
      WHERE settings_id = 1`,
    [
      margin,
      intIn(data.stale_days, 15, 1095, DEFAULT_SETTINGS.stale_days),
      intIn(data.expiring_days, 1, 730, DEFAULT_SETTINGS.expiring_days),
      intIn(data.ending_soon_days, 1, 90, DEFAULT_SETTINGS.ending_soon_days),
      userId,
    ],
  );
  return loadSettings();
}

// ----------------------------------------------------------------------
// products.is_promotional acompanha a promoção ativa
// (só mexe em produto que tem promoção cadastrada; o checkbox manual da
//  Edição de Produtos continua valendo para quem não tem promoção)
// ----------------------------------------------------------------------

export async function syncPromotionalFlags(client = pool) {
  const { rowCount } = await client.query(`
    UPDATE ${TB_PRODUCTS} p
       SET is_promotional = x.active
      FROM (
        SELECT product_code,
               bool_or(ended_at IS NULL AND starts_at <= CURRENT_DATE
                       AND (ends_at IS NULL OR ends_at >= CURRENT_DATE)) AS active
          FROM ${TB_PROMOTIONS}
         GROUP BY product_code
      ) x
     WHERE p.product_code = x.product_code
       AND p.is_promotional IS DISTINCT FROM x.active
  `);
  return rowCount;
}

// ----------------------------------------------------------------------
// Aba "Em promoção"
// ----------------------------------------------------------------------

export async function listPromotions({ q = '', group_id = null, status = 'OPEN', campaign_id = null } = {}) {
  await ensurePromotionsSchema();
  const settings = await loadSettings();
  await syncPromotionalFlags();

  const st = STATUS_FILTERS.has(String(status).toUpperCase()) ? String(status).toUpperCase() : 'OPEN';
  const withPdv = await hasPdvSales();

  const params = [settings.ending_soon_days];
  const where = [];
  const term = String(q || '').trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`(x.product_code ILIKE $${params.length} OR x.description ILIKE $${params.length} OR COALESCE(x.group_name, '') ILIKE $${params.length})`);
  }
  const gid = Number(group_id);
  if (Number.isInteger(gid) && gid > 0) {
    params.push(gid);
    where.push(`x.product_group_id = $${params.length}`);
  }
  const cid = String(campaign_id ?? '').trim().toUpperCase();
  if (cid === 'NONE') where.push('x.campaign_id IS NULL');
  else if (Number.isInteger(Number(cid)) && Number(cid) > 0) {
    params.push(Number(cid));
    where.push(`x.campaign_id = $${params.length}`);
  }
  if (st === 'OPEN') where.push(`x.status IN ('ACTIVE', 'ENDING', 'SCHEDULED', 'FLAGGED')`);
  else if (st !== 'ALL') where.push(`x.status = '${st}'`);

  const sql = `
    WITH
    ${salesLinesCte(`(SELECT COALESCE(MIN(starts_at), CURRENT_DATE) FROM ${TB_PROMOTIONS})`, { withPdv })},

    promo AS (
      SELECT pr.*, ${STATUS_SQL} AS status,
             LEAST(COALESCE(pr.ended_at::date, CURRENT_DATE), COALESCE(pr.ends_at, CURRENT_DATE), CURRENT_DATE) AS win_end
        FROM ${TB_PROMOTIONS} pr
    ),

    sold AS (
      SELECT pr.promotion_id, SUM(sl.qty) AS sold_qty, SUM(sl.revenue) AS sold_revenue
        FROM promo pr
        JOIN sales_lines sl
          ON sl.product_code = pr.product_code
         AND sl.sold_at BETWEEN pr.starts_at AND pr.win_end
       WHERE pr.starts_at <= CURRENT_DATE
       GROUP BY pr.promotion_id
    ),

    rows_promo AS (
      SELECT
        pr.promotion_id, pr.product_code, p.description, p.product_group_id, g.name AS group_name,
        COALESCE(p.cost_price, 0) AS cost_price, pp.sale_price AS current_price,
        COALESCE(pr.regular_price, pp.sale_price) AS regular_price, pr.promo_price,
        pr.discount_type, pr.discount_value, pr.starts_at, pr.ends_at, pr.ended_at,
        pr.reason, pr.notes, pr.status, pr.created_at,
        pr.campaign_id, cp.name AS campaign_name,
        CASE WHEN pr.ends_at IS NULL THEN NULL ELSE pr.ends_at - CURRENT_DATE END AS days_left,
        COALESCE(ps.stock_qty, 0) AS stock_qty,
        COALESCE(s.sold_qty, 0) AS sold_qty, COALESCE(s.sold_revenue, 0) AS sold_revenue
      FROM promo pr
      JOIN ${TB_PRODUCTS} p ON p.product_code = pr.product_code
      LEFT JOIN ${TB_GROUPS} g ON g.product_group_id = p.product_group_id
      LEFT JOIN ${TB_STOCK} ps ON ps.product_stock_id = p.product_stock_id
      LEFT JOIN ${TB_PRICES} pp ON pp.product_code = p.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
      LEFT JOIN sold s ON s.promotion_id = pr.promotion_id
      LEFT JOIN ${TB_CAMPAIGNS} cp ON cp.campaign_id = pr.campaign_id
    ),

    -- Marcados como "Promocional" na Edição de Produtos sem promoção aberta
    rows_flagged AS (
      SELECT
        NULL::bigint AS promotion_id, p.product_code, p.description, p.product_group_id, g.name AS group_name,
        COALESCE(p.cost_price, 0) AS cost_price, pp.sale_price AS current_price,
        pp.sale_price AS regular_price, NULL::numeric AS promo_price,
        NULL::varchar AS discount_type, NULL::numeric AS discount_value,
        NULL::date AS starts_at, NULL::date AS ends_at, NULL::timestamp AS ended_at,
        NULL::varchar AS reason, NULL::text AS notes, 'FLAGGED' AS status, NULL::timestamp AS created_at,
        NULL::bigint AS campaign_id, NULL::varchar AS campaign_name,
        NULL::int AS days_left,
        COALESCE(ps.stock_qty, 0) AS stock_qty, 0::numeric AS sold_qty, 0::numeric AS sold_revenue
      FROM ${TB_PRODUCTS} p
      LEFT JOIN ${TB_GROUPS} g ON g.product_group_id = p.product_group_id
      LEFT JOIN ${TB_STOCK} ps ON ps.product_stock_id = p.product_stock_id
      LEFT JOIN ${TB_PRICES} pp ON pp.product_code = p.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
      WHERE p.is_promotional IS TRUE
        AND NOT EXISTS (
          SELECT 1 FROM promo o
           WHERE o.product_code = p.product_code AND o.status IN ('ACTIVE', 'ENDING', 'SCHEDULED')
        )
    )

    SELECT x.* FROM (
      SELECT * FROM rows_promo
      UNION ALL
      SELECT * FROM rows_flagged
    ) x
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY
      CASE x.status WHEN 'ENDING' THEN 1 WHEN 'ACTIVE' THEN 2 WHEN 'SCHEDULED' THEN 3 WHEN 'FLAGGED' THEN 4 ELSE 5 END,
      x.ends_at NULLS LAST, x.description
    LIMIT 5000
  `;

  const { rows } = await pool.query(sql, params);

  const data = rows.map((r) => {
    const regular = toNum(r.regular_price, null);
    const promo = r.promo_price === null ? null : toNum(r.promo_price);
    const cost = toNum(r.cost_price);
    return {
      ...r,
      promotion_id: r.promotion_id === null ? null : Number(r.promotion_id),
      campaign_id: r.campaign_id === null ? null : Number(r.campaign_id),
      starts_at: dateOnly(r.starts_at),
      ends_at: dateOnly(r.ends_at),
      regular_price: regular,
      current_price: toNum(r.current_price, null),
      promo_price: promo,
      cost_price: cost,
      discount_value: r.discount_value === null ? null : toNum(r.discount_value),
      discount_pct: promo !== null && regular > 0 ? round2((1 - promo / regular) * 100) : null,
      margin_pct: promo > 0 ? round2(((promo - cost) / promo) * 100) : null,
      below_min_margin: promo > 0 ? ((promo - cost) / promo) * 100 < settings.min_margin_pct : false,
      stock_qty: toNum(r.stock_qty),
      sold_qty: toNum(r.sold_qty),
      sold_revenue: round2(toNum(r.sold_revenue)),
      days_left: r.days_left === null ? null : Number(r.days_left),
      reason_label: REASONS[r.reason] || r.reason || '',
    };
  });

  const live = data.filter((r) => r.status === 'ACTIVE' || r.status === 'ENDING');
  const margins = live.filter((r) => r.margin_pct !== null);
  const summary = {
    total: data.length,
    active: live.length,
    scheduled: data.filter((r) => r.status === 'SCHEDULED').length,
    ending: data.filter((r) => r.status === 'ENDING').length,
    flagged: data.filter((r) => r.status === 'FLAGGED').length,
    sold_revenue: round2(live.reduce((s, r) => s + r.sold_revenue, 0)),
    avg_margin_pct: margins.length ? round2(margins.reduce((s, r) => s + r.margin_pct, 0) / margins.length) : null,
  };

  return { data, summary, settings };
}

// ----------------------------------------------------------------------
// Custo, preço varejo, estoque e promoção aberta (modal)
// ----------------------------------------------------------------------

export async function productsInfo(codes = []) {
  await ensurePromotionsSchema();
  const list = cleanCodes(codes);
  if (!list.length) return [];
  const { rows } = await pool.query(
    `SELECT p.product_code, p.description, g.name AS group_name,
            COALESCE(p.cost_price, 0) AS cost_price, pp.sale_price AS regular_price,
            COALESCE(ps.stock_qty, 0) AS stock_qty,
            op.promotion_id AS open_promotion_id, op.promo_price AS open_promo_price,
            op.starts_at AS open_starts_at, op.ends_at AS open_ends_at
       FROM ${TB_PRODUCTS} p
       LEFT JOIN ${TB_GROUPS} g ON g.product_group_id = p.product_group_id
       LEFT JOIN ${TB_STOCK} ps ON ps.product_stock_id = p.product_stock_id
       LEFT JOIN ${TB_PRICES} pp ON pp.product_code = p.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
       LEFT JOIN LATERAL (
         SELECT promotion_id, promo_price, starts_at, ends_at
           FROM ${TB_PROMOTIONS} o
          WHERE o.product_code = p.product_code AND o.ended_at IS NULL
            AND (o.ends_at IS NULL OR o.ends_at >= CURRENT_DATE)
          ORDER BY o.starts_at DESC LIMIT 1
       ) op ON true
      WHERE p.product_code = ANY($1::text[])
      ORDER BY p.description`,
    [list],
  );
  return rows.map((r) => ({
    ...r,
    cost_price: toNum(r.cost_price),
    regular_price: toNum(r.regular_price, null),
    stock_qty: toNum(r.stock_qty),
    open_promotion_id: r.open_promotion_id === null ? null : Number(r.open_promotion_id),
    open_promo_price: r.open_promo_price === null ? null : toNum(r.open_promo_price),
    open_starts_at: dateOnly(r.open_starts_at),
    open_ends_at: dateOnly(r.open_ends_at),
  }));
}

// ----------------------------------------------------------------------
// Criar / alterar / encerrar
// ----------------------------------------------------------------------

function readPromoFields(data = {}) {
  const discount_type = String(data.discount_type || 'PERCENT').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENT';
  const discount_value = toNum(data.discount_value, NaN);
  const starts_at = isoDate(data.starts_at) || new Date().toISOString().slice(0, 10);
  const ends_at = isoDate(data.ends_at);
  const reason = Object.prototype.hasOwnProperty.call(REASONS, data.reason) ? data.reason : (data.reason ? 'OTHER' : null);
  const notes = String(data.notes ?? '').trim().slice(0, 2000) || null;

  if (!Number.isFinite(discount_value) || discount_value <= 0) throw badRequest('Informe o desconto.');
  if (discount_type === 'PERCENT' && discount_value >= 100) throw badRequest('O desconto em % deve ser menor que 100.');
  if (ends_at && ends_at < starts_at) throw badRequest('A data de fim não pode ser antes do início.');

  // campaign_id: número = campanha, vazio = sem campanha, 'KEEP' = não mexe (alterar em lote)
  const rawCampaign = String(data.campaign_id ?? '').trim().toUpperCase();
  const campaign_id = rawCampaign === 'KEEP'
    ? 'KEEP'
    : (Number.isInteger(Number(rawCampaign)) && Number(rawCampaign) > 0 ? Number(rawCampaign) : null);

  return { discount_type, discount_value, starts_at, ends_at, reason, notes, campaign_id };
}

async function checkCampaign(campaignId, client = pool) {
  if (!campaignId || campaignId === 'KEEP') return;
  const { rows } = await client.query(
    `SELECT campaign_id, ended_at FROM ${TB_CAMPAIGNS} WHERE campaign_id = $1`,
    [campaignId],
  );
  if (!rows.length) throw badRequest('Campanha não encontrada.');
  if (rows[0].ended_at) throw badRequest('Esta campanha está encerrada. Escolha outra ou reabra a campanha.');
}

export async function createPromotions(data = {}, userId = null) {
  await ensurePromotionsSchema();
  const fields = readPromoFields(data);
  if (fields.campaign_id === 'KEEP') fields.campaign_id = null;
  await checkCampaign(fields.campaign_id);

  // items: [{ product_code, promo_price? }] — promo_price opcional por item
  const items = Array.isArray(data.items) && data.items.length
    ? data.items
    : cleanCodes(data.product_codes).map((product_code) => ({ product_code }));
  const overrides = new Map();
  items.forEach((it) => {
    const code = String(it?.product_code ?? '').trim();
    if (code && it.promo_price !== undefined && it.promo_price !== null && it.promo_price !== '') {
      overrides.set(code, toNum(it.promo_price, NaN));
    }
  });
  const codes = cleanCodes(items.map((it) => it?.product_code));
  if (!codes.length) throw badRequest('Escolha pelo menos um produto.');

  const info = await productsInfo(codes);
  if (!info.length) throw badRequest('Produtos não encontrados.');

  const problems = [];
  const toInsert = info.map((p) => {
    const override = overrides.get(p.product_code);
    const hasOverride = Number.isFinite(override);
    const promo = hasOverride ? round2(override) : calcPromoPrice({ ...fields, regular_price: p.regular_price });
    if (!(promo > 0)) problems.push(`${p.product_code}: preço promocional inválido (confira o preço de varejo).`);
    else if (p.regular_price > 0 && promo >= p.regular_price) problems.push(`${p.product_code}: preço promocional não é menor que o preço normal.`);
    return {
      product_code: p.product_code,
      discount_type: hasOverride ? 'FIXED' : fields.discount_type,
      discount_value: hasOverride ? promo : fields.discount_value,
      regular_price: p.regular_price,
      promo_price: promo,
    };
  });
  if (problems.length) throw badRequest(problems.slice(0, 8).join(' '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Uma promoção aberta por produto: a nova substitui a anterior.
    await client.query(
      `UPDATE ${TB_PROMOTIONS} SET ended_at = NOW(), updated_at = NOW()
        WHERE product_code = ANY($1::text[]) AND ended_at IS NULL
          AND (ends_at IS NULL OR ends_at >= CURRENT_DATE)`,
      [toInsert.map((r) => r.product_code)],
    );
    const created = [];
    for (const r of toInsert) {
      const { rows } = await client.query(
        `INSERT INTO ${TB_PROMOTIONS}
           (product_code, discount_type, discount_value, regular_price, promo_price,
            starts_at, ends_at, reason, notes, user_id, campaign_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING promotion_id`,
        [r.product_code, r.discount_type, r.discount_value, r.regular_price, r.promo_price,
          fields.starts_at, fields.ends_at, fields.reason, fields.notes, userId, fields.campaign_id],
      );
      created.push(Number(rows[0].promotion_id));
    }
    await syncPromotionalFlags(client);
    await client.query('COMMIT');
    return { created: created.length, ids: created };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Altera uma ou várias promoções (mesmos campos para todas).
export async function updatePromotions(ids = [], data = {}, userId = null) {
  await ensurePromotionsSchema();
  const list = cleanIds(ids);
  if (!list.length) throw badRequest('Escolha pelo menos uma promoção.');
  const fields = readPromoFields(data);
  await checkCampaign(fields.campaign_id);
  const keepCampaign = fields.campaign_id === 'KEEP';
  const override = toNum(data.promo_price, NaN);
  const single = list.length === 1 && Number.isFinite(override) && override > 0;

  const { rows } = await pool.query(
    `SELECT pr.promotion_id, pr.product_code, COALESCE(pr.regular_price, pp.sale_price) AS regular_price
       FROM ${TB_PROMOTIONS} pr
       LEFT JOIN ${TB_PRICES} pp ON pp.product_code = pr.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
      WHERE pr.promotion_id = ANY($1::bigint[]) AND pr.ended_at IS NULL`,
    [list],
  );
  if (!rows.length) throw badRequest('Nenhuma promoção aberta entre as escolhidas.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const problems = [];
    for (const r of rows) {
      const regular = toNum(r.regular_price, null);
      const promo = single ? round2(override) : calcPromoPrice({ ...fields, regular_price: regular });
      if (!(promo > 0) || (regular > 0 && promo >= regular)) {
        problems.push(`${r.product_code}: preço promocional inválido.`);
        continue;
      }
      await client.query(
        `UPDATE ${TB_PROMOTIONS}
            SET discount_type = $2, discount_value = $3, promo_price = $4, regular_price = COALESCE(regular_price, $5),
                starts_at = $6, ends_at = $7, reason = $8, notes = $9, user_id = $10, updated_at = NOW(),
                campaign_id = CASE WHEN $11::boolean THEN campaign_id ELSE $12::bigint END
          WHERE promotion_id = $1`,
        [r.promotion_id, single ? 'FIXED' : fields.discount_type, single ? promo : fields.discount_value,
          promo, regular, fields.starts_at, fields.ends_at, fields.reason, fields.notes, userId,
          keepCampaign, keepCampaign ? null : fields.campaign_id],
      );
    }
    if (problems.length) throw badRequest(problems.slice(0, 8).join(' '));
    await syncPromotionalFlags(client);
    await client.query('COMMIT');
    return { updated: rows.length };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function endPromotions(ids = [], userId = null) {
  await ensurePromotionsSchema();
  const list = cleanIds(ids);
  if (!list.length) throw badRequest('Escolha pelo menos uma promoção.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE ${TB_PROMOTIONS} SET ended_at = NOW(), user_id = COALESCE($2, user_id), updated_at = NOW()
        WHERE promotion_id = ANY($1::bigint[]) AND ended_at IS NULL`,
      [list, userId],
    );
    await syncPromotionalFlags(client);
    await client.query('COMMIT');
    return { ended: rowCount };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Grupos para o filtro da tela
export async function listGroups() {
  const { rows } = await pool.query(
    `SELECT product_group_id, name FROM ${TB_GROUPS}
      WHERE COALESCE(is_active, true) ORDER BY name LIMIT 1000`,
  );
  return rows.map((r) => ({ product_group_id: Number(r.product_group_id), name: r.name }));
}

export { badRequest, cleanIds, isoDate, round2 };

export default {
  REASONS,
  listGroups,
  loadSettings,
  saveSettings,
  syncPromotionalFlags,
  listPromotions,
  productsInfo,
  createPromotions,
  updatePromotions,
  endPromotions,
  calcPromoPrice,
};
