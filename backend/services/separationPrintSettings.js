// ╔══════════════════════════════════════════════════════════════════════╗
// ║ separationPrintSettings.js — Parâmetros de impressão do PDF de       ║
// ║ separação do orçamento, um conjunto por formato (A4 / BOBINA_80).     ║
// ║ Guardado em budgetSettings.separation_print_settings (jsonb).         ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const SEPARATION_TEXT_KEYS = Object.freeze([
  'company',
  'cnpj',
  'title',
  'number',
  'issued',
  'customer',
  'customer_doc',
  'seller',
  'items_header',
  'sku',
  'qty',
  'description',
  'location',
  'ean',
  'totals',
  'notes',
  'footer',
]);

export const SEPARATION_COLUMN_KEYS = Object.freeze([
  'image',
  'lot',
  'location',
  'stock',
  'status',
  'pending',
]);

const t = (size, bold) => Object.freeze({ show: true, size, bold });

// Padrões = o que cada PDF já imprimia antes dos parâmetros.
const DEFAULT_TEXTS = Object.freeze({
  A4: Object.freeze({
    company: t(10, true),
    cnpj: t(8, false),
    title: t(12, true),
    number: t(8, false),
    issued: t(8, false),
    customer: t(8, false),
    customer_doc: t(8, false),
    seller: t(8, false),
    items_header: t(8.1, true),
    sku: t(8, false),
    qty: t(8, false),
    description: t(8, false),
    location: t(14, true),
    ean: t(6.5, false),
    totals: t(9, false),
    notes: t(8.5, false),
    footer: t(8, false),
  }),
  BOBINA_80: Object.freeze({
    company: t(10.5, true),
    cnpj: t(7, false),
    title: t(10.5, true),
    number: t(8, true),
    issued: t(7, false),
    customer: t(8, true),
    customer_doc: t(7, false),
    seller: t(7, false),
    items_header: t(7, true),
    sku: t(8, true),
    qty: t(9, true),
    description: t(8, false),
    location: t(7, true),
    ean: t(7, false),
    totals: t(8, true),
    notes: t(7, false),
    footer: t(7, false),
  }),
});

export const SEPARATION_PRINT_FORMATS = Object.freeze(['A4', 'BOBINA_80']);

export function defaultFormatSettings(format) {
  const texts = DEFAULT_TEXTS[format] || DEFAULT_TEXTS.A4;
  return {
    texts: Object.fromEntries(
      Object.entries(texts).map(([k, v]) => [k, { ...v }]),
    ),
    columns: Object.fromEntries(SEPARATION_COLUMN_KEYS.map((k) => [k, true])),
    sort: 'LOCATION',
    summary: true,
    // Só A4: folha deitada (layout original) ou em pé
    ...(format === 'A4' ? { orientation: 'landscape' } : {}),
  };
}

export function defaultSeparationPrintSettings() {
  return Object.fromEntries(
    SEPARATION_PRINT_FORMATS.map((f) => [f, defaultFormatSettings(f)]),
  );
}

function clampSize(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(24, Math.max(4, Math.round(n * 10) / 10));
}

// Normaliza um formato: chaves desconhecidas descartadas, faltantes = padrão.
export function normalizeFormatSettings(format, raw) {
  const base = defaultFormatSettings(format);
  const src = raw && typeof raw === 'object' ? raw : {};

  for (const key of SEPARATION_TEXT_KEYS) {
    const v = src.texts?.[key];
    if (!v || typeof v !== 'object') continue;
    const def = base.texts[key];
    base.texts[key] = {
      show: typeof v.show === 'boolean' ? v.show : def.show,
      size: clampSize(v.size, def.size),
      bold: typeof v.bold === 'boolean' ? v.bold : def.bold,
    };
  }

  for (const key of SEPARATION_COLUMN_KEYS) {
    const v = src.columns?.[key];
    if (typeof v === 'boolean') base.columns[key] = v;
  }

  if (src.sort === 'BUDGET' || src.sort === 'LOCATION') base.sort = src.sort;
  if (typeof src.summary === 'boolean') base.summary = src.summary;
  if (format === 'A4' && (src.orientation === 'portrait' || src.orientation === 'landscape')) {
    base.orientation = src.orientation;
  }

  return base;
}

export function normalizeSeparationPrintSettings(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { value = null; }
  }
  const src = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(
    SEPARATION_PRINT_FORMATS.map((f) => [f, normalizeFormatSettings(f, src[f])]),
  );
}

// Helper para os geradores: estilo de um texto (fonte, tamanho, mostrar).
export function createTextStyler(formatSettings, format, fonts = {}) {
  const settings = formatSettings || defaultFormatSettings(format);
  const regular = fonts.regular || 'Helvetica';
  const bold = fonts.bold || 'Helvetica-Bold';
  return (key) => {
    const s = settings.texts?.[key] || defaultFormatSettings(format).texts[key];
    return {
      show: s.show !== false,
      size: s.size,
      font: s.bold ? bold : regular,
    };
  };
}
