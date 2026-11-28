// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.init.js           ║
// ║ MODULE: Marketing Digital — carga, abas, filtros e modal            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { deleteEntry, fetchEntries, fetchSummary, saveEntry } from './marketingDigital.api.js';
import { bindEls, CHANNELS, els, PLATFORMS, state } from './marketingDigital.config.js';
import { filteredRows, renderFilterOptions, renderPlatform, renderSummary } from './marketingDigital.render.js';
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
  try {
    await Promise.all([loadSummary(), loadPlatform()]);
  } catch (err) {
    console.error('[marketingDigital] carga:', err);
    notify.error(`Erro ao carregar os dados.\n${err.message}`);
  } finally {
    els.btnReload.disabled = false;
  }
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

  try {
    await loadPlatform();
  } catch (err) {
    notify.error(`Erro ao carregar ${PLATFORMS[slug].label}.\n${err.message}`);
  }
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
    conversions: els.fConversions.value,
    convValue: els.fConvValue.value,
    notes: els.fNotes.value.trim(),
    source: 'manual',
  };
}

function validate(p) {
  if (!p.campaignName) return 'Informe o nome da campanha.';
  if (!p.date) return 'Informe a data.';
  const nums = ['cost', 'impressions', 'reach', 'clicks', 'leads', 'conversions', 'convValue'];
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
    else if (row) openModal(row);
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
  applyPreset();
  bindEvents();
  reloadAll();
});
