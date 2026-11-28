// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsController.js — Marketing Digital (tráfego pago)        ║
// ║ Meta Ads / Google Ads / LinkedIn Ads — lançamentos manuais + resumo ║
// ╚═════════════════════════════════════════════════════════════════════╝

import * as adsApi from '../repositories/marketingAds/marketingAds.index.js';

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

export default { options, summary, list, getById, create, update, remove };
