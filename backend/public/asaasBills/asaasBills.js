// ╔══════════════════════════════════════════════════════════════════════╗
// ║ asaasBills.js — Pagamentos Asaas a conciliar                         ║
// ║ Lista os boletos pagos no Asaas que o ERP não baixou sozinho         ║
// ║ (Sugestão / Escolher / Sem título), modal Vincular e baixar,         ║
// ║ Ignorar, "Buscar no Asaas" e ⚙ Configurar (conta + webhook).         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  createListPage, bindModal, notify, askConfirm, escHtml, dash,
} from '/public/includes/js/listPage.js';
import { fetchAllRows } from '/public/includes/js/fetchAllRows.js';
import { formatDigitableLine } from '/public/includes/js/boletoCode.js';

const $ = (id) => document.getElementById(id);
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (v) => {
  const s = String(v || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : '';
};

const STATUS = {
  SUGGESTED: ['Sugestão', 'warning'],
  MULTIPLE: ['Escolher', 'warning'],
  NONE: ['Sem título', 'danger'],
  AUTO: ['Baixado sozinho', 'success'],
  LINKED: ['Vinculado', 'success'],
  IGNORED: ['Ignorado', ''],
  PENDING: ['Aguardando', ''],
};

const authToken = () => localStorage.getItem('token') || localStorage.getItem('auth_token') || '';

async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken() ? { Authorization: `Bearer ${authToken()}` } : {}),
    },
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!res.ok || data?.ok === false) throw new Error(data?.message || data?.error || `Erro HTTP ${res.status}`);
  return data;
}
const rowsOf = (d) => (Array.isArray(d) ? d : d?.data || d?.rows || d?.items || []);

const state = { settings: null, banks: [], current: null, titles: [], chosenId: null };

/* ------------------------------------------------------------------ */
/* Lista                                                              */
/* ------------------------------------------------------------------ */
function titleCell(r) {
  if (r.accounts_payable_id) {
    return `<b>#${r.accounts_payable_id}</b> ${escHtml(r.ap_invoice_number || '')}<br><small class="muted">${escHtml(r.ap_supplier_name || '')}</small>`;
  }
  const c = Array.isArray(r.candidates) ? r.candidates : [];
  if (c.length === 1) {
    return `<b>#${c[0].id}</b> ${escHtml(c[0].invoice_number || '')} · ${brl(c[0].balance)}<br><small class="muted">${escHtml(r.match_note || 'mesmo valor e vencimento')}</small>`;
  }
  if (c.length > 1) {
    return `<b>${c.length} títulos possíveis</b><br><small class="muted">${c.slice(0, 3).map((t) => `#${t.id} ${escHtml(t.invoice_number || '')}`).join(' · ')}</small>`;
  }
  return `<span class="muted">${escHtml(r.match_note || 'Nenhum título encontrado')}</span>`;
}

function actionCell(r) {
  if (['SUGGESTED', 'MULTIPLE', 'NONE'].includes(r.match_status)) {
    const label = r.match_status === 'SUGGESTED' ? 'Vincular' : r.match_status === 'MULTIPLE' ? 'Escolher…' : 'Vincular…';
    const cls = r.match_status === 'SUGGESTED' ? 'btn-save' : 'btn-new';
    return `<button type="button" class="btn ${cls} btn-sm" data-ab-link="${r.id}">${label}</button>`;
  }
  if (r.match_status === 'IGNORED') {
    return `<button type="button" class="btn btn-clean btn-sm" data-ab-restore="${r.id}">Voltar</button>`;
  }
  return r.receipt_url
    ? `<a class="btn btn-clean btn-sm" href="${escHtml(r.receipt_url)}" target="_blank" rel="noopener">Comprovante</a>`
    : '';
}

function renderRow(r) {
  const [label, kind] = STATUS[r.match_status] || [r.match_status, ''];
  const fees = Number(r.interest || 0) + Number(r.fine || 0);
  const line = r.identification_field ? formatDigitableLine(r.identification_field) : '';
  return `<tr data-id="${r.id}">
    <td>${dt(r.payment_date) || dash}</td>
    <td class="th-left">${escHtml(r.company_name || r.description || '—')}</td>
    <td title="${escHtml(line)}">${line ? escHtml(`${line.slice(0, 24)}…`) : dash}</td>
    <td>${dt(r.due_date) || dash}</td>
    <td>${brl(r.value)}</td>
    <td>${fees ? brl(fees) : dash}</td>
    <td>${titleCell(r)}</td>
    <td><span class="summary-pill ${kind ? `summary-pill--${kind}` : ''}">${label}</span></td>
    <td>${actionCell(r)}</td>
  </tr>`;
}

const list = createListPage({
  table: $('abTable'),
  tbody: $('abTableBody'),
  info: $('abTableInfo'),
  pageInfo: $('abPageInfo'),
  prev: $('btnAbPrev'),
  next: $('btnAbNext'),
  pageSize: $('abRowsPerPage'),
  search: $('abSearch'),
  cols: 9,
  orderBy: 'payment_date',
  orderDir: 'desc',
  numeric: ['value', 'fees'],
  emptyText: 'Nenhum pagamento para conciliar. 🎉',
  searchFields: ['company_name', 'description', 'identification_field', (r) => String(r.value), (r) => r.ap_supplier_name],
  sortValue: (r, col) => {
    if (col === 'fees') return Number(r.interest || 0) + Number(r.fine || 0);
    if (col === 'title') return r.accounts_payable_id || r.candidates?.[0]?.id || 0;
    return undefined;
  },
  renderRow,
  onDoubleClick: (r) => { if (['SUGGESTED', 'MULTIPLE', 'NONE'].includes(r.match_status)) openLink(r); },
  getItems: (r) => {
    const items = [];
    if (['SUGGESTED', 'MULTIPLE', 'NONE'].includes(r.match_status)) {
      items.push({ label: 'Vincular e baixar', icon: 'link', onSelect: () => openLink(r) });
      items.push({ label: 'Ignorar pagamento', icon: 'cancel', danger: true, onSelect: () => ignore(r) });
    }
    if (r.match_status === 'IGNORED') items.push({ label: 'Voltar para a lista', icon: 'undo', onSelect: () => restore(r) });
    if (r.receipt_url) items.push({ label: 'Abrir comprovante', icon: 'document', onSelect: () => window.open(r.receipt_url, '_blank', 'noopener') });
    return items;
  },
});

function rangeParams() {
  const v = $('abDateRange')?.value || {};
  return { from: String(v.startDate || '').trim(), to: String(v.endDate || '').trim() };
}

async function load() {
  try {
    const { from, to } = rangeParams();
    const params = new URLSearchParams({ status: $('abStatus').value });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    let s = {};
    // A busca e a paginação são do navegador: lê todos os pagamentos do filtro
    list.setRows(await fetchAllRows(async ({ limit, offset }) => {
      params.set('limit', String(limit));
      params.set('offset', String(offset));
      const data = await request(`/api/asaas-bills?${params}`);
      s = data.summary || {};
      return rowsOf(data);
    }, { limit: 500 }));
    $('abOpenTotal').textContent = `A conciliar ${brl(s.open_total)} (${Number(s.open_count || 0)})`;
    $('abAutoMonth').textContent = `Baixados sozinhos no mês: ${Number(s.auto_month || 0)}`;
  } catch (err) {
    list.renderError(err.message);
  }
}

async function loadSettings() {
  try {
    const [s, banks] = await Promise.all([
      request('/api/asaas-bills/settings'),
      request('/api/bank-accounts?active=true').catch(() => ({ data: [] })),
    ]);
    state.settings = s.data || {};
    state.banks = rowsOf(banks);
    const w = state.settings;
    $('abWebhookInfo').textContent = w.webhook_active
      ? `Aviso Asaas: ativo · ${w.bank_account_name || '—'}`
      : 'Aviso Asaas: inativo';
    $('abWebhookInfo').className = `summary-pill ${w.webhook_active ? 'summary-pill--success' : 'summary-pill--danger'}`;
  } catch {
    /* tela segue sem a configuração */
  }
}

function fillBanks(select, selected) {
  select.innerHTML = '<option value="">Selecione...</option>' + state.banks
    .map((b) => `<option value="${b.id}" ${String(b.id) === String(selected) ? 'selected' : ''}>${escHtml(b.name)}</option>`)
    .join('');
}

/* ------------------------------------------------------------------ */
/* Modal Vincular                                                     */
/* ------------------------------------------------------------------ */
const linkModal = bindModal($('abLinkModal'), {
  closeButtons: [...$('abLinkModal').querySelectorAll('[data-ab-close]')],
});

function renderTitles() {
  const tbody = $('abLinkTitles');
  if (!state.titles.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Nenhum título em aberto encontrado.</td></tr>';
  } else {
    tbody.innerHTML = state.titles.map((t) => `
      <tr data-title="${t.id}">
        <td><input type="radio" name="abTitle" value="${t.id}" ${String(t.id) === String(state.chosenId) ? 'checked' : ''}></td>
        <td>${t.id}</td>
        <td class="th-left">${escHtml(t.supplier_name || '')}</td>
        <td>${escHtml(t.invoice_number || '')}</td>
        <td>${dt(t.due_date)}</td>
        <td>${brl(t.balance)}</td>
      </tr>`).join('');
  }
  updateHint();
}

function updateHint() {
  const r = state.current;
  const t = state.titles.find((x) => String(x.id) === String(state.chosenId));
  const fees = Number(r?.interest || 0) + Number(r?.fine || 0);
  const bank = $('abLinkBank').selectedOptions[0]?.textContent || '—';
  $('abLinkHint').textContent = t
    ? `Ao confirmar: o título #${t.id} é baixado${fees ? ` (com ${brl(fees)} de juros/multa)` : ''}, a saída entra no Caixa na conta ${bank} e o comprovante fica na observação.`
    : 'Escolha um título na lista.';
  $('btnAbLinkSave').disabled = !t;
}

let searchTimer = null;
async function searchTitles() {
  const params = new URLSearchParams({ bill_id: state.current.id });
  const term = $('abLinkSearch').value.trim();
  if (term) params.set('search', term);
  const data = await request(`/api/asaas-bills/titles?${params}`);
  const found = rowsOf(data);
  // candidatos sugeridos primeiro
  const cand = (state.current.candidates || []).map((c) => ({ ...c }));
  const seen = new Set(cand.map((c) => String(c.id)));
  state.titles = term ? found : [...cand, ...found.filter((t) => !seen.has(String(t.id)))];
  if (!state.chosenId && state.titles.length && state.current.match_status === 'SUGGESTED') state.chosenId = state.titles[0].id;
  renderTitles();
}

async function openLink(r) {
  state.current = r;
  state.chosenId = r.match_status === 'SUGGESTED' ? r.candidates?.[0]?.id ?? null : null;
  $('abLinkCompany').value = r.company_name || r.description || '';
  $('abLinkPaid').value = dt(r.payment_date);
  $('abLinkValue').value = brl(r.value);
  $('abLinkFees').value = brl(Number(r.interest || 0) + Number(r.fine || 0));
  $('abLinkLine').textContent = r.identification_field ? `Linha digitável: ${formatDigitableLine(r.identification_field)}` : '';
  $('abLinkSearch').value = '';
  if (!state.banks.length) await loadSettings();
  fillBanks($('abLinkBank'), state.settings?.bank_account_id);
  state.titles = [];
  renderTitles();
  linkModal.open($('abLinkSearch'));
  try { await searchTitles(); } catch (err) { notify(err.message, 'error'); }
}

$('abLinkTitles').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-title]');
  if (!tr) return;
  state.chosenId = tr.dataset.title;
  tr.querySelector('input[type=radio]').checked = true;
  updateHint();
});
$('abLinkSearch').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => searchTitles().catch((err) => notify(err.message, 'error')), 300);
});
$('abLinkBank').addEventListener('change', updateHint);

$('btnAbLinkSave').addEventListener('click', async () => {
  const btn = $('btnAbLinkSave');
  if (!state.chosenId) return;
  if (!$('abLinkBank').value) { notify('Escolha a conta bancária.', 'warning'); return; }
  btn.disabled = true;
  try {
    await request(`/api/asaas-bills/${state.current.id}/link`, {
      method: 'POST',
      body: JSON.stringify({ accounts_payable_id: Number(state.chosenId), bank_account_id: Number($('abLinkBank').value) }),
    });
    linkModal.close();
    notify(`Título #${state.chosenId} baixado e lançado no Caixa.`, 'success');
    await load();
  } catch (err) {
    notify(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

async function ignore(r) {
  const ok = await askConfirm(
    `Ignorar o pagamento de ${brl(r.value)} para ${r.company_name || 'este beneficiário'}? Ele sai da lista e nenhum título é baixado.`,
    'Ignorar pagamento', 'Ignorar',
  );
  if (!ok) return;
  try {
    await request(`/api/asaas-bills/${r.id}/ignore`, { method: 'POST', body: '{}' });
    linkModal.close();
    await load();
  } catch (err) {
    notify(err.message, 'error');
  }
}

async function restore(r) {
  try {
    await request(`/api/asaas-bills/${r.id}/ignore`, { method: 'POST', body: JSON.stringify({ restore: true }) });
    await load();
  } catch (err) {
    notify(err.message, 'error');
  }
}

$('btnAbIgnore').addEventListener('click', () => state.current && ignore(state.current));

$('abTableBody').addEventListener('click', (e) => {
  const linkBtn = e.target.closest('[data-ab-link]');
  if (linkBtn) { const r = list.find(linkBtn.dataset.abLink); if (r) openLink(r); return; }
  const restoreBtn = e.target.closest('[data-ab-restore]');
  if (restoreBtn) { const r = list.find(restoreBtn.dataset.abRestore); if (r) restore(r); }
});

/* ------------------------------------------------------------------ */
/* Buscar no Asaas                                                    */
/* ------------------------------------------------------------------ */
$('btnAbSync').addEventListener('click', async () => {
  const btn = $('btnAbSync');
  btn.disabled = true;
  try {
    const r = await request('/api/asaas-bills/sync', { method: 'POST', body: JSON.stringify({ days: 30 }) });
    notify(`${r.paid || 0} boleto(s) pago(s) conferido(s) no Asaas (últimos 30 dias).`, 'success');
    await load();
  } catch (err) {
    notify(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

/* ------------------------------------------------------------------ */
/* Configurar                                                         */
/* ------------------------------------------------------------------ */
const settingsModal = bindModal($('abSettingsModal'), {
  closeButtons: [...$('abSettingsModal').querySelectorAll('[data-ab-close]')],
});

const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('pt-BR') : '');

function renderWebhookStatus() {
  const s = state.settings || {};
  let text = '⚠ Aviso ainda não ativado: sem ele, use "Buscar no Asaas" para trazer os pagamentos.';
  if (s.webhook_active && s.webhook_manual && !s.webhook_id) {
    text = s.last_webhook_at
      ? `✅ Aviso cadastrado no painel do Asaas. Último aviso recebido em ${fmtDateTime(s.last_webhook_at)}.`
      : '🕓 Aviso preparado para o painel do Asaas: aguardando o primeiro aviso (aparece quando um boleto for pago).';
  } else if (s.webhook_active) {
    text = `✅ Aviso ativo no Asaas (${s.webhook_url}).`;
  }
  const rej = s.last_webhook_rejected_at && (!s.last_webhook_at || new Date(s.last_webhook_rejected_at) > new Date(s.last_webhook_at));
  if (rej) {
    text = `⛔ O Asaas mandou um aviso em ${fmtDateTime(s.last_webhook_rejected_at)} com um token diferente do ERP, e ele foi recusado. Copie o token abaixo e cole no webhook do Asaas.`;
  }
  $('abSetWebhookStatus').textContent = text;
}

$('btnAbSettings').addEventListener('click', async () => {
  await loadSettings();
  const s = state.settings || {};
  fillBanks($('abSetBank'), s.bank_account_id);
  try {
    const cats = rowsOf(await request('/api/caixa/categorias'));
    $('abSetCategory').innerHTML = '<option value="">(do título)</option>' + cats
      .map((c) => `<option value="${c.id}" ${String(c.id) === String(s.category_id) ? 'selected' : ''}>${escHtml(c.name || c.nome)}</option>`)
      .join('');
  } catch { /* sem categorias */ }
  $('abSetAuto').checked = s.auto_pay !== false;
  $('abSetUrl').value = s.webhook_url || s.suggested_webhook_url || '';
  $('abSetEmail').value = s.webhook_email || '';
  $('abManualBox').hidden = true;
  renderWebhookStatus();
  settingsModal.open($('abSetBank'));
});

$('btnAbSettingsSave').addEventListener('click', async () => {
  try {
    const r = await request('/api/asaas-bills/settings', {
      method: 'PUT',
      body: JSON.stringify({
        bank_account_id: $('abSetBank').value || null,
        category_id: $('abSetCategory').value || null,
        auto_pay: $('abSetAuto').checked,
      }),
    });
    state.settings = { ...state.settings, ...r.data };
    settingsModal.close();
    notify('Configuração salva.', 'success');
    await loadSettings();
  } catch (err) {
    notify(err.message, 'error');
  }
});

$('btnAbRegister').addEventListener('click', async () => {
  const btn = $('btnAbRegister');
  btn.disabled = true;
  try {
    const r = await request('/api/asaas-bills/webhook/register', {
      method: 'POST',
      body: JSON.stringify({ url: $('abSetUrl').value.trim(), email: $('abSetEmail').value.trim() }),
    });
    state.settings = { ...state.settings, ...r.data };
    renderWebhookStatus();
    notify('Aviso ativado no Asaas.', 'success');
    await loadSettings();
  } catch (err) {
    notify(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

/* Chave sem permissão de criar o aviso: cadastro à mão no painel do Asaas */
async function prepareManual(btn, regenerate = false) {
  btn.disabled = true;
  try {
    const r = await request('/api/asaas-bills/webhook/manual', {
      method: 'POST',
      body: JSON.stringify({ url: $('abSetUrl').value.trim(), email: $('abSetEmail').value.trim(), regenerate }),
    });
    state.settings = { ...state.settings, ...r.data };
    $('abManualUrl').value = r.manual?.url || '';
    $('abManualToken').value = r.manual?.token || '';
    $('abManualEvents').textContent = (r.manual?.events || []).join(', ');
    $('abManualBox').hidden = false;
    renderWebhookStatus();
    if (regenerate) notify('Código novo gerado. Cole este código no webhook do Asaas e salve.', 'success');
    await loadSettings();
  } catch (err) {
    notify(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}
$('btnAbManual').addEventListener('click', () => prepareManual($('btnAbManual')));
$('btnAbNewToken').addEventListener('click', () => prepareManual($('btnAbNewToken'), true));

$('abSettingsModal').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-ab-copy]');
  if (!btn) return;
  const input = $(btn.dataset.abCopy);
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand('copy');
  }
  notify('Copiado.', 'success');
});

/* ------------------------------------------------------------------ */
$('abStatus').addEventListener('change', load);
$('abDateRange')?.addEventListener('range-change', load);

loadSettings();
load();
