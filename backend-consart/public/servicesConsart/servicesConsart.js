// ╔══════════════════════════════════════════════════════════════════════╗
// ║ servicesConsart.js — Cadastro de serviços (CONSART ERP)              ║
// ║ • Lista com filtros (texto, status, categoria), ordenação e paginação║
// ║ • Editor em modal: código, descrição, unidade, preço, cód. LC 116,   ║
// ║   categoria, subcategoria, detalhes, ativo                           ║
// ║ • Categoria/Subcategoria/Plano: listas cadastradas + "＋" cadastro   ║
// ║   rápido no próprio modal                                            ║
// ║ API: /api/services-consart                                           ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { apiFetch } from '/public/includes/js/apiFetch.js';
import { Modal } from '/public/includes/js/modal.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const API = '/api/services-consart';

const $ = (sel) => document.querySelector(sel);

const state = {
  page: 1,
  pages: 1,
  rows: [],
  editingId: null,
  sort: '',      // coluna ordenada ('' = padrão: ativos primeiro, por descrição)
  dir: 'asc',
  categoryTree: [],   // [{ id, name, subcategories: [{ id, name }] }]
  quickAddParent: null, // categoria pai no cadastro rápido de subcategoria
  quickAddKind: 'category', // 'category' | 'subcategory'
  plans: [],          // [{ id, name, logo }]
  planEditing: null,  // plano aberto no modal (null = novo)
  planLogo: null,     // logo (data URL) do modal de plano
};

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function money(n) {
  return Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function showError(message) {
  return showCenterModal({ variant: 'error', title: 'Erro', message });
}

function showWarning(message) {
  return showCenterModal({ variant: 'warning', title: 'Atenção', message });
}

function statusBadge(active) {
  return active
    ? '<span class="service-status service-status--ativo">Ativo</span>'
    : '<span class="service-status service-status--inativo">Inativo</span>';
}

// ─────────────────────────────────────────────────────────────────────
// Categorias (filtro da lista)
// ─────────────────────────────────────────────────────────────────────

async function loadCategories() {
  try {
    const json = await apiFetch(`${API}/categories`);
    const categories = json.data || [];

    const select = $('#filterCategory');
    const current = select.value;
    select.innerHTML = '<option value="">Todas</option>' +
      categories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    select.value = categories.includes(current) ? current : '';
  } catch (error) {
    console.warn('[servicesConsart] categorias:', error);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Categoria / Subcategoria do modal (cadastradas)
// ─────────────────────────────────────────────────────────────────────

async function loadCategoryTree() {
  const json = await apiFetch(`${API}/category-tree`);
  state.categoryTree = json.data || [];
}

const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function findCategory(name) {
  return state.categoryTree.find((c) => sameName(c.name, name)) || null;
}

/** Monta as opções; um valor antigo que não está no cadastro continua aparecendo. */
function optionsHtml(names, selected, placeholder) {
  const list = [...names];
  if (selected && !list.some((n) => sameName(n, selected))) list.push(selected);
  return `<option value="">${placeholder}</option>` +
    list.map((n) => `<option value="${esc(n)}"${sameName(n, selected) ? ' selected' : ''}>${esc(n)}</option>`).join('');
}

function renderCategorySelect(selected = '') {
  $('#sf-category').innerHTML = optionsHtml(state.categoryTree.map((c) => c.name), selected, 'Selecione...');
}

function renderSubcategorySelect(selected = '') {
  const categoryName = $('#sf-category').value;
  const category = findCategory(categoryName);
  const sub = $('#sf-subcategory');

  if (!categoryName) {
    sub.innerHTML = '<option value="">Escolha a categoria</option>';
    sub.disabled = true;
  } else {
    sub.innerHTML = optionsHtml((category?.subcategories || []).map((c) => c.name), selected, 'Nenhuma');
    sub.disabled = false;
  }
  // Subcategoria só pode ser criada dentro de uma categoria cadastrada
  $('#sf-subcategory-add').disabled = !category;
}

async function loadPlans() {
  const json = await apiFetch(`${API}/plans`);
  state.plans = json.data || [];
  renderPlanFilter();
}

/** Filtro "Plano" da lista: Todos, cada plano cadastrado e "Sem plano". */
function renderPlanFilter() {
  const select = $('#filterPlan');
  const current = select.value;
  select.innerHTML = '<option value="">Todos</option>' +
    state.plans.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('') +
    '<option value="__none__">Sem plano</option>';
  const keep = current === '__none__' || state.plans.some((p) => p.name === current);
  select.value = keep ? current : '';
}

const findPlan = (name) => state.plans.find((p) => sameName(p.name, name)) || null;

function renderPlanSelect(selected = '') {
  $('#sf-plan').innerHTML = optionsHtml(state.plans.map((p) => p.name), selected, 'Nenhum');
  renderPlanLogo();
}

function showLogo(imgSel, emptySel, logo) {
  const img = $(imgSel);
  img.hidden = !logo;
  if (logo) img.src = logo; else img.removeAttribute('src');
  $(emptySel).hidden = !!logo;
}

/** Mostra a logo do plano escolhido e libera o ✎ quando o plano é cadastrado. */
function renderPlanLogo() {
  const plan = findPlan($('#sf-plan').value);
  showLogo('#sf-plan-logo-img', '#sf-plan-logo-empty', plan?.logo || null);
  $('#sf-plan-edit').disabled = !plan;
}

/** Lê a imagem e reduz para no máximo 256px (PNG), para guardar pequena. */
function readLogo(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('Use uma imagem PNG, JPG ou WEBP.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 256 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler a imagem.'));
    };
    img.src = url;
  });
}

function setPlanModalLogo(logo) {
  state.planLogo = logo || null;
  showLogo('#pf-logo-img', '#pf-logo-empty', state.planLogo);
  $('#pf-logo-remove').hidden = !state.planLogo;
}

function openPlanModal(plan = null) {
  state.planEditing = plan;
  $('#planModalTitle').textContent = plan ? `Plano ${plan.name}` : 'Novo Plano';
  $('#pf-name').value = plan?.name || '';
  $('#pf-logo').value = '';
  setPlanModalLogo(plan?.logo || null);
  $('#pf-save').textContent = plan ? 'Salvar' : 'Salvar e selecionar';
  Modal.open('plan-modal', { focusSelector: '#pf-name' });
}

async function onPlanLogoChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    setPlanModalLogo(await readLogo(file));
  } catch (error) {
    event.target.value = '';
    showWarning(error.message);
  }
}

async function savePlan() {
  const name = $('#pf-name').value.trim();
  if (!name) {
    await showWarning('Informe o nome do plano.');
    $('#pf-name').focus();
    return;
  }

  const editing = state.planEditing;
  const btn = $('#pf-save');
  btn.disabled = true;
  try {
    const body = JSON.stringify({ name, logo: state.planLogo });
    const json = editing
      ? await apiFetch(`${API}/plans/${editing.id}`, { method: 'PUT', body })
      : await apiFetch(`${API}/plans`, { method: 'POST', body });
    await loadPlans();
    renderPlanSelect(json.data?.name || name);
    Modal.close('plan-modal');
    if (editing && editing.name !== name) await loadList();
    else renderList(state.lastList);
  } catch (error) {
    showError(`Erro ao salvar o plano: ${error.message}`);
  } finally {
    btn.disabled = false;
  }
}

const QUICK_ADD_TEXT = Object.freeze({
  category: { title: 'Nova Categoria', label: 'Nome da categoria *', placeholder: 'Ex.: Mensalidade, Implantação, Treinamento', warn: 'Informe o nome da categoria.' },
  subcategory: { title: 'Nova Subcategoria', label: 'Nome da subcategoria *', placeholder: 'Ex.: ERP-INFINITY, Suporte remoto', warn: 'Informe o nome da subcategoria.' },
});

function openQuickAdd(kind) {
  const isSub = kind === 'subcategory';
  const parent = isSub ? findCategory($('#sf-category').value) : null;
  if (isSub && !parent) {
    showWarning('Escolha uma categoria cadastrada antes de criar a subcategoria.');
    return;
  }

  const txt = QUICK_ADD_TEXT[kind];
  state.quickAddKind = kind;
  state.quickAddParent = parent;
  $('#categoryModalTitle').textContent = txt.title;
  $('#cf-parent-field').hidden = !isSub;
  $('#cf-parent').value = parent?.name || '';
  $('#cf-name-label').textContent = txt.label;
  $('#cf-name').placeholder = txt.placeholder;
  $('#cf-name').value = '';
  Modal.open('category-modal', { focusSelector: '#cf-name' });
}

async function saveQuickAdd() {
  const name = $('#cf-name').value.trim();
  const parent = state.quickAddParent;
  const kind = state.quickAddKind;
  if (!name) {
    await showWarning(QUICK_ADD_TEXT[kind].warn);
    $('#cf-name').focus();
    return;
  }

  const btn = $('#cf-save');
  btn.disabled = true;
  try {

    const json = await apiFetch(`${API}/category-tree`, {
      method: 'POST',
      body: JSON.stringify({ name, parent_id: parent?.id || null }),
    });
    const created = json.data || { name };
    await loadCategoryTree();

    if (parent) {
      renderSubcategorySelect(created.name);
    } else {
      renderCategorySelect(created.name);
      renderSubcategorySelect('');
    }
    Modal.close('category-modal');
  } catch (error) {
    showError(`Erro ao cadastrar: ${error.message}`);
  } finally {
    btn.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────────────
// Lista
// ─────────────────────────────────────────────────────────────────────

async function loadList() {
  const params = new URLSearchParams({
    page: String(state.page),
    limit: $('#pageSize').value,
  });
  const q = $('#q').value.trim();
  if (q) params.set('q', q);
  if ($('#filterActive').value) params.set('active', $('#filterActive').value);
  if ($('#filterCategory').value) params.set('category', $('#filterCategory').value);
  if ($('#filterPlan').value) params.set('plan', $('#filterPlan').value);
  if (state.sort) {
    params.set('sort', state.sort);
    params.set('dir', state.dir);
  }

  try {
    const json = await apiFetch(`${API}?${params}`);
    state.rows = json.data || [];
    state.pages = json.pages || 1;
    state.page = Math.min(state.page, state.pages);
    renderList(json);
  } catch (error) {
    console.error('[servicesConsart] lista:', error);
    showError(`Erro ao carregar serviços: ${error.message}`);
  }
}

function planCell(name) {
  if (!name) return '—';
  const logo = findPlan(name)?.logo;
  return `${logo ? `<img src="${esc(logo)}" class="img img-h-5" alt=""> ` : ''}${esc(name)}`;
}

function renderList(json) {
  state.lastList = json;
  $('#servicesBody').innerHTML = state.rows.map((s) => `
    <tr data-id="${s.id}" class="${s.active ? '' : 'is-inactive'}">
      <td>${esc(s.code)}</td>
      <td class="services-col-left" title="${esc(s.details || s.description)}">${esc(s.description)}</td>
      <td>${esc(s.unit)}</td>
      <td>${esc(s.service_code || '—')}</td>
      <td title="${esc([s.category, s.subcategory].filter(Boolean).join(' › '))}">${esc(s.category || '—')}${s.category && s.subcategory ? ` › ${esc(s.subcategory)}` : ''}</td>
      <td>${planCell(s.plan)}</td>
      <td class="services-col-money">${money(s.price)}</td>
      <td>${statusBadge(s.active)}</td>
      <td>${actionIconsHtml([
        { action: 'edit', title: 'Editar', attrs: { 'data-act': 'edit', 'data-id': s.id } },
        { action: 'delete', title: 'Excluir', attrs: { 'data-act': 'delete', 'data-id': s.id } },
      ])}</td>
    </tr>
  `).join('');

  $('#servicesEmpty').hidden = state.rows.length > 0;

  const count = Number(json?.count || 0);
  $('#servicesInfo').textContent = `${count} ${count === 1 ? 'serviço' : 'serviços'}`;
  $('#pageInfo').textContent = `Página ${state.page} de ${state.pages}`;
  $('#btnPrevious').disabled = state.page <= 1;
  $('#btnNext').disabled = state.page >= state.pages;
}

async function onListClick(event) {
  const btn = event.target.closest('[data-act]');
  const tr = event.target.closest('tr[data-id]');
  if (!tr) return undefined;
  const id = Number(btn?.dataset.id || tr.dataset.id);

  if ((btn?.dataset.act || 'edit') === 'delete') return deleteService(id);
  return openEditor(id);
}

async function deleteService(id) {
  const row = state.rows.find((r) => Number(r.id) === id);
  const label = row ? `${row.code} - ${row.description}` : id;
  const ok = await showCenterModal({
    variant: 'warning',
    title: 'Excluir serviço',
    message: `Excluir o serviço ${label}? As propostas já feitas não mudam. Para só esconder da busca, deixe-o Inativo.`,
    okText: 'Sim, excluir',
    closeText: 'Cancelar',
  });
  if (ok !== true) return;
  try {
    await apiFetch(`${API}/${id}`, { method: 'DELETE' });
    await loadList();
  } catch (error) {
    showError(`Erro ao excluir: ${error.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Editor
// ─────────────────────────────────────────────────────────────────────

function fillForm(s = {}) {
  state.editingId = s.id || null;
  $('#serviceModalTitle').textContent = s.id ? `Serviço ${s.code}` : 'Novo Serviço';
  $('#sf-code').value = s.code || '';
  $('#sf-description').value = s.description || '';
  $('#sf-unit').value = s.unit || 'SV';
  $('#sf-price').value = s.id ? money(s.price) : '';
  $('#sf-service-code').value = s.service_code || '';
  $('#sf-active').value = s.active === false ? 'false' : 'true';
  renderCategorySelect(s.category || '');
  renderSubcategorySelect(s.subcategory || '');
  renderPlanSelect(s.plan || '');
  $('#sf-details').value = s.details || '';
}

async function openEditor(id = null) {
  try {
    await Promise.all([loadCategoryTree(), loadPlans()]);
  } catch (error) {
    console.warn('[servicesConsart] categorias/planos cadastrados:', error);
  }

  if (id) {
    try {
      const json = await apiFetch(`${API}/${id}`);
      fillForm(json.data);
    } catch (error) {
      showError(`Erro ao abrir o serviço: ${error.message}`);
      return;
    }
  } else {
    fillForm();
  }
  Modal.open('service-modal', { focusSelector: '#sf-description' });
}

async function saveService() {
  const payload = {
    code: $('#sf-code').value,
    description: $('#sf-description').value,
    unit: $('#sf-unit').value,
    price: $('#sf-price').value,
    service_code: $('#sf-service-code').value,
    active: $('#sf-active').value === 'true',
    category: $('#sf-category').value,
    subcategory: $('#sf-subcategory').value,
    plan: $('#sf-plan').value,
    details: $('#sf-details').value,
  };

  if (!payload.description.trim()) {
    await showWarning('Informe a descrição do serviço.');
    $('#sf-description').focus();
    return;
  }

  const btn = $('#sf-save');
  btn.disabled = true;
  try {
    if (state.editingId) {
      await apiFetch(`${API}/${state.editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiFetch(API, { method: 'POST', body: JSON.stringify(payload) });
    }
    Modal.close('service-modal');
    await loadCategories();
    await loadList();
  } catch (error) {
    showError(`Erro ao salvar: ${error.message}`);
  } finally {
    btn.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────────────
// Eventos
// ─────────────────────────────────────────────────────────────────────

function bindEvents() {
  const search = () => { state.page = 1; loadList(); };

  $('#btnSearch').addEventListener('click', search);
  $('#btnReload').addEventListener('click', () => loadList());
  $('#btnNew').addEventListener('click', () => openEditor());
  $('#btnBack').addEventListener('click', () => history.back());
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  ['#filterActive', '#filterPlan', '#filterCategory', '#pageSize']
    .forEach((sel) => $(sel).addEventListener('change', search));
  $('#btnPrevious').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; loadList(); } });
  $('#btnNext').addEventListener('click', () => { if (state.page < state.pages) { state.page += 1; loadList(); } });
  $('#servicesBody').addEventListener('click', onListClick);

  // Ordenação feita no servidor (vale para todas as páginas da lista)
  createSortableTable({
    table: '#servicesTable',
    async onSort({ column, direction }) {
      state.sort = column;
      state.dir = direction;
      state.page = 1;
      await loadList();
    },
  });

  $('#sf-price').addEventListener('blur', (e) => {
    const s = e.target.value.trim();
    if (!s) return;
    const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
    if (Number.isFinite(n)) e.target.value = money(n);
  });
  $('#sf-save').addEventListener('click', saveService);

  // Categoria / Subcategoria
  $('#sf-category').addEventListener('change', () => renderSubcategorySelect(''));
  $('#sf-category-add').addEventListener('click', () => openQuickAdd('category'));
  $('#sf-subcategory-add').addEventListener('click', () => openQuickAdd('subcategory'));
  $('#sf-plan-add').addEventListener('click', () => openPlanModal());
  $('#sf-plan-edit').addEventListener('click', () => {
    const plan = findPlan($('#sf-plan').value);
    if (plan) openPlanModal(plan);
  });
  $('#sf-plan').addEventListener('change', renderPlanLogo);
  $('#pf-logo').addEventListener('change', onPlanLogoChange);
  $('#pf-logo-remove').addEventListener('click', () => { $('#pf-logo').value = ''; setPlanModalLogo(null); });
  $('#pf-save').addEventListener('click', savePlan);
  $('#plan-form').addEventListener('submit', (e) => { e.preventDefault(); savePlan(); });
  $('#pf-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); savePlan(); } });
  $('#cf-save').addEventListener('click', saveQuickAdd);
  $('#category-form').addEventListener('submit', (e) => { e.preventDefault(); saveQuickAdd(); });
  $('#cf-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveQuickAdd(); } });
  $('#service-form').addEventListener('submit', (e) => { e.preventDefault(); saveService(); });
}

// ─────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────

Modal.setup();
bindEvents();
loadCategories();
loadPlans().catch((error) => console.warn('[servicesConsart] planos:', error)).finally(loadList);
