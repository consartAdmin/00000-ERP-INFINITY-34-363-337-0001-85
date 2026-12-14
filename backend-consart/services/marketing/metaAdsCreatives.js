// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/metaAdsCreatives.js — anúncios do Meta           ║
// ║ Lista os anúncios da conta (nome, miniatura, veiculação) com as     ║
// ║ métricas do período. Consulta ao vivo, não grava no banco.          ║
// ║ Permissão do token: ads_read.                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  CONVERSATION_TYPES, countLeads, firstActionValue, graphGetAll, metaConfig,
} from './metaAdsApi.js';

const HIDDEN = ['DELETED', 'ARCHIVED'];

function apiError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const toReais = (cents) => (cents == null || cents === '' ? 0 : Number(cents) / 100);

/**
 * No Meta o orçamento não fica no anúncio: fica no conjunto (orçamento por
 * conjunto) ou na campanha (Advantage+ / CBO). Devolve o que vale para o anúncio.
 */
function budgetForAd(ad) {
  for (const [level, obj] of [['adset', ad.adset], ['campaign', ad.campaign]]) {
    const daily = toReais(obj?.daily_budget);
    if (daily > 0) return { budgetLevel: level, budgetType: 'DAILY', budget: daily };
    const lifetime = toReais(obj?.lifetime_budget);
    if (lifetime > 0) return { budgetLevel: level, budgetType: 'LIFETIME', budget: lifetime };
  }
  return { budgetLevel: null, budgetType: null, budget: null };
}

const url = (cfg, path, params) => {
  const qs = new URLSearchParams({ limit: '500', ...params, access_token: cfg.token });
  return `https://graph.facebook.com/${cfg.version}/${path}?${qs}`;
};

/** Fase de aprendizado por conjunto: { [adset_id]: 'LEARNING'|'SUCCESS'|'FAIL' }. Opcional. */
async function learningByAdset(cfg) {
  try {
    const rows = await graphGetAll(url(cfg, `${cfg.account}/adsets`, { fields: 'id,learning_stage_info' }));
    return Object.fromEntries(rows.map((a) => [String(a.id), a.learning_stage_info?.status || null]));
  } catch (err) {
    console.warn('[metaAdsCreatives] learning_stage_info:', err.message);
    return {};
  }
}

/**
 * Anúncios com métricas somadas no período (datas AAAA-MM-DD; sem datas = todo o histórico).
 */
export async function fetchMetaAds({ since, until } = {}) {
  const cfg = metaConfig();
  if (!cfg.configured) {
    throw apiError('Integração com o Meta não configurada (META_ACCESS_TOKEN e META_AD_ACCOUNT_ID).');
  }

  const period = since && until
    ? { time_range: JSON.stringify({ since, until }) }
    : { date_preset: 'maximum' };

  const [ads, insights, learning] = await Promise.all([
    graphGetAll(url(cfg, `${cfg.account}/ads`, {
      fields: 'id,name,status,effective_status,campaign_id,adset_id,campaign{name,daily_budget,lifetime_budget},'
        + 'adset{name,daily_budget,lifetime_budget},'
        + 'creative{thumbnail_url,image_url,object_type},preview_shareable_link,created_time',
    })),
    graphGetAll(url(cfg, `${cfg.account}/insights`, {
      level: 'ad',
      ...period,
      fields: 'ad_id,spend,impressions,reach,clicks,actions',
    })),
    learningByAdset(cfg),
  ]);

  const metrics = Object.fromEntries(insights.map((r) => [String(r.ad_id), r]));

  return ads
    .filter((a) => metrics[a.id] || !HIDDEN.includes(String(a.effective_status || '').toUpperCase()))
    .map((a) => {
      const m = metrics[a.id] || {};
      const cost = Number(m.spend) || 0;
      const impressions = Math.round(Number(m.impressions) || 0);
      const clicks = Math.round(Number(m.clicks) || 0);
      const leads = Math.round(countLeads(m.actions));
      return {
        id: String(a.id),
        name: a.name || a.id,
        status: a.status,
        effectiveStatus: a.effective_status,
        learning: learning[String(a.adset_id)] || null,
        campaignId: String(a.campaign_id || ''),
        campaignName: a.campaign?.name || '',
        adsetId: String(a.adset_id || ''),
        adsetName: a.adset?.name || '',
        ...budgetForAd(a),
        thumbnail: a.creative?.thumbnail_url || a.creative?.image_url || null,
        format: a.creative?.object_type || null,
        previewUrl: a.preview_shareable_link || null,
        createdTime: a.created_time || null,
        cost,
        impressions,
        reach: Math.round(Number(m.reach) || 0),
        clicks,
        leads,
        conversations: Math.round(firstActionValue(m.actions, CONVERSATION_TYPES)),
        ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
        cpc: clicks > 0 ? cost / clicks : null,
        cpl: leads > 0 ? cost / leads : null,
      };
    })
    .sort((x, y) => y.cost - x.cost);
}
