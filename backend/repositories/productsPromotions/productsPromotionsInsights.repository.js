// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotionsInsights.repository.js — Sugestões e Desempenho    ║
// ║                                                                      ║
// ║ listSuggestions: produtos ativos com estoque e sem promoção aberta   ║
// ║   STALE     sem venda há N dias (parâmetro "parado há mais de")      ║
// ║   EXPIRING  lote com saldo vencendo em até N dias                    ║
// ║   CURVE_C   curva C (receita 90 dias) com 6+ meses de estoque        ║
// ║   ABOVE_MAX estoque acima do máximo (productsStock.stock_max)        ║
// ║   Desconto sugerido respeita a margem mínima (menos lote ≤ 15 dias)  ║
// ║                                                                      ║
// ║ listPerformance: promoções que passaram pelo período, venda/dia      ║
// ║   antes (mesmo nº de dias, até 90) x durante, faturado, desconto,    ║
// ║   lucro bruto e resultado.                                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { VAREJO_PRICE_ID } from '../products/products.constants.js';
import {
  TB_CAMPAIGNS,
  TB_GROUPS,
  TB_LOTS,
  TB_PRICES,
  TB_PRODUCTS,
  TB_PROMOTIONS,
  TB_STOCK,
  ensurePromotionsSchema,
} from './productsPromotions.schema.js';
import { hasPdvSales, salesLinesCte } from './productsPromotions.sales.js';
import { REASONS, loadSettings, toNum } from './productsPromotions.repository.js';

export const SUGGESTION_REASONS = Object.freeze({
  EXPIRING: 'Lote perto do vencimento',
  STALE: 'Estoque parado',
  ABOVE_MAX: 'Acima do estoque máximo',
  CURVE_C: 'Curva C com estoque alto',
});

const REASON_PRIORITY = ['EXPIRING', 'STALE', 'ABOVE_MAX', 'CURVE_C'];

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function isoDate(v) {
  const s = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function daysBetween(a, b) {
  const da = new Date(`${String(a).slice(0, 10)}T00:00:00Z`);
  const db = new Date(`${String(b).slice(0, 10)}T00:00:00Z`);
  return Math.round((db - da) / 86400000);
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// DATE do pg chega como Date na meia-noite local: usar os campos locais
function dateOnly(v) {
  if (!v) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
}

function filtersSql(params, { q, group_id }, alias = 'p', groupAlias = 'g') {
  const where = [];
  const term = String(q || '').trim();
  if (term) {
    params.push(`%${term}%`);
    where.push(`(${alias}.product_code ILIKE $${params.length} OR ${alias}.description ILIKE $${params.length} OR COALESCE(${groupAlias}.name, '') ILIKE $${params.length})`);
  }
  const gid = Number(group_id);
  if (Number.isInteger(gid) && gid > 0) {
    params.push(gid);
    where.push(`${alias}.product_group_id = $${params.length}`);
  }
  return where;
}

// ----------------------------------------------------------------------
// Sugestões
// ----------------------------------------------------------------------

function baseDiscount(reason, s) {
  if (reason === 'EXPIRING') {
    if (s.days_to_expire <= 15) return 30;
    if (s.days_to_expire <= 30) return 25;
    return 15;
  }
  if (reason === 'STALE') return s.days_without_sale >= 180 ? 20 : 15;
  if (reason === 'CURVE_C') return 12;
  return 8; // ABOVE_MAX
}

export async function listSuggestions({ q = '', group_id = null, reason = '', stale_days, expiring_days } = {}) {
  await ensurePromotionsSchema();
  const settings = await loadSettings();
  const staleDays = Math.max(15, Math.round(toNum(stale_days, settings.stale_days)));
  const expiringDays = Math.max(1, Math.round(toNum(expiring_days, settings.expiring_days)));
  const withPdv = await hasPdvSales();

  const params = [expiringDays];
  const where = filtersSql(params, { q, group_id });

  const sql = `
    WITH
    ${salesLinesCte(`(CURRENT_DATE - 365)`, { withPdv })},

    sales AS (
      SELECT product_code,
             MAX(sold_at) AS last_sale,
             SUM(qty) FILTER (WHERE sold_at >= CURRENT_DATE - 90) AS qty_90,
             SUM(revenue) FILTER (WHERE sold_at >= CURRENT_DATE - 90) AS rev_90
        FROM sales_lines
       GROUP BY product_code
    ),

    abc AS (
      SELECT product_code,
             SUM(rev_90) OVER (ORDER BY rev_90 DESC, product_code ROWS UNBOUNDED PRECEDING)
               / NULLIF(SUM(rev_90) OVER (), 0) AS cum_share
        FROM sales
       WHERE COALESCE(rev_90, 0) > 0
    ),

    lots AS (
      SELECT l.product_stock_id,
             MIN(l.expires_at) AS next_expiry,
             SUM(l.qty_on_hand) AS expiring_qty
        FROM ${TB_LOTS} l
       WHERE l.qty_on_hand > 0
         AND l.expires_at IS NOT NULL
         AND l.expires_at >= CURRENT_DATE
         AND l.expires_at <= CURRENT_DATE + $1::int
         AND COALESCE((to_jsonb(l)->>'is_active')::boolean, true)
         AND to_jsonb(l)->>'deleted_at' IS NULL
         AND to_jsonb(l)->>'blocked_at' IS NULL
       GROUP BY l.product_stock_id
    )

    SELECT
      p.product_code, p.description, p.product_group_id, g.name AS group_name,
      COALESCE(p.cost_price, 0) AS cost_price, pp.sale_price AS regular_price,
      COALESCE(ps.stock_qty, 0) AS stock_qty, COALESCE(ps.stock_max, 0) AS stock_max,
      p.created_at::date AS created_at,
      s.last_sale, COALESCE(s.qty_90, 0) AS qty_90, COALESCE(s.rev_90, 0) AS rev_90,
      a.cum_share,
      lt.next_expiry, COALESCE(lt.expiring_qty, 0) AS expiring_qty
    FROM ${TB_PRODUCTS} p
    JOIN ${TB_STOCK} ps ON ps.product_stock_id = p.product_stock_id
    LEFT JOIN ${TB_GROUPS} g ON g.product_group_id = p.product_group_id
    LEFT JOIN ${TB_PRICES} pp ON pp.product_code = p.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
    LEFT JOIN sales s ON s.product_code = p.product_code
    LEFT JOIN abc a ON a.product_code = p.product_code
    LEFT JOIN lots lt ON lt.product_stock_id = p.product_stock_id
    WHERE COALESCE(p.is_active, true)
      AND COALESCE(ps.stock_qty, 0) > 0
      AND NOT EXISTS (
        SELECT 1 FROM ${TB_PROMOTIONS} o
         WHERE o.product_code = p.product_code AND o.ended_at IS NULL
           AND (o.ends_at IS NULL OR o.ends_at >= CURRENT_DATE)
      )
      ${where.length ? `AND ${where.join(' AND ')}` : ''}
  `;

  const { rows } = await pool.query(sql, params);
  const today = todayIso();
  const minMargin = settings.min_margin_pct / 100;

  const all = [];
  for (const r of rows) {
    const cost = toNum(r.cost_price);
    const regular = toNum(r.regular_price, null);
    const stock = toNum(r.stock_qty);
    const stockMax = toNum(r.stock_max);
    const qty90 = toNum(r.qty_90);
    const lastSale = dateOnly(r.last_sale);
    const createdAt = dateOnly(r.created_at);
    const nextExpiry = dateOnly(r.next_expiry);

    // Sem venda em 365 dias: conta desde o cadastro (ou "365+")
    const daysWithoutSale = lastSale
      ? daysBetween(lastSale, today)
      : (createdAt ? Math.max(daysBetween(createdAt, today), 0) : 366);
    const monthlyQty = qty90 / 3;
    const coverageMonths = monthlyQty > 0 ? stock / monthlyQty : null;
    const share = r.cum_share === null ? null : toNum(r.cum_share);
    const curve = share === null ? (lastSale ? 'C' : null) : (share <= 0.8 ? 'A' : share <= 0.95 ? 'B' : 'C');

    const s = {
      product_code: r.product_code,
      description: r.description,
      product_group_id: r.product_group_id,
      group_name: r.group_name,
      cost_price: cost,
      regular_price: regular,
      stock_qty: stock,
      stock_max: stockMax,
      stock_cost: round2(stock * cost),
      last_sale: lastSale,
      never_sold_365: !lastSale,
      days_without_sale: daysWithoutSale,
      qty_90: qty90,
      coverage_months: coverageMonths === null ? null : round2(coverageMonths),
      curve,
      next_expiry: nextExpiry,
      expiring_qty: toNum(r.expiring_qty),
      days_to_expire: nextExpiry ? daysBetween(today, nextExpiry) : null,
    };

    const reasons = [];
    if (nextExpiry) reasons.push('EXPIRING');
    if (daysWithoutSale >= staleDays) reasons.push('STALE');
    if (stockMax > 0 && stock > stockMax) reasons.push('ABOVE_MAX');
    if (curve === 'C' && coverageMonths !== null && coverageMonths >= 6) reasons.push('CURVE_C');
    if (!reasons.length) continue;

    const main = REASON_PRIORITY.find((k) => reasons.includes(k));
    let discount = baseDiscount(main, s);
    let marginLimited = false;

    // Margem mínima: preço promo >= custo / (1 - margem)
    const allowMarginBreak = main === 'EXPIRING' && s.days_to_expire <= 15;
    if (regular > 0 && cost > 0 && !allowMarginBreak) {
      const maxDisc = Math.floor((1 - cost / ((1 - minMargin) * regular)) * 100);
      if (maxDisc < discount) {
        discount = Math.max(0, maxDisc);
        marginLimited = true;
      }
    }

    all.push({
      ...s,
      reason: main,
      reasons,
      reason_label: SUGGESTION_REASONS[main],
      reasons_label: reasons.map((k) => SUGGESTION_REASONS[k]).join(' · '),
      suggested_discount_pct: discount,
      suggested_price: regular > 0 && discount > 0 ? round2(regular * (1 - discount / 100)) : null,
      margin_limited: marginLimited,
      promo_reason: main === 'CURVE_C' ? 'CURVE_C' : main,
    });
  }

  const summary = {};
  for (const k of REASON_PRIORITY) {
    const list = all.filter((s) => s.reasons.includes(k));
    summary[k] = { count: list.length, stock_cost: round2(list.reduce((t, s) => t + s.stock_cost, 0)) };
  }

  const wanted = String(reason || '').toUpperCase();
  const data = (REASON_PRIORITY.includes(wanted) ? all.filter((s) => s.reasons.includes(wanted)) : all)
    .sort((a, b) => REASON_PRIORITY.indexOf(a.reason) - REASON_PRIORITY.indexOf(b.reason)
      || (a.days_to_expire ?? 9999) - (b.days_to_expire ?? 9999)
      || b.stock_cost - a.stock_cost);

  return {
    data,
    summary: { ...summary, total: data.length, stock_cost: round2(data.reduce((t, s) => t + s.stock_cost, 0)) },
    settings: { ...settings, stale_days: staleDays, expiring_days: expiringDays },
  };
}

// ----------------------------------------------------------------------
// Desempenho
// ----------------------------------------------------------------------

function resultOf(variation, status) {
  if (status === 'SCHEDULED') return { key: 'WAITING', label: 'Ainda não começou' };
  if (variation === null) return { key: 'NEW', label: 'Sem venda antes' };
  if (variation >= 20) return { key: 'GOOD', label: 'Funcionou' };
  if (variation > -5) return { key: 'WEAK', label: 'Pouco efeito' };
  return { key: 'BAD', label: 'Não vendeu mais' };
}

export async function listPerformance({ q = '', group_id = null, start, end, campaign_id = null } = {}) {
  await ensurePromotionsSchema();
  const withPdv = await hasPdvSales();
  const today = todayIso();
  const endDate = isoDate(end) || today;
  const startDate = isoDate(start) || new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);

  const params = [startDate, endDate];
  const where = filtersSql(params, { q, group_id });
  const cid = String(campaign_id ?? '').trim().toUpperCase();
  if (cid === 'NONE') where.push('pd.campaign_id IS NULL');
  else if (Number.isInteger(Number(cid)) && Number(cid) > 0) {
    params.push(Number(cid));
    where.push(`pd.campaign_id = $${params.length}`);
  }

  const sql = `
    WITH
    promo AS (
      SELECT pr.*,
             LEAST(COALESCE(pr.ended_at::date, CURRENT_DATE), COALESCE(pr.ends_at, CURRENT_DATE), CURRENT_DATE) AS win_end
        FROM ${TB_PROMOTIONS} pr
       WHERE pr.starts_at <= $2::date
         AND pr.starts_at <= CURRENT_DATE
         AND LEAST(COALESCE(pr.ended_at::date, CURRENT_DATE), COALESCE(pr.ends_at, CURRENT_DATE), CURRENT_DATE) >= $1::date
    ),
    promo_days AS (
      SELECT pr.*, LEAST(GREATEST(pr.win_end - pr.starts_at + 1, 1), 90) AS before_days
        FROM promo pr
       WHERE pr.win_end >= pr.starts_at
    ),
    ${salesLinesCte(`(SELECT COALESCE(MIN(starts_at), CURRENT_DATE) - 90 FROM promo)`, { withPdv })},
    agg AS (
      SELECT pd.promotion_id,
             SUM(sl.qty) FILTER (WHERE sl.sold_at BETWEEN pd.starts_at AND pd.win_end) AS qty_promo,
             SUM(sl.revenue) FILTER (WHERE sl.sold_at BETWEEN pd.starts_at AND pd.win_end) AS revenue_promo,
             SUM(sl.qty) FILTER (WHERE sl.sold_at < pd.starts_at) AS qty_before
        FROM promo_days pd
        JOIN sales_lines sl
          ON sl.product_code = pd.product_code
         AND sl.sold_at BETWEEN pd.starts_at - pd.before_days AND pd.win_end
       GROUP BY pd.promotion_id
    )
    SELECT pd.promotion_id, pd.product_code, p.description, g.name AS group_name,
           pd.starts_at, pd.ends_at, pd.ended_at, pd.win_end, pd.before_days, pd.reason,
           pd.campaign_id, cp.name AS campaign_name,
           pd.promo_price, COALESCE(pd.regular_price, pp.sale_price) AS regular_price,
           COALESCE(p.cost_price, 0) AS cost_price,
           (pd.win_end - pd.starts_at + 1) AS promo_days,
           COALESCE(a.qty_promo, 0) AS qty_promo, COALESCE(a.revenue_promo, 0) AS revenue_promo,
           COALESCE(a.qty_before, 0) AS qty_before,
           CASE WHEN pd.ended_at IS NOT NULL OR (pd.ends_at IS NOT NULL AND pd.ends_at < CURRENT_DATE)
                THEN 'ENDED' ELSE 'ACTIVE' END AS status
      FROM promo_days pd
      JOIN ${TB_PRODUCTS} p ON p.product_code = pd.product_code
      LEFT JOIN ${TB_GROUPS} g ON g.product_group_id = p.product_group_id
      LEFT JOIN ${TB_PRICES} pp ON pp.product_code = p.product_code AND pp.price_id = ${VAREJO_PRICE_ID}
      LEFT JOIN agg a ON a.promotion_id = pd.promotion_id
      LEFT JOIN ${TB_CAMPAIGNS} cp ON cp.campaign_id = pd.campaign_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY pd.starts_at DESC, p.description
     LIMIT 5000
  `;

  const { rows } = await pool.query(sql, params);

  const data = rows.map((r) => {
    const promoDays = Math.max(1, Number(r.promo_days) || 1);
    const beforeDays = Math.max(1, Number(r.before_days) || 1);
    const qtyPromo = toNum(r.qty_promo);
    const qtyBefore = toNum(r.qty_before);
    const revenue = round2(toNum(r.revenue_promo));
    const cost = toNum(r.cost_price);
    const regular = toNum(r.regular_price, null);
    const perDayBefore = qtyBefore / beforeDays;
    const perDayPromo = qtyPromo / promoDays;
    const variation = perDayBefore > 0 ? round2(((perDayPromo - perDayBefore) / perDayBefore) * 100) : null;
    const grossProfit = round2(revenue - qtyPromo * cost);
    const discountGiven = regular > 0 ? round2(Math.max(0, qtyPromo * regular - revenue)) : 0;
    const result = resultOf(variation, r.status);
    return {
      promotion_id: Number(r.promotion_id),
      product_code: r.product_code,
      description: r.description,
      group_name: r.group_name,
      campaign_id: r.campaign_id === null ? null : Number(r.campaign_id),
      campaign_name: r.campaign_name,
      starts_at: dateOnly(r.starts_at),
      ends_at: dateOnly(r.ends_at),
      win_end: dateOnly(r.win_end),
      status: r.status,
      reason: r.reason,
      reason_label: REASONS[r.reason] || '',
      promo_price: toNum(r.promo_price),
      regular_price: regular,
      promo_days: promoDays,
      before_days: beforeDays,
      qty_before: qtyBefore,
      qty_promo: qtyPromo,
      per_day_before: round2(perDayBefore),
      per_day_promo: round2(perDayPromo),
      variation_pct: variation,
      revenue,
      discount_given: discountGiven,
      gross_profit: grossProfit,
      margin_pct: revenue > 0 ? round2((grossProfit / revenue) * 100) : null,
      stock_cost_released: round2(qtyPromo * cost),
      result: result.key,
      result_label: result.label,
    };
  });

  const sum = (k) => round2(data.reduce((t, r) => t + (r[k] || 0), 0));
  const totalBeforePerDay = data.reduce((t, r) => t + r.per_day_before, 0);
  const totalPromoPerDay = data.reduce((t, r) => t + r.per_day_promo, 0);
  const revenue = sum('revenue');
  const grossProfit = sum('gross_profit');
  const summary = {
    total: data.length,
    revenue,
    qty_promo: sum('qty_promo'),
    gross_profit: grossProfit,
    margin_pct: revenue > 0 ? round2((grossProfit / revenue) * 100) : null,
    discount_given: sum('discount_given'),
    qty_variation_pct: totalBeforePerDay > 0 ? round2(((totalPromoPerDay - totalBeforePerDay) / totalBeforePerDay) * 100) : null,
    stock_cost_released: round2(data
      .filter((r) => r.reason === 'STALE' || r.reason === 'EXPIRING' || r.reason === 'ABOVE_MAX' || r.reason === 'CURVE_C')
      .reduce((t, r) => t + r.stock_cost_released, 0)),
    good: data.filter((r) => r.result === 'GOOD').length,
  };

  return { data, summary, period: { start: startDate, end: endDate } };
}

export default { SUGGESTION_REASONS, listSuggestions, listPerformance };
