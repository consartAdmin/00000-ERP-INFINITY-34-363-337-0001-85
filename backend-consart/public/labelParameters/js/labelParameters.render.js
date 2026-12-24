// Lista de Parâmetros de Etiqueta no padrão Consart (listPage.js):
// busca ao digitar, ordenação nas colunas, paginação no navegador e
// botão direito (Editar/Excluir) + duplo clique para editar.
import { createListPage, dash, statusPill } from '/public/includes/js/listPage.js';
import { fillForm } from './labelParameters.form.js';
import { state } from './labelParameters.state.js';
import { $, escapeHtml, parseLayoutJson, safeNumber } from './labelParameters.utils.js';

const elementsOf = (item) => parseLayoutJson(item.layout_json)?.elements?.length || 0;
const area = (w, h) => (Number(w) || 0) * (Number(h) || 0);

const requestDelete = (item) => document.dispatchEvent(new CustomEvent('label-parameter-delete', {
  detail: { id: item.id },
}));

let list = null;
function getList() {
  if (list) return list;
  list = createListPage({
    table: $('#labelParametersTable'), tbody: $('#labelParametersTbody'), info: $('#apTableInfo'),
    pageInfo: $('#apPageInfo'), prev: $('#btnPreviousPage'), next: $('#btnNextPage'),
    pageSize: $('#apRowsPerPage'), search: $('#filterLabelName'),
    cols: 5, rowKey: 'id', orderBy: 'name', emptyText: 'Nenhum parâmetro de etiqueta encontrado.',
    searchFields: ['name'],
    sortValue: (r, col) => {
      if (col === 'page_size') return area(r.page_width_mm, r.page_height_mm);
      if (col === 'label_size') return area(r.label_width_mm, r.label_height_mm);
      if (col === 'elements') return elementsOf(r);
      return undefined;
    },
    renderRow: (item) => `
      <tr data-id="${escapeHtml(item.id)}" style="white-space:nowrap;" title="Duplo clique para editar · botão direito para mais ações">
        <td class="td-left"><strong>${escapeHtml(item.name)}</strong></td>
        <td class="text-center">${safeNumber(item.page_width_mm)} × ${safeNumber(item.page_height_mm)}</td>
        <td class="text-center">${safeNumber(item.label_width_mm)} × ${safeNumber(item.label_height_mm)}</td>
        <td class="text-center">${elementsOf(item) || dash}</td>
        <td class="text-center">${statusPill(item.active !== false)}</td>
      </tr>`,
    onDoubleClick: (item) => fillForm(item),
    getItems: (item) => [
      { label: 'Editar', icon: 'edit', onSelect: () => fillForm(item) },
      { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => requestDelete(item) },
    ],
  });
  return list;
}

export function renderLoading() {
  const tbody = $('#labelParametersTbody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Carregando parâmetros de etiquetas…</td></tr>';
}

export function renderLoadError() {
  getList().renderError('Erro ao carregar parâmetros. Tente novamente.');
}

export function renderCurrentPage() {
  getList().setRows(state.currentList);
}
