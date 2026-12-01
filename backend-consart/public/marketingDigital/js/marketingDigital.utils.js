// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.utils.js          ║
// ║ Formatação, datas do período e cálculo de métricas                  ║
// ╚══════════════════════════════════════════════════════════════════════╝

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const dec = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

export const fmtMoney = (v) => brl.format(Number(v) || 0);
export const fmtInt = (v) => int.format(Number(v) || 0);
export const fmtDec = (v) => dec.format(Number(v) || 0);
export const fmtPct = (v) => `${dec.format(Number(v) || 0)}%`;
export const fmtRoas = (v) => `${dec.format(Number(v) || 0)}x`;
export const dash = (ok, text) => (ok ? text : '—');

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function fmtDate(iso) {
  const [y, m, d] = String(iso || '').split('-');
  return d ? `${d}/${m}/${y}` : '';
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
export const today = () => isoDate(new Date());

/** Converte o preset do select em { date_from, date_to } (strings ISO). */
export function periodRange(preset) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  if (/^\d+$/.test(preset)) {
    const from = new Date(y, m, now.getDate() - (Number(preset) - 1));
    return { date_from: isoDate(from), date_to: isoDate(now) };
  }
  switch (preset) {
    case 'thisMonth': return { date_from: isoDate(new Date(y, m, 1)), date_to: isoDate(now) };
    case 'lastMonth': return { date_from: isoDate(new Date(y, m - 1, 1)), date_to: isoDate(new Date(y, m, 0)) };
    case 'thisYear': return { date_from: isoDate(new Date(y, 0, 1)), date_to: isoDate(now) };
    case 'all': return { date_from: '', date_to: '' };
    default: return null; // custom: usa os campos de data
  }
}

/** Soma métricas de uma lista de lançamentos e calcula os indicadores. */
export function totals(rows) {
  const t = rows.reduce((acc, r) => {
    acc.cost += Number(r.cost) || 0;
    acc.impressions += Number(r.impressions) || 0;
    acc.reach += Number(r.reach) || 0;
    acc.clicks += Number(r.clicks) || 0;
    acc.leads += Number(r.leads) || 0;
    acc.conversations += Number(r.conversations) || 0;
    acc.conversions += Number(r.conversions) || 0;
    acc.convValue += Number(r.convValue) || 0;
    return acc;
  }, { cost: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, conversations: 0, conversions: 0, convValue: 0 });

  return withRatios(t);
}

export function withRatios(t) {
  return {
    ...t,
    ctr: t.impressions > 0 ? (t.clicks / t.impressions) * 100 : null,
    cpc: t.clicks > 0 ? t.cost / t.clicks : null,
    cpm: t.impressions > 0 ? (t.cost / t.impressions) * 1000 : null,
    cpl: t.leads > 0 ? t.cost / t.leads : null,
    cpconv: t.conversations > 0 ? t.cost / t.conversations : null,
    cpa: t.conversions > 0 ? t.cost / t.conversions : null,
    roas: t.cost > 0 ? t.convValue / t.cost : null,
  };
}
