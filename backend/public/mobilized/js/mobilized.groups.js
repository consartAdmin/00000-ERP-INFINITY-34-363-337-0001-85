'use strict';

// Grupos e Subgrupos do Mobilizado (cadastro próprio: /api/mobilized/groups).
// parent_id vazio = Grupo; parent_id preenchido = Subgrupo daquele Grupo.
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { Modal } from '/public/includes/js/modal.js';
import { mobilizedApi } from './mobilized.api.js';
import { dom, fields, itemFields, state } from './mobilized.state.js';
import { confirmCenter, escapeHtml, notify } from './mobilized.utils.js';

let onGroupsChanged = () => { };
const editor = { groupId: null, editingGroupId: null, editingSubgroupId: null };

export const topGroups = () => state.groups.filter((group) => !group.parent_id);
export const subgroupsOf = (groupId) => state.groups.filter((group) =>
  group.parent_id && String(group.parent_id) === String(groupId));
const byId = (id) => state.groups.find((group) => String(group.mobilized_group_id) === String(id));

function fillSelect(select, list, { emptyLabel, extra = [], keep = true } = {}) {
  if (!select) return;
  const previous = keep ? select.value : '';
  select.innerHTML = [`<option value="">${escapeHtml(emptyLabel)}</option>`]
    .concat(extra.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`))
    .concat(list.map((group) => `<option value="${group.mobilized_group_id}">${escapeHtml(group.name)}</option>`))
    .join('');
  if (previous && [...select.options].some((option) => option.value === previous)) select.value = previous;
}

/* ──────────────────────────────────────────────────────────────
   Filtros da tela
────────────────────────────────────────────────────────────── */
export function fillFilterSubgroups() {
  const groupId = dom.groupFilter?.value || '';
  const list = groupId && groupId !== 'none' ? subgroupsOf(groupId) : [];
  fillSelect(dom.subgroupFilter, list, { emptyLabel: 'Todos', extra: groupId === 'none' ? [] : [['none', 'Sem subgrupo']] });
  if (dom.subgroupFilter) dom.subgroupFilter.disabled = groupId === 'none';
}

function fillFilters() {
  fillSelect(dom.groupFilter, topGroups(), { emptyLabel: 'Todos', extra: [['none', 'Sem grupo']] });
  fillFilterSubgroups();
}

/* ──────────────────────────────────────────────────────────────
   Selects do modal do mobilizado
────────────────────────────────────────────────────────────── */
export function fillEditorSubgroups(selected = null) {
  const groupId = fields.mobilized_group_id?.value || '';
  fillSelect(fields.mobilized_subgroup_id, groupId ? subgroupsOf(groupId) : [], { emptyLabel: 'Sem subgrupo', keep: false });
  if (fields.mobilized_subgroup_id) {
    fields.mobilized_subgroup_id.disabled = !groupId;
    if (selected != null) fields.mobilized_subgroup_id.value = String(selected || '');
  }
}

export function setEditorGroups(groupId = null, subgroupId = null) {
  fillSelect(fields.mobilized_group_id, topGroups(), { emptyLabel: 'Sem grupo', keep: false });
  if (fields.mobilized_group_id) fields.mobilized_group_id.value = groupId ? String(groupId) : '';
  fillEditorSubgroups(subgroupId);
}

/* ──────────────────────────────────────────────────────────────
   Selects do modal do item (Grupo/Subgrupo de cada item)
────────────────────────────────────────────────────────────── */
export function fillItemSubgroups(selected = null) {
  const groupId = itemFields.mobilized_group_id?.value || '';
  fillSelect(itemFields.mobilized_subgroup_id, groupId ? subgroupsOf(groupId) : [], { emptyLabel: 'Sem subgrupo', keep: false });
  if (itemFields.mobilized_subgroup_id) {
    itemFields.mobilized_subgroup_id.disabled = !groupId;
    if (selected != null) itemFields.mobilized_subgroup_id.value = String(selected || '');
  }
}

export function setItemGroups(groupId = null, subgroupId = null) {
  fillSelect(itemFields.mobilized_group_id, topGroups(), { emptyLabel: 'Sem grupo', keep: false });
  if (itemFields.mobilized_group_id) itemFields.mobilized_group_id.value = groupId ? String(groupId) : '';
  fillItemSubgroups(subgroupId);
}

function refreshEditorKeepingValues() {
  const groupId = fields.mobilized_group_id?.value || null;
  const subgroupId = fields.mobilized_subgroup_id?.value || null;
  setEditorGroups(byId(groupId) ? groupId : null, byId(subgroupId) ? subgroupId : null);
  const itemGroupId = itemFields.mobilized_group_id?.value || null;
  const itemSubgroupId = itemFields.mobilized_subgroup_id?.value || null;
  setItemGroups(byId(itemGroupId) ? itemGroupId : null, byId(itemSubgroupId) ? itemSubgroupId : null);
}

/* ──────────────────────────────────────────────────────────────
   Carga
────────────────────────────────────────────────────────────── */
export async function loadGroups() {
  try {
    state.groups = (await mobilizedApi.listGroups()).data || [];
  } catch (error) {
    state.groups = [];
    console.warn('[mobilized] Não foi possível carregar os grupos:', error);
  }
  fillFilters();
  refreshEditorKeepingValues();
  renderGroupsModal();
}

/* ──────────────────────────────────────────────────────────────
   Modal de cadastro
────────────────────────────────────────────────────────────── */
const ADD_LABEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Adicionar</span>';
const SAVE_LABEL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-7h8v7"/></svg><span>Salvar</span>';

function show(element, visible) {
  if (!element) return;
  element.hidden = !visible;
  element.style.display = visible ? '' : 'none';
}

function rowsHtml(list, emptyText) {
  if (!list.length) return `<tr><td colspan="3" class="td-center">${escapeHtml(emptyText)}</td></tr>`;
  return list.map((group) => {
    const selected = !group.parent_id && String(editor.groupId) === String(group.mobilized_group_id);
    const name = escapeHtml(group.name);
    return `
    <tr data-id="${group.mobilized_group_id}"${selected ? ' aria-selected="true"' : ''}>
      <td class="td-left">${selected ? `<b>${name} ›</b>` : name}</td>
      <td>${Number(group.items_count || 0)}</td>
      <td>${actionIconsHtml([
        { action: 'edit', title: 'Renomear', attrs: { 'data-action': 'edit' } },
        { action: 'delete', title: 'Excluir', attrs: { 'data-action': 'delete' } },
      ])}</td>
    </tr>`;
  }).join('');
}

function renderGroupsModal() {
  if (!dom.groupsBody) return;
  if (editor.groupId && !byId(editor.groupId)) editor.groupId = null;
  const groups = topGroups();
  dom.groupsBody.innerHTML = rowsHtml(groups, 'Nenhum grupo. Digite o nome acima e clique em Adicionar.');
  if (dom.groupsCount) dom.groupsCount.textContent = String(groups.length);

  const parent = byId(editor.groupId);
  const subs = parent ? subgroupsOf(parent.mobilized_group_id) : [];
  dom.subgroupsBody.innerHTML = parent
    ? rowsHtml(subs, 'Nenhum subgrupo neste grupo.')
    : '<tr><td colspan="3" class="td-center">Clique em um grupo para ver e criar os subgrupos.</td></tr>';
  if (dom.subgroupsCount) dom.subgroupsCount.textContent = String(subs.length);
  if (dom.subgroupsTitle) dom.subgroupsTitle.textContent = parent ? `Subgrupos de ${parent.name}` : 'Subgrupos';
  if (dom.subgroupName) {
    dom.subgroupName.disabled = !parent;
    dom.subgroupName.placeholder = parent ? 'Ex.: PDV / Caixa' : 'Selecione um grupo à esquerda';
  }
  if (dom.btnSubgroupSave) dom.btnSubgroupSave.disabled = !parent;
}

function resetEditing(level) {
  if (level === 'group') {
    editor.editingGroupId = null;
    if (dom.groupName) dom.groupName.value = '';
    if (dom.btnGroupSave) dom.btnGroupSave.innerHTML = ADD_LABEL;
    show(dom.btnGroupCancel, false);
  } else {
    editor.editingSubgroupId = null;
    if (dom.subgroupName) dom.subgroupName.value = '';
    if (dom.btnSubgroupSave) dom.btnSubgroupSave.innerHTML = ADD_LABEL;
    show(dom.btnSubgroupCancel, false);
  }
}

function startEditing(level, group) {
  const input = level === 'group' ? dom.groupName : dom.subgroupName;
  const button = level === 'group' ? dom.btnGroupSave : dom.btnSubgroupSave;
  if (level === 'group') editor.editingGroupId = group.mobilized_group_id;
  else editor.editingSubgroupId = group.mobilized_group_id;
  if (input) { input.value = group.name; input.focus(); input.select(); }
  if (button) button.innerHTML = SAVE_LABEL;
  show(level === 'group' ? dom.btnGroupCancel : dom.btnSubgroupCancel, true);
}

async function saveLevel(level) {
  const input = level === 'group' ? dom.groupName : dom.subgroupName;
  const name = String(input?.value || '').trim();
  if (!name) return notify(level === 'group' ? 'Digite o nome do grupo.' : 'Digite o nome do subgrupo.', 'warning');
  const editingId = level === 'group' ? editor.editingGroupId : editor.editingSubgroupId;
  try {
    if (editingId) {
      await mobilizedApi.updateGroup(editingId, { name });
    } else {
      const output = await mobilizedApi.createGroup({ name, parent_id: level === 'group' ? null : editor.groupId });
      if (level === 'group' && output?.data) editor.groupId = output.data.mobilized_group_id;
    }
    resetEditing(level);
    await loadGroups();
    onGroupsChanged();
    notify(editingId ? 'Nome atualizado.' : (level === 'group' ? 'Grupo criado.' : 'Subgrupo criado.'));
  } catch (error) { notify(error.message || 'Erro ao salvar.', 'error'); }
}

async function removeLevel(group) {
  const isGroup = !group.parent_id;
  const count = Number(group.items_count || 0);
  const message = [
    `Excluir ${isGroup ? 'o grupo' : 'o subgrupo'} "${group.name}"?`,
    isGroup && subgroupsOf(group.mobilized_group_id).length ? 'Os subgrupos dele também serão excluídos.' : '',
    count ? `${count} item(ns) ficarão sem ${isGroup ? 'grupo' : 'subgrupo'}.` : '',
  ].filter(Boolean).join(' ');
  const ok = await confirmCenter(message, { title: isGroup ? 'Excluir grupo' : 'Excluir subgrupo' });
  if (!ok) return;
  try {
    await mobilizedApi.removeGroup(group.mobilized_group_id);
    if (String(editor.groupId) === String(group.mobilized_group_id)) editor.groupId = null;
    await loadGroups();
    onGroupsChanged();
    notify(isGroup ? 'Grupo excluído.' : 'Subgrupo excluído.');
  } catch (error) { notify(error.message || 'Erro ao excluir.', 'error'); }
}

function bindTable(body, level) {
  body?.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    const group = byId(row.dataset.id);
    if (!group) return;
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'edit') return startEditing(level, group);
    if (action === 'delete') return removeLevel(group);
    if (level === 'group') {
      editor.groupId = group.mobilized_group_id;
      resetEditing('subgroup');
      renderGroupsModal();
    }
  });
}

export function openGroupsModal({ groupId = null } = {}) {
  editor.groupId = groupId || editor.groupId || topGroups()[0]?.mobilized_group_id || null;
  resetEditing('group'); resetEditing('subgroup');
  renderGroupsModal();
  Modal.open(dom.groupsModal, { focusSelector: '#groupName' });
}

export function bindGroups({ onChanged } = {}) {
  onGroupsChanged = onChanged || onGroupsChanged;
  bindTable(dom.groupsBody, 'group');
  bindTable(dom.subgroupsBody, 'subgroup');
  dom.btnGroupSave?.addEventListener('click', () => saveLevel('group'));
  dom.btnSubgroupSave?.addEventListener('click', () => saveLevel('subgroup'));
  dom.btnGroupCancel?.addEventListener('click', () => resetEditing('group'));
  dom.btnSubgroupCancel?.addEventListener('click', () => resetEditing('subgroup'));
  dom.groupName?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); saveLevel('group'); } });
  dom.subgroupName?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); saveLevel('subgroup'); } });
  dom.btnGroups?.addEventListener('click', () => openGroupsModal());
  dom.btnQuickGroups?.addEventListener('click', () => openGroupsModal({ groupId: fields.mobilized_group_id?.value || null }));
  fields.mobilized_group_id?.addEventListener('change', () => fillEditorSubgroups(''));
  itemFields.mobilized_group_id?.addEventListener('change', () => fillItemSubgroups(''));
  dom.btnItemGroups?.addEventListener('click', () => openGroupsModal({ groupId: itemFields.mobilized_group_id?.value || null }));
}
