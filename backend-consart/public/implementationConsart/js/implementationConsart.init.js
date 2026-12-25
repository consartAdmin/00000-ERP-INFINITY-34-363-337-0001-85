// ╔════════════════════════════════════════════════════════════╗
// ║ implementationConsart.init.js — Implantação de Clientes     ║
// ║ Liga as 3 visões (Implantações, Checklist, Demandas),       ║
// ║ carrega catálogo e usuários, fecha modais (ESC / ✕).        ║
// ║ ?id=N abre direto o checklist; ?tab=demands abre Demandas.  ║
// ╚════════════════════════════════════════════════════════════╝

import * as api from './implementationConsart.api.js';
import { state } from './implementationConsart.state.js';
import { $, closeModal, showToast } from './implementationConsart.utils.js';
import { bindProjects, loadProjects, openEditProject } from './implementationConsart.projects.js?v=impl-01';
import { bindChecklist, openChecklist, reloadChecklist } from './implementationConsart.checklist.js?v=impl-03';
import { bindDemands, loadDemands, openDemand, refreshOpenCount } from './implementationConsart.demands.js?v=impl-01';

const VIEWS = { projects: 'viewProjects', checklist: 'viewChecklist', demands: 'viewDemands' };

function showView(view) {
  state.view = view;
  Object.entries(VIEWS).forEach(([key, id]) => { $(id).hidden = key !== view; });
  const url = new URL(window.location.href);
  url.searchParams.delete('id');
  url.searchParams.delete('tab');
  if (view === 'checklist' && state.current) url.searchParams.set('id', state.current.project_id);
  if (view === 'demands') url.searchParams.set('tab', 'demands');
  window.history.replaceState(null, '', url);
}

async function showDemands({ customerId = null } = {}) {
  state.dmFilter.customerId = customerId ? String(customerId) : null;
  state.dmFilter.customerName = customerId
    ? (state.current?.customer_id === Number(customerId) ? state.current.customer_name : state.projects.find((p) => Number(p.customer_id) === Number(customerId))?.customer_name)
    : null;
  if (customerId) $('dmStatus').value = 'ALL';
  showView('demands');
  await loadDemands();
}

function bindModals() {
  document.querySelectorAll('.modal').forEach((modal) => {
    modal.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', () => closeModal(modal)));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.center-modal-layer:not(.is-leaving)')) return;
    const open = [...document.querySelectorAll('.modal.is-open')].pop();
    if (open) closeModal(open);
  });
  document.getElementById('btnProjectScript')?.addEventListener('click', () => {
    const name = state.current?.customer_name || '';
    location.href = `../implantacaoScripts/implantacaoScripts.html?cliente=${encodeURIComponent(name)}`;
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.dataset.tab === 'demands') showDemands();
    else { showView('projects'); loadProjects(); }
  }));
}

async function init() {
  state.onShowView = showView;
  state.onOpenChecklist = (id) => openChecklist(id);
  state.onReloadChecklist = () => reloadChecklist();
  state.onReloadProjects = () => loadProjects();
  state.onEditProject = (p) => openEditProject(p);
  state.onShowDemands = (opts) => showDemands(opts);
  state.onNewDemand = (opts) => openDemand(opts);

  bindModals();
  bindProjects();
  bindChecklist();
  bindDemands();

  try {
    const [catalog, users] = await Promise.all([api.getCatalog(), api.getUsers().catch(() => [])]);
    state.catalog = catalog;
    state.users = users;
  } catch (error) {
    showToast(`Erro ao carregar o catálogo de módulos: ${error.message}`, 'error');
  }

  const params = new URLSearchParams(window.location.search);
  await loadProjects();
  refreshOpenCount();
  if (params.get('id')) await openChecklist(params.get('id'));
  else if (params.get('tab') === 'demands') await showDemands();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
