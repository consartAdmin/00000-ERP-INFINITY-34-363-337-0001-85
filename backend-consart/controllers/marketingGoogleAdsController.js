// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingGoogleAdsController.js — integração Google Ads             ║
// ║ Conectar/desconectar a conta Google (OAuth) e sincronizar as        ║
// ║ métricas diárias das campanhas em marketingAdsEntries.              ║
// ╚═════════════════════════════════════════════════════════════════════╝

import * as adsApi from '../repositories/marketingAds/marketingAds.index.js';
import { fetchGoogleDailyCampaignInsights, formatCustomerId, googleAdsConfig } from '../services/marketing/googleAdsApi.js';
import {
  CALLBACK_PATH, connectionInfo, disconnect, finishOauth, oauthClient, startOauth,
} from '../services/marketing/googleAdsOauth.js';
import { APP_BASE_PATH } from '../middleware/basePath.js';

const MAX_SYNC_DAYS = 400;

function sendError(res, error) {
  const status = error.status || 500;
  if (status >= 500) console.error('[marketingGoogleAdsController]', error);
  return res.status(status).json({ ok: false, error: error.message || 'Erro interno no servidor.' });
}

const userIdOf = (req) => {
  const id = Number(req.user?.user_id ?? req.user?.id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Situação para a tela (usado também por GET /integrations). */
export async function googleStatus() {
  const cfg = googleAdsConfig();
  let connection = { connected: false };
  try {
    connection = await connectionInfo();
  } catch (err) {
    console.warn('[marketingGoogleAdsController] conexão Google:', err.message);
  }
  return {
    configured: cfg.configured && connection.connected,
    appConfigured: oauthClient().configured,
    missing: cfg.missing,
    customerId: formatCustomerId(cfg.customerId),
    callbackPath: CALLBACK_PATH,
    basePath: APP_BASE_PATH, // '' ou '/consart' (as telas não ficam sob /public/ no endereço)
    fixedRedirectUri: String(process.env.GOOGLE_ADS_REDIRECT_URI || '').trim() || null,
    ...connection,
  };
}

/** POST /google-ads/oauth/start { redirect_uri, return_to } → { url } */
export async function oauthStart(req, res) {
  try {
    const r = await startOauth({
      redirectUri: req.body?.redirect_uri,
      returnTo: req.body?.return_to,
      userId: userIdOf(req),
    });
    return res.json({ ok: true, ...r });
  } catch (error) {
    return sendError(res, error);
  }
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function resultPage(res, status, title, message, returnTo) {
  const back = returnTo ? `<p><a href="${escapeHtml(returnTo)}">Voltar ao ERP</a></p>` : '<p>Pode fechar esta janela e voltar ao ERP.</p>';
  return res.status(status).type('html').send(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;color:#1f2937}
h1{font-size:1.3rem}a{color:#2563eb}</style></head>
<body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${back}</body></html>`);
}

/** GET /google-ads/oauth/callback?code&state — PÚBLICO (o Google redireciona o navegador). */
export async function oauthCallback(req, res) {
  if (req.query.error) {
    return resultPage(res, 400, 'Conexão cancelada', `O Google não autorizou a conexão (${req.query.error}).`);
  }
  try {
    const { returnTo, email } = await finishOauth({ code: req.query.code, state: req.query.state });
    if (returnTo) {
      const u = new URL(returnTo);
      u.searchParams.set('google', 'connected');
      return res.redirect(303, u.toString());
    }
    return resultPage(res, 200, 'Conta Google conectada', `Conectado${email ? ` como ${email}` : ''}.`);
  } catch (error) {
    console.warn('[marketingGoogleAdsController] callback OAuth:', error.message);
    return resultPage(res, error.status && error.status < 500 ? error.status : 502, 'Não foi possível conectar', error.message);
  }
}

/** DELETE /google-ads/oauth */
export async function oauthDisconnect(req, res) {
  try {
    const r = await disconnect();
    await adsApi.logChange({
      platform: 'GOOGLE', objectType: 'account', objectId: 'oauth', objectName: 'Conexão Google',
      action: 'DISCONNECT', userId: userIdOf(req), userName: req.user?.name || null,
    }).catch(() => {});
    return res.json({ ok: true, ...r });
  } catch (error) {
    return sendError(res, error);
  }
}

/** POST /google-ads/sync { date_from?, date_to? } — padrão: últimos 30 dias. */
export async function sync(req, res) {
  try {
    const since = String(req.body?.date_from || isoDaysAgo(29)).slice(0, 10);
    const until = String(req.body?.date_to || isoDaysAgo(0)).slice(0, 10);
    const days = (Date.parse(until) - Date.parse(since)) / 86400000;

    if (!Number.isFinite(days) || days < 0) throw adsApi.badRequest('Período inválido.');
    if (days > MAX_SYNC_DAYS) throw adsApi.badRequest(`Sincronize no máximo ${MAX_SYNC_DAYS} dias por vez.`);

    const rows = await fetchGoogleDailyCampaignInsights({ since, until });
    const result = await adsApi.upsertExternal(rows, userIdOf(req));
    return res.json({ ok: true, since, until, received: rows.length, ...result });
  } catch (error) {
    return sendError(res, error);
  }
}

export default { oauthStart, oauthCallback, oauthDisconnect, sync };
