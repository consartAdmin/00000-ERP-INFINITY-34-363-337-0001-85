// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaAdsApi.js — Meta Marketing API               ║
// ║ Lê insights diários por campanha da conta de anúncios.               ║
// ║ Orçamentos/status: ver metaBudgetApi.js (precisa de ads_management).║
// ║                                                                      ║
// ║ Variáveis de ambiente (secret ENV_FILE_CONSART / Secret Manager):    ║
// ║   META_ACCESS_TOKEN    token do usuário do sistema (permissão ads_read)║
// ║   META_AD_ACCOUNT_ID   ex.: act_1842315833794217 (o "act_" é opcional)║
// ║   META_GRAPH_VERSION   opcional (padrão abaixo)                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

const DEFAULT_VERSION = 'v23.0';

// Leads: "lead" já é o total (formulário + site). Se não vier, soma as partes.
const LEAD_TOTAL = 'lead';
const LEAD_PARTS = ['onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'];
// Compras: "omni_purchase" junta site/app/loja; senão usa "purchase".
const PURCHASE_TYPES = ['omni_purchase', 'purchase'];
// Conversas iniciadas em apps de mensagem (WhatsApp, Messenger, Direct)
export const CONVERSATION_TYPES = ['onsite_conversion.messaging_conversation_started_7d'];

export function metaConfig() {
  const token = String(process.env.META_ACCESS_TOKEN || '').trim();
  const rawAccount = String(process.env.META_AD_ACCOUNT_ID || '').trim();
  const account = rawAccount ? (rawAccount.startsWith('act_') ? rawAccount : `act_${rawAccount}`) : '';
  const version = String(process.env.META_GRAPH_VERSION || DEFAULT_VERSION).trim();

  return { token, account, version, configured: Boolean(token && account) };
}

function apiError(message, status = 502) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function graphRequest(url, init) {
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json.error?.message || `HTTP ${res.status}`;
    // 190 = token inválido/expirado; 200/10 = sem permissão. Não devolve 401
    // para a tela não confundir com o login do ERP expirado.
    const hint = [190, 200, 10].includes(json.error?.code)
      ? ' Verifique o token (META_ACCESS_TOKEN), as permissões dele e os ativos (conta de anúncios e Página) atribuídos ao usuário do sistema.'
      : '';
    const detail = json.error?.error_user_msg ? ` ${json.error.error_user_msg}` : '';
    throw apiError(`Meta API: ${msg}.${detail}${hint}`, 502);
  }
  return json;
}

export function graphGet(url) {
  return graphRequest(url);
}

/** POST na Graph API (alterações: orçamento, status). params vão no corpo. */
export function graphPost(url, params) {
  return graphRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

/** Percorre todas as páginas de um endpoint da Graph API. */
export async function graphGetAll(firstUrl) {
  const rows = [];
  let url = firstUrl;
  let guard = 0;
  while (url && guard < 200) {
    const page = await graphGet(url);
    rows.push(...(page.data || []));
    url = page.paging?.next || null;
    guard += 1;
  }
  return rows;
}

export function actionValue(list, type) {
  const item = (list || []).find((a) => a.action_type === type);
  return item ? Number(item.value) || 0 : null;
}

export function firstActionValue(list, types) {
  for (const t of types) {
    const v = actionValue(list, t);
    if (v !== null) return v;
  }
  return 0;
}

export function countLeads(actions) {
  const total = actionValue(actions, LEAD_TOTAL);
  if (total !== null) return total;
  return LEAD_PARTS.reduce((sum, t) => sum + (actionValue(actions, t) || 0), 0);
}

function mapStatus(effectiveStatus) {
  const s = String(effectiveStatus || '').toUpperCase();
  if (s === 'ACTIVE') return 'ENABLED';
  if (['DELETED', 'ARCHIVED'].includes(s)) return 'REMOVED';
  return 'PAUSED';
}

/** Status atual de cada campanha da conta: { [campaign_id]: 'ENABLED'|'PAUSED'|'REMOVED' } */
async function fetchCampaignStatuses(cfg) {
  const params = new URLSearchParams({
    fields: 'id,effective_status',
    limit: '500',
    access_token: cfg.token,
  });
  const rows = await graphGetAll(`https://graph.facebook.com/${cfg.version}/${cfg.account}/campaigns?${params}`);
  return Object.fromEntries(rows.map((c) => [c.id, mapStatus(c.effective_status)]));
}

/**
 * Insights diários por campanha no intervalo informado (datas AAAA-MM-DD).
 * Retorna registros prontos para gravar em marketingAdsEntries.
 */
export async function fetchMetaDailyCampaignInsights({ since, until }) {
  const cfg = metaConfig();
  if (!cfg.configured) {
    throw apiError('Integração com o Meta não configurada (META_ACCESS_TOKEN e META_AD_ACCOUNT_ID).', 400);
  }

  const params = new URLSearchParams({
    level: 'campaign',
    time_increment: '1',
    time_range: JSON.stringify({ since, until }),
    fields: 'campaign_id,campaign_name,date_start,spend,impressions,reach,clicks,actions,action_values',
    limit: '500',
    access_token: cfg.token,
  });

  const [insights, statuses] = await Promise.all([
    graphGetAll(`https://graph.facebook.com/${cfg.version}/${cfg.account}/insights?${params}`),
    fetchCampaignStatuses(cfg),
  ]);

  return insights.map((r) => ({
    platform: 'META',
    external_campaign_id: String(r.campaign_id),
    campaign_name: String(r.campaign_name || r.campaign_id).slice(0, 200),
    channel: 'OTHER', // nível campanha não separa posicionamento (Instagram/Facebook)
    status: statuses[r.campaign_id] || 'PAUSED',
    entry_date: r.date_start,
    impressions: Math.round(Number(r.impressions) || 0),
    reach: Math.round(Number(r.reach) || 0),
    clicks: Math.round(Number(r.clicks) || 0),
    cost: Number(r.spend) || 0,
    leads: Math.round(countLeads(r.actions)),
    conversations: Math.round(firstActionValue(r.actions, CONVERSATION_TYPES)),
    conversions: firstActionValue(r.actions, PURCHASE_TYPES),
    conv_value: firstActionValue(r.action_values, PURCHASE_TYPES),
    source: 'meta-api',
  }));
}
