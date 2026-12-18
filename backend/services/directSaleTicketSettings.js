// ╔══════════════════════════════════════════════════════════════════════╗
// ║ directSaleTicketSettings.js — Parâmetros de impressão do ticket da    ║
// ║ Venda Direta. Guardado em budgetSettings.direct_sale_print_settings: ║
// ║   { A4: { orientation }, BOBINA_80: { texts, show_sku, signature } }  ║
// ║ Formato (A4 / BOBINA_80) em budgetSettings.direct_sale_ticket_format. ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const DIRECT_SALE_TICKET_FORMATS = Object.freeze(['A4', 'BOBINA_80']);
export const DEFAULT_DIRECT_SALE_TICKET_FORMAT = 'BOBINA_80';

export const DIRECT_SALE_TEXT_KEYS = Object.freeze([
  'company',
  'cnpj',
  'address',
  'title',
  'number',
  'notice',
  'issued',
  'customer',
  'customer_doc',
  'customer_address',
  'customer_phone',
  'seller',
  'items_header',
  'description',
  'item_values',
  'totals',
  'total',
  'payments',
  'notes',
  'footer',
]);

const t = (size, bold) => Object.freeze({ show: true, size, bold });

const DEFAULT_TEXTS = Object.freeze({
  company: t(10.5, true),
  cnpj: t(7, false),
  address: t(7, false),
  title: t(11, true),
  number: t(9, true),
  notice: t(8, true),
  issued: t(7, false),
  customer: t(8, true),
  customer_doc: t(7, false),
  customer_address: t(7, false),
  customer_phone: t(7, false),
  seller: t(7, false),
  items_header: t(7, true),
  description: t(8, false),
  item_values: t(8, false),
  totals: t(8, false),
  total: t(11, true),
  payments: t(8, false),
  notes: t(7, false),
  footer: t(7, false),
});

export function normalizeDirectSaleTicketFormat(value) {
  const format = String(value || '').trim().toUpperCase();
  return DIRECT_SALE_TICKET_FORMATS.includes(format) ? format : DEFAULT_DIRECT_SALE_TICKET_FORMAT;
}

export function normalizeOrientation(value) {
  return String(value || '').trim().toLowerCase() === 'landscape' ? 'landscape' : 'portrait';
}

export function defaultDirectSalePrintSettings() {
  return {
    A4: { orientation: 'portrait' },
    BOBINA_80: {
      texts: Object.fromEntries(Object.entries(DEFAULT_TEXTS).map(([k, v]) => [k, { ...v }])),
      show_sku: true,
      signature: true,
    },
  };
}

function clampSize(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(24, Math.max(4, Math.round(n * 10) / 10));
}

export function normalizeDirectSalePrintSettings(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  const src = value && typeof value === 'object' ? value : {};
  const out = defaultDirectSalePrintSettings();

  out.A4.orientation = normalizeOrientation(src.A4?.orientation);

  const bob = src.BOBINA_80 && typeof src.BOBINA_80 === 'object' ? src.BOBINA_80 : {};
  for (const key of DIRECT_SALE_TEXT_KEYS) {
    const v = bob.texts?.[key];
    if (!v || typeof v !== 'object') continue;
    const def = out.BOBINA_80.texts[key];
    out.BOBINA_80.texts[key] = {
      show: typeof v.show === 'boolean' ? v.show : def.show,
      size: clampSize(v.size, def.size),
      bold: typeof v.bold === 'boolean' ? v.bold : def.bold,
    };
  }
  if (typeof bob.show_sku === 'boolean') out.BOBINA_80.show_sku = bob.show_sku;
  if (typeof bob.signature === 'boolean') out.BOBINA_80.signature = bob.signature;

  return out;
}

export function createTicketStyler(settings, fonts = {}) {
  const texts = settings?.texts || defaultDirectSalePrintSettings().BOBINA_80.texts;
  const regular = fonts.regular || 'Courier';
  const bold = fonts.bold || 'Courier-Bold';
  return (key) => {
    const s = texts[key] || DEFAULT_TEXTS[key] || t(8, false);
    return { show: s.show !== false, size: s.size, font: s.bold ? bold : regular };
  };
}
