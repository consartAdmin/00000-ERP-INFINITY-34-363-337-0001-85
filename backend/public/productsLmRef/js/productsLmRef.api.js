// productsLmRef.api.js — /api/products-lm-ref (CONSART ERP)
import { apiBase } from './productsLmRef.utils.js';

async function request(path = '', options = {}) {
  const response = await fetch(`${apiBase()}/api/products-lm-ref${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...options.headers },
  });
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || body?.error || `Erro HTTP ${response.status}.`);
  return body;
}

export function listLmRef({ search, supplierId, isActive, page, limit, orderBy, orderDir }) {
  const params = new URLSearchParams({ limit: String(limit), offset: String((page - 1) * limit) });
  if (search) params.set('search', search);
  if (supplierId) params.set('supplierId', supplierId);
  if (isActive !== '') params.set('isActive', isActive);
  if (orderBy) params.set('orderBy', orderBy);
  if (orderDir) params.set('orderDir', orderDir);
  return request(`?${params}`);
}

export const createLmRef = (data) => request('', { method: 'POST', body: JSON.stringify(data) });
export const updateLmRef = (id, data) => request(`/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const deleteLmRef = (id) => request(`/${id}`, { method: 'DELETE' });
