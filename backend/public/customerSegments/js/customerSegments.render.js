// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.render.js — Tabela                          ║
// ║ Status em summary-pill; ações no botão direito/duplo clique  ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './customerSegments.state.js';
import { esc } from './customerSegments.utils.js';

const COLS = 4;

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativo</span>'
  : '<span class="summary-pill summary-pill--danger">Inativo</span>');

const muted = '<span class="muted">—</span>';

function renderRow(row) {
  return `
    <tr data-id="${esc(row.segment_id)}" title="Duplo clique para editar · botão direito para mais ações">
      <td>${row.segment_code ? esc(row.segment_code) : muted}</td>
      <td class="td-left"><strong>${esc(row.segment_name)}</strong></td>
      <td class="td-left">${row.description ? esc(row.description) : muted}</td>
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
    : `<tr><td colspan="${COLS}" class="text-center text-muted">Nenhum segmento encontrado.</td></tr>`;

  if (state.refs.tableInfo) state.refs.tableInfo.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  if (state.refs.pageInfo) state.refs.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
  if (state.refs.previous) state.refs.previous.disabled = state.page <= 1;
  if (state.refs.next) state.refs.next.disabled = state.page >= totalPages;
}

export function renderError(message) {
  if (!state.refs.tableBody) return;
  state.refs.tableBody.innerHTML = `
    <tr><td colspan="${COLS}" class="text-center text-muted">${esc(message || 'Erro ao carregar os segmentos.')}</td></tr>`;
}
