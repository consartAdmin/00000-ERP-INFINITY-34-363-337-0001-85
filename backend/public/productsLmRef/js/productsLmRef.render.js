// productsLmRef.render.js — lista da tela Vínculo Ref. (CONSART ERP)
import { esc, fmtDoc, fmtDateTime, qs } from './productsLmRef.utils.js';

const statusPill = (active) => (active
  ? '<span class="summary-pill summary-pill--success">Ativo</span>'
  : '<span class="summary-pill summary-pill--danger">Inativo</span>');

export function renderRows(rows) {
  const body = qs('#lmRefTableBody');
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Nenhum vínculo encontrado.</td></tr>';
    return;
  }
  body.innerHTML = rows.map((r) => {
    const supplier = r.supplier_name || `Fornecedor #${r.supplier_id}`;
    const doc = fmtDoc(r.supplier_tax_id);
    const product = r.product_description
      ? esc(r.product_description)
      : '<span class="muted">Produto não encontrado no cadastro</span>';
    return `
      <tr data-id="${esc(r.product_lm_ref_id)}" title="Duplo clique para editar · botão direito para mais ações">
        <td class="td-left">
          <div>${esc(supplier)}</div>
          ${doc ? `<div class="muted" style="font-size:.75rem;">${esc(doc)}</div>` : ''}
        </td>
        <td>${esc(r.nf_product_code)}</td>
        <td class="td-left" style="color:var(--primary);">${esc(r.description)}</td>
        <td>${esc(r.product_code)}</td>
        <td class="td-left">${product}</td>
        <td>${statusPill(r.is_active !== false)}</td>
        <td>${esc(fmtDateTime(r.updated_at || r.created_at))}</td>
      </tr>`;
  }).join('');
}

export function renderFooter({ total, page, limit }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  qs('#tableInfo').textContent = `${total} registro${total === 1 ? '' : 's'}`;
  qs('#pageInfo').textContent = `Página ${page} de ${pages}`;
  qs('#btnPrevious').disabled = page <= 1;
  qs('#btnNext').disabled = page >= pages;
}

export function renderSupplierFilter(suppliers, selected) {
  const sel = qs('#supplierFilter');
  sel.innerHTML = '<option value="">Todos</option>' + suppliers.map((s) => {
    const label = `${s.name || `Fornecedor #${s.supplier_id}`}${s.tax_id ? ` · ${fmtDoc(s.tax_id)}` : ''}`;
    return `<option value="${esc(s.supplier_id)}">${esc(label)}</option>`;
  }).join('');
  sel.value = selected && suppliers.some((s) => String(s.supplier_id) === String(selected)) ? String(selected) : '';
}
