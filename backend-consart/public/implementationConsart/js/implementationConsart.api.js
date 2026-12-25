// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.api.js — /api/implementation-consart  ║
// ╚════════════════════════════════════════════════════════════╝

import { getAuthToken } from '/public/includes/js/apiFetch.js';

export const BASE = '/api/implementation-consart';

// JWT do login (Authorization: Bearer) — o requireAuth não aceita só o cookie de sessão
function authHeaders(extra = {}) {
  const headers = new Headers({ Accept: 'application/json', ...extra });
  const token = getAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

async function request(url, options = {}) {
  const headers = authHeaders(options.headers || {});
  const isForm = options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers.set('Content-Type', 'application/json');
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

const json = (body) => JSON.stringify(body ?? {});
const id = (v) => encodeURIComponent(v);

export const getCatalog = () => request(`${BASE}/catalog`);
export const getUsers = () => request(`${BASE}/users`).then((p) => p.data || []);
export const getContracts = (customerId) => request(`${BASE}/contracts?customer_id=${id(customerId || '')}`).then((p) => p.data || []);

export const listProjects = (status) => request(`${BASE}?status=${id(status || 'OPEN')}`).then((p) => p.data || []);
export const getProject = (projectId) => request(`${BASE}/${id(projectId)}`);
export const createProject = (data) => request(BASE, { method: 'POST', body: json(data) });
export const updateProject = (projectId, data) => request(`${BASE}/${id(projectId)}`, { method: 'PUT', body: json(data) });
export const removeProject = (projectId) => request(`${BASE}/${id(projectId)}`, { method: 'DELETE' });
export const projectPdfUrl = (projectId) => `${BASE}/${id(projectId)}/pdf`;

export const addItem = (projectId, data) => request(`${BASE}/${id(projectId)}/items`, { method: 'POST', body: json(data) });
export const updateItem = (itemId, data) => request(`${BASE}/items/${id(itemId)}`, { method: 'PUT', body: json(data) });
export const saveArea = (projectId, data) => request(`${BASE}/${id(projectId)}/areas`, { method: 'PUT', body: json(data) });
export const removeItem = (itemId) => request(`${BASE}/items/${id(itemId)}`, { method: 'DELETE' });

export const getItemDocs = (itemId) => request(`${BASE}/items/${id(itemId)}/docs`);
export function createItemDoc(itemId, { scope, title, docType, file } = {}) {
  const form = new FormData();
  form.set('scope', scope || 'CUSTOMER');
  if (title) form.set('title', title);
  if (docType) form.set('doc_type', docType);
  if (file) form.set('file', file);
  return request(`${BASE}/items/${id(itemId)}/docs`, { method: 'POST', body: form });
}
export function attachDocFile(docId, file) {
  const form = new FormData();
  form.set('file', file);
  return request(`${BASE}/docs/${id(docId)}/file`, { method: 'POST', body: form });
}
export const removeDoc = (docId) => request(`${BASE}/docs/${id(docId)}`, { method: 'DELETE' });
export const docUrl = (docId, download = false) => `${BASE}/docs/${id(docId)}/download${download ? '?download=1' : ''}`;

export function listDemands({ status = 'OPEN', customerId, projectId } = {}) {
  const params = new URLSearchParams({ status });
  if (customerId) params.set('customer_id', customerId);
  if (projectId) params.set('project_id', projectId);
  return request(`${BASE}/demands?${params}`).then((p) => p.data || []);
}
export const getDemand = (demandId) => request(`${BASE}/demands/${id(demandId)}`);
export const createDemand = (data) => request(`${BASE}/demands`, { method: 'POST', body: json(data) });
export const updateDemand = (demandId, data) => request(`${BASE}/demands/${id(demandId)}`, { method: 'PUT', body: json(data) });
export const removeDemand = (demandId) => request(`${BASE}/demands/${id(demandId)}`, { method: 'DELETE' });
export function uploadDemandDocs(demandId, files) {
  const form = new FormData();
  [...files].forEach((f) => form.append('files', f));
  return request(`${BASE}/demands/${id(demandId)}/docs`, { method: 'POST', body: form });
}

// Abre PDF/documento protegido em nova aba: window.open não envia o token,
// então baixa com Authorization e abre o arquivo pelo endereço blob:.
export async function openAuthed(url) {
  const win = window.open('', '_blank');
  try {
    const response = await fetch(url, { headers: authHeaders({ Accept: '*/*' }), credentials: 'include' });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let message = text;
      try { const p = JSON.parse(text); message = p?.error || p?.message || text; } catch { /* texto puro */ }
      throw new Error(message || `HTTP ${response.status}`);
    }
    const blobUrl = URL.createObjectURL(await response.blob());
    if (win) win.location.href = blobUrl;
    else window.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (error) {
    if (win) win.close();
    throw error;
  }
}
