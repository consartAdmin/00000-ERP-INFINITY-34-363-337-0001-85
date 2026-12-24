// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: tasks.js                                                       ║
// ║ MODULE: Tasks / Tarefas                                              ║
// ║ CONSART ERP | Frontend ESM — layout padrão (style.css + modal.js)    ║
// ║ ✅ Lista paginada / Kanban (arrastar muda status) / Relatórios        ║
// ║ ✅ Confirmações e avisos pelo centerAlertModal                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

Modal.setup();

const API_URL = '/api/tasks';
const TASK_GROUPS_URL = '/api/task-groups';
const USERS_URL = '/api/users';

const STATUS = {
  OPEN: { label: 'Aberta', color: '#f59e0b' },
  IN_PROGRESS: { label: 'Em andamento', color: '#3b82f6' },
  REVIEW: { label: 'Em revisão', color: '#8b5cf6' },
  FINISHED: { label: 'Finalizada', color: '#22c55e' },
};

const PRIORITY = {
  URGENT: { label: 'Urgente', color: '#dc2626', rank: 0 },
  HIGH: { label: 'Alta', color: '#ea580c', rank: 1 },
  NORMAL: { label: 'Normal', color: '#0284c7', rank: 2 },
  LOW: { label: 'Baixa', color: '#94a3b8', rank: 3 },
};

const state = {
  tasks: [],
  groups: [],
  users: [],
  filtered: [],
  page: 1,
  limit: 50,
  editingId: null,
  tab: 'tableTab',
};

const $ = (id) => document.getElementById(id);

const el = {
  search: $('searchTask'),
  status: $('filterStatus'),
  group: $('filterTaskGroup'),
  priority: $('filterPriority'),
  active: $('filterActive'),
  range: $('filterCreatedRange'),
  btnClear: $('btnClearFilters'),
  btnReload: $('btnReloadTasks'),
  btnNew: $('btnNewTask'),
  tbody: $('tasksTableBody'),
  tableInfo: $('tableInfo'),
  pageInfo: $('pageInfo'),
  btnPrev: $('btnPreviousPage'),
  btnNext: $('btnNextPage'),
  rowsPerPage: $('rowsPerPage'),
  modal: $('taskModal'),
  modalTitle: $('modalTitle'),
  form: $('taskForm'),
  formError: $('formError'),
  btnDelete: $('btnDeleteTask'),
  btnFinish: $('btnFinishTask'),
  btnSave: $('btnSave'),
  btnSaveLabel: $('btnSaveLabel'),
  f: {
    title: $('taskTitle'),
    description: $('taskDescription'),
    group: $('taskGroupId'),
    status: $('taskStatus'),
    priority: $('taskPriority'),
    active: $('taskActive'),
    assignedTo: $('taskAssignedTo'),
    createdBy: $('taskCreatedBy'),
    startedAt: $('taskStartedAt'),
    finishedAt: $('taskFinishedAt'),
    observations: $('taskObservations'),
  },
};

// ───────────────────────── helpers ─────────────────────────

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function toLocalIsoDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toDatetimeLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${toLocalIsoDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// datetime-local (hora local) → ISO com fuso, para o banco gravar a hora certa
function fromDatetimeLocal(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toNumberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function currentUserId() {
  try {
    const token = localStorage.getItem('token') || localStorage.getItem('auth_token')
      || sessionStorage.getItem('token') || sessionStorage.getItem('auth_token');
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return toNumberOrNull(payload.id ?? payload.user_id ?? payload.sub);
  } catch {
    return null;
  }
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) {
    throw new Error(body.error || body.message || `Erro HTTP ${response.status}.`);
  }
  return body;
}

function pickArray(json, ...keys) {
  if (Array.isArray(json)) return json;
  for (const key of keys) if (Array.isArray(json?.[key])) return json[key];
  return [];
}

function notify(variant, message) {
  return showCenterModal({ variant, title: 'Tarefas', message: escapeHtml(message) });
}

function confirmAction(title, message, okText) {
  return showCenterModal({
    variant: 'warning',
    title: escapeHtml(title),
    message: escapeHtml(message),
    okText,
    closeText: 'Cancelar',
  }).then((result) => result === true);
}

function userName(id) {
  if (id === null || id === undefined || id === '') return '';
  const user = state.users.find((u) => Number(u.user_id) === Number(id));
  return user ? user.name : `Usuário #${id}`;
}

function statusBadge(status) {
  const key = STATUS[status] ? status : 'OPEN';
  return `<span class="tk-badge tk-badge--${key}">${STATUS[key].label}</span>`;
}

function priorityBadge(priority) {
  const key = PRIORITY[priority] ? priority : 'NORMAL';
  return `<span class="tk-badge tk-badge--${key}">${PRIORITY[key].label}</span>`;
}

function groupLabel(task) {
  if (!task.task_group_id) return '—';
  const color = task.task_group_color || '#94a3b8';
  const name = `${task.task_group_icon || ''} ${task.task_group_name || `Grupo #${task.task_group_id}`}`.trim();
  return `<span class="tk-group" style="--tk-group-color:${escapeHtml(color)}"><span class="tk-group__dot"></span>${escapeHtml(name)}</span>`;
}

// ───────────────────────── carga ─────────────────────────

async function loadGroups() {
  try {
    state.groups = pickArray(await request(`${TASK_GROUPS_URL}?active=true`), 'rows', 'data');
  } catch (error) {
    console.error('[tasks] grupos:', error);
    state.groups = [];
  }

  const options = state.groups.map((g) => {
    const name = `${g.icon || ''} ${g.name || `Grupo #${g.task_group_id}`}`.trim();
    return `<option value="${escapeHtml(g.task_group_id)}">${escapeHtml(name)}</option>`;
  }).join('');

  el.group.innerHTML = `<option value="">Todos</option>${options}`;
  el.f.group.innerHTML = `<option value="">Sem grupo</option>${options}`;
}

async function loadUsers() {
  try {
    state.users = pickArray(await request(`${USERS_URL}?limit=200&is_active=true&sort=name&dir=asc`), 'rows', 'data');
  } catch (error) {
    console.error('[tasks] usuários:', error);
    state.users = [];
  }

  const options = state.users
    .map((u) => `<option value="${escapeHtml(u.user_id)}">${escapeHtml(u.name || u.email || `#${u.user_id}`)}</option>`)
    .join('');

  el.f.assignedTo.innerHTML = `<option value="">Sem responsável</option>${options}`;
  el.f.createdBy.innerHTML = `<option value="">—</option>${options}`;
}

async function loadTasks() {
  if (el.btnReload) el.btnReload.disabled = true;
  try {
    state.tasks = pickArray(await request(API_URL), 'data', 'rows');
    renderAll();
  } catch (error) {
    console.error('[tasks] tarefas:', error);
    state.tasks = [];
    renderAll();
    notify('error', `Erro ao carregar tarefas: ${error.message}`);
  } finally {
    if (el.btnReload) el.btnReload.disabled = false;
  }
}

// ───────────────────────── filtros ─────────────────────────

function applyFilters() {
  const search = el.search.value.toLowerCase().trim();
  const status = el.status.value;
  const group = el.group.value;
  const priority = el.priority.value;
  const active = el.active.value;
  const range = el.range?.value || {};
  const from = String(range.startDate || '');
  const to = String(range.endDate || '');

  state.filtered = state.tasks.filter((task) => {
    if (search) {
      const text = `${task.title || ''} ${task.description || ''} ${task.observations || ''}`.toLowerCase();
      if (!text.includes(search)) return false;
    }
    if (status && task.status !== status) return false;
    if (group && String(task.task_group_id || '') !== group) return false;
    if (priority && task.priority !== priority) return false;
    if (active !== '' && String(task.active !== false) !== active) return false;
    if (from || to) {
      const created = toLocalIsoDate(task.created_at);
      if (!created) return false;
      if (from && created < from) return false;
      if (to && created > to) return false;
    }
    return true;
  });
}

function renderAll() {
  applyFilters();
  renderSummary();
  renderTable();
  renderKanban();
  renderReports();
}

function refilter() {
  state.page = 1;
  renderAll();
}

// ───────────────────────── resumo ─────────────────────────

function renderSummary() {
  const data = state.filtered;
  const count = (s) => data.filter((t) => t.status === s).length;
  $('kpiTotal').textContent = data.length;
  $('kpiOpen').textContent = count('OPEN');
  $('kpiProgress').textContent = count('IN_PROGRESS');
  $('kpiReview').textContent = count('REVIEW');
  $('kpiFinished').textContent = count('FINISHED');
}

// ───────────────────────── lista ─────────────────────────

function renderTable() {
  const total = state.filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / state.limit));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * state.limit;
  const { column, direction } = state.sort || { column: 'created_at', direction: 'desc' };
  const f = direction === 'desc' ? -1 : 1;
  const pick = {
    id: (t) => Number(t.id) || 0,
    group: (t) => String(groupLabel(t)).replace(/<[^>]*>/g, ''),
    assigned: (t) => userName(t.assigned_to) || '',
    active: (t) => (t.active !== false ? 1 : 0),
    created_at: (t) => new Date(t.created_at || 0).getTime() || 0,
    finished_at: (t) => new Date(t.finished_at || 0).getTime() || 0,
  }[column] || ((t) => String(t[column] ?? ''));
  const ordered = [...state.filtered].sort((a, b) => {
    const va = pick(a); const vb = pick(b);
    if (typeof va === 'number') return (va - vb) * f;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * f;
  });
  const rows = ordered.slice(start, start + state.limit);

  el.tableInfo.textContent = `${total} registro(s)`;
  el.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
  el.btnPrev.disabled = state.page <= 1;
  el.btnNext.disabled = state.page >= totalPages;

  if (!rows.length) {
    el.tbody.innerHTML = '<tr><td colspan="9" class="tk-empty">Nenhuma tarefa encontrada.</td></tr>';
    return;
  }

  el.tbody.innerHTML = rows.map((task) => {
    return `
      <tr data-id="${task.id}">
        <td class="col-id">${task.id}</td>
        <td class="col-title">
          <strong>${escapeHtml(task.title)}</strong>
          ${task.description ? `<small title="${escapeHtml(task.description)}">${escapeHtml(task.description)}</small>` : ''}
        </td>
        <td>${groupLabel(task)}</td>
        <td>${statusBadge(task.status)}</td>
        <td>${priorityBadge(task.priority)}</td>
        <td>${escapeHtml(userName(task.assigned_to)) || '—'}</td>
        <td>${formatDateTime(task.created_at)}</td>
        <td>${formatDateTime(task.finished_at)}</td>
        <td><span class="tk-badge ${task.active !== false ? 'tk-badge--active' : 'tk-badge--inactive'}">${task.active !== false ? 'Ativa' : 'Inativa'}</span></td>
      </tr>
    `;
  }).join('');
}

// ───────────────────────── kanban ─────────────────────────

const KANBAN_COLUMNS = {
  OPEN: ['kanbanOpen', 'countOpen'],
  IN_PROGRESS: ['kanbanProgress', 'countProgress'],
  REVIEW: ['kanbanReview', 'countReview'],
  FINISHED: ['kanbanFinished', 'countFinished'],
};

function renderKanban() {
  Object.entries(KANBAN_COLUMNS).forEach(([status, [listId, countId]]) => {
    const items = state.filtered
      .filter((t) => (STATUS[t.status] ? t.status : 'OPEN') === status)
      .sort((a, b) => (PRIORITY[a.priority]?.rank ?? 2) - (PRIORITY[b.priority]?.rank ?? 2));

    $(countId).textContent = items.length;
    $(listId).innerHTML = items.length
      ? items.map((task) => `
          <article class="kanban-card" draggable="true" data-id="${task.id}" title="Clique para editar">
            <h4 class="kanban-card__title">${escapeHtml(task.title)}</h4>
            ${task.description ? `<p class="kanban-card__description">${escapeHtml(task.description)}</p>` : ''}
            ${task.task_group_id ? `<div>${groupLabel(task)}</div>` : ''}
            <div class="kanban-card__meta">
              ${priorityBadge(task.priority)}
              <span>${escapeHtml(userName(task.assigned_to)) || 'Sem responsável'}</span>
              <span>#${task.id}</span>
            </div>
          </article>
        `).join('')
      : '<div class="tk-kanban-empty">Nenhuma tarefa</div>';
  });
}

function bindKanban() {
  const board = document.querySelector('.tk-kanban');
  let draggingId = null;

  board.addEventListener('click', (event) => {
    const card = event.target.closest('.kanban-card');
    if (card) openModal(findTask(card.dataset.id));
  });

  board.addEventListener('dragstart', (event) => {
    const card = event.target.closest('.kanban-card');
    if (!card) return;
    draggingId = card.dataset.id;
    card.classList.add('is-dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggingId);
  });

  board.addEventListener('dragend', (event) => {
    event.target.closest('.kanban-card')?.classList.remove('is-dragging');
    board.querySelectorAll('.is-drop-target').forEach((c) => c.classList.remove('is-drop-target'));
    draggingId = null;
  });

  board.addEventListener('dragover', (event) => {
    const column = event.target.closest('.kanban-column');
    if (!column || !draggingId) return;
    event.preventDefault();
    board.querySelectorAll('.is-drop-target').forEach((c) => c !== column && c.classList.remove('is-drop-target'));
    column.classList.add('is-drop-target');
  });

  board.addEventListener('drop', async (event) => {
    const column = event.target.closest('.kanban-column');
    if (!column || !draggingId) return;
    event.preventDefault();
    column.classList.remove('is-drop-target');

    const task = findTask(draggingId);
    const status = column.dataset.status;
    if (!task || task.status === status) return;

    if (status === 'FINISHED') {
      await finishTask(task, { ask: false });
      return;
    }

    try {
      const body = { status, finished_at: null };
      if (status === 'IN_PROGRESS' && !task.started_at) body.started_at = new Date().toISOString();
      await request(`${API_URL}/${task.id}`, { method: 'PUT', body: JSON.stringify(body) });
      await loadTasks();
    } catch (error) {
      notify('error', `Não foi possível mudar o status: ${error.message}`);
    }
  });
}

// ───────────────────────── relatórios ─────────────────────────

function barsHtml(entries) {
  const max = Math.max(1, ...entries.map((e) => e.value));
  if (!entries.length) return '<div class="tk-empty">Sem dados.</div>';
  return entries.map((e) => `
    <div class="tk-bar">
      <span class="tk-bar__label" title="${escapeHtml(e.label)}">${escapeHtml(e.label)}</span>
      <span class="tk-bar__track"><span class="tk-bar__fill" style="width:${(e.value / max) * 100}%;--tk-bar-color:${escapeHtml(e.color || '#3b82f6')}"></span></span>
      <span class="tk-bar__value">${e.value}</span>
    </div>
  `).join('');
}

function groupCount(data, keyFn, labelFn, colorFn) {
  const map = new Map();
  data.forEach((t) => {
    const key = keyFn(t);
    map.set(key, (map.get(key) || 0) + 1);
  });
  return [...map.entries()]
    .map(([key, value]) => ({ label: labelFn(key), value, color: colorFn?.(key) }))
    .sort((a, b) => b.value - a.value);
}

function renderReports() {
  const data = state.filtered;

  $('reportStatus').innerHTML = barsHtml(
    Object.entries(STATUS).map(([key, s]) => ({
      label: s.label, color: s.color, value: data.filter((t) => t.status === key).length,
    }))
  );

  $('reportPriority').innerHTML = barsHtml(
    Object.entries(PRIORITY).map(([key, p]) => ({
      label: p.label, color: p.color, value: data.filter((t) => (t.priority || 'NORMAL') === key).length,
    }))
  );

  $('reportGroup').innerHTML = barsHtml(groupCount(
    data,
    (t) => t.task_group_id || '',
    (key) => {
      if (!key) return 'Sem grupo';
      const t = data.find((x) => String(x.task_group_id) === String(key));
      return `${t?.task_group_icon || ''} ${t?.task_group_name || `Grupo #${key}`}`.trim();
    },
    (key) => data.find((x) => String(x.task_group_id) === String(key))?.task_group_color || '#94a3b8'
  ));

  $('reportAssignee').innerHTML = barsHtml(groupCount(
    data,
    (t) => t.assigned_to ?? '',
    (key) => (key === '' ? 'Sem responsável' : userName(key)),
    () => '#0ea5e9'
  ));

  const finished = data.filter((t) => t.status === 'FINISHED');
  $('reportDoneRate').textContent = data.length ? `${Math.round((finished.length / data.length) * 100)}%` : '0%';

  const durations = finished
    .map((t) => new Date(t.finished_at) - new Date(t.started_at || t.created_at))
    .filter((ms) => Number.isFinite(ms) && ms >= 0);
  $('reportAvgTime').textContent = durations.length
    ? formatDuration(durations.reduce((a, b) => a + b, 0) / durations.length)
    : '—';

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  $('reportStale').textContent = data.filter((t) => t.status !== 'FINISHED' && new Date(t.created_at).getTime() < weekAgo).length;
  $('reportNoAssignee').textContent = data.filter((t) => t.status !== 'FINISHED' && !t.assigned_to).length;
}

function formatDuration(ms) {
  const hours = ms / 3600000;
  if (hours < 1) return `${Math.max(1, Math.round(ms / 60000))} min`;
  if (hours < 48) return `${hours.toFixed(1).replace('.', ',')} h`;
  return `${(hours / 24).toFixed(1).replace('.', ',')} dias`;
}

// ───────────────────────── abas ─────────────────────────

function openTab(tabId) {
  state.tab = tabId;
  document.querySelectorAll('.tk-view').forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tk-tab').forEach((tab) => {
    tab.hidden = tab.id !== tabId;
  });
}

// ───────────────────────── modal ─────────────────────────

function findTask(id) {
  return state.tasks.find((t) => Number(t.id) === Number(id));
}

function openModal(task = null) {
  if (task === undefined) return;
  state.editingId = task?.id ?? null;
  el.form.reset();
  el.formError.hidden = true;

  el.modalTitle.textContent = task ? `Editar Tarefa #${task.id}` : 'Nova Tarefa';
  el.f.title.value = task?.title ?? '';
  el.f.description.value = task?.description ?? '';
  el.f.group.value = task?.task_group_id ?? '';
  el.f.status.value = task?.status ?? 'OPEN';
  el.f.priority.value = task?.priority ?? 'NORMAL';
  el.f.active.value = String(task ? task.active !== false : true);
  setSelectValue(el.f.assignedTo, task?.assigned_to);
  setSelectValue(el.f.createdBy, task ? task.created_by : currentUserId());
  el.f.startedAt.value = toDatetimeLocal(task?.started_at);
  el.f.finishedAt.value = toDatetimeLocal(task?.finished_at);
  el.f.observations.value = task?.observations ?? '';

  el.btnDelete.hidden = !task;
  el.btnFinish.hidden = !task || task.status === 'FINISHED';

  Modal.open(el.modal, { focusSelector: '#taskTitle' });
}

// Mantém um usuário que não está mais na lista (ex.: inativo) visível no select
function setSelectValue(select, value) {
  const v = value === null || value === undefined ? '' : String(value);
  if (v && ![...select.options].some((o) => o.value === v)) {
    select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(v)}">${escapeHtml(userName(v))}</option>`);
  }
  select.value = v;
}

function closeModal() {
  Modal.close(el.modal);
}

function showFormError(message) {
  el.formError.textContent = message;
  el.formError.hidden = false;
}

async function saveTask(event) {
  event.preventDefault();

  const payload = {
    title: el.f.title.value.trim(),
    description: el.f.description.value.trim() || null,
    task_group_id: toNumberOrNull(el.f.group.value),
    status: el.f.status.value,
    priority: el.f.priority.value,
    assigned_to: toNumberOrNull(el.f.assignedTo.value),
    created_by: toNumberOrNull(el.f.createdBy.value),
    started_at: fromDatetimeLocal(el.f.startedAt.value),
    finished_at: fromDatetimeLocal(el.f.finishedAt.value),
    observations: el.f.observations.value.trim() || null,
    active: el.f.active.value === 'true',
  };

  if (!payload.title) {
    showFormError('Informe o título da tarefa.');
    el.f.title.focus();
    return;
  }

  // Status Finalizada sem data → grava agora; reaberta → limpa a data
  if (payload.status === 'FINISHED' && !payload.finished_at) payload.finished_at = new Date().toISOString();
  if (payload.status !== 'FINISHED') payload.finished_at = null;
  if (payload.status === 'IN_PROGRESS' && !payload.started_at) payload.started_at = new Date().toISOString();

  const id = state.editingId;
  el.btnSave.disabled = true;
  el.btnSaveLabel.textContent = 'Salvando...';
  el.formError.hidden = true;

  try {
    await request(id ? `${API_URL}/${id}` : API_URL, {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    closeModal();
    await loadTasks();
    notify('success', id ? 'Tarefa atualizada com sucesso.' : 'Tarefa criada com sucesso.');
  } catch (error) {
    showFormError(error.message);
  } finally {
    el.btnSave.disabled = false;
    el.btnSaveLabel.textContent = 'Salvar Tarefa';
  }
}

// ───────────────────────── ações ─────────────────────────

async function finishTask(task, { ask = true } = {}) {
  if (!task) return false;
  if (ask && !(await confirmAction('Finalizar tarefa', `Deseja finalizar a tarefa #${task.id} "${task.title}"?`, 'Sim, finalizar'))) {
    return false;
  }
  try {
    await request(`${API_URL}/${task.id}/finish`, { method: 'PATCH' });
    await loadTasks();
    notify('success', 'Tarefa finalizada.');
    return true;
  } catch (error) {
    notify('error', `Não foi possível finalizar: ${error.message}`);
    return false;
  }
}

async function reopenTask(task) {
  if (!task) return;
  if (!(await confirmAction('Reabrir tarefa', `Deseja reabrir a tarefa #${task.id} "${task.title}"?`, 'Sim, reabrir'))) return;
  try {
    await request(`${API_URL}/${task.id}`, { method: 'PUT', body: JSON.stringify({ status: 'OPEN', finished_at: null }) });
    await loadTasks();
  } catch (error) {
    notify('error', `Não foi possível reabrir: ${error.message}`);
  }
}

async function deleteTask(task) {
  if (!task) return false;
  if (!(await confirmAction('Excluir tarefa', `Excluir permanentemente a tarefa #${task.id} "${task.title}"?`, 'Sim, excluir'))) {
    return false;
  }
  try {
    await request(`${API_URL}/${task.id}`, { method: 'DELETE' });
    await loadTasks();
    notify('success', 'Tarefa excluída.');
    return true;
  } catch (error) {
    notify('error', `Não foi possível excluir: ${error.message}`);
    return false;
  }
}

// ───────────────────────── eventos ─────────────────────────

function bindEvents() {
  el.btnNew.addEventListener('click', () => openModal(null));
  el.btnClear.addEventListener('click', () => {
    el.search.value = '';
    el.status.value = '';
    el.group.value = '';
    el.priority.value = '';
    el.active.value = 'true';
    el.range?.clear?.();
    refilter();
  });

  el.search.addEventListener('input', refilter);
  [el.status, el.group, el.priority, el.active].forEach((s) => s.addEventListener('change', refilter));
  el.range?.addEventListener('range-change', refilter);

  el.btnPrev.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; renderTable(); } });
  el.btnNext.addEventListener('click', () => { state.page += 1; renderTable(); });
  el.rowsPerPage.addEventListener('change', () => {
    state.limit = Number(el.rowsPerPage.value) || 50;
    state.page = 1;
    renderTable();
  });

  document.querySelectorAll('.tk-view').forEach((btn) => btn.addEventListener('click', () => openTab(btn.dataset.tab)));

  // Botão direito / duplo clique (antes: coluna Ações com 3 ícones)
  bindRowContextMenu(el.tbody, {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const task = findTask(tr.dataset.id); if (task) openModal(task); },
    getItems: (tr) => {
      const task = findTask(tr.dataset.id);
      if (!task) return [];
      const finished = task.status === 'FINISHED';
      return [
        { label: 'Editar tarefa', icon: 'edit', onSelect: () => openModal(task) },
        finished
          ? { label: 'Reabrir tarefa', icon: 'undo', onSelect: () => reopenTask(task) }
          : { label: 'Finalizar tarefa', icon: 'confirm', onSelect: () => finishTask(task) },
        { label: 'Excluir tarefa', icon: 'delete', danger: true, onSelect: () => deleteTask(task) },
      ];
    },
  });

  state.sort = { column: 'created_at', direction: 'desc' };
  createSortableTable({
    table: document.getElementById('tasksTable'),
    defaultColumn: 'created_at',
    defaultDirection: 'desc',
    onSort: ({ column, direction }) => { state.sort = { column, direction }; state.page = 1; renderTable(); },
  });

  el.form.addEventListener('submit', saveTask);

  el.btnFinish.addEventListener('click', async () => {
    const task = findTask(state.editingId);
    closeModal();
    await finishTask(task);
  });

  el.btnDelete.addEventListener('click', async () => {
    const task = findTask(state.editingId);
    closeModal();
    await deleteTask(task);
  });

  bindKanban();
}

async function boot() {
  bindEvents();
  openTab('tableTab');
  await Promise.all([loadGroups(), loadUsers()]);
  await loadTasks();
}

boot();
