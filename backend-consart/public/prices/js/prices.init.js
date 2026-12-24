// ╔════════════════════════════════════════════════════════════╗
// ║ prices.init.js — Tabela de Preços (padrão Consart)           ║
// ║ Lista inteira com busca/ordenação/paginação no navegador     ║
// ║ (listPage.js); botão direito Editar/Inativar/Excluir.        ║
// ╚════════════════════════════════════════════════════════════╝
import {
  askConfirm, bindModal, createListPage, dash, escHtml as esc, notify, statusPill,
} from '/public/includes/js/listPage.js';
import { fetchAllRows } from '/public/includes/js/fetchAllRows.js';

const API = `${(window.apiBase || '').replace(/\/$/, '')}/api/price-tables`;
const $ = (id) => document.getElementById(id);

const fmtDate = (v) => {
  if (!v) return dash;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? esc(v) : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

async function request(url, options = {}) {
  const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...options });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok === false) throw new Error(json?.message || json?.detail || `Erro HTTP ${res.status}`);
  return json?.data ?? json;
}

let editingId = null;
let saving = false;
const modal = bindModal($('priceEditorModal'), {
  closeButtons: [$('btnCloseModal'), $('btnCancel')],
  onClose: () => { editingId = null; },
});

const isActive = (r) => r.active !== false;

const list = createListPage({
  table: $('pricesTable'), tbody: $('tableBody'), info: $('apTableInfo'), pageInfo: $('pageInfo'),
  prev: $('btnPrevious'), next: $('btnNext'), pageSize: $('pageSize'), search: $('searchInput'),
  cols: 6, rowKey: 'price_id', orderBy: 'name', emptyText: 'Nenhuma tabela de preço encontrada.',
  numeric: ['price_id'],
  searchFields: ['name', 'description'],
  filter: (r) => {
    const st = $('filterStatus').value;
    if (st === 'active') return isActive(r);
    if (st === 'inactive') return !isActive(r);
    return true;
  },
  renderRow: (r) => `
    <tr data-id="${esc(r.price_id)}" style="white-space:nowrap;" title="Duplo clique para editar · botão direito para mais ações">
      <td class="text-center">${esc(r.price_id)}</td>
      <td class="td-left"><strong>${esc(r.name)}</strong></td>
      <td class="td-left">${r.description ? esc(r.description) : dash}</td>
      <td class="text-center">${statusPill(isActive(r), 'Ativa', 'Inativa')}</td>
      <td class="text-center">${fmtDate(r.created_at)}</td>
      <td class="text-center">${fmtDate(r.updated_at)}</td>
    </tr>`,
  onDoubleClick: (r) => openEdit(r),
  getItems: (r) => [
    { label: 'Editar', icon: 'edit', onSelect: () => openEdit(r) },
    isActive(r)
      ? { label: 'Inativar', icon: 'pause', onSelect: () => deactivate(r) }
      : { label: 'Reativar', icon: 'play', onSelect: () => restore(r) },
    { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => removeForever(r) },
  ],
});

async function load() {
  try {
    list.setRows(await fetchAllRows(async ({ page, limit }) => {
      const data = await request(`${API}?page=${page}&limit=${limit}&sort=name&dir=asc`);
      return data?.rows || (Array.isArray(data) ? data : []);
    }, { limit: 200 }));
  } catch (err) {
    list.renderError(`Erro ao carregar tabelas de preço: ${esc(err.message)}`);
  }
}

function fill(r = {}) {
  $('priceName').value = r.name ?? '';
  $('description').value = r.description ?? '';
  $('priceActive').value = r.active === false ? 'false' : 'true';
  $('createdAt').value = r.created_at ? fmtDate(r.created_at) : '';
  $('updatedAt').value = r.updated_at ? fmtDate(r.updated_at) : '';
}

function openNew() {
  editingId = null;
  $('priceForm').reset();
  fill({});
  $('formTitle').textContent = 'Nova tabela de preço';
  $('formSubtitle').textContent = 'Preencha os campos abaixo para cadastrar uma nova tabela.';
  modal.open($('priceName'));
}

async function openEdit(row) {
  const full = await request(`${API}/${encodeURIComponent(row.price_id)}`).catch(() => row);
  editingId = row.price_id;
  fill(full || row);
  $('formTitle').textContent = `Editar tabela de preço #${editingId}`;
  $('formSubtitle').textContent = 'Atualize os dados da tabela.';
  modal.open($('priceName'));
}

async function save(event) {
  event.preventDefault();
  if (saving) return;
  const payload = {
    name: $('priceName').value.trim(),
    description: $('description').value.trim() || null,
    active: $('priceActive').value === 'true',
  };
  if (!payload.name) { await notify('Informe o nome da tabela de preço.', 'warning'); $('priceName').focus(); return; }

  saving = true; $('btnSave').disabled = true;
  const wasEditing = editingId;
  try {
    if (wasEditing) await request(`${API}/${encodeURIComponent(wasEditing)}`, { method: 'PUT', body: JSON.stringify(payload) });
    else await request(API, { method: 'POST', body: JSON.stringify(payload) });
    modal.close();
    await load();
    await notify(`Tabela <strong>${esc(payload.name)}</strong> ${wasEditing ? 'atualizada' : 'cadastrada'}.`, 'success');
  } catch (err) {
    await notify(esc(err.message || 'Não foi possível salvar a tabela de preço.'), 'error');
  } finally { saving = false; $('btnSave').disabled = false; }
}

async function deactivate(r) {
  if (!(await askConfirm(`Inativar a tabela <strong>"${esc(r.name)}"</strong>? Ela deixa de aparecer nas telas de venda.`, 'Inativar tabela', 'Inativar'))) return;
  try { await request(`${API}/${encodeURIComponent(r.price_id)}`, { method: 'DELETE' }); await load(); }
  catch (err) { await notify(esc(err.message || 'Não foi possível inativar a tabela.'), 'error'); }
}

async function restore(r) {
  if (!(await askConfirm(`Reativar a tabela <strong>"${esc(r.name)}"</strong>?`, 'Reativar tabela', 'Reativar'))) return;
  try { await request(`${API}/${encodeURIComponent(r.price_id)}/restore`, { method: 'POST' }); await load(); }
  catch (err) { await notify(esc(err.message || 'Não foi possível reativar a tabela.'), 'error'); }
}

async function removeForever(r) {
  if (!(await askConfirm(`Excluir <strong>definitivamente</strong> a tabela <strong>"${esc(r.name)}"</strong>? Esta ação não pode ser desfeita.`, 'Excluir tabela', 'Excluir'))) return;
  try { await request(`${API}/${encodeURIComponent(r.price_id)}/permanent`, { method: 'DELETE' }); await load(); }
  catch (err) { await notify(esc(err.message || 'Não foi possível excluir a tabela.'), 'error'); }
}

$('btnNovo').addEventListener('click', openNew);
$('priceForm').addEventListener('submit', save);
$('filterStatus').addEventListener('change', () => list.refresh());
load();
