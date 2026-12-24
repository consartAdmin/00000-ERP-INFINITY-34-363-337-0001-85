// ╔════════════════════════════════════════════════════════════╗
// ║ cashDocumentTypes.actions.js — Ações da tela                  ║
// ║ Lista carregada inteira; busca, ordenação e paginação no     ║
// ║ navegador.                                                   ║
// ╚════════════════════════════════════════════════════════════╝

import { state, setState } from './cashDocumentTypes.state.js';
import { listDocTypes, createDocType, updateDocType, deleteDocType } from './cashDocumentTypes.api.js';
import { openNewDocTypeModal, openEditDocTypeModal, closeDocTypeModal, getFormData } from './cashDocumentTypes.modal.js';
import { renderTable, renderError } from './cashDocumentTypes.render.js';
import { askConfirm, esc, showToast } from './cashDocumentTypes.utils.js';

const normalizeText = (value) => String(value ?? '').trim().toLocaleLowerCase('pt-BR');

export const findDocType = (id) => state.rows.find((row) => Number(row.id) === Number(id));

function compare(a, b) {
  const col = state.orderBy;
  let va = a?.[col];
  let vb = b?.[col];
  if (col === 'is_active') { va = va === false ? 1 : 0; vb = vb === false ? 1 : 0; }
  else if (col === 'id') { va = Number(va) || 0; vb = Number(vb) || 0; }
  else if (col === 'updated_at') { va = Date.parse(va) || 0; vb = Date.parse(vb) || 0; }
  else { va = normalizeText(va); vb = normalizeText(vb); }
  let res = typeof va === 'number' ? va - vb : va.localeCompare(vb, 'pt-BR', { numeric: true });
  if (res === 0 && col !== 'name') res = normalizeText(a?.name).localeCompare(normalizeText(b?.name), 'pt-BR');
  return state.orderDir === 'desc' ? -res : res;
}

export function applyClientFilter({ keepPage = false } = {}) {
  const query = normalizeText(state.search);
  state.filteredRows = state.rows.filter((row) => {
    if (!query) return true;
    return normalizeText(row?.name).includes(query)
      || normalizeText(row?.id) === query;
  }).sort(compare);

  if (!keepPage) state.page = 1;
  renderTable();
}

export async function loadDocTypes() {
  try {
    const rows = await listDocTypes({ status: state.status });
    state.rows = rows.map((row) => ({
      ...row,
      is_active: !(row?.is_active === false || row?.is_active === 'false' || row?.is_active === 0),
    }));
    applyClientFilter({ keepPage: true });
  } catch (err) {
    console.error('[cashDocumentTypes] Erro ao carregar:', err);
    renderError(`Erro ao carregar os tipos de documento: ${err.message}`);
  }
}

export function handleSearch(value) {
  setState({ search: String(value ?? '') });
  applyClientFilter();
}

export function handleStatus(value) {
  setState({ status: String(value ?? ''), page: 1 });
  loadDocTypes();
}

export function handleSort(column, direction) {
  setState({ orderBy: column, orderDir: direction });
  applyClientFilter();
}

export function handlePreviousPage() {
  if (state.page <= 1) return;
  state.page -= 1;
  renderTable();
}

export function handleNextPage() {
  const totalPages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
  if (state.page >= totalPages) return;
  state.page += 1;
  renderTable();
}

export function handlePageSize(value) {
  const size = Number(value);
  if (!Number.isFinite(size) || size <= 0) return;
  state.pageSize = size;
  state.page = 1;
  renderTable();
}

export const handleNew = () => openNewDocTypeModal();

export function handleEdit(row) {
  if (!row) {
    showToast('Tipo de documento não encontrado. Atualize a lista e tente novamente.', 'warning');
    return;
  }
  openEditDocTypeModal(row);
}

export async function handleSave(event) {
  event?.preventDefault();
  if (state.saving) return;

  const data = getFormData();
  if (!data.name) {
    await showToast('Informe o nome do tipo de documento.', 'warning');
    state.refs.inputName?.focus();
    return;
  }

  setState({ saving: true });
  const button = state.refs.saveButton;
  if (button) button.disabled = true;
  const editing = state.editingId;
  const name = esc(data.name);

  try {
    if (editing) await updateDocType(editing, data);
    else await createDocType(data);

    closeDocTypeModal();
    await loadDocTypes();
    await showToast(editing ? `Tipo de documento <strong>${name}</strong> atualizado.` : `Tipo de documento <strong>${name}</strong> cadastrado.`, 'success');
  } catch (err) {
    console.error('[cashDocumentTypes] Erro ao salvar:', err);
    await showToast(esc(err.message || 'Não foi possível salvar o tipo de documento.'), 'error');
  } finally {
    setState({ saving: false });
    if (button) button.disabled = false;
  }
}

export async function handleToggleActive(row) {
  if (!row) return;
  try {
    await updateDocType(row.id, { is_active: row.is_active === false });
    await loadDocTypes();
  } catch (err) {
    console.error('[cashDocumentTypes] Erro ao ativar/inativar:', err);
    await showToast(esc(err.message || 'Não foi possível alterar a situação do tipo de documento.'), 'error');
  }
}

export async function handleDelete(row) {
  if (state.deleting || !row) return;

  const ok = await askConfirm(
    `Excluir o tipo de documento <strong>"${esc(row.name)}"</strong>? Se ele estiver em uso em Contas a Pagar, Contas a Receber, Caixa ou Fornecedores, o sistema vai impedir a exclusão (nesse caso, inative).`,
    'Excluir tipo de documento', 'Excluir',
  );
  if (!ok) return;

  setState({ deleting: true });
  try {
    await deleteDocType(row.id);
    await loadDocTypes();
  } catch (err) {
    console.error('[cashDocumentTypes] Erro ao excluir:', err);
    const message = err?.status === 409
      ? esc(err.message || 'Este tipo de documento está em uso e não pode ser excluído. Você pode inativá-lo pelo botão direito.')
      : esc(err?.message || 'Não foi possível excluir o tipo de documento.');
    await showToast(message, 'error');
  } finally {
    setState({ deleting: false });
  }
}
