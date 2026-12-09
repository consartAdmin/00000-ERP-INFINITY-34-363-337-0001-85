// ╔══════════════════════════════════════════════════════════════════════╗
// ║ promotions.api.js — Chamadas da API /api/promotions                  ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

export const API_BASE = String(window.apiBase || window.API_BASE || location.origin)
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '');
export const PROMO_API = `${API_BASE}/api/promotions`;

async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const body = isJson ? await response.json().catch(() => null) : null;
  if (!response.ok || body?.ok === false) {
    const error = new Error(body?.message || `Erro HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

const qs = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();

export const promotionsApi = {
  list: (params) => request(`${PROMO_API}?${qs(params)}`),
  suggestions: (params) => request(`${PROMO_API}/suggestions?${qs(params)}`),
  performance: (params) => request(`${PROMO_API}/performance?${qs(params)}`),
  groups: () => request(`${PROMO_API}/groups`),
  productsInfo: (codes) => request(`${PROMO_API}/products-info?${qs({ codes: codes.join(',') })}`),
  getSettings: () => request(`${PROMO_API}/settings`),
  saveSettings: (payload) => request(`${PROMO_API}/settings`, { method: 'PUT', body: JSON.stringify(payload) }),
  create: (payload) => request(PROMO_API, { method: 'POST', body: JSON.stringify(payload) }),
  update: (id, payload) => request(`${PROMO_API}/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  updateBatch: (ids, payload) => request(`${PROMO_API}/batch`, { method: 'PUT', body: JSON.stringify({ ids, ...payload }) }),
  end: (ids) => request(`${PROMO_API}/end`, { method: 'POST', body: JSON.stringify({ ids }) }),

  // Campanhas
  campaigns: (params) => request(`${PROMO_API}/campaigns?${qs(params)}`),
  createCampaign: (payload) => request(`${PROMO_API}/campaigns`, { method: 'POST', body: JSON.stringify(payload) }),
  updateCampaign: (id, payload) => request(`${PROMO_API}/campaigns/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  endCampaign: (id) => request(`${PROMO_API}/campaigns/${id}/end`, { method: 'POST', body: '{}' }),
  reopenCampaign: (id) => request(`${PROMO_API}/campaigns/${id}/reopen`, { method: 'POST', body: '{}' }),
  deleteCampaign: (id) => request(`${PROMO_API}/campaigns/${id}`, { method: 'DELETE' }),
};

// PDF / Excel da aba com os filtros da tela
export async function downloadExport(params, filename) {
  const response = await fetch(`${PROMO_API}/export?${qs(params)}`, { credentials: 'include' });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || `Erro HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
