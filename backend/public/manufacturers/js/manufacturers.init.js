// ╔════════════════════════════════════════════════════════════╗
// ║ manufacturers.init.js — Cadastro de Fabricantes (Consart)    ║
// ║ Lista inteira (até 500) com busca/ordenação/paginação no     ║
// ║ navegador (listPage.js); botão direito Editar/Excluir.       ║
// ╚════════════════════════════════════════════════════════════╝
import {
  askConfirm, bindModal, createListPage, dash, escHtml as esc, notify,
} from '/public/includes/js/listPage.js';
import { fetchAllRows } from '/public/includes/js/fetchAllRows.js';
import { attachCpfCnpjMask, displayCpfCnpj } from '/public/includes/js/documentMask.js';

const API = `${(window.apiBase || '').replace(/\/$/, '')}/api/manufacturers`;
const $ = (id) => document.getElementById(id);

const FIELDS = {
  trade_name: 'trade_name', corporate_name: 'legal_name', tax_id: 'tax_id',
  state_registration: 'state_registration', phone: 'phone', email: 'email', website: 'website',
  city: 'city', state: 'state', street: 'address', neighborhood: 'neighborhood',
  zipcode: 'postal_code', notes: 'notes',
};

async function request(url, options = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || json?.message || `Erro HTTP ${res.status}`);
  return json?.data ?? json;
}

let editingId = null;
let saving = false;
const modal = bindModal($('modalForm'), {
  closeButtons: [$('btnCloseModal'), $('btnCancel')],
  onClose: () => { editingId = null; },
});

const list = createListPage({
  table: $('manufacturersTable'), tbody: $('tableBody'), info: $('tableInfo'), pageInfo: $('pageInfo'),
  prev: $('prevPage'), next: $('nextPage'), pageSize: $('pageSize'), search: $('searchInput'),
  cols: 6, rowKey: 'manufacturer_id', orderBy: 'trade_name', emptyText: 'Nenhum fabricante encontrado.',
  numeric: ['manufacturer_id'],
  searchFields: ['trade_name', 'corporate_name', 'tax_id', 'city', 'email', (r) => String(r.tax_id || '').replace(/\D/g, '')],
  renderRow: (r) => `
    <tr data-id="${esc(r.manufacturer_id)}" style="white-space:nowrap;" title="Duplo clique para editar · botão direito para mais ações">
      <td>${esc(r.manufacturer_id)}</td>
      <td class="td-left"><strong>${esc(r.trade_name)}</strong>${r.corporate_name && r.corporate_name !== r.trade_name ? `<div class="muted" style="font-size:.75rem;">${esc(r.corporate_name)}</div>` : ''}</td>
      <td>${r.tax_id ? esc(displayCpfCnpj(r.tax_id)) : dash}</td>
      <td class="td-left">${r.city ? esc(r.city) + (r.state ? ` / ${esc(r.state)}` : '') : dash}</td>
      <td>${r.phone ? esc(r.phone) : dash}</td>
      <td class="td-left">${r.email ? esc(r.email) : dash}</td>
    </tr>`,
  onDoubleClick: (r) => openEdit(r),
  getItems: (r) => [
    { label: 'Editar', icon: 'edit', onSelect: () => openEdit(r) },
    { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => remove(r) },
  ],
});

async function load() {
  try {
    list.setRows(await fetchAllRows(async ({ page, limit }) => (
      (await request(`${API}?page=${page}&limit=${limit}`))?.rows || []
    ), { limit: 500 }));
  } catch (err) {
    list.renderError(`Erro ao carregar fabricantes: ${err.message}`);
  }
}

function fill(r = {}) {
  Object.entries(FIELDS).forEach(([key, id]) => { $(id).value = r[key] ?? ''; });
  if (r.tax_id) $('tax_id').value = displayCpfCnpj(r.tax_id);
}

function openNew() {
  editingId = null;
  $('formManufacturer').reset();
  $('modalTitle').textContent = 'Novo fabricante';
  $('modalCaption').textContent = 'Cadastre o fabricante dos produtos.';
  modal.open($('trade_name'));
}

async function openEdit(row) {
  try {
    const full = await request(`${API}/${encodeURIComponent(row.manufacturer_id)}`).catch(() => row);
    editingId = row.manufacturer_id;
    fill(full || row);
    $('modalTitle').textContent = `Editar fabricante #${editingId}`;
    $('modalCaption').textContent = 'Atualize os dados do fabricante.';
    modal.open($('trade_name'));
  } catch (err) { await notify(esc(err.message), 'error'); }
}

async function save(event) {
  event.preventDefault();
  if (saving) return;
  const payload = {};
  Object.entries(FIELDS).forEach(([key, id]) => { payload[key] = $(id).value.trim() || null; });
  if (payload.tax_id) payload.tax_id = payload.tax_id.replace(/\D/g, '');
  if (payload.state) payload.state = payload.state.toUpperCase();
  if (!payload.trade_name) { await notify('Informe o nome comercial do fabricante.', 'warning'); $('trade_name').focus(); return; }

  saving = true; $('btnSave').disabled = true;
  const wasEditing = editingId;
  try {
    if (wasEditing) await request(`${API}/${wasEditing}`, { method: 'PUT', body: JSON.stringify(payload) });
    else await request(API, { method: 'POST', body: JSON.stringify(payload) });
    modal.close();
    await load();
    await notify(`Fabricante <strong>${esc(payload.trade_name)}</strong> ${wasEditing ? 'atualizado' : 'cadastrado'}.`, 'success');
  } catch (err) {
    await notify(esc(err.message || 'Não foi possível salvar o fabricante.'), 'error');
  } finally { saving = false; $('btnSave').disabled = false; }
}

async function remove(row) {
  const ok = await askConfirm(`Excluir o fabricante <strong>"${esc(row.trade_name)}"</strong>?`, 'Excluir fabricante', 'Excluir');
  if (!ok) return;
  try { await request(`${API}/${row.manufacturer_id}`, { method: 'DELETE' }); await load(); }
  catch (err) { await notify(esc(err.message || 'Não foi possível excluir o fabricante.'), 'error'); }
}

$('btnNew').addEventListener('click', openNew);
$('formManufacturer').addEventListener('submit', save);
attachCpfCnpjMask($('tax_id'));
load();
