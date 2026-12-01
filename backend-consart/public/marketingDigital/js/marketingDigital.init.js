// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.init.js           ║
// ║ MODULE: Marketing Digital — carga, abas, filtros e modal            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  deleteEntry, fetchEntries, fetchIntegrations, fetchMetaAds, fetchSummary, saveEntry, syncMeta,
} from './marketingDigital.api.js';
import { initBudget, showBudgetBox } from './marketingDigital.budget.js';
import { bindEls, CHANNELS, els, PLATFORMS, state } from './marketingDigital.config.js';
import {
  filteredRows, isApi, renderCampaigns, renderFilterOptions, renderPlatform, renderSummary,
} from './marketingDigital.render.js';
import { escapeHtml, periodRange, today } from './marketingDigital.utils.js';

const notify = {
  error: (msg) => (window.Alert?.error ? window.Alert.error('Marketing Digital', msg) : alert(msg)),
  success: (msg) => window.Alert?.success?.('Marketing Digital', msg),
};

// ═══════════════════════════════════════════════════════════════════
// PERÍODO
// ═══════════════════════════════════════════════════════════════════

function applyPreset() {
  const range = periodRange(els.fltPeriod.value);
  if (range) {
    els.fltDateFrom.value = range.date_from;
    els.fltDateTo.value = range.date_to;
  }
}

const currentPeriod = () => ({ date_from: els.fltDateFrom.value, date_to: els.fltDateTo.value });

// ═══════════════════════════════════════════════════════════════════
// CARGA
// ═══════════════════════════════════════════════════════════════════

async function loadSummary() {
  state.summary = await fetchSummary(currentPeriod());
  renderSummary();
}

async function loadPlatform() {
  state.rows = await fetchEntries(state.platform, currentPeriod());
  renderFilterOptions();
  renderPlatform();
}

async function reloadAll() {
  els.btnReload.disabled = true;
  state.ads.key = null; // período/dados mudaram: anúncios serão buscados de novo
  try {
    await Promise.all([loadSummary(), loadPlatform()]);
    if (state.expanded.size) loadAds();
  } catch (err) {
    console.error('[marketingDigital] carga:', err);
    notify.error(`Erro ao carregar os dados.\n${err.message}`);
  } finally {
    els.btnReload.disabled = false;
  }
}

// ═══════════════════════════════════════════════════════════════════
// INTEGRAÇÃO META (Marketing API)
// ═══════════════════════════════════════════════════════════════════

const META_LAST_SYNC_KEY = 'marketingDigital.meta.lastSync';
const AUTO_SYNC_HOURS = 6;

function renderSyncBox() {
  const configured = state.integrations.meta?.configured;
  els.syncBox.classList.toggle('hidden', state.platform !== 'meta-ads' || !configured);
  showBudgetBox(state.platform === 'meta-ads' && Boolean(configured));
  const last = Number(localStorage.getItem(META_LAST_SYNC_KEY) || 0);
  els.syncInfo.textContent = last
    ? `Última sincronização: ${new Date(last).toLocaleString('pt-BR')}`
    : 'Ainda não sincronizado neste computador';
}

/**
 * Importa os dados do Meta. Usa o período da tela; com "Todo o histórico"
 * (sem datas) o backend assume os últimos 30 dias.
 */
async function runMetaSync({ silent = false } = {}) {
  els.btnSyncMeta.disabled = true;
  els.btnSyncMeta.textContent = '⏳ Sincronizando...';
  try {
    const r = await syncMeta(currentPeriod());
    localStorage.setItem(META_LAST_SYNC_KEY, String(Date.now()));
    const l = r.leads || {};
    const leadsMsg = l.error
      ? `Leads → CRM não importados: ${l.error}`
      : `Leads → CRM: ${l.crmCreated || 0} cards criados${l.crmFailed ? `, ${l.crmFailed} com erro` : ''}.`;
    if (!silent) notify.success(`Meta sincronizado: ${r.inserted} novos, ${r.updated} atualizados (${r.since} a ${r.until}).\n${leadsMsg}`);
    else if (l.crmCreated) notify.success(`${l.crmCreated} lead(s) novo(s) do Meta enviados ao CRM.`);
    await reloadAll();
  } catch (err) {
    console.error('[marketingDigital] sync Meta:', err);
    if (!silent) notify.error(`Erro ao sincronizar com o Meta.\n${err.message}`);
  } finally {
    els.btnSyncMeta.disabled = false;
    els.btnSyncMeta.textContent = '🔄 Sincronizar com Meta';
    renderSyncBox();
  }
}

/** Sincroniza sozinho ao abrir a aba Meta se a última vez foi há mais de 6 h. */
function maybeAutoSyncMeta() {
  if (state.platform !== 'meta-ads' || !state.integrations.meta?.configured) return;
  const last = Number(localStorage.getItem(META_LAST_SYNC_KEY) || 0);
  if (Date.now() - last > AUTO_SYNC_HOURS * 3600 * 1000) runMetaSync({ silent: true });
}

async function loadIntegrations() {
  try {
    const r = await fetchIntegrations();
    state.integrations = { meta: r.meta || { configured: false } };
  } catch (err) {
    console.warn('[marketingDigital] integrações:', err.message);
  }
  renderSyncBox();
  renderCampaigns(); // mostra o ▸ dos anúncios quando o Meta está configurado
}

// ═══════════════════════════════════════════════════════════════════
// ANÚNCIOS (Meta) — abertos dentro da tabela "Por campanha"
// ═══════════════════════════════════════════════════════════════════

async function loadAds() {
  const period = currentPeriod();
  const key = JSON.stringify(period);
  if (state.ads.key === key && (state.ads.rows || state.ads.loading)) return;

  state.ads = { key, rows: null, loading: true, error: '' };
  renderCampaigns();
  try {
    const rows = await fetchMetaAds(period);
    if (state.ads.key !== key) return; // período mudou no meio
    state.ads = { key, rows, loading: false, error: '' };
  } catch (err) {
    console.error('[marketingDigital] anúncios Meta:', err);
    if (state.ads.key !== key) return;
    state.ads = { key: null, rows: null, loading: false, error: err.message };
  }
  renderCampaigns();
}

function toggleCampaign(name) {
  if (state.expanded.has(name)) state.expanded.delete(name);
  else state.expanded.add(name);
  renderCampaigns();
  if (state.expanded.size) loadAds();
}

function toggleAllCampaigns() {
  const names = [...els.campaignBody.querySelectorAll('tr[data-campaign]')].map((tr) => tr.dataset.campaign);
  const allOpen = names.length && names.every((n) => state.expanded.has(n));
  state.expanded = allOpen ? new Set() : new Set(names);
  renderCampaigns();
  if (state.expanded.size) loadAds();
}

// ═══════════════════════════════════════════════════════════════════
// ABAS
// ═══════════════════════════════════════════════════════════════════

async function selectTab(slug) {
  if (!PLATFORMS[slug] || slug === state.platform) return;
  state.platform = slug;

  els.mdTabs.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.platform === slug;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  els.fltCampaign.value = '';
  els.fltChannel.value = '';
  els.fltStatus.value = '';

  renderSyncBox();
  try {
    await loadPlatform();
  } catch (err) {
    notify.error(`Erro ao carregar ${PLATFORMS[slug].label}.\n${err.message}`);
  }
  maybeAutoSyncMeta();
}

// ═══════════════════════════════════════════════════════════════════
// MODAL
// ═══════════════════════════════════════════════════════════════════

function fillChannelOptions(slug, selected = '') {
  const options = Object.entries(CHANNELS[slug]);
  els.fChannel.innerHTML = options
    .map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('');
  els.fChannel.value = options.some(([v]) => v === selected) ? selected : options[0][0];
}

function fillCampaignList() {
  const names = [...new Set(state.rows.map((r) => r.campaignName))];
  els.campaignList.innerHTML = names.map((n) => `<option value="${escapeHtml(n)}"></option>`).join('');
}

function openModal(row = null) {
  state.editing = row;
  const slug = state.platform;

  els.entryModalTitle.textContent = row ? 'Editar lançamento' : `Novo lançamento — ${PLATFORMS[slug].label}`;
  els.btnDeleteEntry.classList.toggle('hidden', !row);

  els.fId.value = row?.id ?? '';
  els.fPlatform.value = slug;
  els.fPlatform.disabled = Boolean(row); // plataforma não muda na edição
  els.fCampaign.value = row?.campaignName ?? (els.fltCampaign.value || '');
  els.fDate.value = row?.date ?? today();
  fillChannelOptions(slug, row?.channel);
  els.fStatus.value = row?.status ?? 'ENABLED';
  els.fCost.value = row?.cost ?? 0;
  els.fImpressions.value = row?.impressions ?? 0;
  els.fReach.value = row?.reach ?? 0;
  els.fClicks.value = row?.clicks ?? 0;
  els.fLeads.value = row?.leads ?? 0;
  els.fConversations.value = row?.conversations ?? 0;
  els.fConversions.value = row?.conversions ?? 0;
  els.fConvValue.value = row?.convValue ?? 0;
  els.fNotes.value = row?.notes ?? '';
  fillCampaignList();

  els.entryModal.classList.add('is-open');
  els.entryModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setTimeout(() => els.fCampaign.focus(), 50);
}

function closeModal() {
  els.entryModal.classList.remove('is-open');
  els.entryModal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  state.editing = null;
}

function formPayload() {
  return {
    campaignName: els.fCampaign.value.trim(),
    date: els.fDate.value,
    channel: els.fChannel.value,
    status: els.fStatus.value,
    cost: els.fCost.value,
    impressions: els.fImpressions.value,
    reach: els.fReach.value,
    clicks: els.fClicks.value,
    leads: els.fLeads.value,
    conversations: els.fConversations.value,
    conversions: els.fConversions.value,
    convValue: els.fConvValue.value,
    notes: els.fNotes.value.trim(),
    source: 'manual',
  };
}

function validate(p) {
  if (!p.campaignName) return 'Informe o nome da campanha.';
  if (!p.date) return 'Informe a data.';
  const nums = ['cost', 'impressions', 'reach', 'clicks', 'leads', 'conversations', 'conversions', 'convValue'];
  if (nums.some((k) => Number(p[k] || 0) < 0)) return 'Os valores não podem ser negativos.';
  if (Number(p.clicks || 0) > Number(p.impressions || 0) && Number(p.impressions || 0) > 0) {
    return 'Cliques não podem ser maiores que impressões.';
  }
  return '';
}

async function onSubmit(event) {
  event.preventDefault();
  const payload = formPayload();
  const problem = validate(payload);
  if (problem) return notify.error(problem);

  const slug = els.fPlatform.value;
  els.btnSaveEntry.disabled = true;
  try {
    await saveEntry(slug, els.fId.value || null, payload);
    closeModal();
    notify.success('Lançamento salvo.');
    if (slug !== state.platform) {
      await selectTab(slug);
      await loadSummary();
    } else {
      await reloadAll();
    }
  } catch (err) {
    notify.error(`Erro ao salvar.\n${err.message}`);
  } finally {
    els.btnSaveEntry.disabled = false;
  }
}

async function removeEntry(id) {
  if (!id || !confirm('Deseja realmente excluir este lançamento?')) return;
  try {
    await deleteEntry(state.platform, id);
    closeModal();
    await reloadAll();
  } catch (err) {
    notify.error(`Erro ao excluir.\n${err.message}`);
  }
}

// ═══════════════════════════════════════════════════════════════════
// EVENTOS
// ═══════════════════════════════════════════════════════════════════

function bindEvents() {
  els.btnReload.addEventListener('click', reloadAll);
  els.btnNewEntry.addEventListener('click', () => openModal());
  els.btnSyncMeta.addEventListener('click', () => runMetaSync());
  els.btnToggleAds.addEventListener('click', toggleAllCampaigns);
  els.campaignBody.addEventListener('click', (e) => {
    if (e.target.closest('a')) return; // link de prévia do anúncio
    const tr = e.target.closest('tr[data-campaign]');
    if (tr) toggleCampaign(tr.dataset.campaign);
  });

  els.fltPeriod.addEventListener('change', () => {
    applyPreset();
    reloadAll();
  });
  [els.fltDateFrom, els.fltDateTo].forEach((input) => input.addEventListener('change', () => {
    els.fltPeriod.value = 'custom';
    reloadAll();
  }));

  els.mdTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab[data-platform]');
    if (tab) selectTab(tab.dataset.platform);
  });

  [els.fltCampaign, els.fltChannel, els.fltStatus].forEach((s) => s.addEventListener('change', renderPlatform));
  els.btnClearFilters.addEventListener('click', () => {
    els.fltCampaign.value = '';
    els.fltChannel.value = '';
    els.fltStatus.value = '';
    renderPlatform();
  });

  els.entriesBody.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    const tr = e.target.closest('tr[data-id]');
    const id = btn?.dataset.id || tr?.dataset.id;
    if (!id) return;
    const row = filteredRows().find((r) => String(r.id) === String(id));
    if (btn?.dataset.action === 'delete') removeEntry(id);
    else if (row && !isApi(row)) openModal(row);
  });

  els.fPlatform.addEventListener('change', () => fillChannelOptions(els.fPlatform.value));
  els.entryForm.addEventListener('submit', onSubmit);
  els.btnDeleteEntry.addEventListener('click', () => removeEntry(state.editing?.id));
  els.entryModal.querySelectorAll('[data-close-modal]').forEach((el) => el.addEventListener('click', closeModal));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.entryModal.classList.contains('is-open')) closeModal();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  bindEls();
  initBudget();
  applyPreset();
  bindEvents();
  reloadAll();
  loadIntegrations().then(maybeAutoSyncMeta);
});
