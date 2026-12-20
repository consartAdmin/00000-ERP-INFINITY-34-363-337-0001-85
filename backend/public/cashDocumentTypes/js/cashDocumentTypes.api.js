// ╔════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypes.api.js — /api/cash-document-types             ║
// ╚════════════════════════════════════════════════════════════╝

const BASE = '/api/cash-document-types';

async function request(url, options = {}) {
  const headers = new Headers({ Accept: 'application/json', ...(options.headers || {}) });
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');

  const response = await fetch(url, { ...options, headers, credentials: 'include' });
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }

  if (!response.ok || payload?.ok === false) {
    const error = new Error(String(payload?.error || payload?.message || text || `HTTP ${response.status}`));
    error.status = response.status;
    throw error;
  }
  return payload;
}

/** Lista inteira; o filtro Situação é aplicado aqui (a API só sabe "só ativos"). */
export async function listDocTypes({ status = 'true' } = {}) {
  const params = new URLSearchParams({ includeInactive: status === 'true' ? 'false' : 'true' });
  const payload = await request(`${BASE}?${params}`);
  const rows = Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : []);
  if (status === 'false') return rows.filter((row) => row?.is_active === false);
  return rows;
}

export const createDocType = (data) => request(BASE, { method: 'POST', body: JSON.stringify(data) });

export const updateDocType = (id, data) => request(`${BASE}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) });

/** Exclui de verdade (hard). Em uso em contas, caixa ou fornecedores → 409 (inativar). */
export const deleteDocType = (id) => request(`${BASE}/${encodeURIComponent(id)}?hard=true`, { method: 'DELETE' });
