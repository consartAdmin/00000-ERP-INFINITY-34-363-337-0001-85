import { suppliersState as state } from './suppliers.state.js';
import { escapeHtml, formatCnpj, onlyDigits, qs } from './suppliers.utils.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';

const COLSPAN = 9;
const formatDoc = (v) => { const d = onlyDigits(v); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : (d.length === 14 ? formatCnpj(d) : (v ?? '')); };
const statusPill = (active) => (active === false
  ? '<span class="summary-pill summary-pill--danger">Inativo</span>'
  : '<span class="summary-pill summary-pill--success">Ativo</span>');

export function renderLoading() {
  const body = qs('#suppliersTableBody');
  if (body) body.innerHTML = `<tr><td colspan="${COLSPAN}" class="text-center text-muted">Carregando fornecedores...</td></tr>`;
}
export function renderSuppliers(rows = []) {
  const body = qs('#suppliersTableBody');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="${COLSPAN}" class="text-center text-muted">Nenhum fornecedor encontrado para o filtro atual.</td></tr>`;
    return;
  }
  body.innerHTML = rows.map((row) => {
    const id = escapeHtml(row.supplier_id);
    return `<tr data-id="${id}" title="Duplo clique para editar">
      <td>${id}</td><td class="td-left">${escapeHtml(row.name)}</td><td>${escapeHtml(formatDoc(row.tax_id))}</td>
      <td class="td-left">${escapeHtml(row.city)}</td><td>${escapeHtml(row.state)}</td>
      <td>${escapeHtml(row.phone)}</td><td class="td-left">${escapeHtml(row.email)}</td>
      <td>${statusPill(row.is_active)}</td>
      <td class="col-actions">${actionIconsHtml([
        { action: 'edit', title: 'Editar', attrs: { 'data-action': 'edit', 'data-id': row.supplier_id } },
        { action: 'delete', title: 'Excluir', attrs: { 'data-action': 'delete', 'data-id': row.supplier_id } },
      ])}</td></tr>`;
  }).join('');
}
export function renderPagination() {
  const pages = Math.max(Math.ceil(state.total / state.limit), 1);
  if (qs('#apTableInfo')) qs('#apTableInfo').textContent = `${state.total} ${state.total === 1 ? 'Registro' : 'Registros'}`;
  if (qs('#pageInfo')) qs('#pageInfo').textContent = `Página ${state.page} de ${pages}`;
  if (qs('#btnPrevious')) qs('#btnPrevious').disabled = state.page <= 1;
  if (qs('#btnNext')) qs('#btnNext').disabled = state.page * state.limit >= state.total;
}
export function renderAttachments(files = []) {
  const container = qs('#supplierAttachments');
  if (!container) return;
  if (!files.length) { container.innerHTML = '<div class="attachments-empty">Nenhum anexo enviado.</div>'; return; }
  container.innerHTML = files.map((file) => `<div class="attachment-row">
    <a href="${escapeHtml(file.signed_url || file.file_url || '#')}" target="_blank" rel="noopener" class="attachment-link">📄 ${escapeHtml(file.file_name)}</a>
    <button type="button" class="btn btn-danger btn-sm" data-attachment-delete="${escapeHtml(file.attachment_id)}">Delete</button>
  </div>`).join('');
}
