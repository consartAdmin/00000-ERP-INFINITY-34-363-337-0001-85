// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: taskGroups.js                                                ║
// ║ MODULE: Task Groups / Grupos de Tarefas                            ║
// ║ CONSART ERP | Frontend ESM — padrão Consart                        ║
// ║  - Buscar ao digitar, Situação, colunas ordenáveis                 ║
// ║  - Botão direito Editar / Inativar-Reativar + duplo clique         ║
// ║  - Modal modals.css + modal.js · avisos no centerAlertModal        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { askConfirm, notify } from '/public/includes/js/listPage.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';

const API_URL = '/api/task-groups';
const MODAL_ID = 'groupModal';

let groups = [];
let editingGroupId = null;
let sort = { column: 'sort_order', direction: 'asc' };

const $ = (id) => document.getElementById(id);

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();

async function boot() {
  Modal.setup();
  bindEvents();
  await loadGroups();
}

function bindEvents() {
  $('btnNewGroup')?.addEventListener('click', openNewModal);
  $('groupForm')?.addEventListener('submit', saveGroup);

  let timer = null;
  $('searchGroup')?.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(renderTable, 250); });
  $('filterActive')?.addEventListener('change', renderTable);

  ['groupName', 'groupIcon', 'groupColor'].forEach((id) => {
    $(id)?.addEventListener('input', updatePreview);
  });

  const groupOf = (tr) => groups.find((g) => String(g.task_group_id) === tr.dataset.id);
  bindRowContextMenu($('groupsTableBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const g = groupOf(tr); if (g) openEditModal(g.task_group_id); },
    getItems: (tr) => {
      const g = groupOf(tr);
      if (!g) return [];
      return [
        { label: 'Editar', icon: 'edit', onSelect: () => openEditModal(g.task_group_id) },
        g.is_active
          ? { label: 'Inativar', icon: 'pause', danger: true, onSelect: () => inactivateGroupById(g.task_group_id) }
          : { label: 'Reativar', icon: 'play', onSelect: () => restoreGroupById(g.task_group_id) },
      ];
    },
  });

  createSortableTable({
    table: $('groupsTable'),
    defaultColumn: sort.column,
    defaultDirection: sort.direction,
    onSort: ({ column, direction }) => { sort = { column, direction }; renderTable(); },
  });
}

async function request(url, options = {}) {
  const res = await fetch(url, options);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) throw new Error(json.error || json.message || `Erro HTTP ${res.status}`);
  return json;
}

async function loadGroups() {
  try {
    const json = await request(API_URL);
    groups = Array.isArray(json) ? json : Array.isArray(json.rows) ? json.rows : Array.isArray(json.data) ? json.data : [];
  } catch (error) {
    console.error('[taskGroups] loadGroups error:', error);
    groups = [];
    notify(error.message || 'Erro ao carregar grupos.', 'error');
  }
  renderTable();
}

function getFilteredGroups() {
  const search = $('searchGroup')?.value?.toLowerCase().trim() || '';
  const active = $('filterActive')?.value || '';

  const rows = groups.filter((group) => {
    const matchSearch = !search
      || String(group.name || '').toLowerCase().includes(search)
      || String(group.icon || '').toLowerCase().includes(search);
    const matchActive = active === '' || String(Boolean(group.is_active)) === active;
    return matchSearch && matchActive;
  });

  const f = sort.direction === 'desc' ? -1 : 1;
  return rows.sort((a, b) => {
    const va = a[sort.column];
    const vb = b[sort.column];
    if (typeof va === 'number' || typeof va === 'boolean') return (Number(va) - Number(vb)) * f;
    return String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR', { numeric: true }) * f;
  });
}

function renderTable() {
  const tbody = $('groupsTableBody');
  if (!tbody) return;

  const data = getFilteredGroups();
  $('groupsInfo').textContent = `${data.length} ${data.length === 1 ? 'grupo' : 'grupos'}`;

  if (!data.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="loading-cell">Nenhum grupo encontrado.</td></tr>';
    return;
  }

  tbody.innerHTML = data.map((group) => `
    <tr data-id="${escapeAttr(group.task_group_id)}">
      <td>${escapeHtml(group.task_group_id)}</td>
      <td class="tg-left">${groupBadge(group)}</td>
      <td><span class="color-box" style="background:${escapeAttr(group.color || '#e2e8f0')}"></span>${escapeHtml(group.color || '—')}</td>
      <td>${Number(group.sort_order || 0)}</td>
      <td>${group.is_active
        ? '<span class="tg-badge tg-badge--ativo">Ativo</span>'
        : '<span class="tg-badge tg-badge--inativo">Inativo</span>'}</td>
    </tr>
  `).join('');
}

function openNewModal() {
  editingGroupId = null;
  $('modalTitle').textContent = 'Novo grupo';
  $('groupForm').reset();
  $('groupId').value = '';
  $('groupColor').value = '#2563eb';
  $('groupSortOrder').value = 0;
  $('groupActiveSelect').value = 'true';
  updatePreview();
  Modal.open(MODAL_ID, { focusSelector: '#groupName' });
}

function openEditModal(id) {
  const group = groups.find((g) => Number(g.task_group_id) === Number(id));
  if (!group) return;

  editingGroupId = group.task_group_id;
  $('modalTitle').textContent = `Editar grupo #${group.task_group_id}`;
  $('groupId').value = group.task_group_id;
  $('groupName').value = group.name || '';
  $('groupIcon').value = group.icon || '';
  $('groupColor').value = normalizeColor(group.color || '#2563eb');
  $('groupSortOrder').value = Number(group.sort_order || 0);
  $('groupActiveSelect').value = group.is_active !== false ? 'true' : 'false';
  updatePreview();
  Modal.open(MODAL_ID, { focusSelector: '#groupName' });
}

async function saveGroup(event) {
  event.preventDefault();

  const payload = {
    name: $('groupName').value.trim(),
    icon: $('groupIcon').value.trim() || null,
    color: $('groupColor').value || null,
    sort_order: toNumberOrZero($('groupSortOrder').value),
    is_active: $('groupActiveSelect').value === 'true',
  };

  if (!payload.name) {
    notify('Informe o nome do grupo.', 'warning');
    return;
  }

  try {
    const isEdit = Boolean(editingGroupId);
    await request(isEdit ? `${API_URL}/${editingGroupId}` : API_URL, {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    Modal.close(MODAL_ID);
    notify(isEdit ? 'Grupo atualizado.' : 'Grupo criado.', 'success');
    await loadGroups();
  } catch (error) {
    console.error('[taskGroups] saveGroup error:', error);
    notify(error.message || 'Erro ao salvar grupo.', 'error');
  }
}

async function inactivateGroupById(id) {
  if (!(await askConfirm('Deseja inativar este grupo? As tarefas continuam com o grupo.', 'Inativar grupo', 'Inativar'))) return;
  try {
    await request(`${API_URL}/${id}`, { method: 'DELETE' });
    notify('Grupo inativado.', 'success');
    await loadGroups();
  } catch (error) {
    console.error('[taskGroups] inactivateGroupById error:', error);
    notify(error.message || 'Erro ao inativar grupo.', 'error');
  }
}

async function restoreGroupById(id) {
  if (!(await askConfirm('Deseja reativar este grupo?', 'Reativar grupo', 'Reativar'))) return;
  try {
    await request(`${API_URL}/${id}/restore`, { method: 'PATCH' });
    notify('Grupo reativado.', 'success');
    await loadGroups();
  } catch (error) {
    console.error('[taskGroups] restoreGroupById error:', error);
    notify(error.message || 'Erro ao reativar grupo.', 'error');
  }
}

function updatePreview() {
  const icon = $('groupIcon')?.value?.trim() || '🏷️';
  const name = $('groupName')?.value?.trim() || 'Nome do grupo';
  const color = $('groupColor')?.value || '#2563eb';
  const preview = $('groupPreview');
  if (!preview) return;
  preview.textContent = `${icon} ${name}`;
  preview.style.borderColor = color;
  preview.style.color = color;
}

function groupBadge(group) {
  const color = group.color || '#334155';
  return `<span class="group-badge" style="border-color:${escapeAttr(color)}; color:${escapeAttr(color)}">${escapeHtml(group.icon || '🏷️')} ${escapeHtml(group.name || 'Grupo')}</span>`;
}

function normalizeColor(value) {
  const color = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  if (/^#[0-9a-fA-F]{3}$/.test(color)) return `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
  return '#2563eb';
}

function toNumberOrZero(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('`', '&#096;');
}
