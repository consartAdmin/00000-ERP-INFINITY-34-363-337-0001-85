// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.api.js — /api/customer-segments             ║
// ║ Na tela Consart, o erpCompany.js põe o X-ERP-Company no fetch.║
// ╚════════════════════════════════════════════════════════════╝

const BASE = '/api/customer-segments';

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

/** Lista inteira (ativos e/ou inativos conforme o filtro); busca/ordem/paginação no navegador. */
export async function listSegments({ status = 'true' } = {}) {
  const params = new URLSearchParams({ limit: '1000', offset: '0' });
  if (status === 'true' || status === 'false') params.set('active', status);
  const payload = await request(`${BASE}?${params}`);
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload?.rows) ? payload.rows : []);
}

export const createSegment = (data) => request(BASE, { method: 'POST', body: JSON.stringify(data) });

export const updateSegment = (id, data) => request(`${BASE}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) });

/** Exclui de verdade (hard). Em uso por clientes/subsegmentos → 409 (inativar). */
export const deleteSegment = (id) => request(`${BASE}/${encodeURIComponent(id)}?hard=true`, { method: 'DELETE' });
