// ╔════════════════════════════════════════════════════════════╗
// ║ units.actions.js — Ações de Unidades                          ║
// ║ Lista carregada inteira; busca, status, ordenação e paginação ║
// ║ feitas no navegador.                                          ║
// ╚════════════════════════════════════════════════════════════╝

import { state, setState } from './units.state.js';
import { listUnits, createUnit, updateUnit, deleteUnit } from './units.api.js';
import { validateForm } from './units.form.js';
import { openNewUnitModal, openEditUnitModal, closeUnitModal } from './units.modal.js';
import { renderTable, renderError } from './units.render.js';
import { askConfirm, showToast } from './units.utils.js';

const normalizeText = (value) => String(value ?? '').trim().toLocaleLowerCase('pt-BR');

export const findUnit = (id) => state.rows.find((row) => Number(row.id) === Number(id));

function compare(a, b) {
  const col = state.orderBy;
  let va = a?.[col];
  let vb = b?.[col];
  if (col === 'id' || col === 'fator') { va = Number(va) || 0; vb = Number(vb) || 0; }
  else if (col === 'is_active') { va = va === false ? 1 : 0; vb = vb === false ? 1 : 0; }
  else { va = normalizeText(va); vb = normalizeText(vb); }
  const res = typeof va === 'number' ? va - vb : va.localeCompare(vb, 'pt-BR', { numeric: true });
  return state.orderDir === 'desc' ? -res : res;
}

export function applyClientFilter({ keepPage = false } = {}) {
  const query = normalizeText(state.search);

  state.filteredRows = state.rows.filter((row) => {
    const active = row?.is_active !== false;
    if (state.status === 'true' && !active) return false;
    if (state.status === 'false' && active) return false;
    if (!query) return true;
    return normalizeText(row?.unit).includes(query) || normalizeText(row?.description).includes(query);
  }).sort(compare);

  if (!keepPage) state.page = 1;
  renderTable();
}

export async function loadUnits() {
  setState({ loading: true });
  try {
    const rows = await listUnits({ includeInactive: state.status !== 'true' });

    state.rows = Array.isArray(rows) ? rows.map((row) => ({
      ...row,
      id: row?.id ?? row?.unit_id,
      unit: String(row?.unit ?? row?.sigla ?? row?.unidade ?? '').trim().toUpperCase(),
      description: row?.description ?? row?.descricao ?? '',
      fator: row?.fator ?? row?.factor ?? 1,
      is_active: !(row?.is_active === false || row?.is_active === 0 || row?.is_active === 'false' || row?.is_active === '0'),
    })) : [];

    applyClientFilter({ keepPage: true });
  } catch (err) {
    console.error('[ERR] [units] Erro ao carregar unidades:', err);
    renderError(err.message);
  } finally {
    setState({ loading: false });
  }
}

export function handleSearch(value) {
  setState({ search: String(value ?? '') });
  applyClientFilter();
}

export function handleStatus(value) {
  setState({ status: String(value ?? ''), page: 1 });
  loadUnits();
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

export function handleNew() {
  openNewUnitModal();
}

export function handleEdit(row) {
  if (!row) {
    showToast('Unidade não encontrada. Atualize a lista e tente novamente.', 'warning');
    return;
  }
  openEditUnitModal(row);
}

export async function handleSave(event) {
  event?.preventDefault();
  if (state.saving) return;

  const validation = validateForm();
  if (!validation.valid) {
    await showToast(validation.message, 'warning');
    return;
  }

  setState({ saving: true });
  const button = state.refs.saveButton;
  if (button) button.disabled = true;
  const editing = state.editingId;

  try {
    if (editing) await updateUnit(editing, validation.value);
    else await createUnit(validation.value);

    closeUnitModal();
    await loadUnits();
    await showToast(editing ? `Unidade ${validation.value.unit} atualizada.` : `Unidade ${validation.value.unit} cadastrada.`, 'success');
  } catch (err) {
    console.error('[ERR] [units] Erro ao salvar unidade:', err);
    await showToast(err.message || 'Não foi possível salvar a unidade.', 'error');
  } finally {
    setState({ saving: false });
    if (button) button.disabled = false;
  }
}

export async function handleToggleActive(row) {
  if (!row) return;
  try {
    await updateUnit(row.id, {
      unit: row.unit,
      description: row.description || null,
      fator: Number(row.fator) || 1,
      is_active: row.is_active === false,
    });
    await loadUnits();
  } catch (err) {
    console.error('[ERR] [units] Erro ao ativar/inativar unidade:', err);
    await showToast(err.message || 'Não foi possível alterar o status da unidade.', 'error');
  }
}

export async function handleDelete(row) {
  if (state.deleting || !row) return;

  const label = row.description ? `${row.unit} — ${row.description}` : row.unit;
  const ok = await askConfirm(
    `Excluir a unidade "${label}"? Se ela estiver em uso por produtos, o sistema poderá impedir a exclusão (nesse caso, inative).`,
    'Excluir unidade', 'Excluir',
  );
  if (!ok) return;

  setState({ deleting: true });
  try {
    await deleteUnit(Number(row.id));
    await loadUnits();
  } catch (err) {
    console.error('[ERR] [units] Erro ao excluir unidade:', err);
    const message = err?.status === 409
      ? 'Não foi possível excluir esta unidade porque ela está sendo utilizada em outros registros. Você pode inativá-la pelo botão direito.'
      : err?.message || 'Não foi possível excluir a unidade.';
    await showToast(message, 'error');
  } finally {
    setState({ deleting: false });
  }
}
