// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.projects.js — Lista de implantações   ║
// ║ + modal Nova/Editar implantação (cliente, contrato, módulos)║
// ╚════════════════════════════════════════════════════════════╝

import { openCustomersModalSearch } from '/public/modalsSearch/customersModalSearch.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import * as api from './implementationConsart.api.js';
import { state } from './implementationConsart.state.js';
import {
  $, esc, norm, dateBR, isoDay, todayIso, bar, statusPill, PROJECT_STATUS, showToast, askConfirm,
  openModal, closeModal, compareBy, userOptions,
} from './implementationConsart.utils.js';

const pctOf = (p) => (p.items_total ? Math.round((p.items_done / p.items_total) * 100) : 0);
const statusCode = (p) => (p.is_late ? 'LATE' : p.status);

export async function loadProjects() {
  const body = $('prjBody');
  try {
    const rows = await api.listProjects($('prjStatus').value);
    state.projects = rows.map((p) => ({ ...p, pct: pctOf(p), status_label: PROJECT_STATUS[statusCode(p)]?.[0] || p.status }));
    renderProjects();
  } catch (error) {
    body.innerHTML = `<tr><td colspan="7" class="text-center text-muted">Erro ao carregar: ${esc(error.message)}</td></tr>`;
  }
}

export function renderProjects() {
  const q = norm($('prjSearch').value);
  const rows = state.projects
    .filter((p) => !q || [p.customer_name, p.contract_label, p.responsible_name, p.customer_tax_id].some((v) => norm(v).includes(q)))
    .sort(compareBy(state.prjSort.col, state.prjSort.dir));
  $('prjInfo').textContent = `${rows.length} ${rows.length === 1 ? 'implantação' : 'implantações'}`;
  if (!rows.length) {
    $('prjBody').innerHTML = '<tr><td colspan="7" class="text-center text-muted">Nenhuma implantação. Clique em ＋ para criar a primeira.</td></tr>';
    return;
  }
  $('prjBody').innerHTML = rows.map((p) => `
    <tr data-id="${p.project_id}">
      <td class="th-left"><b>${esc(p.customer_name)}</b><span class="impl-sub">${esc(p.contract_label || 'Sem contrato')}</span></td>
      <td>${dateBR(p.start_date)}</td>
      <td>${dateBR(p.due_date)}</td>
      <td>${esc(p.responsible_name || '—')}</td>
      <td>${bar(p.pct)}<span class="impl-muted" style="display:block">${p.items_done} de ${p.items_total} módulos</span></td>
      <td>${p.open_demands ? `<b>${p.open_demands}</b> em aberto` : '—'}</td>
      <td>${statusPill(PROJECT_STATUS, statusCode(p))}</td>
    </tr>`).join('');
}

const findProject = (id) => state.projects.find((p) => Number(p.project_id) === Number(id));

/* ── Modal Nova / Editar ─────────────────────────────────────── */

function renderModules(selectedKeys) {
  const box = $('pfModules');
  const byArea = new Map();
  state.catalog.modules.forEach((m) => {
    if (!byArea.has(m.area)) byArea.set(m.area, []);
    byArea.get(m.area).push(m);
  });
  box.innerHTML = [...byArea.entries()].map(([area, mods]) => `
    <div class="impl-area-head"><input type="checkbox" class="impl-check" data-area="${esc(area)}"> ${esc(area)} <span class="impl-muted" data-area-count="${esc(area)}"></span></div>
    ${mods.map((m) => `<label><input type="checkbox" class="impl-check" data-key="${esc(m.key)}" data-of="${esc(area)}" ${selectedKeys.has(m.key) ? 'checked' : ''}> ${m.kind === 'PARAMETRO' ? '<span class="impl-kind">⚙</span> ' : ''}${esc(m.name)}</label>`).join('')}
  `).join('');
  syncModuleCounts();
}

function syncModuleCounts() {
  const box = $('pfModules');
  const all = [...box.querySelectorAll('[data-key]')];
  box.querySelectorAll('[data-area]').forEach((cb) => {
    const mods = all.filter((m) => m.dataset.of === cb.dataset.area);
    const on = mods.filter((m) => m.checked).length;
    cb.checked = on === mods.length;
    cb.indeterminate = on > 0 && on < mods.length;
    const count = box.querySelector(`[data-area-count="${CSS.escape(cb.dataset.area)}"]`);
    if (count) count.textContent = `${on} de ${mods.length}`;
  });
  $('pfCount').textContent = `${all.filter((m) => m.checked).length} de ${all.length} módulos`;
}

async function loadContracts(customerId, selectedId) {
  const sel = $('pfContract');
  sel.innerHTML = '<option value="">Sem contrato</option>';
  if (!customerId) return;
  try {
    const list = await api.getContracts(customerId);
    sel.innerHTML += list.map((c) => `<option value="${c.id}" data-label="${esc(`Contrato ${c.number} · ${c.title}`)}"${Number(selectedId) === Number(c.id) ? ' selected' : ''}>Contrato ${esc(c.number)} · ${esc(c.title)}</option>`).join('');
  } catch { /* sem contratos */ }
}

function setCustomer(customer) {
  state.pf.customer = customer;
  $('pfCustomer').value = customer ? [customer.name, customer.tax_id].filter(Boolean).join(' · ') : '';
  loadContracts(customer?.id);
}

export function openNewProject() {
  state.pf = { editingId: null, customer: null };
  $('projectModalTitle').textContent = 'Nova implantação';
  $('projectModalCaption').textContent = 'Escolha o cliente e os módulos contratados. O checklist é criado com esses módulos.';
  $('pfSave').textContent = 'Criar implantação';
  document.querySelectorAll('#projectModal [data-only-new]').forEach((el) => { el.hidden = false; });
  document.querySelectorAll('#projectModal [data-only-edit]').forEach((el) => { el.hidden = true; });
  $('pfPickCustomer').disabled = false;
  setCustomer(null);
  $('pfStart').value = todayIso();
  $('pfDue').value = '';
  $('pfNotes').value = '';
  $('pfResponsible').innerHTML = userOptions(state.users, state.me?.user_id);
  $('pfTemplate').innerHTML = state.catalog.templates.map((t) => `<option value="${t.code}">${esc(t.label)}</option>`).join('');
  renderModules(new Set(state.catalog.templates[0]?.keys || []));
  openModal($('projectModal'));
}

export async function openEditProject(project) {
  if (!project) return;
  state.pf = { editingId: project.project_id, customer: { id: project.customer_id, name: project.customer_name, tax_id: project.customer_tax_id } };
  $('projectModalTitle').textContent = 'Editar implantação';
  $('projectModalCaption').textContent = 'Para tirar ou pôr módulos, use a Situação de cada módulo no checklist ("Não contratado").';
  $('pfSave').textContent = 'Salvar';
  document.querySelectorAll('#projectModal [data-only-new]').forEach((el) => { el.hidden = true; });
  document.querySelectorAll('#projectModal [data-only-edit]').forEach((el) => { el.hidden = false; });
  $('pfCustomer').value = [project.customer_name, project.customer_tax_id].filter(Boolean).join(' · ');
  $('pfPickCustomer').disabled = true;
  await loadContracts(project.customer_id, project.contract_id);
  $('pfStart').value = isoDay(project.start_date);
  $('pfDue').value = isoDay(project.due_date);
  $('pfNotes').value = project.notes || '';
  $('pfStatus').value = project.status;
  $('pfResponsible').innerHTML = userOptions(state.users, project.responsible_id);
  openModal($('projectModal'));
}

async function saveProject() {
  const btn = $('pfSave');
  const contractOpt = $('pfContract').selectedOptions[0];
  const respOpt = $('pfResponsible').selectedOptions[0];
  const data = {
    contract_id: $('pfContract').value || null,
    contract_label: $('pfContract').value ? contractOpt?.dataset.label || contractOpt?.textContent : null,
    start_date: $('pfStart').value || null,
    due_date: $('pfDue').value || null,
    responsible_id: $('pfResponsible').value || null,
    responsible_name: $('pfResponsible').value ? respOpt?.textContent : null,
    notes: $('pfNotes').value,
  };
  if (!state.pf.editingId) {
    if (!state.pf.customer?.id) return showToast('Escolha o cliente da implantação.', 'warning');
    data.customer_id = state.pf.customer.id;
    data.template_code = $('pfTemplate').value;
    data.module_keys = [...$('pfModules').querySelectorAll('[data-key]:checked')].map((cb) => cb.dataset.key);
    if (!data.module_keys.length) return showToast('Marque pelo menos um módulo.', 'warning');
  } else {
    data.status = $('pfStatus').value;
  }
  btn.disabled = true;
  try {
    const res = state.pf.editingId ? await api.updateProject(state.pf.editingId, data) : await api.createProject(data);
    closeModal($('projectModal'));
    await loadProjects();
    if (!state.pf.editingId) state.onOpenChecklist?.(res.data.project_id);
    else if (state.current?.project_id === state.pf.editingId) state.onReloadChecklist?.();
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function concludeProject(p) {
  const pending = p.items_total - p.items_done;
  const msg = pending > 0
    ? `Ainda há ${pending} módulo(s) não concluído(s). Concluir a implantação de ${esc(p.customer_name)} mesmo assim?`
    : `Concluir a implantação de ${esc(p.customer_name)}?`;
  if (!(await askConfirm(msg, 'Concluir implantação', 'Concluir'))) return;
  try {
    await api.updateProject(p.project_id, { status: 'CONCLUIDA' });
    await loadProjects();
    showToast('Implantação concluída.', 'success');
  } catch (error) { showToast(error.message, 'error'); }
}

async function deleteProject(p) {
  if (!(await askConfirm(`Excluir a implantação de ${esc(p.customer_name)}? O checklist e os documentos do cliente somem da lista.`, 'Excluir implantação', 'Excluir'))) return;
  try {
    await api.removeProject(p.project_id);
    await loadProjects();
  } catch (error) { showToast(error.message, 'error'); }
}

export function bindProjects() {
  $('btnNewProject').addEventListener('click', openNewProject);
  $('prjStatus').addEventListener('change', loadProjects);
  $('prjSearch').addEventListener('input', renderProjects);
  $('pfSave').addEventListener('click', saveProject);
  $('pfPickCustomer').addEventListener('click', () => openCustomersModalSearch({
    onPick: (c) => setCustomer({ id: c.customer_id ?? c.id, name: c.trade_name || c.legal_name, tax_id: c.tax_id }),
  }));
  $('pfTemplate').addEventListener('change', (e) => {
    const tpl = state.catalog.templates.find((t) => t.code === e.target.value);
    renderModules(new Set(tpl?.keys || []));
  });
  $('pfModules').addEventListener('change', (e) => {
    const cb = e.target;
    if (cb.dataset.area) {
      $('pfModules').querySelectorAll(`[data-of="${CSS.escape(cb.dataset.area)}"]`).forEach((m) => { m.checked = cb.checked; });
    }
    syncModuleCounts();
  });

  createSortableTable({
    table: $('prjTable'),
    defaultColumn: state.prjSort.col,
    defaultDirection: state.prjSort.dir,
    onSort: ({ column, direction }) => { state.prjSort = { col: column, dir: direction }; renderProjects(); },
  });

  bindRowContextMenu($('prjBody'), {
    onDoubleClick: (tr) => state.onOpenChecklist?.(tr.dataset.id),
    getItems: (tr) => {
      const p = findProject(tr.dataset.id);
      if (!p) return [];
      return [
        { label: 'Abrir checklist', icon: 'view', onSelect: () => state.onOpenChecklist?.(p.project_id) },
        { label: 'Editar implantação', icon: 'edit', onSelect: () => openEditProject(p) },
        { label: 'Demandas do cliente', icon: 'document', onSelect: () => state.onShowDemands?.({ customerId: p.customer_id }) },
        { label: 'Nova demanda', icon: 'add', onSelect: () => state.onNewDemand?.({ customer: { id: p.customer_id, name: p.customer_name, tax_id: p.customer_tax_id }, projectId: p.project_id }) },
        { label: 'PDF para o cliente', icon: 'download', onSelect: () => api.openAuthed(api.projectPdfUrl(p.project_id)).catch((error) => showToast(error.message, 'error')) },
        ...(p.status !== 'CONCLUIDA' ? [{ label: 'Concluir implantação', icon: 'confirm', onSelect: () => concludeProject(p) }] : []),
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => deleteProject(p) },
      ];
    },
  });
}
