// ╔══════════════════════════════════════════════════════════════════════╗
// ║ promotions.init.js — Painel de Promoções (entrada da tela)           ║
// ║ Abas, filtros, carregamento, seleção, ações em lote e exportação.    ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { downloadExport, promotionsApi } from './promotions.api.js';
import { openCampaignModal, openPromoModal, openSettingsModal, setupModals } from './promotions.modal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { renderFooter, renderKpis, renderMessage, renderTable, syncCheckAll } from './promotions.render.js';
import { addDaysIso, dom, esc, state, todayIso } from './promotions.state.js';

const TABS = ['list', 'camp', 'sug', 'perf'];

// ----------------------------------------------------------------------
// Filtros e carregamento
// ----------------------------------------------------------------------

function params(tab = state.tab) {
  const base = { q: dom.q.value.trim(), group_id: dom.groupFilter.value };
  if (tab === 'list') return { ...base, status: dom.statusFilter.value, campaign_id: dom.campaignFilter.value };
  if (tab === 'camp') return { q: base.q, status: dom.campStatusFilter.value };
  if (tab === 'sug') {
    return { ...base, reason: dom.reasonFilter.value, stale_days: dom.staleDays.value, expiring_days: dom.expiringDays.value };
  }
  const { startDate = '', endDate = '' } = dom.periodFilter?.value || {};
  return { ...base, start: startDate, end: endDate, campaign_id: dom.campaignFilter.value };
}

async function load(tab = state.tab) {
  renderMessage(tab, 'Carregando…');
  try {
    const call = { list: promotionsApi.list, camp: promotionsApi.campaigns, sug: promotionsApi.suggestions, perf: promotionsApi.performance }[tab];
    const res = await call(params(tab));
    state.data[tab] = res.data || [];
    state.summary[tab] = res.summary || null;
    if (res.settings && (tab === 'list' || tab === 'camp')) state.settings = res.settings;
    state.loaded[tab] = true;

    // Seleção: mantém só o que ainda está na lista
    if (state.selected[tab]) {
      const keys = new Set(state.data[tab].map((r) => (tab === 'list' ? String(r.promotion_id) : r.product_code)));
      [...state.selected[tab]].forEach((k) => { if (!keys.has(k)) state.selected[tab].delete(k); });
    }

    if (tab === state.tab) {
      renderKpis();
      renderTable();
    }
  } catch (err) {
    console.error('[promotions] load', err);
    state.data[tab] = [];
    state.summary[tab] = null;
    renderMessage(tab, `Não foi possível carregar: ${err.message}`);
    if (tab === state.tab) {
      renderKpis();
      renderFooter();
    }
  }
}

function reloadCurrent() {
  state.page = 1;
  TABS.forEach((t) => { if (t !== state.tab) state.loaded[t] = false; });
  return load(state.tab);
}

async function loadGroups() {
  try {
    const res = await promotionsApi.groups();
    dom.groupFilter.innerHTML = '<option value="">Todos</option>'
      + (res.data || []).map((g) => `<option value="${g.product_group_id}">${esc(g.name)}</option>`).join('');
  } catch (err) {
    console.warn('[promotions] grupos', err);
  }
}

// Campanhas para o filtro e para o modal (todas, sem os totais)
async function loadCampaigns() {
  try {
    const res = await promotionsApi.campaigns({ status: 'ALL', light: 1 });
    state.campaigns = res.data || [];
  } catch (err) {
    console.warn('[promotions] campanhas', err);
  }
  const current = dom.campaignFilter.value;
  const sorted = [...state.campaigns].sort((a, b) => (a.status === 'ENDED') - (b.status === 'ENDED') || a.name.localeCompare(b.name, 'pt-BR'));
  dom.campaignFilter.innerHTML = '<option value="">Todas</option><option value="NONE">Sem campanha</option>'
    + sorted.map((c) => `<option value="${c.campaign_id}">${esc(c.name)}${c.status === 'ENDED' ? ' (encerrada)' : ''}</option>`).join('');
  dom.campaignFilter.value = [...dom.campaignFilter.options].some((o) => o.value === current) ? current : '';
}

async function loadSettings() {
  try {
    const res = await promotionsApi.getSettings();
    state.settings = res.data || state.settings;
  } catch (err) {
    console.warn('[promotions] parâmetros', err);
  }
  const pick = (select, value) => {
    const v = String(value);
    if (![...select.options].some((o) => o.value === v)) select.add(new Option(`${v} dias`, v));
    select.value = v;
  };
  pick(dom.staleDays, state.settings.stale_days);
  pick(dom.expiringDays, state.settings.expiring_days);
}

// ----------------------------------------------------------------------
// Abas
// ----------------------------------------------------------------------

function showTab(tab) {
  state.tab = tab;
  state.page = 1;
  document.querySelectorAll('.tab[data-tab]').forEach((btn) => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== tab; });
  document.querySelectorAll('[data-tab-only]').forEach((node) => { node.hidden = !node.dataset.tabOnly.split(' ').includes(tab); });
  history.replaceState(null, '', `${location.pathname}?tab=${tab}`);

  renderKpis();
  if (state.loaded[tab]) renderTable();
  else load(tab);
}

// ----------------------------------------------------------------------
// Ações
// ----------------------------------------------------------------------

function selectedPromotionIds() {
  return [...state.selected.list].map(Number).filter((n) => Number.isInteger(n) && n > 0);
}

async function afterSave() {
  state.selected.list.clear();
  state.selected.sug.clear();
  TABS.forEach((t) => { state.loaded[t] = false; });
  await loadCampaigns();
  await load(state.tab);
}

async function confirmEnd(ids) {
  const rows = state.data.list.filter((r) => ids.includes(r.promotion_id));
  const preview = rows.slice(0, 8).map((r) => `<li>${esc(r.product_code)} · ${esc(r.description)}</li>`).join('');
  const more = rows.length > 8 ? `<li>… e mais ${rows.length - 8}</li>` : '';
  const ok = await showCenterModal({
    variant: 'warning',
    title: `Encerrar ${ids.length} ${ids.length === 1 ? 'promoção' : 'promoções'}?`,
    message: `<ul>${preview}${more}</ul><p>A promoção termina hoje e sai do "Promocional" do produto. Fica no histórico e no Desempenho.</p>`,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: 'Encerrar', variant: 'danger', action: () => true },
    ],
  });
  if (ok !== true) return;
  try {
    const res = await promotionsApi.end(ids);
    showCenterModal({ variant: 'success', title: 'Promoção encerrada', message: `${res.ended} ${res.ended === 1 ? 'promoção encerrada' : 'promoções encerradas'}.` });
    await afterSave();
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível encerrar', message: err.message });
  }
}

function promoFieldsFrom(row) {
  return {
    discount_type: row.discount_type,
    discount_value: row.discount_value,
    promo_price: row.promo_price,
    starts_at: row.starts_at ? String(row.starts_at).slice(0, 10) : todayIso(),
    ends_at: row.ends_at ? String(row.ends_at).slice(0, 10) : null,
    reason: row.reason,
    notes: row.notes,
    campaign_id: row.campaign_id,
  };
}

// ----------------------------------------------------------------------
// Campanhas
// ----------------------------------------------------------------------

function findCampaign(id) {
  return state.data.camp.find((c) => c.campaign_id === id) || state.campaigns.find((c) => c.campaign_id === id);
}

// Abre "Colocar em promoção" já com a campanha (período e desconto dela)
function addProductsToCampaign(campaign) {
  openPromoModal({
    mode: 'create',
    codes: [],
    fields: { campaign_id: campaign.campaign_id, reason: 'CAMPAIGN', useCampaignDefaults: true },
    title: `🎯 Adicionar produtos — ${campaign.name}`,
    onSaved: afterSave,
  });
}

function showCampaignProducts(campaign) {
  dom.campaignFilter.value = String(campaign.campaign_id);
  dom.statusFilter.value = 'ALL';
  state.loaded.list = false;
  showTab('list');
}

async function onCampaignSaved(campaign, { created, message }) {
  await afterSave();
  if (!created) {
    showCenterModal({ variant: 'success', title: 'Campanha salva', message: `Alterações salvas.${message || ''}` });
    return;
  }
  const add = await showCenterModal({
    variant: 'success',
    title: 'Campanha criada',
    message: `"${esc(campaign.name)}" foi criada. Quer adicionar os produtos agora?`,
    buttons: [
      { label: 'Depois', variant: 'cancel', action: () => false },
      { label: 'Adicionar produtos', variant: 'primary', action: () => true },
    ],
  });
  if (add === true) addProductsToCampaign(campaign);
}

async function confirmEndCampaign(campaign) {
  const ok = await showCenterModal({
    variant: 'warning',
    title: `Encerrar a campanha "${esc(campaign.name)}"?`,
    message: `<p>${campaign.products_open ? `As ${campaign.products_open} promoções abertas dela também terminam hoje.` : 'A campanha não tem promoções abertas.'}</p><p>Tudo fica no histórico e no Desempenho. Dá para reabrir depois.</p>`,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: 'Encerrar', variant: 'danger', action: () => true },
    ],
  });
  if (ok !== true) return;
  try {
    const res = await promotionsApi.endCampaign(campaign.campaign_id);
    showCenterModal({ variant: 'success', title: 'Campanha encerrada', message: `${res.promotions_ended} ${res.promotions_ended === 1 ? 'promoção encerrada' : 'promoções encerradas'}.` });
    await afterSave();
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível encerrar', message: err.message });
  }
}

async function reopenCampaign(campaign) {
  try {
    await promotionsApi.reopenCampaign(campaign.campaign_id);
    showCenterModal({ variant: 'success', title: 'Campanha reaberta', message: 'Adicione os produtos de novo com "Adicionar produtos".' });
    await afterSave();
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível reabrir', message: err.message });
  }
}

async function deleteCampaign(campaign) {
  const ok = await showCenterModal({
    variant: 'warning',
    title: `Excluir a campanha "${esc(campaign.name)}"?`,
    message: 'A campanha não tem produtos e será apagada.',
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: 'Excluir', variant: 'danger', action: () => true },
    ],
  });
  if (ok !== true) return;
  try {
    await promotionsApi.deleteCampaign(campaign.campaign_id);
    await afterSave();
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível excluir', message: err.message });
  }
}

async function campaignPdf(campaign) {
  try {
    await downloadExport(
      { tab: 'list', format: 'pdf', status: 'ALL', campaign_id: campaign.campaign_id },
      `campanha-${String(campaign.name).normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}-${todayIso()}.pdf`,
    );
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível exportar', message: err.message });
  }
}

function onCampaignAction(act, id) {
  const campaign = findCampaign(id);
  if (!campaign) return;
  if (act === 'camp-view') showCampaignProducts(campaign);
  else if (act === 'camp-add') addProductsToCampaign(campaign);
  else if (act === 'camp-edit') openCampaignModal({ campaign, onSaved: onCampaignSaved });
  else if (act === 'camp-end') confirmEndCampaign(campaign);
  else if (act === 'camp-reopen') reopenCampaign(campaign);
  else if (act === 'camp-delete') deleteCampaign(campaign);
  else if (act === 'camp-pdf') campaignPdf(campaign);
}

function openFromSuggestions(codes) {
  const rows = state.data.sug.filter((r) => codes.includes(r.product_code));
  const discounts = [...new Set(rows.map((r) => r.suggested_discount_pct).filter((d) => d > 0))];
  const reasons = [...new Set(rows.map((r) => r.promo_reason))];
  const expiry = rows.map((r) => r.next_expiry).filter(Boolean).sort()[0];
  openPromoModal({
    mode: 'create',
    codes,
    fields: {
      discount_type: 'PERCENT',
      discount_value: discounts.length === 1 ? discounts[0] : (discounts.length ? Math.min(...discounts) : ''),
      starts_at: todayIso(),
      // Lote vencendo: a promoção vai até a véspera da validade
      ends_at: expiry ? addDaysIso(String(expiry).slice(0, 10), -1) : addDaysIso(todayIso(), 30),
      reason: reasons.length === 1 ? reasons[0] : '',
    },
    onSaved: afterSave,
  });
}

const ROW_MENU_ICON = {
  edit: 'edit', end: 'pause', repeat: 'copy', promo: 'add', product: 'view',
  'camp-view': 'view', 'camp-add': 'add', 'camp-edit': 'edit', 'camp-pdf': 'document',
  'camp-end': 'pause', 'camp-reopen': 'undo', 'camp-delete': 'delete',
};

function onTableClick(event) {
  const btn = event.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const id = Number(btn.dataset.id);
  const code = btn.dataset.code;

  if (act.startsWith('camp-')) {
    onCampaignAction(act, id);
    return;
  }
  if (act === 'edit') {
    const row = state.data.list.find((r) => r.promotion_id === id);
    if (row) openPromoModal({ mode: 'edit', ids: [id], codes: [row.product_code], fields: promoFieldsFrom(row), onSaved: afterSave });
  } else if (act === 'end') {
    confirmEnd([id]);
  } else if (act === 'repeat') {
    const row = state.data.list.find((r) => r.product_code === code && r.promotion_id);
    openPromoModal({ mode: 'create', codes: [code], fields: { ...promoFieldsFrom(row || {}), starts_at: todayIso(), ends_at: addDaysIso(todayIso(), 30) }, onSaved: afterSave });
  } else if (act === 'promo') {
    if (state.tab === 'sug') openFromSuggestions([code]);
    else openPromoModal({ mode: 'create', codes: [code], fields: { reason: 'CAMPAIGN' }, onSaved: afterSave });
  } else if (act === 'product') {
    window.open(`/public/editProducts/editProducts.html?product_code=${encodeURIComponent(code)}`, '_blank', 'noopener');
  }
}

function onSelectChange(event) {
  const box = event.target.closest('input[data-select]');
  if (!box) return;
  const set = state.selected[state.tab];
  if (box.checked) set.add(box.dataset.select);
  else set.delete(box.dataset.select);
  syncCheckAll();
  renderFooter();
}

function onCheckAll(tab) {
  const box = dom.checkAll[tab];
  dom.tbodies[tab].querySelectorAll('input[data-select]').forEach((input) => {
    input.checked = box.checked;
    if (box.checked) state.selected[tab].add(input.dataset.select);
    else state.selected[tab].delete(input.dataset.select);
  });
  syncCheckAll();
  renderFooter();
}

async function exportTab(format, button) {
  const label = button.querySelector('span');
  const original = label?.textContent;
  button.disabled = true;
  if (label) label.textContent = 'Gerando...';
  const names = { list: 'promocoes', camp: 'campanhas-promocao', sug: 'sugestoes-promocao', perf: 'desempenho-promocoes' };
  try {
    await downloadExport({ ...params(), tab: state.tab, format }, `${names[state.tab]}-${todayIso()}.${format}`);
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível exportar', message: err.message });
  } finally {
    button.disabled = false;
    if (label) label.textContent = original;
  }
}

// ----------------------------------------------------------------------
// Início
// ----------------------------------------------------------------------

function bind() {
  document.querySelectorAll('.tab[data-tab]').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
  let searchTimer = null;
  dom.q.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(reloadCurrent, 350); });
  dom.q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(searchTimer); reloadCurrent(); } });
  [dom.groupFilter, dom.statusFilter, dom.campaignFilter, dom.campStatusFilter, dom.reasonFilter, dom.staleDays, dom.expiringDays].forEach((s) => s.addEventListener('change', reloadCurrent));
  dom.periodFilter?.addEventListener('change', () => { if (state.tab === 'perf') reloadCurrent(); });

  // KPI clicável = filtro (clicar de novo limpa)
  dom.kpis.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-kpi-filter]');
    if (!btn) return;
    const select = state.tab === 'list' ? dom.statusFilter : state.tab === 'camp' ? dom.campStatusFilter : dom.reasonFilter;
    const value = btn.dataset.kpiFilter;
    select.value = select.value === value ? (state.tab === 'sug' ? '' : 'OPEN') : value;
    reloadCurrent();
  });

  Object.values(dom.tbodies).forEach((tbody) => {
    tbody.addEventListener('click', onTableClick);
    tbody.addEventListener('change', onSelectChange);
    // Botão direito: mostra as ações escondidas da linha; duplo clique = 1ª ação
    bindRowContextMenu(tbody, {
      rowSelector: 'tr[data-key]',
      onDoubleClick: (tr) => tr.querySelector('.row-actions-cell [data-act]')?.click(),
      getItems: (tr) => [...tr.querySelectorAll('.row-actions-cell [data-act]')].map((btn) => ({
        label: btn.getAttribute('title') || btn.dataset.act,
        icon: ROW_MENU_ICON[btn.dataset.act] || 'edit',
        danger: /delete|end$/.test(btn.dataset.act),
        onSelect: () => btn.click(),
      })),
    });
  });
  dom.checkAll.list.addEventListener('change', () => onCheckAll('list'));
  dom.checkAll.sug.addEventListener('change', () => onCheckAll('sug'));

  dom.btnNew.addEventListener('click', () => openPromoModal({ mode: 'create', codes: [], fields: { reason: 'CAMPAIGN' }, onSaved: afterSave }));
  dom.btnNewCampaign.addEventListener('click', () => openCampaignModal({ onSaved: onCampaignSaved }));
  dom.btnSettings.addEventListener('click', () => openSettingsModal(afterSave));
  dom.btnExportPdf.addEventListener('click', () => exportTab('pdf', dom.btnExportPdf));
  dom.btnExportExcel.addEventListener('click', () => exportTab('xlsx', dom.btnExportExcel));

  dom.btnBatchEdit.addEventListener('click', () => {
    const ids = selectedPromotionIds();
    if (!ids.length) return;
    const codes = state.data.list.filter((r) => ids.includes(r.promotion_id)).map((r) => r.product_code);
    if (ids.length === 1) {
      const row = state.data.list.find((r) => r.promotion_id === ids[0]);
      openPromoModal({ mode: 'edit', ids, codes, fields: promoFieldsFrom(row), onSaved: afterSave });
    } else {
      openPromoModal({ mode: 'batch', ids, codes, fields: { ends_at: addDaysIso(todayIso(), 30) }, onSaved: afterSave });
    }
  });
  dom.btnBatchEnd.addEventListener('click', () => {
    const ids = selectedPromotionIds();
    if (ids.length) confirmEnd(ids);
  });
  dom.btnBatchPromo.addEventListener('click', () => {
    const codes = [...state.selected.sug];
    if (codes.length) openFromSuggestions(codes);
  });

  dom.btnPrev.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; renderTable(); } });
  dom.btnNext.addEventListener('click', () => { state.page += 1; renderTable(); });
  dom.rowsPerPage.addEventListener('change', () => {
    state.pageSize = Number(dom.rowsPerPage.value) || 50;
    state.page = 1;
    renderTable();
  });

  TABS.forEach((tab) => {
    createSortableTable({
      table: dom.tables[tab],
      onSort: ({ column, direction }) => {
        state.sort[tab] = { column, direction };
        state.page = 1;
        if (state.tab === tab) renderTable();
      },
    });
  });
}

async function init() {
  try {
    state.pageSize = Number(dom.rowsPerPage.value) || 50;
    if (dom.periodFilter) {
      dom.periodFilter.value = { startDate: addDaysIso(todayIso(), -90), endDate: todayIso() };
    }
    setupModals();
    bind();
    await Promise.all([loadGroups(), loadSettings(), loadCampaigns()]);
    const tab = new URLSearchParams(location.search).get('tab');
    showTab(TABS.includes(tab) ? tab : 'list');
  } catch (err) {
    console.error('[promotions.init] Falha na inicialização:', err);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
