// ╔════════════════════════════════════════════════════════════════════╗
// ║ payrollCharges.js — Encargos e Rescisões (CONSART ERP | ESM)       ║
// ║ Aba "Encargos do mês" + aba "Rescisão" + modal de tabelas          ║
// ║ + modal "Gerar contas a pagar" (guias/salários → Contas a Pagar)   ║
// ║ + modal "Plano de Contas" (conta contábil de cada despesa)         ║
// ║ API: /api/payroll-charges                                          ║
// ╚════════════════════════════════════════════════════════════════════╝

'use strict';

import { apiFetch, getAuthToken } from '/public/includes/js/apiFetch.js';
import { Modal } from '/public/includes/js/modal.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { openSuppliersModalSearch } from '/public/modalsSearch/suppliersModalSearch.js';
import { openChartAccountsModalSearch } from '/public/modalsSearch/chartAccountsModalSearch.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const API = '/api/payroll-charges';
const $ = (selector) => document.querySelector(selector);

const state = {
  view: 'month',
  options: null,
  employees: [],
  month: null,
  termInput: null,
  termResult: null,
  savedId: null,
  payables: null,
  accounts: [],
};

// ─────────────────────────────────────────────────────────────────────
// Utilitários
// ─────────────────────────────────────────────────────────────────────

function money(value) {
  return Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// Avisos e confirmações no modal central (centerAlertModal), no lugar dos diálogos do navegador
const NOTIFY_TITLES = { error: 'Erro', warning: 'Atenção', success: 'Concluído', info: 'Aviso' };

function notify(message, variant = 'error', title = NOTIFY_TITLES[variant]) {
  return showCenterModal({ variant, title, message: esc(message).replace(/\n/g, '<br>') });
}

async function ask(message, { title = 'Confirmar', okText = 'Confirmar' } = {}) {
  const ok = await showCenterModal({
    variant: 'warning',
    title,
    message: esc(message).replace(/\n/g, '<br>'),
    okText,
    closeText: 'Cancelar',
  });
  return ok === true;
}

function dateBR(value) {
  const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}

function dateTimeBR(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function pill(label, value, color) {
  return `<div class="pc-pill pc-pill--${color}"><small>${esc(label)}</small><b>R$ ${money(value)}</b></div>`;
}

/** Baixa um arquivo (PDF/Excel) com o token do usuário. */
async function download(url, options = {}, fallbackName = 'arquivo') {
  try {
    const token = getAuthToken();
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, { ...options, headers, credentials: 'include', cache: 'no-store' });
    if (!response.ok) {
      const json = await response.json().catch(() => null);
      throw new Error(json?.error || `HTTP ${response.status}`);
    }
    const disposition = response.headers.get('content-disposition') || '';
    const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || fallbackName;
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } catch (error) {
    console.error('[payrollCharges] download:', error);
    notify(`Erro ao gerar o arquivo: ${error.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Abas
// ─────────────────────────────────────────────────────────────────────

function setView(view) {
  state.view = view;
  document.body.dataset.pcView = view;
  document.querySelectorAll('[data-pc-tab]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.pcTab === view);
  });
  if (view === 'termination') loadSaved();
}

// ─────────────────────────────────────────────────────────────────────
// Opções (regimes, motivos, avisos, tabelas)
// ─────────────────────────────────────────────────────────────────────

async function loadOptions() {
  const json = await apiFetch(`${API}/options`);
  state.options = json.data;
  const { regimes, reasons, settings } = state.options;

  $('#pc-regime').innerHTML = Object.entries(regimes)
    .map(([key, label]) => `<option value="${key}">${esc(label)}</option>`).join('');
  $('#pc-reason').innerHTML = Object.entries(reasons)
    .map(([key, label]) => `<option value="${key}">${esc(label)}</option>`).join('');
  fillSettings(settings);
  updateNoticeOptions();
}

function fillSettings(settings) {
  $('#pc-regime').value = settings.regime;
  $('#pc-rat').value = Number(settings.rat_fap_rate);
  $('#pc-third').value = Number(settings.third_rate);
  syncRateInputs();
}

function syncRateInputs() {
  const regime = $('#pc-regime').value;
  $('#pc-rat').disabled = regime === 'SIMPLES';
  $('#pc-third').disabled = regime === 'SIMPLES' || regime === 'SIMPLES_ANEXO_IV';
}

async function saveSettings() {
  try {
    const json = await apiFetch(`${API}/settings`, {
      method: 'PUT',
      body: JSON.stringify({
        regime: $('#pc-regime').value,
        rat_fap_rate: $('#pc-rat').value,
        third_rate: $('#pc-third').value,
      }),
    });
    state.options.settings = json.data;
    syncRateInputs();
    loadMonth();
    if (state.termResult) calculate();
  } catch (error) {
    notify(`Erro ao salvar as alíquotas: ${error.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Aba 1 — Encargos do mês
// ─────────────────────────────────────────────────────────────────────

const MONTH_COLS = ['gross', 'dependents', 'inss', 'irrf', 'net', 'fgts', 'patronal', 'rat_third',
  'prov_13', 'prov_vacation', 'prov_charges', 'benefits', 'total_cost'];

function monthQuery() {
  const params = new URLSearchParams({ competence: $('#pc-competence').value });
  if ($('#pc-department').value) params.set('department', $('#pc-department').value);
  return params.toString();
}

async function loadMonth() {
  if (!$('#pc-competence').value) return;
  const body = $('#pc-month-body');
  try {
    const json = await apiFetch(`${API}/month?${monthQuery()}`);
    state.month = json.data;
    renderDepartments(json.data.departments);
    renderMonth(json.data);
  } catch (error) {
    console.error('[payrollCharges] month:', error);
    body.innerHTML = `<tr><td colspan="14" class="pc-empty">Erro ao carregar: ${esc(error.message)}</td></tr>`;
    $('#pc-month-foot').innerHTML = '';
    $('#pc-month-pills').innerHTML = '';
  }
}

function renderDepartments(list) {
  const select = $('#pc-department');
  const current = select.value;
  select.innerHTML = '<option value="">Todos</option>'
    + list.map((dep) => `<option value="${esc(dep)}">${esc(dep)}</option>`).join('');
  select.value = list.includes(current) ? current : '';
}

function cell(key, value) {
  if (key === 'dependents') return `<td class="num">${Number(value || 0)}</td>`;
  if (key === 'total_cost') return `<td class="num"><b>${money(value)}</b></td>`;
  return `<td class="num">${money(value)}</td>`;
}

function renderMonth(data) {
  const body = $('#pc-month-body');
  if (!data.rows.length) {
    body.innerHTML = '<tr><td colspan="14" class="pc-empty">Nenhum colaborador ativo nesta competência.</td></tr>';
  } else {
    body.innerHTML = data.rows.map((row) => `
      <tr class="${row.warnings.length ? 'pc-row--warn' : ''}">
        <td class="pc-col-name"><span class="pc-name">${esc(row.full_name)}${row.days < 30 ? ` <span class="pc-days">(${row.days} dias)</span>` : ''}</span>
          <span class="pc-role">${esc(row.position || '—')}</span>
          ${row.warnings.map((w) => `<span class="pc-warn">⚠ ${esc(w)}</span>`).join('')}</td>
        ${MONTH_COLS.map((key) => cell(key, row[key])).join('')}
      </tr>`).join('');
  }

  $('#pc-month-foot').innerHTML = `
    <tr><td>Total (${data.rows.length})</td>${MONTH_COLS.map((key) => cell(key, data.totals[key])).join('')}</tr>`;

  const g = data.guides;
  $('#pc-month-pills').innerHTML = [
    pill('Guia DCTFWeb — INSS (segurados + patronal + RAT + terceiros)', g.inss, 'blue'),
    pill('Guia FGTS Digital', g.fgts, 'blue'),
    pill('DARF IRRF (cód. 0561)', g.irrf, 'blue'),
    pill('Folha líquida a pagar', g.net_payroll, 'green'),
    pill('Custo total da folha', g.total_cost, 'red'),
  ].join('');

  $('#pc-month-note').textContent = `Tabelas INSS/IRRF de ${data.table_year}. `
    + 'Valores calculados a partir do cadastro de Colaboradores (salário base, admissão, dependentes, benefícios). '
    + 'Custo total inclui FGTS e INSS patronal sobre as provisões. Estimativa gerencial: não substitui a folha do contador.';
}

// ─────────────────────────────────────────────────────────────────────
// Aba 2 — Rescisão
// ─────────────────────────────────────────────────────────────────────

async function loadEmployees() {
  const json = await apiFetch(`${API}/employees`);
  state.employees = json.data || [];
  $('#pc-employee').innerHTML = '<option value="">Selecione...</option>'
    + state.employees.map((e) => `<option value="${e.employee_id}">${esc(e.full_name)}`
      + `${e.position ? `  •  ${esc(e.position)}` : ''}${e.active ? '' : ' (inativo)'}</option>`).join('');
}

function onEmployeeChange() {
  const employee = state.employees.find((e) => String(e.employee_id) === $('#pc-employee').value);
  $('#pc-admission').value = employee ? dateBR(employee.admission_date) : '';
  if (employee?.termination_date) $('#pc-term-date').value = String(employee.termination_date).slice(0, 10);
  resetResult();
}

/** Opções de aviso conforme o motivo. */
function updateNoticeOptions() {
  const notices = state.options?.notice_types || {};
  const reason = $('#pc-reason').value;
  let keys = [];
  if (reason === 'SEM_JUSTA_CAUSA' || reason === 'ACORDO') keys = ['INDENIZADO', 'TRABALHADO'];
  if (reason === 'PEDIDO_DEMISSAO') keys = ['TRABALHADO', 'DISPENSADO', 'NAO_CUMPRIDO'];

  const select = $('#pc-notice');
  const current = select.value;
  select.innerHTML = keys.length
    ? keys.map((key) => `<option value="${key}">${esc(notices[key])}</option>`).join('')
    : '<option value="">Não se aplica</option>';
  select.disabled = !keys.length;
  if (keys.includes(current)) select.value = current;
}

function termPayload() {
  return {
    employee_id: $('#pc-employee').value,
    termination_date: $('#pc-term-date').value,
    reason: $('#pc-reason').value,
    notice_type: $('#pc-notice').value || null,
    vacation_periods: $('#pc-vacation').value,
    fgts_balance: $('#pc-fgts').value,
    other_discounts: $('#pc-discounts').value,
  };
}

function resetResult() {
  state.termResult = null;
  state.savedId = null;
  $('#pc-term-result').hidden = true;
  $('#pc-term-empty').hidden = false;
}

async function calculate(event) {
  event?.preventDefault();
  const payload = termPayload();
  if (!payload.employee_id) return notify('Selecione o colaborador.', 'warning');
  if (!payload.termination_date) return notify('Informe a data de desligamento.', 'warning');

  try {
    const json = await apiFetch(`${API}/terminations/simulate`, { method: 'POST', body: JSON.stringify(payload) });
    state.termInput = payload;
    state.termResult = json.data;
    state.savedId = null;
    renderTermination(json.data, null);
  } catch (error) {
    notify(`Não foi possível calcular: ${error.message}`);
  }
}

function row(label, ref, value, cls = '') {
  const negative = cls.includes('neg');
  return `<tr class="${cls}"><td>${esc(label)}</td><td class="ref">${esc(ref || '')}</td>`
    + `<td class="v">${negative && value ? '− ' : ''}${money(value)}</td></tr>`;
}

function renderTermination(result, saved) {
  $('#pc-term-empty').hidden = true;
  $('#pc-term-result').hidden = false;

  const chip = [];
  if (result.notice_days) {
    chip.push(`Aviso prévio: ${result.notice_label}`);
    if (result.reason === 'SEM_JUSTA_CAUSA' || result.reason === 'ACORDO') {
      chip.push(`30 + ${result.notice_days - 30} dias (${result.years} ano${result.years === 1 ? '' : 's'}) = ${result.notice_days} dias`);
    }
    if (result.projected_end !== result.termination_date) chip.push(`projeção até ${dateBR(result.projected_end)}`);
  } else {
    chip.push(result.reason_label);
  }
  $('#pc-term-chip').textContent = chip.join('  •  ');

  $('#pc-term-earnings').innerHTML = [
    ...result.earnings.map((item) => row(item.label, item.ref, item.value)),
    row('Total de proventos', '', result.totals.earnings, 'tot'),
    ...result.discounts.map((item) => row(item.label, item.ref, item.value, 'neg')),
    row('Líquido a pagar ao colaborador', '', result.totals.net, 'tot'),
  ].join('');

  $('#pc-term-costs').innerHTML = [
    ...result.company_costs.map((item) => row(item.label, item.ref, item.value)),
    row('Custo total da rescisão', '', result.totals.cost, 'tot'),
  ].join('');

  $('#pc-term-pills').innerHTML = [
    pill('Pagar ao colaborador (até 10 dias)', result.totals.net, 'green'),
    pill('Guia FGTS Digital (mês + multa)', result.totals.fgts_guide, 'blue'),
    pill('Custo total', result.totals.cost, 'red'),
  ].join('');

  const meta = [];
  if (result.fgts_balance_estimated) meta.push(`Saldo do FGTS estimado em R$ ${money(result.fgts_balance)}; informe o extrato para o valor exato.`);
  if (saved) meta.push(`Simulação nº ${saved.id} • ${saved.status === 'CONFIRMADA' ? 'desligamento confirmado' : 'salva'}.`);
  $('#pc-term-meta').textContent = meta.join(' ');

  const confirmed = saved?.status === 'CONFIRMADA';
  $('#pc-btn-save').disabled = Boolean(saved);
  $('#pc-btn-confirm').disabled = confirmed;
}

async function saveSimulation() {
  if (!state.termResult) return null;
  try {
    const json = await apiFetch(`${API}/terminations`, { method: 'POST', body: JSON.stringify(state.termInput) });
    state.savedId = json.data.id;
    renderTermination(json.data.result, json.data);
    loadSaved();
    return json.data;
  } catch (error) {
    notify(`Erro ao salvar a simulação: ${error.message}`);
    return null;
  }
}

async function confirmDismissal() {
  if (!state.termResult) return;
  const ok = await ask(
    `Confirmar o desligamento de ${state.termResult.full_name} em ${dateBR(state.termResult.termination_date)}?\n\n`
    + 'A data de desligamento será gravada no cadastro e o colaborador ficará inativo.',
    { title: 'Confirmar desligamento' },
  );
  if (!ok) return;

  let id = state.savedId;
  if (!id) id = (await saveSimulation())?.id;
  if (!id) return;

  try {
    const json = await apiFetch(`${API}/terminations/${id}/confirm`, { method: 'POST' });
    renderTermination(json.data.result, json.data);
    await Promise.all([loadSaved(), loadEmployees()]);
    $('#pc-employee').value = String(json.data.employee_id);
    loadMonth();
  } catch (error) {
    notify(`Erro ao confirmar o desligamento: ${error.message}`);
  }
}

function termPdf() {
  if (!state.termResult) return notify('Calcule a rescisão primeiro.', 'warning');
  if (state.savedId) return download(`${API}/terminations/${state.savedId}/pdf`, {}, 'rescisao.pdf');
  return download(`${API}/terminations/simulate/pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state.termInput),
  }, 'rescisao-simulacao.pdf');
}

async function loadSaved() {
  const body = $('#pc-saved-body');
  try {
    const json = await apiFetch(`${API}/terminations`);
    const reasons = state.options?.reasons || {};
    const list = json.data || [];
    body.innerHTML = list.length ? list.map((t) => `
      <tr data-id="${t.id}" data-status="${esc(t.status)}">
        <td>${t.id}</td>
        <td>${esc(t.employee_name)}</td>
        <td>${dateBR(t.termination_date)}</td>
        <td>${esc(reasons[t.reason] || t.reason)}</td>
        <td class="num">${money(t.net_total)}</td>
        <td class="num">${money(t.cost_total)}</td>
        <td><span class="pc-status ${t.status === 'CONFIRMADA' ? 'pc-status--ok' : ''}">${t.status === 'CONFIRMADA' ? 'Confirmada' : 'Simulação'}</span></td>
        <td>${dateTimeBR(t.created_at)}${t.created_by_name ? ` • ${esc(t.created_by_name)}` : ''}</td>
      </tr>`).join('')
      : '<tr><td colspan="8" class="pc-empty">Nenhuma simulação salva.</td></tr>';
  } catch (error) {
    body.innerHTML = `<tr><td colspan="8" class="pc-empty">Erro ao carregar: ${esc(error.message)}</td></tr>`;
  }
}

async function openSaved(id) {
  try {
    const json = await apiFetch(`${API}/terminations/${id}`);
    const saved = json.data;
    const input = saved.input || {};
    $('#pc-employee').value = String(saved.employee_id);
    $('#pc-admission').value = dateBR(saved.result?.admission_date);
    $('#pc-term-date').value = String(input.termination_date || '').slice(0, 10);
    $('#pc-reason').value = input.reason || saved.reason;
    updateNoticeOptions();
    if (input.notice_type) $('#pc-notice').value = input.notice_type;
    $('#pc-vacation').value = String(input.vacation_periods || 0);
    $('#pc-fgts').value = input.fgts_balance ?? '';
    $('#pc-discounts').value = input.other_discounts || '';
    state.termInput = input;
    state.termResult = saved.result;
    state.savedId = saved.id;
    renderTermination(saved.result, saved);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) {
    notify(`Erro ao abrir a simulação: ${error.message}`);
  }
}

// Simulações salvas: ações no botão direito (Abrir, PDF, Excluir) + duplo clique abre
function bindSavedMenu() {
  bindRowContextMenu($('#pc-saved-body'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => openSaved(tr.dataset.id),
    getItems: (tr) => [
      { label: 'Abrir', icon: 'view', onSelect: () => savedAction('open', tr.dataset.id) },
      { label: 'Gerar PDF', icon: 'document', onSelect: () => savedAction('pdf', tr.dataset.id) },
      tr.dataset.status === 'CONFIRMADA' ? null
        : { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => savedAction('delete', tr.dataset.id) },
    ],
  });
}

async function savedAction(act, id) {
  if (act === 'open') return openSaved(id);
  if (act === 'pdf') return download(`${API}/terminations/${id}/pdf`, {}, `rescisao-${id}.pdf`);
  if (act === 'delete') {
    if (!(await ask(`Excluir a simulação nº ${id}?`, { title: 'Excluir simulação', okText: 'Excluir' }))) return;
    try {
      await apiFetch(`${API}/terminations/${id}`, { method: 'DELETE' });
      if (String(state.savedId) === String(id)) resetResult();
      loadSaved();
    } catch (error) {
      notify(`Erro ao excluir: ${error.message}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────
// Modal de tabelas INSS / IRRF
// ─────────────────────────────────────────────────────────────────────

function tableInput(value, step = '0.01') {
  return `<input type="number" step="${step}" value="${value ?? ''}" />`;
}

function fillTableForm(table) {
  $('#pt-min-wage').value = Number(table.min_wage) || '';
  $('#pt-inss').innerHTML = [0, 1, 2, 3].map((i) => {
    const b = table.inss_brackets?.[i] || {};
    return `<tr><td>${tableInput(b.limit)}</td><td>${tableInput(b.rate)}</td></tr>`;
  }).join('');
  $('#pt-irrf').innerHTML = [0, 1, 2, 3, 4].map((i) => {
    const b = table.irrf_brackets?.[i] || {};
    return `<tr><td>${tableInput(b.limit)}</td><td>${tableInput(b.rate)}</td><td>${tableInput(b.deduction)}</td></tr>`;
  }).join('');
  $('#pt-dependent').value = Number(table.irrf_dependent) || '';
  $('#pt-simplified').value = Number(table.irrf_simplified) || '';
  const red = table.irrf_reduction || {};
  $('#pt-red-full').value = red.full_limit ?? '';
  $('#pt-red-partial').value = red.partial_limit ?? '';
  $('#pt-red-a').value = red.a ?? '';
  $('#pt-red-b').value = red.b ?? '';
}

function openTablesModal() {
  const { tables, settings } = state.options;
  const year = Number(($('#pc-competence').value || todayIso()).slice(0, 4));
  const select = $('#pt-year');
  select.innerHTML = tables.map((t) => `<option value="${t.year}">${t.year}</option>`).join('');
  select.value = tables.some((t) => t.year === year) ? String(year) : String(tables[0]?.year || '');
  fillTableForm(tables.find((t) => String(t.year) === select.value) || {});
  $('#pt-new-year').value = '';
  $('#pt-patronal').value = Number(settings.patronal_rate);
  $('#pt-fgts').value = Number(settings.fgts_rate);
  Modal.open('pc-tables-modal', { focusSelector: '#pt-year' });
}

function readRows(selector, fields) {
  return [...document.querySelectorAll(`${selector} tr`)].map((tr) => {
    const inputs = tr.querySelectorAll('input');
    return Object.fromEntries(fields.map((field, i) => [field, inputs[i].value === '' ? null : Number(inputs[i].value)]));
  }).filter((item) => item.rate !== null);
}

async function saveTables() {
  const year = $('#pt-new-year').value || $('#pt-year').value;
  const payload = {
    min_wage: $('#pt-min-wage').value,
    inss_brackets: readRows('#pt-inss', ['limit', 'rate']),
    irrf_brackets: readRows('#pt-irrf', ['limit', 'rate', 'deduction']),
    irrf_dependent: $('#pt-dependent').value,
    irrf_simplified: $('#pt-simplified').value,
    irrf_reduction: $('#pt-red-full').value ? {
      full_limit: $('#pt-red-full').value,
      partial_limit: $('#pt-red-partial').value,
      a: $('#pt-red-a').value,
      b: $('#pt-red-b').value,
    } : null,
  };

  try {
    await apiFetch(`${API}/tables/${encodeURIComponent(year)}`, { method: 'PUT', body: JSON.stringify(payload) });
    await apiFetch(`${API}/settings`, {
      method: 'PUT',
      body: JSON.stringify({ patronal_rate: $('#pt-patronal').value, fgts_rate: $('#pt-fgts').value }),
    });
    await loadOptions();
    Modal.close('pc-tables-modal');
    loadMonth();
    if (state.termResult && !state.savedId) calculate();
  } catch (error) {
    notify(`Erro ao salvar as tabelas: ${error.message}`);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Modal Gerar contas a pagar
// ─────────────────────────────────────────────────────────────────────

async function openPayablesModal() {
  if (!$('#pc-competence').value) return notify('Escolha a competência.', 'warning');
  await loadPayables();
  if (state.payables) Modal.open('pc-payables-modal', { focusSelector: '#pp-salary-mode' });
}

async function loadPayables(salaryMode = null) {
  const params = new URLSearchParams({ competence: $('#pc-competence').value });
  if (salaryMode) params.set('salary_mode', salaryMode);
  try {
    const json = await apiFetch(`${API}/payables?${params}`);
    state.payables = json.data;
    renderPayables();
  } catch (error) {
    notify(`Erro ao montar os títulos: ${error.message}`);
  }
}

function categoryOptions(selected) {
  const list = state.payables.categories || [];
  return '<option value="">(opcional)</option>' + list
    .map((c) => `<option value="${c.id}" ${String(c.id) === String(selected ?? '') ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
}

function subcategoryOptions(categoryId, selected) {
  const list = (state.payables.subcategories || []).filter((s) => String(s.categoria_id) === String(categoryId ?? ''));
  return '<option value="">(opcional)</option>' + list
    .map((s) => `<option value="${s.id}" ${String(s.id) === String(selected ?? '') ? 'selected' : ''}>${esc(s.nome)}</option>`).join('');
}

function supplierLabel(line) {
  if (line.supplier_name) return `<span>${esc(line.supplier_name)}</span>`;
  if (line.supplier_hint) return `<span class="pc-supplier--auto">${esc(line.supplier_hint)}</span>`;
  return '<span>🔍 escolher fornecedor...</span>';
}

function lineStatus(line) {
  if (line.account_payable_id) {
    const paid = String(line.account_payable_status || '').toUpperCase() === 'PAID';
    return `<span class="pc-status pc-status--ok">${paid ? 'Pago' : 'Já gerado'} nº ${line.account_payable_id}</span>`;
  }
  if (line.blocked) return `<span class="pc-status pc-status--warn" title="${esc(line.blocked)}">Bloqueado</span>`;
  return '<span class="pc-status">Novo</span>';
}

function renderPayables() {
  const data = state.payables;
  const [year, month] = data.competence.split('-');
  $('#pcPayablesTitle').textContent = `Gerar contas a pagar — competência ${month}/${year}`;
  $('#pp-salary-mode').innerHTML = Object.entries(data.salary_modes)
    .map(([key, label]) => `<option value="${key}" ${key === data.salary_mode ? 'selected' : ''}>${esc(label)}</option>`).join('');

  $('#pp-body').innerHTML = data.lines.length ? data.lines.map((line, index) => {
    const done = Boolean(line.account_payable_id || line.blocked);
    return `
      <tr data-index="${index}" class="${done ? 'is-done' : ''}">
        <td><input type="checkbox" class="pp-check" ${done ? 'disabled' : 'checked'} /></td>
        <td>${esc(line.title)}${line.blocked ? `<span class="pc-warn">${esc(line.blocked)}</span>` : ''}</td>
        <td class="pc-muted">${esc(line.columns)}</td>
        <td><button type="button" class="pc-supplier ${line.supplier_id || line.supplier_hint ? '' : 'pc-supplier--empty'}" data-supplier ${done ? 'disabled' : ''}>${supplierLabel(line)}</button></td>
        <td><select class="pp-category" ${done ? 'disabled' : ''}>${categoryOptions(line.category_id)}</select></td>
        <td><select class="pp-subcategory" ${done ? 'disabled' : ''}>${subcategoryOptions(line.category_id, line.subcategory_id)}</select></td>
        <td class="pc-account-cell ${line.chart_account_label ? '' : 'pc-account-cell--empty'}" title="${esc(line.chart_account_label || 'Sem conta: vincule no botão Plano de Contas')}">${esc(line.chart_account_label || 'sem conta')}</td>
        <td><input type="date" class="pp-due" value="${esc(line.due_date)}" ${done ? 'disabled' : ''} /></td>
        <td class="num"><b>${money(line.amount)}</b></td>
        <td>${lineStatus(line)}</td>
      </tr>`;
  }).join('') : '<tr><td colspan="10" class="pc-empty">Nada a gerar nesta competência.</td></tr>';

  updatePayablesTotal();
}

function selectedPayables() {
  return [...document.querySelectorAll('#pp-body tr[data-index]')]
    .filter((tr) => tr.querySelector('.pp-check')?.checked)
    .map((tr) => state.payables.lines[Number(tr.dataset.index)]);
}

function updatePayablesTotal() {
  const selected = selectedPayables();
  const total = selected.reduce((sum, line) => sum + Number(line.amount || 0), 0);
  const done = state.payables.lines.filter((line) => line.account_payable_id).length;
  $('#pp-total').textContent = money(total);
  $('#pp-summary').textContent = `${selected.length} título(s) selecionado(s)` + (done ? ` • ${done} já gerado(s), não duplica` : '');
  $('#pp-generate').textContent = selected.length ? `Gerar ${selected.length} título(s) em Contas a Pagar` : 'Gerar títulos';
  $('#pp-generate').disabled = !selected.length;
  const enabled = [...document.querySelectorAll('#pp-body .pp-check:not(:disabled)')];
  $('#pp-check-all').checked = enabled.length > 0 && enabled.every((input) => input.checked);
}

async function onPayablesClick(event) {
  const button = event.target.closest('[data-supplier]');
  if (!button) return;
  const line = state.payables.lines[Number(button.closest('tr').dataset.index)];
  const selected = await openSuppliersModalSearch();
  if (!selected) return;
  line.supplier_id = selected.supplier_id ?? selected.id ?? null;
  line.supplier_name = selected.name || selected.nome || '';
  line.supplier_hint = null;
  button.classList.remove('pc-supplier--empty');
  button.innerHTML = supplierLabel(line);

  // categoria padrão do fornecedor, se a linha ainda não tem
  if (!line.category_id && selected.cash_category_id) {
    const tr = button.closest('tr');
    line.category_id = selected.cash_category_id;
    line.subcategory_id = selected.cash_subcategory_id || null;
    tr.querySelector('.pp-category').value = String(line.category_id);
    tr.querySelector('.pp-subcategory').innerHTML = subcategoryOptions(line.category_id, line.subcategory_id);
  }
}

function onPayablesChange(event) {
  const target = event.target;
  if (target.id === 'pp-check-all') {
    document.querySelectorAll('#pp-body .pp-check:not(:disabled)').forEach((input) => { input.checked = target.checked; });
    return updatePayablesTotal();
  }
  if (target.id === 'pp-salary-mode') return loadPayables(target.value);

  const tr = target.closest('tr[data-index]');
  if (!tr) return;
  const line = state.payables.lines[Number(tr.dataset.index)];
  if (target.classList.contains('pp-check')) return updatePayablesTotal();
  if (target.classList.contains('pp-category')) {
    line.category_id = target.value || null;
    line.subcategory_id = null;
    tr.querySelector('.pp-subcategory').innerHTML = subcategoryOptions(line.category_id, null);
  }
  if (target.classList.contains('pp-subcategory')) line.subcategory_id = target.value || null;
  if (target.classList.contains('pp-due')) line.due_date = target.value;
}

async function generatePayables() {
  const selected = selectedPayables();
  if (!selected.length) return;
  const missing = selected.filter((line) => !line.supplier_id && !line.key.startsWith('SALARY:'));
  if (missing.length) return notify(`Escolha o favorecido de:\n${missing.map((line) => `• ${line.title}`).join('\n')}`, 'warning', 'Favorecido obrigatório');

  const total = selected.reduce((sum, line) => sum + Number(line.amount || 0), 0);
  if (!(await ask(`Gerar ${selected.length} título(s) em Contas a Pagar, total R$ ${money(total)}?`, { title: 'Gerar contas a pagar', okText: 'Gerar' }))) return;

  const button = $('#pp-generate');
  button.disabled = true;
  try {
    const json = await apiFetch(`${API}/payables`, {
      method: 'POST',
      body: JSON.stringify({
        competence: state.payables.competence,
        salary_mode: state.payables.salary_mode,
        lines: selected.map((line) => ({
          key: line.key,
          supplier_id: line.supplier_id,
          category_id: line.category_id,
          subcategory_id: line.subcategory_id,
          due_date: line.due_date,
        })),
      }),
    });
    notify(`${json.data.created.length} título(s) gerado(s) em Contas a Pagar (R$ ${money(json.data.total)}).\n`
      + 'Pague pelo Contas a Pagar: o pagamento lança a saída na Movimentação de Caixa.', 'success');
    await loadPayables(state.payables.salary_mode);
  } catch (error) {
    notify(`Não foi possível gerar:\n${error.message}`);
    button.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────────────
// Modal Encargos × Plano de Contas
// ─────────────────────────────────────────────────────────────────────

function accountText(item) {
  return item.chart_account_id
    ? [item.chart_account_code, item.chart_account_description].filter(Boolean).join(' — ') || `Conta #${item.chart_account_id}`
    : '';
}

function renderAccounts() {
  let group = null;
  $('#pa-body').innerHTML = state.accounts.map((item, index) => {
    const header = item.group !== group ? `<tr class="pc-accounts-group"><td colspan="4">${esc(item.group)}</td></tr>` : '';
    group = item.group;
    const text = accountText(item);
    return `${header}
      <tr data-index="${index}">
        <td><b>${esc(item.label)}</b></td>
        <td class="pc-muted">${esc(item.column)}</td>
        <td>
          <div class="pc-account-picker">
            <input type="text" readonly data-account-search class="${text ? '' : 'is-empty'}" value="${esc(text || 'Nenhuma conta — escolher...')}" />
            <button type="button" class="btn btn-toolbar btn-sm action-keep" data-account-search title="Buscar conta contábil" aria-label="Buscar conta contábil">🔍</button>
            <button type="button" class="btn btn-toolbar btn-sm action-keep" data-account-clear title="Limpar conta" aria-label="Limpar conta">✕</button>
          </div>
        </td>
        <td class="pc-muted">${esc(item.used)}</td>
      </tr>`;
  }).join('');
  const missing = state.accounts.filter((item) => !item.chart_account_id).length;
  $('#pa-summary').textContent = missing ? `${missing} despesa(s) sem conta vinculada` : 'Todas as despesas têm conta vinculada';
}

async function openAccountsModal() {
  try {
    const json = await apiFetch(`${API}/chart-accounts`);
    state.accounts = json.data || [];
    renderAccounts();
    Modal.open('pc-accounts-modal');
  } catch (error) {
    notify(`Erro ao carregar os vínculos: ${error.message}`);
  }
}

async function onAccountsClick(event) {
  const tr = event.target.closest('tr[data-index]');
  if (!tr) return;
  const item = state.accounts[Number(tr.dataset.index)];

  if (event.target.closest('[data-account-clear]')) {
    Object.assign(item, { chart_account_id: null, chart_account_code: null, chart_account_description: null });
    return renderAccounts();
  }
  if (!event.target.closest('[data-account-search]')) return;

  const selected = await openChartAccountsModalSearch({ query: '', onlyPosting: true, onlyActive: true });
  const id = selected?.id ?? selected?.chart_account_id;
  if (!id) return;
  Object.assign(item, {
    chart_account_id: Number(id),
    chart_account_code: selected.code ?? selected.chart_account_code ?? null,
    chart_account_description: selected.description ?? selected.chart_account_description ?? null,
  });
  renderAccounts();
}

async function saveAccounts() {
  const button = $('#pa-save');
  button.disabled = true;
  try {
    await apiFetch(`${API}/chart-accounts`, {
      method: 'PUT',
      body: JSON.stringify({
        accounts: Object.fromEntries(state.accounts.map((item) => [item.key, item.chart_account_id || null])),
      }),
    });
    Modal.close('pc-accounts-modal');
    notify('Vínculos salvos. Os próximos títulos gerados já saem com a conta contábil.', 'success');
  } catch (error) {
    notify(`Não foi possível salvar:\n${error.message}`);
  } finally {
    button.disabled = false;
  }
}

// ─────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────

function bind() {
  document.querySelectorAll('[data-pc-tab]').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.pcTab));
  });

  $('#pc-competence').addEventListener('change', loadMonth);
  $('#pc-department').addEventListener('change', loadMonth);
  $('#pc-regime').addEventListener('change', saveSettings);
  $('#pc-rat').addEventListener('change', saveSettings);
  $('#pc-third').addEventListener('change', saveSettings);

  $('#pc-term-form').addEventListener('submit', calculate);
  $('#pc-employee').addEventListener('change', onEmployeeChange);
  $('#pc-reason').addEventListener('change', () => { updateNoticeOptions(); resetResult(); });
  ['#pc-term-date', '#pc-notice', '#pc-vacation', '#pc-fgts', '#pc-discounts'].forEach((selector) => {
    $(selector).addEventListener('change', resetResult);
  });
  $('#pc-btn-save').addEventListener('click', saveSimulation);
  $('#pc-btn-confirm').addEventListener('click', confirmDismissal);
  $('#pc-btn-term-pdf').addEventListener('click', termPdf);
  bindSavedMenu();

  $('#pc-btn-tables').addEventListener('click', openTablesModal);
  $('#pc-btn-accounts').addEventListener('click', openAccountsModal);
  $('#pa-body').addEventListener('click', onAccountsClick);
  $('#pa-save').addEventListener('click', saveAccounts);
  $('#pc-btn-payables').addEventListener('click', openPayablesModal);
  $('#pc-payables-modal').addEventListener('click', onPayablesClick);
  $('#pc-payables-modal').addEventListener('change', onPayablesChange);
  $('#pp-generate').addEventListener('click', generatePayables);
  $('#pt-year').addEventListener('change', () => {
    fillTableForm(state.options.tables.find((t) => String(t.year) === $('#pt-year').value) || {});
  });
  $('#pt-save').addEventListener('click', saveTables);

  $('#pc-btn-excel').addEventListener('click', () => download(`${API}/month/excel?${monthQuery()}`, {}, 'encargos.xlsx'));
  $('#pc-btn-pdf').addEventListener('click', () => {
    if (state.view === 'termination') return termPdf();
    return download(`${API}/month/pdf?${monthQuery()}`, {}, 'encargos.pdf');
  });
}

async function init() {
  Modal.setup();
  bind();
  $('#pc-competence').value = todayIso().slice(0, 7);
  $('#pc-term-date').value = todayIso();

  try {
    await loadOptions();
    await Promise.all([loadMonth(), loadEmployees()]);
  } catch (error) {
    console.error('[payrollCharges] init:', error);
    notify(`Erro ao carregar o módulo: ${error.message}`);
  }
}

init();
