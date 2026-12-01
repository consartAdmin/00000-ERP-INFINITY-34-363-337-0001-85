// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.api.js            ║
// ║ 🔐 apiFetch envia o JWT (rotas usam requireAuth)                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { apiFetch } from '/public/includes/js/apiFetch.js';
import { API } from './marketingDigital.config.js';

async function call(url, options = {}) {
  const json = await apiFetch(url, options);
  if (json?.ok === false) throw new Error(json.error || 'Erro na API.');
  return json;
}

function qs(params = {}) {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== '' && v != null) p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export async function fetchSummary(period) {
  return (await call(`${API}/summary${qs(period)}`)).rows || [];
}

export async function fetchEntries(platform, period) {
  return (await call(`${API}/${platform}${qs(period)}`)).rows || [];
}

export async function saveEntry(platform, id, data) {
  const url = id ? `${API}/${platform}/${encodeURIComponent(id)}` : `${API}/${platform}`;
  return (await call(url, { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) })).row;
}

export function deleteEntry(platform, id) {
  return call(`${API}/${platform}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchIntegrations() {
  return call(`${API}/integrations`);
}

export async function syncMeta(period = {}) {
  return call(`${API}/meta-ads/sync`, { method: 'POST', body: JSON.stringify(period) });
}

export async function fetchMetaAds(period = {}) {
  return (await call(`${API}/meta-ads/ads${qs(period)}`)).rows || [];
}

export async function syncGoogle(period = {}) {
  return call(`${API}/google-ads/sync`, { method: 'POST', body: JSON.stringify(period) });
}

export async function startGoogleOauth(redirectUri, returnTo) {
  return call(`${API}/google-ads/oauth/start`, {
    method: 'POST', body: JSON.stringify({ redirect_uri: redirectUri, return_to: returnTo }),
  });
}

export function disconnectGoogle() {
  return call(`${API}/google-ads/oauth`, { method: 'DELETE' });
}
