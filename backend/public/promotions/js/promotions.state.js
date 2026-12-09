// ╔══════════════════════════════════════════════════════════════════════╗
// ║ promotions.state.js — Estado, elementos e formatação                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

const $ = (sel) => document.querySelector(sel);

export const state = {
  tab: 'list',
  page: 1,
  pageSize: 50,
  settings: { min_margin_pct: 10, stale_days: 90, expiring_days: 60, ending_soon_days: 7 },
  data: { list: [], camp: [], sug: [], perf: [] },
  summary: { list: null, camp: null, sug: null, perf: null },
  loaded: { list: false, camp: false, sug: false, perf: false },
  // Campanhas abertas e encerradas (selects do filtro e do modal)
  campaigns: [],
  sort: {
    list: { column: '', direction: 'asc' },
    camp: { column: '', direction: 'asc' },
    sug: { column: '', direction: 'asc' },
    perf: { column: '', direction: 'asc' },
  },
  selected: { list: new Set(), sug: new Set() },
};

export const dom = {
  q: $('#q'),
  groupFilter: $('#groupFilter'),
  statusFilter: $('#statusFilter'),
  campaignFilter: $('#campaignFilter'),
  campStatusFilter: $('#campStatusFilter'),
  btnNewCampaign: $('#btnNewCampaign'),
  reasonFilter: $('#reasonFilter'),
  staleDays: $('#staleDays'),
  expiringDays: $('#expiringDays'),
  periodFilter: $('#periodFilter'),
  btnSearch: $('#btnSearch'),
  btnSettings: $('#btnSettings'),
  btnExportPdf: $('#btnExportPdf'),
  btnExportExcel: $('#btnExportExcel'),
  btnNew: $('#btnNew'),
  kpis: $('#kpis'),
  footInfo: $('#footInfo'),
  btnBatchEdit: $('#btnBatchEdit'),
  btnBatchEnd: $('#btnBatchEnd'),
  btnBatchPromo: $('#btnBatchPromo'),
  btnPrev: $('#btnPrev'),
  btnNext: $('#btnNext'),
  pageInfo: $('#pageInfo'),
  rowsPerPage: $('#rowsPerPage'),
  tables: { list: $('#tableList'), camp: $('#tableCamp'), sug: $('#tableSug'), perf: $('#tablePerf') },
  tbodies: { list: $('#tbodyList'), camp: $('#tbodyCamp'), sug: $('#tbodySug'), perf: $('#tbodyPerf') },
  checkAll: { list: $('#checkAllList'), sug: $('#checkAllSug') },
};

// ----------------------------------------------------------------------
// Formatação
// ----------------------------------------------------------------------

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function brl(v) {
  if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function pct(v, digits = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export function signedPct(v) {
  if (v === null || v === undefined) return '—';
  return `${v > 0 ? '+' : ''}${pct(v, 0)}`;
}

export function qty(v) {
  return Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

export function dateBR(v) {
  const s = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—';
}

export function shortDate(v) {
  const s = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '—';
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDecimal(v) {
  const s = String(v ?? '').trim().replace(/[R$\s%]/g, '');
  if (!s) return NaN;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(normalized);
}

// summary-pill pequeno (selo dentro da tabela)
export function pill(tone, text, title = '') {
  const cls = tone ? ` summary-pill--${tone}` : '';
  return `<span class="summary-pill summary-height-1${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;
}

// summary-pill do resumo (KPI)
export function kpi(tone, label, value, { filter = '', active = false, title = '' } = {}) {
  const cls = tone ? ` summary-pill--${tone}` : '';
  const tag = filter ? 'button' : 'div';
  const attrs = filter
    ? ` type="button" data-kpi-filter="${esc(filter)}" aria-pressed="${active}"`
    : '';
  return `<${tag} class="summary-pill${cls}"${attrs}${title ? ` title="${esc(title)}"` : ''}><span>${active ? '✓ ' : ''}${esc(label)}&nbsp;<b>${esc(value)}</b></span></${tag}>`;
}

export const STATUS_PILL = {
  ACTIVE: ['success', 'Ativa'],
  ENDING: ['warning', 'Terminando'],
  SCHEDULED: ['info', 'Agendada'],
  ENDED: ['danger', 'Encerrada'],
  FLAGGED: ['', 'Marcado, sem preço'],
};

export const REASON_PILL = {
  EXPIRING: 'warning',
  STALE: 'danger',
  ABOVE_MAX: 'primary',
  CURVE_C: 'info',
};

export const RESULT_PILL = {
  GOOD: 'success',
  WEAK: 'warning',
  BAD: 'danger',
  NEW: 'info',
  WAITING: '',
};
