// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: public/marketingDigital/js/marketingDigital.budget.js         ║
// ║ Controle de gasto do Meta: orçamento por campanha/conjunto,         ║
// ║ pausar/ativar, teto diário e histórico de alterações.               ║
// ║ API: /api/marketing/meta-ads/budgets* (ads_management no token)     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { apiFetch } from '/public/includes/js/apiFetch.js';
import { API } from './marketingDigital.config.js';
import { escapeHtml, fmtMoney } from './marketingDigital.utils.js';

const $ = (id) => document.getElementById(id);
const el = {};

const budget = {
  data: null,     // { account, campaigns, settings, activeDailyTotal }
  editing: null,  // item aberto no modal
  loaded: false,
  filter: { campaign: '', status: '' }, // Campanha/Status aplicados na aba Meta
};

// Status da tela (lançamentos) → status do Meta (orçamentos)
const FILTER_STATUS = { ENABLED: 'ACTIVE', PAUSED: 'PAUSED' };

function matchStatus(item) {
  const s = budget.filter.status;
  if (!s) return true;
  const want = FILTER_STATUS[s];
  return want ? item.status === want : !['ACTIVE', 'PAUSED'].includes(item.status);
}

/** Aplica os filtros Campanha/Status da aba na tabela de orçamentos. */
export function setBudgetFilter({ campaign = '', status = '' } = {}) {
  budget.filter = { campaign, status };
  if (budget.data) renderTable();
}

const notify = {
  error: (msg) => (window.Alert?.error ? window.Alert.error('Marketing Digital', msg) : alert(msg)),
  success: (msg) => window.Alert?.success?.('Marketing Digital', msg),
};

async function call(url, options = {}) {
  const json = await apiFetch(url, options);
  if (json?.ok === false) throw new Error(json.error || 'Erro na API.');
  return json;
}

const ACCOUNT_STATUS = {
  1: 'Ativa', 2: 'Desativada', 3: 'Pagamento pendente', 7: 'Em análise de risco',
  8: 'Pagamento pendente', 9: 'Em período de carência', 100: 'Encerramento pendente', 101: 'Encerrada',
};

const STATUS = { ACTIVE: ['Ativa', 'ENABLED'], PAUSED: ['Pausada', 'PAUSED'] };

const statusBadge = (s) => {
  const [label, css] = STATUS[s] || [s, 'REMOVED'];
  return `<span class="md-status md-status--${css}">${escapeHtml(label)}</span>`;
};

const card = (label, value, hint = '', warn = false) => `
  <div class="md-card${warn ? ' md-card--warn' : ''}">
    <div class="md-card__label">${label}</div>
    <div class="md-card__value">${value}</div>
    ${hint ? `<div class="md-card__hint">${hint}</div>` : ''}
  </div>`;

const ACTIONS = {
  DAILY_BUDGET: 'Orçamento diário',
  LIFETIME_BUDGET: 'Orçamento vitalício',
  ACTIVATE: 'Ativar',
  PAUSE: 'Pausar',
  DAILY_CAP: 'Teto diário',
};

/** Mesma conta do backend: diários ligados (campanha com orçamento ou conjuntos ligados). */
function dailyTotal(campaigns, patch = null) {
  const view = (o) => (patch && o.id === patch.id
    ? { ...o, status: patch.status ?? o.status, budget: patch.budget ?? o.budget }
    : o);
  const daily = (o) => (o.budgetType === 'DAILY' ? Number(o.budget) || 0 : 0);
  let total = 0;
  for (const raw of campaigns) {
    const c = view(raw);
    if (c.status !== 'ACTIVE') continue;
    if (c.budgetType) total += daily(c);
    else (c.adsets || []).map(view).filter((a) => a.status === 'ACTIVE').forEach((a) => { total += daily(a); });
  }
  return Math.round(total * 100) / 100;
}

function findItem(id) {
  for (const c of budget.data?.campaigns || []) {
    if (c.id === id) return c;
    const a = (c.adsets || []).find((x) => x.id === id);
    if (a) return a;
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════
// RENDER
// ═══════════════════════════════════════════════════════════════════

function showError(msg) {
  el.budgetError.textContent = msg || '';
  el.budgetError.classList.toggle('hidden', !msg);
}

function renderAccount() {
  const { account, settings, campaigns } = budget.data;
  const total = dailyTotal(campaigns);
  const spentToday = campaigns.reduce((s, c) => s + (Number(c.spendToday) || 0), 0);
  const cap = settings.dailyCap;
  const accountOk = Number(account.status) === 1;

  el.budgetAccount.innerHTML = [
    card('Conta', escapeHtml(ACCOUNT_STATUS[account.status] || `Status ${account.status}`),
      escapeHtml(account.name || account.id), !accountOk),
    card('Gasto hoje', fmtMoney(spentToday)),
    card('Orçamentos diários ligados', fmtMoney(total), cap ? `Teto: ${fmtMoney(cap)}` : 'Sem teto definido', cap && total > cap),
    card('Limite de gastos da conta', account.spendCap ? fmtMoney(account.spendCap) : '—',
      account.spendCap ? `Já gasto: ${fmtMoney(account.amountSpent)}` : 'Definido no Gerenciador de Anúncios'),
  ].join('');

  el.fDailyCap.value = cap ?? '';
}

function actionButtons(item) {
  const btns = [];
  if (item.budgetType) {
    btns.push(`<button type="button" class="btn btn-secondary btn-sm" data-budget-action="edit" data-id="${item.id}">✏️ Orçamento</button>`);
  }
  if (item.status === 'ACTIVE') {
    btns.push(`<button type="button" class="btn btn-secondary btn-sm" data-budget-action="pause" data-id="${item.id}">⏸️ Pausar</button>`);
  } else if (item.status === 'PAUSED') {
    btns.push(`<button type="button" class="btn btn-secondary btn-sm" data-budget-action="activate" data-id="${item.id}">▶️ Ativar</button>`);
  }
  return btns.join('');
}

function itemRow(item, isAdset = false) {
  const type = item.budgetType === 'DAILY' ? 'Diário'
    : item.budgetType === 'LIFETIME' ? 'Vitalício'
      : 'Nos conjuntos';
  return `
    <tr class="${isAdset ? 'md-adset' : ''}">
      <td>${isAdset ? '↳ ' : ''}${escapeHtml(item.name)}</td>
      <td>${statusBadge(item.status)}</td>
      <td>${type}</td>
      <td class="md-num">${item.budget != null ? fmtMoney(item.budget) : '—'}</td>
      <td class="md-num">${item.budgetType === 'LIFETIME' && item.budgetRemaining != null ? fmtMoney(item.budgetRemaining) : '—'}</td>
      <td class="md-num">${fmtMoney(item.spendToday)}</td>
      <td class="md-actions">${actionButtons(item)}</td>
    </tr>`;
}

function renderTable() {
  const rows = budget.data.campaigns;
  if (!rows.length) {
    el.budgetBody.innerHTML = '<tr><td colspan="7" class="md-empty">Nenhuma campanha na conta.</td></tr>';
    return;
  }
  const { campaign } = budget.filter;
  const visible = rows.filter((c) => (!campaign || c.name === campaign) && matchStatus(c));
  if (!visible.length) {
    el.budgetBody.innerHTML = '<tr><td colspan="7" class="md-empty">Nenhuma campanha com esses filtros.</td></tr>';
    return;
  }
  // Ativas primeiro
  const sorted = [...visible].sort((a, b) => (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1));
  el.budgetBody.innerHTML = sorted
    .map((c) => itemRow(c) + (c.adsets || []).filter(matchStatus).map((a) => itemRow(a, true)).join(''))
    .join('');
}

async function loadLog() {
  try {
    const { rows } = await call(`${API}/meta-ads/budget-log`);
    el.budgetLogBody.innerHTML = rows.length
      ? rows.map((r) => `
        <tr>
          <td>${new Date(r.createdAt).toLocaleString('pt-BR')}</td>
          <td>${escapeHtml(r.userName || (r.userId ? `#${r.userId}` : ''))}</td>
          <td>${escapeHtml(r.objectName || r.objectId)}</td>
          <td>${escapeHtml(ACTIONS[r.action] || r.action)}: ${escapeHtml(r.oldValue || '—')} → ${escapeHtml(r.newValue || '—')}</td>
          <td>${r.ok ? '✅' : `❌ ${escapeHtml(r.error || '')}`}</td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="md-empty">Nenhuma alteração ainda.</td></tr>';
  } catch (err) {
    el.budgetLogBody.innerHTML = `<tr><td colspan="5" class="md-empty">${escapeHtml(err.message)}</td></tr>`;
  }
}

export async function loadBudgets() {
  el.btnReloadBudgets.disabled = true;
  showError('');
  try {
    budget.data = await call(`${API}/meta-ads/budgets`);
    budget.loaded = true;
    renderAccount();
    renderTable();
  } catch (err) {
    console.error('[marketingDigital] orçamentos:', err);
    const perm = /permission|permiss|ads_management|\(#200\)|\(#10\)/i.test(err.message)
      ? '\nO token do Meta precisa da permissão ads_management para ver e alterar orçamentos.'
      : '';
    showError(`Não foi possível carregar os orçamentos do Meta.\n${err.message}${perm}`);
    el.budgetBody.innerHTML = '<tr><td colspan="7" class="md-empty">—</td></tr>';
  } finally {
    el.btnReloadBudgets.disabled = false;
  }
  loadLog();
}

// ═══════════════════════════════════════════════════════════════════
// AÇÕES
// ═══════════════════════════════════════════════════════════════════

function capWarning(patch) {
  const cap = budget.data.settings.dailyCap;
  const current = dailyTotal(budget.data.campaigns);
  const projected = dailyTotal(budget.data.campaigns, patch);
  const blocked = Boolean(cap && projected > cap && projected > current);
  const text = `Orçamentos diários ligados: ${fmtMoney(current)} → ${fmtMoney(projected)}`
    + (cap ? ` (teto ${fmtMoney(cap)})` : '')
    + (blocked ? '\n⛔ Passa do teto diário: o ERP vai bloquear.' : '');
  return { blocked, text };
}

function openBudgetModal(item) {
  budget.editing = item;
  const kind = item.budgetType === 'DAILY' ? 'diário' : 'vitalício (total da campanha)';
  el.budgetModalTitle.textContent = item.level === 'adset' ? 'Orçamento do conjunto' : 'Orçamento da campanha';
  el.budgetModalInfo.innerHTML = `<strong>${escapeHtml(item.name)}</strong><br>Orçamento ${kind} atual: <strong>${fmtMoney(item.budget)}</strong>`;
  el.budgetValueLabel.textContent = `Novo orçamento ${item.budgetType === 'DAILY' ? 'diário' : 'vitalício'} (R$) *`;
  el.fBudgetValue.value = item.budget ?? '';
  updatePreview();
  el.budgetModal.classList.add('is-open');
  el.budgetModal.setAttribute('aria-hidden', 'false');
  setTimeout(() => el.fBudgetValue.focus(), 50);
}

function closeBudgetModal() {
  el.budgetModal.classList.remove('is-open');
  el.budgetModal.setAttribute('aria-hidden', 'true');
  budget.editing = null;
}

function updatePreview() {
  const item = budget.editing;
  if (!item) return;
  const value = Number(el.fBudgetValue.value);
  if (item.budgetType !== 'DAILY' || !(value > 0)) {
    el.budgetModalPreview.textContent = item.budgetType === 'LIFETIME'
      ? 'Orçamento vitalício: o Meta distribui o valor até a data de término.'
      : '';
    el.budgetModalPreview.classList.remove('is-blocked');
    return;
  }
  const w = capWarning({ id: item.id, budget: value });
  el.budgetModalPreview.textContent = w.text;
  el.budgetModalPreview.classList.toggle('is-blocked', w.blocked);
}

async function submitBudget(event) {
  event.preventDefault();
  const item = budget.editing;
  const value = Number(el.fBudgetValue.value);
  if (!item) return;
  if (!(value > 0)) return notify.error('Informe um orçamento maior que zero.');
  if (Math.abs(value - Number(item.budget)) < 0.005) return closeBudgetModal();

  // Aumento grande pede uma confirmação a mais
  if (value > Number(item.budget) * 2
    && !confirm(`O orçamento vai de ${fmtMoney(item.budget)} para ${fmtMoney(value)} (mais que o dobro). Confirmar?`)) return;

  el.btnConfirmBudget.disabled = true;
  try {
    await call(`${API}/meta-ads/budgets/${encodeURIComponent(item.id)}`, {
      method: 'PUT', body: JSON.stringify({ budget: value }),
    });
    closeBudgetModal();
    notify.success(`Orçamento de "${item.name}" alterado para ${fmtMoney(value)} no Meta.`);
    await loadBudgets();
  } catch (err) {
    notify.error(`Não foi alterado.\n${err.message}`);
    loadLog();
  } finally {
    el.btnConfirmBudget.disabled = false;
  }
}

async function changeStatus(item, status) {
  const verb = status === 'ACTIVE' ? 'ATIVAR' : 'PAUSAR';
  let msg = `${verb} "${item.name}" no Meta?`;
  if (status === 'ACTIVE') {
    const w = capWarning({ id: item.id, status });
    if (w.blocked) return notify.error(`Não dá para ativar: passa do teto diário.\n${w.text}`);
    msg += `\n\n${w.text}\nA campanha volta a gastar dinheiro.`;
  }
  if (!confirm(msg)) return;
  try {
    await call(`${API}/meta-ads/budgets/${encodeURIComponent(item.id)}/status`, {
      method: 'POST', body: JSON.stringify({ status }),
    });
    notify.success(`"${item.name}" ${status === 'ACTIVE' ? 'ativada' : 'pausada'} no Meta.`);
    await loadBudgets();
  } catch (err) {
    notify.error(`Não foi alterado.\n${err.message}`);
    loadLog();
  }
}

async function saveCap() {
  const raw = el.fDailyCap.value.trim();
  const cap = raw === '' ? null : Number(raw);
  if (cap != null && !(cap >= 0)) return notify.error('Teto inválido.');
  el.btnSaveCap.disabled = true;
  try {
    const r = await call(`${API}/meta-ads/budget-settings`, {
      method: 'PUT', body: JSON.stringify({ dailyCap: cap }),
    });
    if (budget.data) {
      budget.data.settings = r.settings;
      renderAccount();
    }
    notify.success(r.settings.dailyCap ? `Teto diário salvo: ${fmtMoney(r.settings.dailyCap)}.` : 'Teto diário removido.');
    loadLog();
  } catch (err) {
    notify.error(`Erro ao salvar o teto.\n${err.message}`);
  } finally {
    el.btnSaveCap.disabled = false;
  }
}

// ═══════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════

/** Mostra a seção só na aba Meta com a integração configurada; carrega na 1ª vez. */
export function showBudgetBox(visible) {
  el.budgetBox.classList.toggle('hidden', !visible);
  if (visible && !budget.loaded) loadBudgets();
}

export function initBudget() {
  [
    'budgetBox', 'btnReloadBudgets', 'budgetAccount', 'fDailyCap', 'btnSaveCap', 'budgetError',
    'budgetBody', 'budgetLogBody', 'budgetModal', 'budgetModalTitle', 'budgetForm', 'budgetModalInfo',
    'budgetValueLabel', 'fBudgetValue', 'budgetModalPreview', 'btnConfirmBudget',
  ].forEach((id) => { el[id] = $(id); });

  el.btnReloadBudgets.addEventListener('click', loadBudgets);
  el.btnSaveCap.addEventListener('click', saveCap);
  el.budgetForm.addEventListener('submit', submitBudget);
  el.fBudgetValue.addEventListener('input', updatePreview);
  el.budgetModal.querySelectorAll('[data-close-budget]').forEach((x) => x.addEventListener('click', closeBudgetModal));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.budgetModal.classList.contains('is-open')) closeBudgetModal();
  });

  el.budgetBody.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-budget-action]');
    if (!btn) return;
    const item = findItem(btn.dataset.id);
    if (!item) return;
    if (btn.dataset.budgetAction === 'edit') openBudgetModal(item);
    else if (btn.dataset.budgetAction === 'pause') changeStatus(item, 'PAUSED');
    else if (btn.dataset.budgetAction === 'activate') changeStatus(item, 'ACTIVE');
  });
}
