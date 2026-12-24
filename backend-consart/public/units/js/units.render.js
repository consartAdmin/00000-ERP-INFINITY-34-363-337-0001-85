// ╔════════════════════════════════════════════════════════════╗
// ║ units.render.js — Renderização de Unidades                    ║
// ║ Status em summary-pill; ações pelo botão direito / duplo clique║
// ╚════════════════════════════════════════════════════════════╝

import { state } from './units.state.js';
import { esc } from './units.utils.js';

const COLS = 5;

function getFactor(row) {
  const value = Number(row?.fator);
  return Number.isFinite(value) ? value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }) : '1,00';
}

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativo</span>'
  : '<span class="summary-pill summary-pill--danger">Inativo</span>');

function renderRow(row) {
  const active = row?.is_active !== false;
  return `
    <tr data-id="${esc(row.id)}" title="Duplo clique para editar · botão direito para mais ações">
      <td>${esc(row.id)}</td>
      <td><strong>${esc(row.unit)}</strong></td>
      <td class="td-left">${row.description ? esc(row.description) : '<span class="muted">—</span>'}</td>
      <td>${esc(getFactor(row))}</td>
      <td>${statusPill(active)}</td>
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
    : `<tr><td colspan="${COLS}" class="text-center text-muted">Nenhuma unidade encontrada.</td></tr>`;

  if (state.refs.tableInfo) {
    state.refs.tableInfo.textContent = `${total} ${total === 1 ? 'registro' : 'registros'}`;
  }
  if (state.refs.pageInfo) {
    state.refs.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
  }
  if (state.refs.previous) state.refs.previous.disabled = state.page <= 1;
  if (state.refs.next) state.refs.next.disabled = state.page >= totalPages;
}

export function renderError(message) {
  if (!state.refs.tableBody) return;
  state.refs.tableBody.innerHTML = `
    <tr><td colspan="${COLS}" class="text-center text-muted">${esc(message || 'Erro ao carregar unidades.')}</td></tr>`;
}
