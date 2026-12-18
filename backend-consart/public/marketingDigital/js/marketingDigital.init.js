// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.init.js           ║
// ║ MODULE: Marketing Digital — carga, abas, filtros e modal            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  deleteEntry, disconnectGoogle, fetchEntries, fetchIntegrations, fetchMetaAds, fetchSummary, saveEntry,
  startGoogleOauth, syncGoogle, syncMeta,
} from './marketingDigital.api.js';
import { initBudget, setBudgetFilter, showBudgetBox } from './marketingDigital.budget.js';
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
// FILTROS DA ABA (Campanha / Canal / Status) — valem só depois do Aplicar
// ═══════════════════════════════════════════════════════════════════

/** Destaca o Aplicar quando os selects estão diferentes do que está na tela. */
function markPendingFilters() {
  const f = state.filters;
  const pending = els.fltCampaign.value !== f.campaign
    || els.fltChannel.value !== f.channel
    || els.fltStatus.value !== f.status;
  els.btnApplyFilters.classList.toggle('btn-primary', pending);
  els.btnApplyFilters.classList.toggle('btn-secondary', !pending);
}

function applyFilters() {
  state.filters = {
    campaign: els.fltCampaign.value,
    channel: els.fltChannel.value,
    status: els.fltStatus.value,
  };
  setBudgetFilter({ campaign: state.filters.campaign, status: state.filters.status });
  renderPlatform();
  markPendingFilters();
}

function clearFilters({ render = true } = {}) {
  els.fltCampaign.value = '';
  els.fltChannel.value = '';
  els.fltStatus.value = '';
  if (render) applyFilters();
  else {
    state.filters = { campaign: '', channel: '', status: '' };
    setBudgetFilter();
    markPendingFilters();
  }
}

// ═══════════════════════════════════════════════════════════════════
// INTEGRAÇÃO META (Marketing API)
// ═══════════════════════════════════════════════════════════════════

const META_LAST_SYNC_KEY = 'marketingDigital.meta.lastSync';
const GOOGLE_LAST_SYNC_KEY = 'marketingDigital.google.lastSync';
const AUTO_SYNC_HOURS = 6;

function renderSyncBox() {
  const meta = state.platform === 'meta-ads';
  const google = state.platform === 'google-ads';
  const metaOn = Boolean(state.integrations.meta?.configured);
  const g = state.integrations.google || {};

  // Google: mostra a caixa quando o app OAuth existe (para conectar) ou já conectado
  const googleVisible = google && (g.appConfigured || g.connected);
  // Meta sem token no servidor: mostra o aviso em vez de esconder a caixa,
  // senão a tela fica parada sem dizer que a importação não roda mais.
  els.syncBox.classList.toggle('hidden', !(meta || googleVisible));
  els.btnSyncMeta.classList.toggle('hidden', !(meta && metaOn));
  els.btnSyncGoogle.classList.toggle('hidden', !(google && g.configured));
  els.btnConnectGoogle.classList.toggle('hidden', !(google && g.appConfigured && !g.connected));
  els.btnDisconnectGoogle.classList.toggle('hidden', !(google && g.connected && g.via === 'erp'));
  showBudgetBox(meta && metaOn);
  renderGoogleSetup();

  const key = google ? GOOGLE_LAST_SYNC_KEY : META_LAST_SYNC_KEY;
  const last = Number(localStorage.getItem(key) || 0);
  let info = last
    ? `Última sincronização: ${new Date(last).toLocaleString('pt-BR')}`
    : 'Ainda não sincronizado neste computador';
  if (google && g.connected && !g.configured) info = 'Conta Google conectada';
  if (google && !g.connected) info = 'Conta Google não conectada';
  if (google && g.email) info += ` · ${g.email}`;
  if (meta && !metaOn) {
    info = '⚠ Integração com o Meta desligada no servidor: campanhas novas e gastos não são importados. Rode o workflow "Configurar Meta Ads (Cloud Run)" no GitHub.';
  }
  els.syncInfo.textContent = info;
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

// ═══════════════════════════════════════════════════════════════════
// INTEGRAÇÃO GOOGLE ADS (OAuth + Google Ads API)
// ═══════════════════════════════════════════════════════════════════

/** Endereço de retorno do login Google, no mesmo endereço em que o ERP está aberto. */
function googleRedirectUri() {
  const g = state.integrations.google || {};
  if (g.fixedRedirectUri) return g.fixedRedirectUri;
  // '' ou '/consart': vem do servidor; o endereço da tela nem sempre tem /public/
  const path = window.location.pathname;
  const base = typeof g.basePath === 'string' ? g.basePath : (path.includes('/public/') ? path.split('/public/')[0] : '');
  return `${window.location.origin}${base}${g.callbackPath || '/api/marketing/google-ads/oauth/callback'}`;
}

const GOOGLE_VAR_LABELS = {
  GOOGLE_ADS_CLIENT_ID: 'ID do cliente OAuth',
  GOOGLE_ADS_CLIENT_SECRET: 'chave secreta do cliente OAuth',
  GOOGLE_ADS_CUSTOMER_ID: 'ID da conta de anúncios',
};

/** Aviso do que falta para a integração funcionar (só na aba Google). */
function renderGoogleSetup() {
  const g = state.integrations.google;
  if (state.platform !== 'google-ads' || !g || g.configured) {
    els.googleSetup.classList.add('hidden');
    return;
  }
  const missing = (g.missing || []).map((v) => `<li>${escapeHtml(GOOGLE_VAR_LABELS[v] || v)} (<code>${escapeHtml(v)}</code>)</li>`);
  const parts = ['<strong>Integração com o Google Ads ainda não está completa.</strong>'];
  if (missing.length) parts.push(`Falta cadastrar no servidor:<ul>${missing.join('')}</ul>`);
  if (g.appConfigured) {
    parts.push(`No cliente OAuth do Google Cloud, cadastre este URI de redirecionamento autorizado:<br><code>${escapeHtml(googleRedirectUri())}</code>`);
    if (!g.connected) parts.push('Depois clique em <strong>🔗 Conectar conta Google</strong> e entre com a conta que administra o Google Ads.');
  }
  els.googleSetup.innerHTML = parts.join('<br>');
  els.googleSetup.classList.remove('hidden');
}

async function connectGoogle() {
  els.btnConnectGoogle.disabled = true;
  try {
    const returnTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
    const r = await startGoogleOauth(googleRedirectUri(), returnTo);
    window.location.href = r.url;
  } catch (err) {
    els.btnConnectGoogle.disabled = false;
    notify.error(`Não foi possível iniciar a conexão com o Google.\n${err.message}`);
  }
}

async function disconnectGoogleAccount() {
  if (!confirm('Desconectar a conta Google? A sincronização do Google Ads para até conectar de novo.')) return;
  try {
    await disconnectGoogle();
    localStorage.removeItem(GOOGLE_LAST_SYNC_KEY);
    await loadIntegrations();
  } catch (err) {
    notify.error(`Erro ao desconectar.\n${err.message}`);
  }
}

async function runGoogleSync({ silent = false } = {}) {
  els.btnSyncGoogle.disabled = true;
  els.btnSyncGoogle.textContent = '⏳ Sincronizando...';
  try {
    const r = await syncGoogle(currentPeriod());
    localStorage.setItem(GOOGLE_LAST_SYNC_KEY, String(Date.now()));
    if (!silent) notify.success(`Google Ads sincronizado: ${r.inserted} novos, ${r.updated} atualizados (${r.since} a ${r.until}).`);
    await reloadAll();
  } catch (err) {
    console.error('[marketingDigital] sync Google:', err);
    if (!silent) notify.error(`Erro ao sincronizar com o Google Ads.\n${err.message}`);
  } finally {
    els.btnSyncGoogle.disabled = false;
    els.btnSyncGoogle.textContent = '🔄 Sincronizar com Google Ads';
    renderSyncBox();
  }
}

/** Sincroniza sozinho ao abrir a aba da plataforma se a última vez foi há mais de 6 h. */
function maybeAutoSync() {
  maybeAutoSyncMeta();
  if (state.platform !== 'google-ads' || !state.integrations.google?.configured) return;
  const last = Number(localStorage.getItem(GOOGLE_LAST_SYNC_KEY) || 0);
  if (Date.now() - last > AUTO_SYNC_HOURS * 3600 * 1000) runGoogleSync({ silent: true });
}

/** Volta do login Google (?google=connected): avisa, sincroniza e limpa a URL. */
function handleGoogleReturn() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('google') !== 'connected') return false;
  params.delete('google');
  const qs = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  notify.success('Conta Google conectada.');
  return true;
}

async function loadIntegrations() {
  try {
    const r = await fetchIntegrations();
    state.integrations = { meta: r.meta || { configured: false }, google: r.google || null };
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

  clearFilters({ render: false });

  renderSyncBox();
  try {
    await loadPlatform();
  } catch (err) {
    notify.error(`Erro ao carregar ${PLATFORMS[slug].label}.\n${err.message}`);
  }
  maybeAutoSync();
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
  els.btnSyncGoogle.addEventListener('click', () => runGoogleSync());
  els.btnConnectGoogle.addEventListener('click', connectGoogle);
  els.btnDisconnectGoogle.addEventListener('click', disconnectGoogleAccount);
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

  els.btnApplyFilters.addEventListener('click', applyFilters);
  els.btnClearFilters.addEventListener('click', () => clearFilters());
  [els.fltCampaign, els.fltChannel, els.fltStatus].forEach((s) => s.addEventListener('change', markPendingFilters));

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

// ═══════════════════════════════════════════════════════════════════
// PLATAFORMA FIXA (?plataforma=google-ads | meta-ads | linkedin-ads)
// Cada item do menu Marketing abre a tela já na sua plataforma, sem as
// abas e com o resumo só daquela plataforma. Sem o parâmetro, a tela
// continua como visão geral (todas as plataformas).
// ═══════════════════════════════════════════════════════════════════

function applyFocusFromUrl() {
  const slug = new URLSearchParams(window.location.search).get('plataforma');
  if (!PLATFORMS[slug]) return;
  state.focus = slug;
  state.platform = slug;
  els.mdTabs.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.platform === slug;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  els.mdTabs.classList.add('hidden');
  document.body.classList.add('md-focus');
  const { label, icon } = PLATFORMS[slug];
  const h1 = document.querySelector('.md-header h1');
  if (h1) h1.textContent = `${icon} ${label}`;
  const sub = document.querySelector('.md-header p');
  if (sub) sub.textContent = `Investimento e resultados das campanhas no ${label}.`;
  document.title = `CONSART ERP | ${label}`;
}

document.addEventListener('DOMContentLoaded', () => {
  bindEls();
  applyFocusFromUrl();
  initBudget();
  applyPreset();
  bindEvents();
  const backFromGoogle = handleGoogleReturn();
  reloadAll();
  if (backFromGoogle && !state.focus) selectTab('google-ads');
  loadIntegrations().then(() => {
    if (backFromGoogle && state.integrations.google?.configured) runGoogleSync({ silent: false });
    else maybeAutoSync();
  });
});
