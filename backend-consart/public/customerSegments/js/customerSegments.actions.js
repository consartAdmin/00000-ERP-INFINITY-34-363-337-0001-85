// ╔════════════════════════════════════════════════════════════╗
// ║ customerSegments.actions.js — Ações da tela                  ║
// ║ Lista carregada inteira; busca, ordenação e paginação no     ║
// ║ navegador.                                                   ║
// ╚════════════════════════════════════════════════════════════╝

import { state, setState } from './customerSegments.state.js';
import { listSegments, createSegment, updateSegment, deleteSegment } from './customerSegments.api.js';
import { openNewSegmentModal, openEditSegmentModal, closeSegmentModal, getFormData } from './customerSegments.modal.js';
import { renderTable, renderError } from './customerSegments.render.js';
import { askConfirm, esc, showToast } from './customerSegments.utils.js';

const normalizeText = (value) => String(value ?? '').trim().toLocaleLowerCase('pt-BR');

export const findSegment = (id) => state.rows.find((row) => Number(row.segment_id) === Number(id));

function compare(a, b) {
  const col = state.orderBy;
  let va = a?.[col];
  let vb = b?.[col];
  if (col === 'is_active') { va = va === false ? 1 : 0; vb = vb === false ? 1 : 0; }
  else { va = normalizeText(va); vb = normalizeText(vb); }
  let res = typeof va === 'number' ? va - vb : va.localeCompare(vb, 'pt-BR', { numeric: true });
  if (res === 0 && col !== 'segment_name') res = normalizeText(a?.segment_name).localeCompare(normalizeText(b?.segment_name), 'pt-BR');
  return state.orderDir === 'desc' ? -res : res;
}

export function applyClientFilter({ keepPage = false } = {}) {
  const query = normalizeText(state.search);
  state.filteredRows = state.rows.filter((row) => {
    if (!query) return true;
    return normalizeText(row?.segment_name).includes(query)
      || normalizeText(row?.segment_code).includes(query)
      || normalizeText(row?.description).includes(query);
  }).sort(compare);

  if (!keepPage) state.page = 1;
  renderTable();
}

export async function loadSegments() {
  try {
    const rows = await listSegments({ status: state.status });
    state.rows = rows.map((row) => ({
      ...row,
      is_active: !(row?.is_active === false || row?.is_active === 'false' || row?.is_active === 0),
    }));
    applyClientFilter({ keepPage: true });
  } catch (err) {
    console.error('[customerSegments] Erro ao carregar:', err);
    renderError(`Erro ao carregar os segmentos: ${err.message}`);
  }
}

export function handleSearch(value) {
  setState({ search: String(value ?? '') });
  applyClientFilter();
}

export function handleStatus(value) {
  setState({ status: String(value ?? ''), page: 1 });
  loadSegments();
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

export const handleNew = () => openNewSegmentModal();

export function handleEdit(row) {
  if (!row) {
    showToast('Segmento não encontrado. Atualize a lista e tente novamente.', 'warning');
    return;
  }
  openEditSegmentModal(row);
}

export async function handleSave(event) {
  event?.preventDefault();
  if (state.saving) return;

  const data = getFormData();
  if (!data.segment_name) {
    await showToast('Informe o nome do segmento.', 'warning');
    state.refs.inputName?.focus();
    return;
  }

  setState({ saving: true });
  const button = state.refs.saveButton;
  if (button) button.disabled = true;
  const editing = state.editingId;
  const name = esc(data.segment_name);

  try {
    if (editing) await updateSegment(editing, data);
    else await createSegment(data);

    closeSegmentModal();
    await loadSegments();
    await showToast(editing ? `Segmento <strong>${name}</strong> atualizado.` : `Segmento <strong>${name}</strong> cadastrado.`, 'success');
  } catch (err) {
    console.error('[customerSegments] Erro ao salvar:', err);
    await showToast(esc(err.message || 'Não foi possível salvar o segmento.'), 'error');
  } finally {
    setState({ saving: false });
    if (button) button.disabled = false;
  }
}

export async function handleToggleActive(row) {
  if (!row) return;
  try {
    await updateSegment(row.segment_id, { is_active: row.is_active === false });
    await loadSegments();
  } catch (err) {
    console.error('[customerSegments] Erro ao ativar/inativar:', err);
    await showToast(esc(err.message || 'Não foi possível alterar a situação do segmento.'), 'error');
  }
}

export async function handleDelete(row) {
  if (state.deleting || !row) return;

  const ok = await askConfirm(
    `Excluir o segmento <strong>"${esc(row.segment_name)}"</strong>? Se ele estiver em uso por clientes ou subsegmentos, o sistema vai impedir a exclusão (nesse caso, inative).`,
    'Excluir segmento', 'Excluir',
  );
  if (!ok) return;

  setState({ deleting: true });
  try {
    await deleteSegment(row.segment_id);
    await loadSegments();
  } catch (err) {
    console.error('[customerSegments] Erro ao excluir:', err);
    const message = err?.status === 409
      ? esc(err.message || 'Este segmento está em uso e não pode ser excluído. Você pode inativá-lo pelo botão direito.')
      : esc(err?.message || 'Não foi possível excluir o segmento.');
    await showToast(message, 'error');
  } finally {
    setState({ deleting: false });
  }
}
