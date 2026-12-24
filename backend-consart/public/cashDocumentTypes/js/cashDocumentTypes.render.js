// ╔════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypes.render.js — Tabela                          ║
// ║ Status em summary-pill; ações no botão direito/duplo clique  ║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './cashDocumentTypes.state.js';
import { esc } from './cashDocumentTypes.utils.js';

const COLS = 4;

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativo</span>'
  : '<span class="summary-pill summary-pill--danger">Inativo</span>');

const muted = '<span class="muted">—</span>';

function fmtDate(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return muted;
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderRow(row) {
  return `
    <tr data-id="${esc(row.id)}" title="Duplo clique para editar · botão direito para mais ações">
      <td>${esc(row.id)}</td>
      <td class="td-left"><strong>${esc(row.name)}</strong></td>
      <td>${fmtDate(row.updated_at || row.created_at)}</td>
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
    : `<tr><td colspan="${COLS}" class="text-center text-muted">Nenhum tipo de documento encontrado.</td></tr>`;

  if (state.refs.tableInfo) state.refs.tableInfo.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  if (state.refs.pageInfo) state.refs.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
  if (state.refs.previous) state.refs.previous.disabled = state.page <= 1;
  if (state.refs.next) state.refs.next.disabled = state.page >= totalPages;
}

export function renderError(message) {
  if (!state.refs.tableBody) return;
  state.refs.tableBody.innerHTML = `
    <tr><td colspan="${COLS}" class="text-center text-muted">${esc(message || 'Erro ao carregar os tipos de documento.')}</td></tr>`;
}
