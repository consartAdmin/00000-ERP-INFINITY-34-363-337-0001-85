// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsController.js — Marketing Digital (tráfego pago)        ║
// ║ Meta Ads / Google Ads / LinkedIn Ads — lançamentos manuais + resumo ║
// ╚═════════════════════════════════════════════════════════════════════╝

import * as adsApi from '../repositories/marketingAds/marketingAds.index.js';
import { fetchMetaDailyCampaignInsights, metaConfig } from '../services/marketing/metaAdsApi.js';
import { importMetaLeadsToCrm } from '../services/marketing/metaLeadsToCrm.js';
import { fetchMetaAds } from '../services/marketing/metaAdsCreatives.js';
import { googleStatus } from './marketingGoogleAdsController.js';

const NOT_FOUND = 'Lançamento não encontrado.';

function sendError(res, error) {
  const status = error.status || 500;
  if (status >= 500) console.error('[marketingAdsController]', error);
  return res.status(status).json({ ok: false, error: error.message || 'Erro interno no servidor.' });
}

const userIdOf = (req) => {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

function idOf(req) {
  const id = adsApi.toPositiveInt(req.params.id);
  if (!id) throw adsApi.badRequest('Id inválido.');
  return id;
}

export async function options(req, res) {
  return res.json({
    ok: true,
    platforms: adsApi.PLATFORMS,
    channels: adsApi.CHANNELS,
    statuses: adsApi.STATUSES,
  });
}

export async function summary(req, res) {
  try {
    const rows = await adsApi.summary(req.query);
    return res.json({ ok: true, rows });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function list(req, res) {
  try {
    const platform = adsApi.platformFromSlug(req.params.platform);
    const rows = await adsApi.list(platform, req.query);
    return res.json({ ok: true, rows });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getById(req, res) {
  try {
    const platform = adsApi.platformFromSlug(req.params.platform);
    const row = await adsApi.getById(platform, idOf(req));
    if (!row) return res.status(404).json({ ok: false, error: NOT_FOUND });
    return res.json({ ok: true, row });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function create(req, res) {
  try {
    const platform = adsApi.platformFromSlug(req.params.platform);
    const entry = adsApi.sanitizeEntry(platform, req.body);
    const row = await adsApi.create(entry, userIdOf(req));
    return res.status(201).json({ ok: true, row });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function update(req, res) {
  try {
    const platform = adsApi.platformFromSlug(req.params.platform);
    const id = idOf(req);
    const entry = adsApi.sanitizeEntry(platform, req.body);
    const row = await adsApi.update(id, entry, userIdOf(req));
    if (!row) return res.status(404).json({ ok: false, error: NOT_FOUND });
    return res.json({ ok: true, row });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function remove(req, res) {
  try {
    const platform = adsApi.platformFromSlug(req.params.platform);
    const removed = await adsApi.remove(platform, idOf(req));
    if (!removed) return res.status(404).json({ ok: false, error: NOT_FOUND });
    return res.json({ ok: true });
  } catch (error) {
    return sendError(res, error);
  }
}

// ═══════════════════════════════════════════════════════════════════
// INTEGRAÇÕES (APIs das plataformas)
// ═══════════════════════════════════════════════════════════════════

const MAX_SYNC_DAYS = 400;

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export async function integrations(req, res) {
  const meta = metaConfig();
  return res.json({
    ok: true,
    meta: { configured: meta.configured, account: meta.account || null },
    google: await googleStatus(),
  });
}

/** POST /meta-ads/sync { date_from?, date_to? } — padrão: últimos 30 dias. */
export async function syncMeta(req, res) {
  try {
    const since = String(req.body?.date_from || isoDaysAgo(29)).slice(0, 10);
    const until = String(req.body?.date_to || isoDaysAgo(0)).slice(0, 10);
    const days = (Date.parse(until) - Date.parse(since)) / 86400000;

    if (!Number.isFinite(days) || days < 0) throw adsApi.badRequest('Período inválido.');
    if (days > MAX_SYNC_DAYS) throw adsApi.badRequest(`Sincronize no máximo ${MAX_SYNC_DAYS} dias por vez.`);

    const rows = await fetchMetaDailyCampaignInsights({ since, until });
    const result = await adsApi.upsertExternal(rows, userIdOf(req));

    // Leads dos formulários → CRM. Falha aqui (ex.: token sem leads_retrieval)
    // não desfaz a sincronização das métricas: volta em leads.error.
    let leads;
    try {
      leads = await importMetaLeadsToCrm({ since, userId: userIdOf(req) });
    } catch (err) {
      console.warn('[marketingAdsController] leads Meta → CRM:', err.message);
      leads = { error: err.message };
    }

    return res.json({ ok: true, since, until, received: rows.length, ...result, leads });
  } catch (error) {
    return sendError(res, error);
  }
}

/** GET /meta-ads/ads?date_from&date_to — anúncios com métricas do período (ao vivo). */
export async function metaAds(req, res) {
  try {
    const since = String(req.query.date_from || '').slice(0, 10);
    const until = String(req.query.date_to || '').slice(0, 10);
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    if ((since || until) && !(iso.test(since) && iso.test(until) && since <= until)) {
      throw adsApi.badRequest('Período inválido.');
    }
    const rows = await fetchMetaAds(since ? { since, until } : {});
    return res.json({ ok: true, since: since || null, until: until || null, rows });
  } catch (error) {
    return sendError(res, error);
  }
}

export default { options, summary, list, getById, create, update, remove, integrations, syncMeta, metaAds };
