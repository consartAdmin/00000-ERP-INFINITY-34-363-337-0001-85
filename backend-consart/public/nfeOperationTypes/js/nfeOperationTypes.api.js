// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: nfeOperationTypes.api.js                                       ║
// ║ MODULE: Operações Fiscais da NF-e — API (/api/nfe-operation-types)   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

const BASE = '/api/nfe-operation-types';

function getAuthToken() {
  const keys = ['token', 'authToken', 'accessToken', 'access_token', 'auth_token', 'jwt'];
  for (const storage of [window.localStorage, window.sessionStorage]) {
    for (const key of keys) {
      const value = storage.getItem(key);
      if (value) return value.replace(/^Bearer\s+/i, '').trim();
    }
    const auth = storage.getItem('auth') || storage.getItem('user');
    if (auth) {
      try {
        const parsed = JSON.parse(auth);
        const value = parsed?.token || parsed?.accessToken || parsed?.access_token;
        if (value) return String(value).replace(/^Bearer\s+/i, '').trim();
      } catch { /* ignora */ }
    }
  }
  return null;
}

function headers(json) {
  const token = getAuthToken();
  return {
    Accept: 'application/json',
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function req(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    ...options,
    headers: headers(Boolean(options.body)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) {
    throw new Error(data.message || data.error || `HTTP ${response.status}`);
  }
  return data;
}

/** Lista todas as operações (a tela filtra, ordena e pagina). */
export async function listAll() {
  const data = await req(`${BASE}?${new URLSearchParams({ limit: 500, offset: 0 })}`);
  return Array.isArray(data.rows) ? data.rows : [];
}

export const create = (body) => req(BASE, { method: 'POST', body: JSON.stringify(body) });
export const update = (id, body) => req(`${BASE}/${id}`, { method: 'PUT', body: JSON.stringify(body) });
export const setActive = (id, active) => update(id, { active });
export const remove = (id) => req(`${BASE}/${id}`, { method: 'DELETE' });

/** POST /export → Blob (pdf | xlsx) */
export async function exportReport(format, ids, filters) {
  const response = await fetch(`${BASE}/export`, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: headers(true),
    body: JSON.stringify({ format, ids, filters }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || data?.error || `Erro HTTP ${response.status}`);
  }
  return response.blob();
}
