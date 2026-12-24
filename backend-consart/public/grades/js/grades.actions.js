// grades.actions.js — lista carregada inteira (até 100 por chamada, paginada);
// busca, ordenação e paginação no navegador.
import { createGrade, deleteGrade, getGrades, updateGrade } from './grades.api.js';
import { closeModal } from './grades.modal.js';
import { renderError, renderTable } from './grades.render.js';
import { elements, state } from './grades.state.js';
import { askConfirm, escapeHtml as esc, showToast } from './grades.utils.js';

const norm = (v) => String(v ?? '').trim().toLocaleLowerCase('pt-BR');
export const findGrade = (id) => state.rows.find((r) => String(r.grade_id) === String(id));

function compare(a, b) {
  const col = state.orderBy;
  let va = a?.[col]; let vb = b?.[col];
  if (col === 'grade_id') { va = Number(va) || 0; vb = Number(vb) || 0; }
  else if (col === 'is_active') { va = va === false ? 1 : 0; vb = vb === false ? 1 : 0; }
  else { va = norm(va); vb = norm(vb); }
  const res = typeof va === 'number' ? va - vb : va.localeCompare(vb, 'pt-BR', { numeric: true });
  return state.orderDir === 'desc' ? -res : res;
}

export function applyClientFilter({ keepPage = false } = {}) {
  const q = norm(state.search);
  state.filteredRows = state.rows
    .filter((r) => !q || norm(r.grade).includes(q) || norm(r.description).includes(q))
    .sort(compare);
  if (!keepPage) state.page = 1;
  renderTable();
}

export async function loadGrades() {
  try {
    const all = [];
    for (let offset = 0; offset < 5000; offset += 100) {
      const data = await getGrades({ query: '', status: state.status, limit: 100, offset });
      const rows = Array.isArray(data?.rows) ? data.rows : [];
      all.push(...rows);
      if (rows.length < 100 || all.length >= Number(data?.total || 0)) break;
    }
    state.rows = all;
    applyClientFilter({ keepPage: true });
  } catch (err) {
    console.error('[grades] Erro ao carregar:', err);
    renderError(`Erro ao carregar as grades: ${err.message}`);
  }
}

export function handleSearch(value) { state.search = String(value ?? ''); applyClientFilter(); }
export function handleStatus(value) { state.status = String(value ?? ''); state.page = 1; loadGrades(); }
export function handleSort(column, direction) { state.orderBy = column; state.orderDir = direction; applyClientFilter(); }
export function handlePreviousPage() { if (state.page > 1) { state.page -= 1; renderTable(); } }
export function handleNextPage() {
  const pages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
  if (state.page < pages) { state.page += 1; renderTable(); }
}
export function handlePageSize(value) { state.pageSize = Number(value) || 50; state.page = 1; renderTable(); }

export async function handleSave(event) {
  event?.preventDefault();
  if (state.saving) return;
  const grade = elements.inputGrade.value.trim();
  const description = elements.inputDescricao.value.trim() || null;
  const editing = state.editingId;
  if (!editing && !grade) { await showToast('Informe o nome da grade.', 'warning'); elements.inputGrade.focus(); return; }

  state.saving = true; elements.btnSalvar.disabled = true;
  try {
    if (editing) await updateGrade(editing, { description, isActive: elements.inputAtivo.checked });
    else await createGrade({ grade, description });
    closeModal();
    await loadGrades();
    await showToast(editing ? 'Grade atualizada.' : `Grade <strong>${esc(grade)}</strong> cadastrada.`, 'success');
  } catch (err) {
    await showToast(err.status === 409 ? 'Essa grade já existe.' : esc(err.message || 'Erro ao salvar a grade.'), 'error');
  } finally { state.saving = false; elements.btnSalvar.disabled = false; }
}

export async function handleToggleActive(row) {
  if (!row) return;
  try {
    await updateGrade(row.grade_id, { description: row.description ?? null, isActive: row.is_active === false });
    await loadGrades();
  } catch (err) { await showToast(esc(err.message || 'Não foi possível alterar a situação.'), 'error'); }
}

export async function handleDelete(row) {
  if (state.deleting || !row) return;
  const ok = await askConfirm(`Excluir a grade <strong>"${esc(row.grade)}"</strong>? Se estiver em uso por produtos, inative em vez de excluir.`, 'Excluir grade', 'Excluir');
  if (!ok) return;
  state.deleting = true;
  try { await deleteGrade(row.grade_id); await loadGrades(); }
  catch (err) { await showToast(esc(err.message || 'Não foi possível excluir a grade.'), 'error'); }
  finally { state.deleting = false; }
}
