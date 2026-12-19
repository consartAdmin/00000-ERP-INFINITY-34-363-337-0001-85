// ╔════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.actions.js — Ações da tela               ║
// ║ Lista carregada inteira; busca, ordenação e paginação no     ║
// ║ navegador.                                                   ║
// ╚════════════════════════════════════════════════════════════╝

import { state, setState } from './customerStatusTypes.state.js';
import { listTypes, createType, updateType, deleteType } from './customerStatusTypes.api.js';
import { getFormData } from './customerStatusTypes.form.js';
import { validateTypeForm } from './customerStatusTypes.validation.js';
import { openNewTypeModal, openEditTypeModal, closeTypeModal } from './customerStatusTypes.modal.js';
import { renderTable, renderError } from './customerStatusTypes.render.js';
import { askConfirm, esc, showToast } from './customerStatusTypes.utils.js';

const normalizeText = (value) => String(value ?? '').trim().toLocaleLowerCase('pt-BR');

export const findType = (id) => state.rows.find((row) => Number(row.id) === Number(id));

function compare(a, b) {
  const col = state.orderBy;
  let va = a?.[col];
  let vb = b?.[col];
  if (col === 'id' || col === 'sort_order') { va = Number(va) || 0; vb = Number(vb) || 0; }
  else if (col === 'is_active') { va = va === false ? 1 : 0; vb = vb === false ? 1 : 0; }
  else { va = normalizeText(va); vb = normalizeText(vb); }
  let res = typeof va === 'number' ? va - vb : va.localeCompare(vb, 'pt-BR', { numeric: true });
  if (res === 0 && col !== 'name_pt') res = normalizeText(a?.name_pt).localeCompare(normalizeText(b?.name_pt), 'pt-BR');
  return state.orderDir === 'desc' ? -res : res;
}

export function applyClientFilter({ keepPage = false } = {}) {
  const query = normalizeText(state.search);
  state.filteredRows = state.rows.filter((row) => {
    if (!query) return true;
    return normalizeText(row?.name_pt).includes(query) || normalizeText(row?.internal_code).includes(query);
  }).sort(compare);

  if (!keepPage) state.page = 1;
  renderTable();
}

export async function loadTypes() {
  try {
    const rows = await listTypes({ status: state.status });
    state.rows = rows.map((row) => ({
      ...row,
      is_active: !(row?.is_active === false || row?.is_active === 'false' || row?.is_active === 0),
    }));
    applyClientFilter({ keepPage: true });
  } catch (err) {
    console.error('[customerStatusTypes] Erro ao carregar:', err);
    renderError(`Erro ao carregar os status: ${err.message}`);
  }
}

export function handleSearch(value) {
  setState({ search: String(value ?? '') });
  applyClientFilter();
}

export function handleStatus(value) {
  setState({ status: String(value ?? ''), page: 1 });
  loadTypes();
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

export const handleNew = () => openNewTypeModal();

export function handleEdit(row) {
  if (!row) {
    showToast('Status não encontrado. Atualize a lista e tente novamente.', 'warning');
    return;
  }
  openEditTypeModal(row);
}

export async function handleSave(event) {
  event?.preventDefault();
  if (state.saving) return;

  const validation = validateTypeForm(getFormData());
  if (!validation.valid) {
    await showToast(validation.message, 'warning');
    state.refs[validation.field]?.focus();
    return;
  }

  setState({ saving: true });
  const button = state.refs.saveButton;
  if (button) button.disabled = true;
  const editing = state.editingId;
  const name = esc(validation.value.name_pt);

  try {
    if (editing) await updateType(editing, validation.value);
    else await createType(validation.value);

    closeTypeModal();
    await loadTypes();
    await showToast(editing ? `Status <strong>${name}</strong> atualizado.` : `Status <strong>${name}</strong> cadastrado.`, 'success');
  } catch (err) {
    console.error('[customerStatusTypes] Erro ao salvar:', err);
    await showToast(esc(err.message || 'Não foi possível salvar o status.'), 'error');
  } finally {
    setState({ saving: false });
    if (button) button.disabled = false;
  }
}

export async function handleToggleActive(row) {
  if (!row) return;
  try {
    await updateType(row.id, { is_active: row.is_active === false });
    await loadTypes();
  } catch (err) {
    console.error('[customerStatusTypes] Erro ao ativar/inativar:', err);
    await showToast(esc(err.message || 'Não foi possível alterar a situação do status.'), 'error');
  }
}

export async function handleDelete(row) {
  if (state.deleting || !row) return;

  const ok = await askConfirm(
    `Excluir o status <strong>"${esc(row.name_pt)}"</strong>? Se ele estiver em uso por clientes, o sistema vai impedir a exclusão (nesse caso, inative).`,
    'Excluir status', 'Excluir',
  );
  if (!ok) return;

  setState({ deleting: true });
  try {
    await deleteType(row.id);
    await loadTypes();
  } catch (err) {
    console.error('[customerStatusTypes] Erro ao excluir:', err);
    const message = err?.status === 409
      ? 'Este status está sendo usado por clientes e não pode ser excluído. Você pode inativá-lo pelo botão direito.'
      : esc(err?.message || 'Não foi possível excluir o status.');
    await showToast(message, 'error');
  } finally {
    setState({ deleting: false });
  }
}
