// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/googleAdsApi.js — Google Ads API (REST + GAQL)   ║
// ║ Lê métricas diárias por campanha para gravar em marketingAdsEntries.║
// ║                                                                      ║
// ║ Variáveis de ambiente:                                               ║
// ║   GOOGLE_ADS_DEVELOPER_TOKEN    opcional e obsoleto: o Google        ║
// ║                                 aposentou o token em 09/2026. O      ║
// ║                                 acesso vem do projeto Google Cloud   ║
// ║                                 dono do cliente OAuth (API ativada + ║
// ║                                 acesso Explorer/Básico). Só é        ║
// ║                                 enviado se estiver cadastrado.       ║
// ║   GOOGLE_ADS_CUSTOMER_ID        conta de anúncios, ex.: 568-332-6611 ║
// ║   GOOGLE_ADS_LOGIN_CUSTOMER_ID  opcional: conta de administrador     ║
// ║                                 (MCC) quando o acesso vem por ela    ║
// ║   GOOGLE_ADS_API_VERSION        opcional (padrão abaixo)             ║
// ║ OAuth (client id/secret e conexão da conta): googleAdsOauth.js.      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getAccessToken, oauthClient } from './googleAdsOauth.js';

const DEFAULT_VERSION = 'v26';

// Categorias de conversão contadas como lead (o resto que não é compra fica
// só no total de conversões da plataforma).
// Leads = formulários e afins. "Contato" (clique no WhatsApp do site) vai
// para a coluna Conversas, para separar Formulário x WhatsApp na tela.
const CONTACT_CATEGORIES = new Set(['CONTACT']);
const LEAD_CATEGORIES = new Set([
  'SUBMIT_LEAD_FORM', 'PHONE_CALL_LEAD', 'IMPORTED_LEAD', 'QUALIFIED_LEAD',
  'CONVERTED_LEAD', 'BOOK_APPOINTMENT', 'REQUEST_QUOTE', 'SIGNUP', 'LEAD',
]);
const PURCHASE_CATEGORIES = new Set(['PURCHASE']);

const CHANNEL_MAP = {
  SEARCH: 'SEARCH',
  DISPLAY: 'DISPLAY',
  VIDEO: 'VIDEO',
  SHOPPING: 'SHOPPING',
  PERFORMANCE_MAX: 'PERFORMANCE_MAX',
  DEMAND_GEN: 'DISCOVERY',
  DISCOVERY: 'DISCOVERY',
};

const digits = (v) => String(v || '').replace(/\D/g, '');

export function googleAdsConfig() {
  const developerToken = String(process.env.GOOGLE_ADS_DEVELOPER_TOKEN || '').trim();
  const customerId = digits(process.env.GOOGLE_ADS_CUSTOMER_ID);
  const loginCustomerId = digits(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const version = String(process.env.GOOGLE_ADS_API_VERSION || DEFAULT_VERSION).trim();
  const client = oauthClient();

  const missing = [
    !client.clientId && 'GOOGLE_ADS_CLIENT_ID',
    !client.clientSecret && 'GOOGLE_ADS_CLIENT_SECRET',
    customerId.length !== 10 && 'GOOGLE_ADS_CUSTOMER_ID',
  ].filter(Boolean);

  return {
    developerToken, customerId, loginCustomerId, version, missing, configured: missing.length === 0,
  };
}

export const formatCustomerId = (id) => (id && id.length === 10 ? `${id.slice(0, 3)}-${id.slice(3, 6)}-${id.slice(6)}` : id || null);

function apiError(message, status = 502) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Dicas em português para os erros mais comuns na configuração
const HINTS = {
  CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION: 'O projeto do Google Cloud dono do cliente OAuth só tem acesso de teste. Na página "Google Ads API" desse projeto no Cloud Console, peça o acesso Explorer ou Básico.',
  DEVELOPER_TOKEN_NOT_APPROVED: 'O token de desenvolvedor só tem acesso de teste. Peça o "Acesso básico" na Central da API da conta de administrador.',
  DEVELOPER_TOKEN_INVALID: 'Confira o GOOGLE_ADS_DEVELOPER_TOKEN.',
  USER_PERMISSION_DENIED: 'A conta Google conectada não tem acesso a essa conta de anúncios (ou falta o GOOGLE_ADS_LOGIN_CUSTOMER_ID da conta de administrador).',
  CUSTOMER_NOT_ENABLED: 'A conta de anúncios não está ativa.',
  NOT_ADS_USER: 'A conta Google conectada não tem acesso ao Google Ads.',
  INVALID_CUSTOMER_ID: 'Confira o GOOGLE_ADS_CUSTOMER_ID (10 dígitos, ex.: 568-332-6611).',
};

function describeError(json, status) {
  const first = json?.error?.details?.flatMap((d) => d.errors || [])?.[0];
  const code = first ? Object.values(first.errorCode || {})[0] : null;
  const msg = first?.message || json?.error?.message || `HTTP ${status}`;
  const hint = HINTS[code] ? ` ${HINTS[code]}` : '';
  return `Google Ads API: ${msg}${code ? ` (${code})` : ''}.${hint}`;
}

/** Executa uma consulta GAQL e devolve todas as linhas (percorre as páginas). */
export async function gaqlSearch(query, cfg = googleAdsConfig()) {
  if (!cfg.configured) {
    throw apiError(`Integração com o Google Ads não configurada (falta: ${cfg.missing.join(', ')}).`, 400);
  }
  const accessToken = await getAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };
  // Token de desenvolvedor foi aposentado pelo Google: só envia se ainda existir.
  if (cfg.developerToken) headers['developer-token'] = cfg.developerToken;
  if (cfg.loginCustomerId) headers['login-customer-id'] = cfg.loginCustomerId;

  const url = `https://googleads.googleapis.com/${cfg.version}/customers/${cfg.customerId}/googleAds:search`;
  const rows = [];
  let pageToken;
  let guard = 0;
  do {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(pageToken ? { query, pageToken } : { query }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) throw apiError(describeError(json, res.status));
    rows.push(...(json.results || []));
    pageToken = json.nextPageToken;
    guard += 1;
  } while (pageToken && guard < 200);
  return rows;
}

const iso = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => Number(v) || 0;

/**
 * Métricas diárias por campanha (datas AAAA-MM-DD), prontas para gravar em
 * marketingAdsEntries. Leads = conversões de categorias de lead; compras =
 * categoria PURCHASE.
 */
export async function fetchGoogleDailyCampaignInsights({ since, until }) {
  if (!iso.test(since) || !iso.test(until)) throw apiError('Período inválido.', 400);
  const cfg = googleAdsConfig();
  const where = `segments.date BETWEEN '${since}' AND '${until}'`;

  const [base, byCategory] = await Promise.all([
    gaqlSearch(`
      SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
             segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros
        FROM campaign
       WHERE ${where}`, cfg),
    gaqlSearch(`
      SELECT campaign.id, segments.date, segments.conversion_action_category,
             metrics.conversions, metrics.conversions_value
        FROM campaign
       WHERE ${where} AND metrics.conversions > 0`, cfg),
  ]);

  const conv = {};
  for (const r of byCategory) {
    const key = `${r.campaign?.id}|${r.segments?.date}`;
    const cat = String(r.segments?.conversionActionCategory || '');
    const c = (conv[key] ||= { leads: 0, contacts: 0, purchases: 0, purchaseValue: 0 });
    if (LEAD_CATEGORIES.has(cat)) c.leads += num(r.metrics?.conversions);
    if (CONTACT_CATEGORIES.has(cat)) c.contacts += num(r.metrics?.conversions);
    if (PURCHASE_CATEGORIES.has(cat)) {
      c.purchases += num(r.metrics?.conversions);
      c.purchaseValue += num(r.metrics?.conversionsValue);
    }
  }

  return base
    .map((r) => {
      const id = String(r.campaign?.id || '');
      const date = r.segments?.date;
      const c = conv[`${id}|${date}`] || {};
      const status = String(r.campaign?.status || '').toUpperCase();
      return {
        platform: 'GOOGLE',
        external_campaign_id: id,
        campaign_name: String(r.campaign?.name || id).slice(0, 200),
        channel: CHANNEL_MAP[String(r.campaign?.advertisingChannelType || '').toUpperCase()] || 'OTHER',
        status: ['ENABLED', 'PAUSED', 'REMOVED'].includes(status) ? status : 'PAUSED',
        entry_date: date,
        impressions: Math.round(num(r.metrics?.impressions)),
        reach: 0, // Google não informa alcance no nível de campanha/dia
        clicks: Math.round(num(r.metrics?.clicks)),
        cost: Math.round(num(r.metrics?.costMicros) / 10000) / 100, // micros → reais (2 casas)
        leads: Math.round(c.leads || 0),
        conversations: Math.round(c.contacts || 0), // cliques no WhatsApp do site
        conversions: Math.round((c.purchases || 0) * 100) / 100,
        conv_value: Math.round((c.purchaseValue || 0) * 100) / 100,
        source: 'google-api',
      };
    })
    // Dia sem nada (campanha parada) não vira lançamento
    .filter((r) => r.external_campaign_id && iso.test(r.entry_date)
      && (r.impressions || r.clicks || r.cost || r.leads || r.conversations || r.conversions));
}
