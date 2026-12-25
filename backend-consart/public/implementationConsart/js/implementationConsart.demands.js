// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.demands.js — Demandas dos clientes    ║
// ║ Lista + modal Nova/Editar demanda (com anexos e aviso por   ║
// ║ e-mail ao cliente quando a situação muda).                  ║
// ╚════════════════════════════════════════════════════════════╝

import { openCustomersModalSearch } from '/public/modalsSearch/customersModalSearch.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import * as api from './implementationConsart.api.js';
import { state } from './implementationConsart.state.js';
import {
  $, esc, norm, dateBR, isoDay, pill, statusPill, DEMAND_STATUS, DEMAND_TYPE, PRIORITY,
  showToast, askConfirm, openModal, closeModal, compareBy, userOptions,
} from './implementationConsart.utils.js';

const findDemand = (id) => state.demands.find((d) => Number(d.demand_id) === Number(id));

export async function loadDemands() {
  try {
    const rows = await api.listDemands({ status: $('dmStatus').value, projectId: state.dmFilter.projectId });
    state.demands = rows.map((d) => ({ ...d, priority_order: PRIORITY[d.priority]?.[2] ?? 9 }));
    fillCustomerFilter();
    renderDemands();
  } catch (error) {
    $('dmBody').innerHTML = `<tr><td colspan="9" class="text-center text-muted">Erro ao carregar: ${esc(error.message)}</td></tr>`;
  }
}

/** Conta as demandas em aberto para os botões de aba. */
export async function refreshOpenCount() {
  try {
    const open = await api.listDemands({ status: 'OPEN' });
    document.querySelectorAll('[data-open-demands]').forEach((el) => { el.textContent = open.length ? `(${open.length})` : ''; });
  } catch { /* sem contagem */ }
}

function fillCustomerFilter() {
  const sel = $('dmCustomer');
  const current = state.dmFilter.customerId ? String(state.dmFilter.customerId) : sel.value;
  const map = new Map();
  state.demands.forEach((d) => map.set(String(d.customer_id), d.customer_name));
  if (current && !map.has(current) && state.dmFilter.customerName) map.set(current, state.dmFilter.customerName);
  sel.innerHTML = '<option value="">Todos</option>' + [...map.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR'))
    .map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  sel.value = map.has(current) ? current : '';
}

export function renderDemands() {
  const q = norm($('dmSearch').value);
  const customer = $('dmCustomer').value;
  const type = $('dmType').value;
  const rows = state.demands.filter((d) => {
    if (customer && String(d.customer_id) !== customer) return false;
    if (type && d.demand_type !== type) return false;
    if (q && ![d.demand_number, d.customer_name, d.module_name, d.title, d.requested_by].some((v) => norm(v).includes(q))) return false;
    return true;
  }).sort(compareBy(state.dmSort.col, state.dmSort.dir));

  $('dmInfo').textContent = `${rows.length} ${rows.length === 1 ? 'demanda' : 'demandas'}`;
  if (!rows.length) {
    $('dmBody').innerHTML = '<tr><td colspan="9" class="text-center text-muted">Nenhuma demanda com esse filtro.</td></tr>';
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  $('dmBody').innerHTML = rows.map((d) => {
    const late = d.due_date && isoDay(d.due_date) < today && !['ENTREGUE', 'RECUSADA'].includes(d.status);
    return `
    <tr data-id="${d.demand_id}">
      <td>${esc(d.demand_number)}</td>
      <td class="th-left"><b>${esc(d.customer_name)}</b><span class="impl-sub">${esc(d.module_name || '—')}</span></td>
      <td>${esc(DEMAND_TYPE[d.demand_type] || d.demand_type)}</td>
      <td class="th-left">${esc(d.title)}${d.billing === 'A_PARTE' ? ' <span class="impl-muted">(cobrar à parte)</span>' : ''}</td>
      <td>${statusPill({ [d.priority]: PRIORITY[d.priority] }, d.priority)}</td>
      <td>${esc(d.responsible_name || '—')}</td>
      <td>${late ? `<b style="color:#dc2626">${dateBR(d.due_date)}</b>` : dateBR(d.due_date)}</td>
      <td>${statusPill(DEMAND_STATUS, d.status)}</td>
      <td>${d.attachments_count ? `📎 ${d.attachments_count}` : '—'}</td>
    </tr>`;
  }).join('');
}

/* ── Modal ────────────────────────────────────────────────────── */

function setCustomer(customer) {
  state.df.customer = customer;
  $('dfCustomer').value = customer ? [customer.name, customer.tax_id].filter(Boolean).join(' · ') : '';
}

function renderDocs(docs = []) {
  const pending = state.df.pendingFiles.map((f, i) => `<span class="impl-doc">📎 ${esc(f.name)} <button type="button" class="btn btn-cancel btn-sm" data-pending-del="${i}" title="Tirar">✕</button></span>`);
  const saved = docs.map((d) => `<span class="impl-doc"><a href="#" data-doc-open="${d.doc_id}">📎 ${esc(d.title)}</a> <button type="button" class="btn btn-cancel btn-sm" data-doc-del="${d.doc_id}" title="Excluir">✕</button></span>`);
  $('dfDocs').innerHTML = [...saved, ...pending].join(' ') || '<span class="impl-muted">Sem anexos</span>';
}

export async function openDemand({ demand = null, customer = null, projectId = null, moduleName = '' } = {}) {
  state.df = { editingId: demand?.demand_id || null, customer: null, projectId: demand?.project_id || projectId || null, pendingFiles: [], docs: [] };
  $('demandModalTitle').textContent = demand ? `Demanda ${demand.demand_number}` : 'Nova demanda';
  const d = demand || {};
  setCustomer(demand ? { id: d.customer_id, name: d.customer_name } : customer);
  $('dfModule').value = d.module_name || moduleName || '';
  $('dfModuleList').innerHTML = state.catalog.modules.map((m) => `<option value="${esc(m.name)}"></option>`).join('');
  $('dfType').value = d.demand_type || 'MELHORIA';
  $('dfPriority').value = d.priority || 'MEDIA';
  $('dfRequestedBy').value = d.requested_by || '';
  $('dfChannel').value = d.channel || '';
  $('dfTitle').value = d.title || '';
  $('dfDescription').value = d.description || '';
  $('dfStatus').value = d.status || 'ABERTA';
  $('dfResponsible').innerHTML = userOptions(state.users, d.responsible_id);
  $('dfDue').value = isoDay(d.due_date);
  $('dfBilling').value = d.billing || 'INCLUSO';
  $('dfNotify').checked = Boolean(d.notify_customer);
  renderDocs([]);
  openModal($('demandModal'));
  if (demand) {
    try {
      const res = await api.getDemand(demand.demand_id);
      state.df.docs = res.docs || [];
      renderDocs(state.df.docs);
    } catch { /* sem anexos */ }
  }
}

async function saveDemand() {
  if (!state.df.customer?.id) return showToast('Escolha o cliente da demanda.', 'warning');
  const title = $('dfTitle').value.trim();
  if (!title) { $('dfTitle').focus(); return showToast('Informe o título da demanda.', 'warning'); }
  const respOpt = $('dfResponsible').selectedOptions[0];
  const data = {
    customer_id: state.df.customer.id,
    project_id: state.df.projectId,
    module_name: $('dfModule').value,
    demand_type: $('dfType').value,
    priority: $('dfPriority').value,
    requested_by: $('dfRequestedBy').value,
    channel: $('dfChannel').value || null,
    title,
    description: $('dfDescription').value,
    status: $('dfStatus').value,
    responsible_id: $('dfResponsible').value || null,
    responsible_name: $('dfResponsible').value ? respOpt?.textContent : null,
    due_date: $('dfDue').value || null,
    billing: $('dfBilling').value,
    notify_customer: $('dfNotify').checked,
  };
  const btn = $('dfSave');
  btn.disabled = true;
  try {
    const res = state.df.editingId ? await api.updateDemand(state.df.editingId, data) : await api.createDemand(data);
    const demandId = res.data.demand_id;
    if (state.df.pendingFiles.length) {
      try { await api.uploadDemandDocs(demandId, state.df.pendingFiles); } catch (error) {
        await showToast(`A demanda foi salva, mas os anexos não foram enviados: ${esc(error.message)}`, 'warning');
      }
    }
    closeModal($('demandModal'));
    if (res.warning) await showToast(esc(res.warning), 'warning');
    await afterChange();
  } catch (error) {
    showToast(esc(error.message), 'error');
  } finally {
    btn.disabled = false;
  }
}

async function afterChange() {
  if (state.view === 'demands') await loadDemands();
  if (state.view === 'checklist') await state.onReloadChecklist?.();
  refreshOpenCount();
}

async function setStatus(d, status) {
  try {
    const res = await api.updateDemand(d.demand_id, { status });
    if (res.warning) await showToast(esc(res.warning), 'warning');
    await afterChange();
  } catch (error) { showToast(esc(error.message), 'error'); }
}

async function deleteDemand(d) {
  if (!(await askConfirm(`Excluir a demanda ${esc(d.demand_number)} (${esc(d.title)})?`, 'Excluir demanda', 'Excluir'))) return;
  try { await api.removeDemand(d.demand_id); await afterChange(); } catch (error) { showToast(esc(error.message), 'error'); }
}

export function bindDemands() {
  $('btnNewDemand').addEventListener('click', () => openDemand({
    customer: state.dmFilter.customerId ? { id: state.dmFilter.customerId, name: state.dmFilter.customerName } : null,
  }));
  $('dmStatus').addEventListener('change', loadDemands);
  $('dmSearch').addEventListener('input', renderDemands);
  $('dmType').addEventListener('change', renderDemands);
  $('dmCustomer').addEventListener('change', () => {
    state.dmFilter.customerId = $('dmCustomer').value || null;
    state.dmFilter.customerName = $('dmCustomer').selectedOptions[0]?.textContent || null;
    renderDemands();
  });
  $('dfSave').addEventListener('click', saveDemand);
  $('dfPickCustomer').addEventListener('click', () => openCustomersModalSearch({
    onPick: (c) => setCustomer({ id: c.customer_id ?? c.id, name: c.trade_name || c.legal_name, tax_id: c.tax_id }),
  }));
  $('dfAttach').addEventListener('click', () => { $('dfFiles').value = ''; $('dfFiles').click(); });
  $('dfFiles').addEventListener('change', () => {
    state.df.pendingFiles.push(...$('dfFiles').files);
    renderDocs(state.df.docs);
  });
  $('dfDocs').addEventListener('click', async (e) => {
    const pend = e.target.closest('[data-pending-del]');
    const del = e.target.closest('[data-doc-del]');
    const open = e.target.closest('[data-doc-open]');
    if (open) {
      e.preventDefault();
      api.openAuthed(api.docUrl(open.dataset.docOpen)).catch((error) => showToast(error.message, 'error'));
      return;
    }
    if (pend) { state.df.pendingFiles.splice(Number(pend.dataset.pendingDel), 1); renderDocs(state.df.docs); }
    if (del) {
      if (!(await askConfirm('Excluir este anexo?', 'Excluir anexo', 'Excluir'))) return;
      try {
        await api.removeDoc(del.dataset.docDel);
        state.df.docs = state.df.docs.filter((d) => String(d.doc_id) !== del.dataset.docDel);
        renderDocs(state.df.docs);
      } catch (error) { showToast(esc(error.message), 'error'); }
    }
  });

  createSortableTable({
    table: $('dmTable'),
    defaultColumn: state.dmSort.col,
    defaultDirection: state.dmSort.dir,
    onSort: ({ column, direction }) => { state.dmSort = { col: column, dir: direction }; renderDemands(); },
  });

  bindRowContextMenu($('dmBody'), {
    onDoubleClick: (tr) => openDemand({ demand: findDemand(tr.dataset.id) }),
    getItems: (tr) => {
      const d = findDemand(tr.dataset.id);
      if (!d) return [];
      const next = { ABERTA: 'EM_ANALISE', EM_ANALISE: 'EM_DESENVOLVIMENTO', EM_DESENVOLVIMENTO: 'ENTREGUE' }[d.status];
      return [
        { label: 'Abrir / editar', icon: 'edit', onSelect: () => openDemand({ demand: d }) },
        ...(next ? [{ label: `Passar para ${DEMAND_STATUS[next][0]}`, icon: 'play', onSelect: () => setStatus(d, next) }] : []),
        ...(!['ENTREGUE', 'RECUSADA'].includes(d.status) ? [{ label: 'Recusar', icon: 'cancel', onSelect: () => setStatus(d, 'RECUSADA') }] : []),
        ...(['ENTREGUE', 'RECUSADA'].includes(d.status) ? [{ label: 'Reabrir', icon: 'undo', onSelect: () => setStatus(d, 'ABERTA') }] : []),
        ...(d.project_id ? [{ label: 'Abrir checklist do cliente', icon: 'view', onSelect: () => state.onOpenChecklist?.(d.project_id) }] : []),
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => deleteDemand(d) },
      ];
    },
  });
}

export { pill };
