// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.render.js — Tabela                       ║
// ║ Status em summary-pill; ações no botão direito/duplo clique  ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './customerStatusTypes.state.js';
import { esc, safeColor } from './customerStatusTypes.utils.js';

const COLS = 6;

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativo</span>'
  : '<span class="summary-pill summary-pill--danger">Inativo</span>');

function colorCell(value) {
  const color = safeColor(value);
  return `<span style="display:inline-flex;align-items:center;gap:8px;font-variant-numeric:tabular-nums;">
    <span aria-hidden="true" style="width:12px;height:12px;border-radius:50%;background:${color};box-shadow:0 0 0 1px rgba(15,23,42,.12);"></span>
    ${value ? esc(String(value).toUpperCase()) : '<span class="muted">—</span>'}
  </span>`;
}

function renderRow(row) {
  return `
    <tr data-id="${esc(row.id)}" title="Duplo clique para editar · botão direito para mais ações">
      <td>${esc(row.id)}</td>
      <td class="td-left"><strong>${esc(row.name_pt)}</strong></td>
      <td class="td-left">${row.internal_code ? esc(row.internal_code) : '<span class="muted">—</span>'}</td>
      <td>${colorCell(row.color_hex)}</td>
      <td>${esc(row.sort_order ?? 0)}</td>
      <td>${statusPill(row.is_active !== false)}</td>
    </tr>`;
}

export function renderTable() {
  const body = state.refs.tableBody;
  if (!body) return;

  const total = state.filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * state.pageSize;
  const rows = state.filteredRows.slice(start, start + state.pageSize);

  body.innerHTML = rows.length
    ? rows.map(renderRow).join('')
    : `<tr><td colspan="${COLS}" class="text-center text-muted">Nenhum status encontrado.</td></tr>`;

  if (state.refs.tableInfo) state.refs.tableInfo.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  if (state.refs.pageInfo) state.refs.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
  if (state.refs.previous) state.refs.previous.disabled = state.page <= 1;
  if (state.refs.next) state.refs.next.disabled = state.page >= totalPages;
}

export function renderError(message) {
  if (!state.refs.tableBody) return;
  state.refs.tableBody.innerHTML = `
    <tr><td colspan="${COLS}" class="text-center text-muted">${esc(message || 'Erro ao carregar os status.')}</td></tr>`;
}
