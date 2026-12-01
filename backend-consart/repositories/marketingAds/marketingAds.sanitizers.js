// ╔════════════════════════════════════════════════════════════════════╗
// ║ marketingAds.sanitizers.js — normalização do payload               ║
// ║ Aceita camelCase (tela) e snake_case (API/importações)             ║
// ╚════════════════════════════════════════════════════════════════════╝

import { CHANNELS, DEFAULT_CHANNEL, PLATFORMS, STATUSES } from './marketingAds.constants.js';

export function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

export function platformFromSlug(slug) {
  const code = PLATFORMS[String(slug || '').toLowerCase()];
  if (!code) throw badRequest(`Plataforma inválida: ${slug}. Use meta-ads, google-ads ou linkedin-ads.`);
  return code;
}

export function normalizeDate(value) {
  const s = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function toNum(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function nonNegative(value, label) {
  const n = toNum(value);
  if (!Number.isFinite(n) || n < 0) throw badRequest(`${label} deve ser um número maior ou igual a zero.`);
  return n;
}

export function normalizeStatus(value) {
  const s = String(value || '').trim().toUpperCase();
  return STATUSES.includes(s) ? s : 'ENABLED';
}

export function normalizeChannel(platform, value) {
  const s = String(value || '').trim().toUpperCase();
  if (!s) return DEFAULT_CHANNEL[platform];
  return CHANNELS[platform].includes(s) ? s : 'OTHER';
}

export function toPositiveInt(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Monta o registro a gravar a partir do body da requisição. */
export function sanitizeEntry(platform, body = {}) {
  const campaignName = String(body.campaignName ?? body.campaign_name ?? '').trim().slice(0, 200);
  if (!campaignName) throw badRequest('Informe o nome da campanha.');

  const entryDate = normalizeDate(body.date ?? body.entry_date);
  if (!entryDate) throw badRequest('Informe a data (AAAA-MM-DD).');

  return {
    platform,
    campaign_name: campaignName,
    channel: normalizeChannel(platform, body.channel),
    status: normalizeStatus(body.status),
    entry_date: entryDate,
    impressions: Math.round(nonNegative(body.impressions, 'Impressões')),
    reach: Math.round(nonNegative(body.reach, 'Alcance')),
    clicks: Math.round(nonNegative(body.clicks, 'Cliques')),
    cost: nonNegative(body.cost, 'Investimento'),
    leads: Math.round(nonNegative(body.leads, 'Leads')),
    conversations: Math.round(nonNegative(body.conversations, 'Conversas')),
    conversions: nonNegative(body.conversions, 'Conversões'),
    conv_value: nonNegative(body.convValue ?? body.conv_value ?? body.conversionValue, 'Valor de conversão'),
    notes: String(body.notes ?? '').trim().slice(0, 2000) || null,
    source: String(body.source ?? 'manual').trim().slice(0, 20) || 'manual',
  };
}
