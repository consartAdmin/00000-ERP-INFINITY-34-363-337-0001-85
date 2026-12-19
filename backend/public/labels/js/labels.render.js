import { state } from './labels.state.js';
import { $, escapeHtml } from './labels.utils.js';

export function buildUnitKey(unit, index = 0) {
  return `${unit?.unitCode || 'UN'}__${unit?.barCode || ''}__${index}`;
}

export function selectedUnit(item) {
  return item?.units?.find((unit, index) => buildUnitKey(unit, index) === item.selectedUnitKey) || item?.units?.[0] || null;
}

export function syncSearchDisplay() {
  const input = $('#labelsQuery');
  if (!input || String($('#labelsMode')?.value).toUpperCase() !== 'SEARCH') return;
  if (!state.manualItems.length) {
    input.value = '';
    input.placeholder = 'Clique em “Buscar produto” para selecionar…';
  } else if (state.manualItems.length === 1) {
    const item = state.manualItems[0];
    input.value = `${item.productCode} — ${item.description}`;
  } else {
    input.value = `${state.manualItems.length} produto(s) selecionado(s)`;
  }
}

const PICK_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function sortValue(item, column) {
  if (column === 'labelsPerProduct') return Number(item.labelsPerProduct) || 0;
  if (column === 'unit') return String(selectedUnit(item)?.unitLabel || '');
  if (column === 'barCode') return String(selectedUnit(item)?.barCode || item.barCode || '');
  return String(item[column] ?? '');
}

/** Ordena a lista manual (state.sort) sem perder a referência dos itens. */
export function sortItems() {
  const { column, direction } = state.sort || {};
  if (!column) return;
  const factor = direction === 'desc' ? -1 : 1;
  state.manualItems.sort((a, b) => {
    const va = sortValue(a, column);
    const vb = sortValue(b, column);
    if (typeof va === 'number') return (va - vb) * factor;
    return va.localeCompare(vb, 'pt-BR', { numeric: true, sensitivity: 'base' }) * factor;
  });
}

function updateTotals() {
  const products = state.manualItems.length;
  const labels = state.manualItems.reduce((sum, item) => sum + (Number(item.labelsPerProduct) || 0), 0);
  const info = $('#labelsTableInfo');
  const total = $('#labelsTotalInfo');
  if (info) info.textContent = `${products} ${products === 1 ? 'produto' : 'produtos'}`;
  if (total) total.textContent = `${labels} ${labels === 1 ? 'etiqueta' : 'etiquetas'}`;
}

export function renderItems(payload) {
  const tbody = $('#tableBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  updateTotals();

  if (!state.manualItems.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Nenhum produto na lista ainda.</td></tr>';
    return;
  }

  sortItems();
  state.manualItems.forEach((item, index) => {
    const unit = selectedUnit(item);
    const options = item.units.map((entry, unitIndex) => {
      const key = buildUnitKey(entry, unitIndex);
      return `<option value="${escapeHtml(key)}" ${key === item.selectedUnitKey ? 'selected' : ''}>${escapeHtml(entry.unitLabel)}</option>`;
    }).join('');
    const row = document.createElement('tr');
    row.dataset.index = String(index);
    row.style.whiteSpace = 'nowrap';
    row.innerHTML = `
      <td class="text-center">${escapeHtml(item.productCode)}</td>
      <td class="td-left">${escapeHtml(item.description)}</td>
      <td class="text-center">${item.units.length > 1
        ? `<span class="tbl-pick-wrap" title="Trocar a unidade"><span class="tbl-pick-label">${escapeHtml(unit?.unitLabel || '-')}</span>${PICK_ARROW}<select class="tbl-pick labels-table__unit-select" data-index="${index}">${options}</select></span>`
        : escapeHtml(unit?.unitLabel || '-')}</td>
      <td class="text-center">${escapeHtml(unit?.barCode || item.barCode || '') || '<span class="muted">—</span>'}</td>
      <td class="text-center"><input type="number" min="1" step="1" class="c-input labels-table__qty-input" style="width: 72px; height: 24px; padding: 0 6px; text-align: center; border: 1px solid #d5deea; border-radius: 6px; background: #fff;" data-index="${index}" value="${item.labelsPerProduct}" aria-label="Etiquetas de ${escapeHtml(item.productCode)}"></td>`;
    tbody.appendChild(row);
  });

  tbody.querySelectorAll('.labels-table__qty-input').forEach((input) => {
    input.addEventListener('input', () => {
      const item = state.manualItems[Number(input.dataset.index)];
      if (item) item.labelsPerProduct = Math.max(1, Number(input.value) || 1);
      updateTotals();
    });
  });
  tbody.querySelectorAll('.labels-table__unit-select').forEach((select) => {
    select.addEventListener('change', () => {
      const item = state.manualItems[Number(select.dataset.index)];
      if (item) item.selectedUnitKey = select.value;
      renderItems(payload);
    });
  });
}

/** Remove um item da lista (botão direito). */
export function removeItem(index) {
  state.manualItems.splice(Number(index), 1);
  syncSearchDisplay();
  renderItems();
}

/** Coloca o foco na quantidade da linha (duplo clique / botão direito). */
export function focusQuantity(index) {
  const input = document.querySelector(`.labels-table__qty-input[data-index="${Number(index)}"]`);
  input?.focus();
  input?.select();
}

export function setLoading(loading) {
  state.loading = loading;
  const button = $('#btnGenerateLabels');
  if (!button) return;
  button.disabled = loading;
  button.setAttribute('aria-busy', loading ? 'true' : 'false');
  const label = loading ? 'Gerando etiquetas…' : 'Gerar etiquetas (PDF)';
  button.title = label;
  const text = button.querySelector('.btn-tool-label');
  if (text) text.textContent = label;
}
