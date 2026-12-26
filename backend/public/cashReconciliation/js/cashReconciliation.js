// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashReconciliation.js — Conciliação Bancária (extrato x Caixa)       ║
// ║ CONSART ERP                                                          ║
// ║ - Importar extrato: OFX (direto), Excel/CSV (colunas lembradas por   ║
// ║   conta) e PDF (texto lido) → conferir → gravar                       ║
// ║ - Abas: Faltam no Caixa / Valor diferente / Só no Caixa /            ║
// ║   Conciliados / Ignorados                                             ║
// ║ - Lançar (uma ou várias), Vincular, Ignorar, Está certo              ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { apiFetch } from '/public/includes/js/apiFetch.js';
import { notify, askConfirm, bindModal, escHtml, normText } from '/public/includes/js/listPage.js';

const API = '/api/caixa/conciliacao';
const $ = (id) => document.getElementById(id);
// display direto: as classes do design system (.fields, .modal-section) vencem o atributo hidden
const show = (el, visible) => { if (el) el.style.display = visible ? '' : 'none'; };

const state = {
  accounts: [],
  charts: [],
  docTypes: [],
  imports: [],
  result: null,
  tab: 'missing',
  selected: new Set(),
  parsed: null,      // leitura do arquivo no modal de importar
  fileB64: null,
  fileName: '',
  postLine: null,    // item da aba Faltam em edição no modal Lançar
  linkLineId: null,
  unnamed: [],      // lançados pela conciliação sem Nome no Caixa
};

/* ============================ formatação ============================ */

const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const pill = (text, tone) => `<span class="summary-pill summary-pill--${tone}">${escHtml(text)}</span>`;
const typePill = (amountOrType) => {
  const isIn = typeof amountOrType === 'number' ? amountOrType > 0 : amountOrType === 'ENTRADA';
  return isIn ? pill('Entrada', 'success') : pill('Saída', 'danger');
};
const money = (n) => `<b>${brl(Math.abs(Number(n) || 0))}</b>`;
const sub = (text, tone = '') => {
  if (!text) return '';
  return tone === 'warn'
    ? `<br><span class="summary-pill summary-pill--warning">${escHtml(text)}</span>`
    : `<span class="fields-help">${escHtml(text)}</span>`;
};

async function api(path, options = {}) {
  const res = await apiFetch(`${API}${path}`, options);
  return res?.data ?? res;
}

const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

/* ============================== dados =============================== */

async function loadBase() {
  const [accounts, charts, docTypes] = await Promise.all([
    apiFetch('/api/bank-accounts?active=true').then((r) => r?.data || []).catch(() => []),
    apiFetch('/api/caixa/chart-accounts').then((r) => r?.data || r?.rows || (Array.isArray(r) ? r : [])).catch(() => []),
    apiFetch('/api/cash-document-types?activeOnly=true').then((r) => r?.data || []).catch(() => []),
  ]);
  state.accounts = accounts;
  state.charts = charts;
  state.docTypes = docTypes;

  const opts = accounts.map((a) => `<option value="${a.id}">${escHtml(a.name)}${a.bank_name ? ` · ${escHtml(a.bank_name)}` : ''}</option>`).join('');
  $('crAccount').innerHTML = opts || '<option value="">Nenhuma conta bancária cadastrada</option>';
  $('crImpAccount').innerHTML = opts;

  const params = new URLSearchParams(location.search);
  const saved = params.get('conta') || localStorage.getItem('cashReconciliation.account');
  if (saved && accounts.some((a) => String(a.id) === String(saved))) $('crAccount').value = saved;

  $('crPostChart').innerHTML = '<option value="">— escolher —</option>'
    + charts.map((c) => `<option value="${c.id}">${escHtml(`${c.code || ''} ${c.description || ''}`.trim())}</option>`).join('');
  $('crPostDocType').innerHTML = '<option value="">—</option>'
    + docTypes.map((d) => `<option value="${escHtml(d.name)}">${escHtml(d.name)}</option>`).join('');
}

async function loadImports(selectId = null) {
  const accountId = $('crAccount').value;
  state.imports = accountId ? await api(`/importacoes?bank_account_id=${encodeURIComponent(accountId)}`).catch(() => []) : [];
  $('crImport').innerHTML = state.imports.length
    ? state.imports.map((i) => `<option value="${i.id}">${brDate(i.period_start)} a ${brDate(i.period_end)} · ${escHtml(i.format)} · ${escHtml(i.file_name || '')}</option>`).join('')
    : '<option value="">Nenhum extrato importado nesta conta</option>';
  if (selectId) $('crImport').value = String(selectId);
  $('crDeleteImport').disabled = !state.imports.length;
  await loadResult();
}

async function loadResult() {
  const importId = $('crImport').value;
  state.selected.clear();
  if (!importId) {
    state.result = null;
    render();
    loadUnnamed();
    return;
  }
  $('crTbody').innerHTML = '<tr><td>Comparando com o Caixa…</td></tr>';
  try {
    state.result = await api(`/importacoes/${importId}?tolerancia=${$('crTolerance').value}`);
  } catch (err) {
    state.result = null;
    $('crTbody').innerHTML = `<tr><td>${escHtml(err.message)}</td></tr>`;
    return;
  }
  render();
  loadUnnamed();
}

/* ======================= nomes vazios no Caixa ====================== */

async function loadUnnamed() {
  try {
    state.unnamed = await api(`/sem-nome?bank_account_id=${encodeURIComponent($('crAccount').value || '')}`) || [];
  } catch { state.unnamed = []; }
  $('crFillNamesLabel').textContent = `Preencher nomes (${state.unnamed.length})`;
  show($('crFillNames'), state.unnamed.length > 0);
}

function openNamesModal() {
  const list = state.unnamed || [];
  $('crNamesAll').checked = true;
  $('crNamesList').innerHTML = list.map((r) => `
    <tr>
      <td><input type="checkbox" data-name-id="${r.id}" checked aria-label="Marcar" /></td>
      <td>${brDate(r.movement_date)}</td>
      <td>${escHtml(r.movement_type || '')}</td>
      <td>${brl(r.total)}</td>
      <td class="th-left">${escHtml(r.description || '')}</td>
      <td class="th-left"><b>${escHtml(r.name)}</b></td>
    </tr>`).join('');
  namesModal.open();
}

async function confirmNames() {
  const ids = [...document.querySelectorAll('#crNamesList [data-name-id]:checked')].map((cb) => Number(cb.dataset.nameId));
  if (!ids.length) { await notify('Marque ao menos um lançamento.', 'warning'); return; }
  namesModal.close();
  try {
    const out = await post('/sem-nome/preencher', { ids });
    await notify(`${out.updated} lançamento(s) com o Nome preenchido no Caixa.`, 'success');
  } catch (err) { await notify(err.message, 'error'); }
  await loadResult();
}

/* ============================== render ============================== */

function renderSummary() {
  const r = state.result;
  if (!r) { $('crSummary').innerHTML = ''; return; }
  const k = r.kpis;
  const bal = r.import.balance_end;
  const cx = k.caixa_balance;
  let saldo = '';
  if (bal !== null && cx !== null) {
    const diff = Math.round((bal - cx) * 100) / 100;
    saldo = `<div class="summary-pill summary-pill--${Math.abs(diff) < 0.005 ? 'success' : 'danger'}" title="Saldo final do extrato x saldo calculado pelo Caixa em ${brDate(r.import.period_end)}${Math.abs(diff) >= 0.005 ? ` (diferença ${brl(diff)})` : ''}">
      <span>Saldo extrato x Caixa:</span><strong>${brl(bal)} x ${brl(cx)}</strong></div>`;
  } else if (bal !== null) {
    saldo = `<div class="summary-pill summary-pill--primary" title="O Caixa só calcula o saldo a partir de uma conferência de saldo da conta"><span>Saldo final do extrato:</span><strong>${brl(bal)}</strong></div>`;
  }
  $('crSummary').innerHTML = `
    <div class="summary-pill summary-pill--primary" title="${brl(k.entradas)} entradas · ${brl(k.saidas)} saídas"><span>Extrato:</span><strong>${k.lines} linhas</strong></div>
    <div class="summary-pill summary-pill--success"><span>Conciliados:</span><strong>${k.matched}</strong></div>
    <div class="summary-pill summary-pill--danger"><span>Faltam no Caixa:</span><strong>${k.missing}</strong><span>${brl(k.missing_entradas + k.missing_saidas)}</span></div>
    <div class="summary-pill summary-pill--warning"><span>Só no Caixa:</span><strong>${k.only_cash}</strong><span>${brl(k.only_cash_total)}</span></div>
    ${saldo}`;
}

function renderTabs() {
  const k = state.result?.kpis || {};
  const labels = {
    missing: `Faltam no Caixa (${k.missing || 0})`,
    value_diff: `Valor diferente (${k.value_diff || 0})`,
    only_cash: `Só no Caixa (${k.only_cash || 0})`,
    matched: `Conciliados (${k.matched || 0})`,
    ignored: `Ignorados (${k.ignored || 0})`,
  };
  document.querySelectorAll('#crTabs .tab').forEach((b) => {
    b.textContent = labels[b.dataset.tab];
    b.classList.toggle('is-active', b.dataset.tab === state.tab);
    b.setAttribute('aria-selected', b.dataset.tab === state.tab ? 'true' : 'false');
  });
}

function matchesSearch(...texts) {
  const term = normText($('crSearch').value);
  if (!term) return true;
  return texts.some((t) => normText(t).includes(term) || normText(String(t).replace('.', ',')).includes(term));
}

const btn = (label, action, id, tone = 'btn-view') => `<button type="button" class="btn ${tone} btn-sm" data-action="${action}" data-id="${id}">${label}</button>`;

function rowsFor(tab) {
  const r = state.result;
  if (!r) return { head: '', rows: [] };
  if (tab === 'missing') {
    const rows = r.missing.filter((x) => matchesSearch(x.line.description, x.line.amount, x.suggestion?.chart_account, x.suggestion?.supplier_name));
    return {
      head: `<tr><th class="table-col-select"><input type="checkbox" id="crSelectAll" title="Marcar todas"></th><th>Data</th><th class="th-left">Histórico do extrato</th><th>Tipo</th><th>Valor</th><th class="th-left">Sugestão</th><th>Ação</th></tr>`,
      rows: rows.map((x) => {
        const s = x.suggestion;
        const sugg = s
          ? `${escHtml(s.chart_account || s.supplier_name || '—')}${s.chart_account && s.supplier_name ? sub(s.supplier_name) : ''}${sub(s.reason, s.source === 'PAYABLE' ? 'warn' : '')}`
          : '<span class="fields-help">sem sugestão: escolha ao lançar</span>';
        return `<tr data-id="${x.line.id}">
          <td class="table-col-select"><input type="checkbox" data-select="${x.line.id}" ${state.selected.has(x.line.id) ? 'checked' : ''}></td>
          <td>${brDate(x.line.date)}</td>
          <td class="th-left"><b>${escHtml(x.line.description)}</b>${sub(x.line.document_number ? `Doc. ${x.line.document_number}` : '')}</td>
          <td>${typePill(x.line.amount)}</td>
          <td>${money(x.line.amount)}</td>
          <td class="th-left">${sugg}</td>
          <td>${btn('Lançar', 'post', x.line.id, 'btn-save')} ${btn('Vincular', 'link', x.line.id)} ${btn('Ignorar', 'ignore', x.line.id)}</td>
        </tr>`;
      }),
    };
  }
  if (tab === 'value_diff') {
    const rows = r.value_diff.filter((x) => matchesSearch(x.line.description, x.movement.name, x.line.amount, x.movement.total));
    return {
      head: '<tr><th>Data</th><th class="th-left">Histórico do extrato</th><th>Valor no extrato</th><th class="th-left">No Caixa</th><th>Valor no Caixa</th><th>Diferença</th><th>Ação</th></tr>',
      rows: rows.map((x) => `<tr>
        <td>${brDate(x.line.date)}</td>
        <td class="th-left"><b>${escHtml(x.line.description)}</b></td>
        <td>${money(x.line.amount)}</td>
        <td class="th-left">#${x.movement.id} · ${escHtml(x.movement.name || x.movement.notes || '')}${sub(x.movement.label)}</td>
        <td>${money(x.movement.total)}</td>
        <td><b class="fields-error-message">${brl(x.difference)}</b></td>
        <td>${btn('É o mesmo (vincular)', `linkto:${x.movement.id}`, x.line.id, 'btn-save')} ${btn('Não é', 'post', x.line.id)}</td>
      </tr>`),
    };
  }
  if (tab === 'only_cash') {
    const rows = r.only_cash.filter((x) => matchesSearch(x.movement.name, x.movement.notes, x.movement.total));
    return {
      head: '<tr><th>Data/Hora</th><th>Nº Doc</th><th>Tipo</th><th class="th-left">Nome</th><th>Total</th><th class="th-left">Plano de contas</th><th>Ação</th></tr>',
      rows: rows.map((x) => `<tr>
        <td>${escHtml(x.movement.label)}</td>
        <td>${escHtml(x.movement.document_type || '')} ${escHtml(x.movement.document_number || '')}</td>
        <td>${typePill(x.movement.type)}${x.movement.is_transfer ? sub('transferência') : ''}</td>
        <td class="th-left"><b>${escHtml(x.movement.name || x.movement.notes || '—')}</b>${sub(x.hint, 'warn')}</td>
        <td>${money(x.movement.total)}</td>
        <td class="th-left">${escHtml(x.movement.chart_account || '')}</td>
        <td>${btn('Está certo', 'checked', x.movement.id)}</td>
      </tr>`),
    };
  }
  if (tab === 'matched') {
    const rows = r.matched.filter((x) => matchesSearch(x.line.description, x.movement.name, x.line.amount));
    return {
      head: '<tr><th>Data</th><th class="th-left">Histórico do extrato</th><th>Valor</th><th class="th-left">Lançamento do Caixa</th><th>Como</th><th>Ação</th></tr>',
      rows: rows.map((x) => `<tr>
        <td>${brDate(x.line.date)}</td>
        <td class="th-left">${escHtml(x.line.description)}</td>
        <td>${typePill(x.line.amount)} ${money(x.line.amount)}</td>
        <td class="th-left">#${x.movement.id} · ${escHtml(x.movement.name || x.movement.notes || '')}${sub(`${x.movement.label}${x.movement.chart_account ? ` · ${x.movement.chart_account}` : ''}`)}</td>
        <td>${x.how === 'AUTO' ? pill('Automático', 'success') : pill('Lançado/vinculado', 'info')}</td>
        <td>${x.how === 'AUTO' ? '' : btn('Desfazer vínculo', 'unlink', x.line.id)}</td>
      </tr>`),
    };
  }
  const rows = r.ignored.filter((x) => matchesSearch(x.line.description, x.line.amount));
  return {
    head: '<tr><th>Data</th><th class="th-left">Histórico do extrato</th><th>Tipo</th><th>Valor</th><th>Ação</th></tr>',
    rows: rows.map((x) => `<tr>
      <td>${brDate(x.line.date)}</td><td class="th-left">${escHtml(x.line.description)}</td>
      <td>${typePill(x.line.amount)}</td><td>${money(x.line.amount)}</td>
      <td>${btn('Voltar para a lista', 'unignore', x.line.id)}</td></tr>`),
  };
}

const HINTS = {
  missing: 'Lançar cria a movimentação no Caixa já conciliada. Com conta a pagar sugerida, ela recebe a baixa.',
  value_diff: 'Mesmo nome e data perto, mas valor diferente. Vincule se for o mesmo lançamento, ou corrija o valor no Caixa.',
  only_cash: 'Lançamentos do Caixa desta conta no período que não aparecem no extrato (duplicado, conta errada ou ainda não compensado).',
  matched: 'Automático = mesmo tipo, mesmo valor e data dentro da diferença escolhida.',
  ignored: 'Linhas do extrato que não vão para o Caixa (ex.: aplicação automática).',
};

function render() {
  renderSummary();
  renderTabs();
  const { head, rows } = rowsFor(state.tab);
  $('crThead').innerHTML = head;
  $('crTbody').innerHTML = rows.length
    ? rows.join('')
    : `<tr><td colspan="8">${state.result ? 'Nada aqui. 👍' : 'Escolha a conta e importe o extrato do banco.'}</td></tr>`;
  $('crInfo').textContent = `${rows.length} registro${rows.length === 1 ? '' : 's'}`;
  $('crHint').textContent = state.result ? HINTS[state.tab] : '';
  updateSelectedButton();
}

function updateSelectedButton() {
  const n = state.selected.size;
  const b = $('crPostSelected');
  b.disabled = state.tab !== 'missing' || !n;
  b.querySelector('.btn-tool-label').textContent = `Lançar selecionados (${n})`;
}

/* ============================== ações =============================== */

const findMissing = (lineId) => state.result?.missing.find((x) => x.line.id === Number(lineId));
const findLine = (lineId) => {
  const r = state.result;
  if (!r) return null;
  for (const list of [r.missing, r.value_diff, r.matched, r.ignored]) {
    const hit = list.find((x) => x.line.id === Number(lineId));
    if (hit) return hit.line;
  }
  return null;
};

function itemFromSuggestion(x) {
  const s = x.suggestion || {};
  return {
    line_id: x.line.id,
    supplier_name: s.supplier_name || x.line.name || '',
    chart_account_id: s.chart_account_id || null,
    document_type: s.document_type || null,
    document_number: s.document_number || null,
    category: s.category ?? null,
    subcategory: s.subcategory ?? null,
    accounts_payable_id: s.accounts_payable_id || null,
  };
}

async function runPost(items) {
  const out = await post('/lancar', { items });
  if (out.failed) {
    const errors = out.results.filter((r) => !r.ok).map((r) => r.error);
    await notify(`${out.posted} lançada(s) no Caixa. ${out.failed} com erro: ${[...new Set(errors)].join(' ')}`, out.posted ? 'warning' : 'error');
  } else {
    await notify(`${out.posted} lançamento(s) registrado(s) no Caixa e conciliado(s).`, 'success');
  }
  await loadResult();
}

async function postSelected() {
  const items = [...state.selected].map(findMissing).filter(Boolean);
  if (!items.length) return;
  const noChart = items.filter((x) => !x.suggestion?.chart_account_id).length;
  const payables = items.filter((x) => x.suggestion?.accounts_payable_id).length;
  const msg = [
    `Lançar ${items.length} linha(s) no Caixa com a sugestão de cada uma?`,
    payables ? `${payables} conta(s) a pagar sugerida(s) vão receber a baixa.` : '',
    noChart ? `${noChart} linha(s) sem plano de contas vão entrar sem plano (dá para editar no Caixa depois).` : '',
  ].filter(Boolean).join(' ');
  if (!await askConfirm(msg, 'Lançar no Caixa', 'Lançar')) return;
  await runPost(items.map(itemFromSuggestion));
}

const postModal = bindModal($('crPostModal'), { closeButtons: [...$('crPostModal').querySelectorAll('[data-cr-close]')] });
const namesModal = bindModal($('crNamesModal'), { closeButtons: [...$('crNamesModal').querySelectorAll('[data-cr-close]')] });
const linkModal = bindModal($('crLinkModal'), { closeButtons: [...$('crLinkModal').querySelectorAll('[data-cr-close]')] });

function openPostModal(lineId) {
  const x = findMissing(lineId) || (() => {
    const vd = state.result?.value_diff.find((v) => v.line.id === Number(lineId));
    return vd ? { line: vd.line, suggestion: null } : null;
  })();
  if (!x) return;
  state.postLine = x;
  const s = x.suggestion || {};
  $('crPostLine').innerHTML = `Linha do extrato: <b>${brDate(x.line.date)} · ${escHtml(x.line.description)} · ${x.line.amount > 0 ? 'Entrada' : 'Saída'} · ${brl(Math.abs(x.line.amount))}</b>`;
  $('crPostDate').value = x.line.date;
  $('crPostAmount').value = `${x.line.amount > 0 ? 'Entrada' : 'Saída'} · ${brl(Math.abs(x.line.amount))}`;
  $('crPostName').value = s.supplier_name || x.line.name || '';
  $('crPostChart').value = s.chart_account_id ? String(s.chart_account_id) : '';
  $('crPostDocType').value = s.document_type || (/\bPIX\b/i.test(x.line.description) ? 'PIX' : '');
  if ($('crPostDocType').selectedIndex < 0) $('crPostDocType').value = '';
  $('crPostNotes').value = '';
  $('crPostNotes').placeholder = `Conciliação extrato: ${x.line.description}`;
  const hasPayable = !!s.accounts_payable_id;
  show($('crPostPayableWrap'), hasPayable);
  $('crPostPayable').checked = hasPayable;
  $('crPostPayableText').textContent = hasPayable ? `Dar baixa na ${s.reason.toLowerCase()}` : '';
  postModal.open($('crPostName'));
}

async function confirmPost() {
  const x = state.postLine;
  if (!x) return;
  const base = itemFromSuggestion(x);
  const item = {
    ...base,
    movement_date: $('crPostDate').value || x.line.date,
    supplier_name: $('crPostName').value.trim(),
    chart_account_id: $('crPostChart').value ? Number($('crPostChart').value) : null,
    document_type: $('crPostDocType').value || null,
    notes: $('crPostNotes').value.trim(),
    accounts_payable_id: $('crPostPayable').checked ? base.accounts_payable_id : null,
  };
  $('crPostConfirm').disabled = true;
  try {
    postModal.close();
    await runPost([item]);
  } catch (err) {
    await notify(err.message, 'error');
  } finally {
    $('crPostConfirm').disabled = false;
  }
}

async function openLinkModal(lineId) {
  const line = findLine(lineId);
  if (!line) return;
  state.linkLineId = line.id;
  $('crLinkLine').innerHTML = `Linha do extrato: <b>${brDate(line.date)} · ${escHtml(line.description)} · ${brl(Math.abs(line.amount))}</b>`;
  $('crLinkList').innerHTML = '<tr><td colspan="6">Carregando…</td></tr>';
  $('crLinkConfirm').disabled = true;
  linkModal.open();
  try {
    const rows = await api(`/linhas/${line.id}/candidatos`);
    $('crLinkList').innerHTML = rows.length
      ? rows.map((m) => `<tr>
          <td><input type="radio" name="crLinkPick" value="${m.id}"></td>
          <td>${escHtml(m.label)}</td>
          <td class="th-left"><b>${escHtml(m.name || m.notes || '—')}</b></td>
          <td class="th-left">${escHtml(m.chart_account || '')}</td>
          <td>${brl(m.total)}</td>
          <td>${m.gap < 0.005 ? pill('igual', 'success') : brl(m.gap)}</td></tr>`).join('')
      : '<tr><td colspan="6">Nenhum lançamento livre perto desta data. Use Lançar.</td></tr>';
  } catch (err) {
    $('crLinkList').innerHTML = `<tr><td colspan="6">${escHtml(err.message)}</td></tr>`;
  }
}

async function linkTo(lineId, movementId) {
  try {
    await post(`/linhas/${lineId}/vincular`, { cash_movement_id: Number(movementId) });
    await loadResult();
  } catch (err) {
    await notify(err.message, 'error');
  }
}

async function onTableClick(e) {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  const { action, id } = b.dataset;
  try {
    if (action === 'post') openPostModal(id);
    else if (action === 'link') await openLinkModal(id);
    else if (action.startsWith('linkto:')) await linkTo(id, action.split(':')[1]);
    else if (action === 'ignore') { await post(`/linhas/${id}/ignorar`, { ignored: true }); await loadResult(); }
    else if (action === 'unignore') { await post(`/linhas/${id}/ignorar`, { ignored: false }); await loadResult(); }
    else if (action === 'unlink') {
      if (!await askConfirm('Desfazer o vínculo desta linha com o lançamento do Caixa? O lançamento continua no Caixa.', 'Desfazer vínculo', 'Desfazer')) return;
      await post(`/linhas/${id}/desvincular`);
      await loadResult();
    } else if (action === 'checked') { await post(`/caixa/${id}/conferido`, { checked: true }); await loadResult(); }
  } catch (err) {
    await notify(err.message, 'error');
  }
}

/* ========================== importar extrato ========================= */

const importModal = bindModal($('crImportModal'), { closeButtons: [...$('crImportModal').querySelectorAll('[data-cr-close]')] });

const FORMAT_HELP = {
  OFX: 'OFX é o padrão que todo banco exporta (internet banking > extrato > exportar/salvar como OFX ou Money). Lê direto e não duplica se importar de novo.',
  EXCEL: 'Excel (.xlsx/.xls) ou CSV. Na primeira vez indique as colunas; o sistema lembra para esta conta. Confira a leitura antes de conciliar.',
  PDF: 'PDF com texto (não escaneado). O sistema separa data, histórico e valor de cada linha; confira e corrija antes de conciliar.',
};
const FORMAT_ACCEPT = { OFX: '.ofx,.OFX', EXCEL: '.xlsx,.xls,.csv,.txt', PDF: '.pdf,.PDF' };

function resetImportPreview() {
  state.parsed = null;
  show($('crImpPreviewBox'), false);
  show($('crImpMappingBox'), false);
  $('crImpConfirm').disabled = true;
}

function openImportModal() {
  $('crImpAccount').value = $('crAccount').value;
  $('crImpFile').value = '';
  state.fileB64 = null;
  resetImportPreview();
  onFormatChange();
  importModal.open();
}

function onFormatChange() {
  const fmt = $('crImpFormat').value;
  $('crImpFormatHelp').textContent = FORMAT_HELP[fmt];
  $('crImpFile').accept = FORMAT_ACCEPT[fmt];
  if (state.fileB64) readFile(); else resetImportPreview();
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('Não foi possível abrir o arquivo.'));
    reader.readAsDataURL(file);
  });
}

async function onFileChange() {
  const file = $('crImpFile').files?.[0];
  if (!file) { state.fileB64 = null; resetImportPreview(); return; }
  if (file.size > 10 * 1024 * 1024) { await notify('Arquivo maior que 10 MB.', 'warning'); return; }
  const ext = file.name.split('.').pop().toLowerCase();
  const guess = ext === 'ofx' ? 'OFX' : ext === 'pdf' ? 'PDF' : ['xlsx', 'xls', 'csv', 'txt'].includes(ext) ? 'EXCEL' : null;
  if (guess && guess !== $('crImpFormat').value) {
    $('crImpFormat').value = guess;
    $('crImpFormatHelp').textContent = FORMAT_HELP[guess];
  }
  state.fileName = file.name;
  state.fileB64 = await fileToBase64(file);
  await readFile();
}

function currentMapping() {
  if (!state.parsed?.mapping) return null;
  const m = { ...state.parsed.mapping };
  document.querySelectorAll('#crImpMappingBox [data-map]').forEach((sel) => {
    const key = sel.dataset.map;
    m[key] = key === 'mode' ? sel.value : (sel.value === '' ? null : Number(sel.value));
  });
  return m;
}

async function readFile(mapping = null) {
  if (!state.fileB64) return;
  $('crImpConfirm').disabled = true;
  show($('crImpPreviewBox'), true);
  $('crImpInfo').textContent = 'Lendo o arquivo…';
  $('crImpPreview').innerHTML = '';
  try {
    state.parsed = await post('/ler', {
      format: $('crImpFormat').value,
      file_name: state.fileName,
      file_base64: state.fileB64,
      bank_account_id: $('crImpAccount').value,
      ...(mapping ? { mapping } : {}),
    });
  } catch (err) {
    state.parsed = null;
    $('crImpInfo').textContent = `⚠ ${err.message}`;
    return;
  }
  renderMapping();
  renderPreview();
}

function renderMapping() {
  const p = state.parsed;
  const box = $('crImpMappingBox');
  if ($('crImpFormat').value !== 'EXCEL' || !p?.columns) { show(box, false); return; }
  show(box, true);
  const opts = '<option value="">—</option>' + p.columns.map((c) => `<option value="${c.index}">${c.letter} · ${escHtml(c.title)}</option>`).join('');
  box.querySelectorAll('[data-map]').forEach((sel) => {
    const key = sel.dataset.map;
    if (key === 'mode') { sel.value = p.mapping?.mode || 'signed'; return; }
    sel.innerHTML = opts;
    const v = p.mapping?.[key];
    sel.value = v === null || v === undefined ? '' : String(v);
  });
  toggleModeFields();
}

function toggleModeFields() {
  const mode = $('crMapMode').value;
  document.querySelectorAll('#crImpMappingBox [data-mode]').forEach((el) => show(el, el.dataset.mode === mode));
}

function renderPreview() {
  const p = state.parsed;
  const fmt = $('crImpFormat').value;
  if (!p) return;
  if (fmt === 'EXCEL' && !p.mapping_ready) {
    $('crImpInfo').textContent = 'Indique as colunas de Data e Valor (ou Débito/Crédito) para ler a planilha.';
    $('crImpPreview').innerHTML = '';
    return;
  }
  const valid = p.lines.filter((l) => !l.skipped);
  const errors = valid.filter((l) => l.error).length;
  $('crImpInfo').innerHTML = `✅ <b>${escHtml(state.fileName)}</b> · ${valid.length} lançamento(s)`
    + (p.period_start ? ` · período <b>${brDate(p.period_start)} a ${brDate(p.period_end)}</b>` : '')
    + (p.balance_end !== null && p.balance_end !== undefined ? ` · saldo final <b>${brl(p.balance_end)}</b>` : '')
    + (errors ? ` · <b class="fields-error-message">${errors} para corrigir</b>` : '');

  // OFX: mostra só um resumo (até 8 linhas); Excel/PDF: todas, com data e valor editáveis
  const editable = fmt !== 'OFX';
  const list = editable ? p.lines : p.lines.slice(0, 8);
  $('crImpPreview').innerHTML = list.map((l, i) => {
    const idx = p.lines.indexOf(l);
    const status = l.skipped ? `<span class="fields-help">ignorada (${escHtml(l.skipped)})</span>`
      : l.error ? `<b class="fields-error-message">${escHtml(l.error)}</b>` : '✓';
    const date = editable && !l.skipped
      ? `<input type="date" data-edit-date="${idx}" value="${l.line_date || ''}">`
      : brDate(l.line_date);
    const value = editable && !l.skipped
      ? `<input type="text" data-edit-amount="${idx}" value="${l.amount === null ? '' : String(l.amount).replace('.', ',')}" size="10">`
      : (l.amount === null ? '' : brl(l.amount));
    return `<tr><td>${date}</td><td class="th-left">${escHtml(l.description)}</td><td>${value}</td><td>${l.amount && !l.skipped ? typePill(l.amount) : ''}</td><td>${status}</td></tr>`;
  }).join('') + (!editable && p.lines.length > list.length ? `<tr><td colspan="5" class="fields-help">… e mais ${p.lines.length - list.length} linha(s)</td></tr>` : '');

  $('crImpConfirm').disabled = !valid.length || errors > 0;
  $('crImpConfirm').textContent = `🏦 Conciliar ${valid.length} linha(s)`;
}

function onPreviewEdit(e) {
  const p = state.parsed;
  if (!p) return;
  const di = e.target.dataset.editDate;
  const ai = e.target.dataset.editAmount;
  if (di !== undefined) p.lines[di].line_date = e.target.value || null;
  if (ai !== undefined) {
    const raw = e.target.value.trim();
    const n = Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
    p.lines[ai].amount = raw && Number.isFinite(n) && n !== 0 ? Math.round(n * 100) / 100 : null;
  }
  const line = p.lines[di ?? ai];
  line.error = !line.line_date ? 'Data não lida' : (line.amount === null ? 'Valor não lido' : undefined);
  renderPreview();
}

async function confirmImport() {
  const p = state.parsed;
  if (!p) return;
  $('crImpConfirm').disabled = true;
  try {
    const out = await post('/importar', {
      bank_account_id: $('crImpAccount').value,
      format: $('crImpFormat').value,
      file_name: state.fileName,
      lines: p.lines.filter((l) => !l.skipped),
      balance_end: p.balance_end ?? null,
      period_start: p.period_start,
      period_end: p.period_end,
      mapping: $('crImpFormat').value === 'EXCEL' ? currentMapping() : null,
    });
    importModal.close();
    $('crAccount').value = $('crImpAccount').value;
    localStorage.setItem('cashReconciliation.account', $('crAccount').value);
    state.tab = 'missing';
    await loadImports(out.import_id);
    if (out.duplicates) {
      await notify(`${out.inserted} linha(s) nova(s). ${out.duplicates} já tinham sido importadas antes e não foram duplicadas.`, 'info');
    }
  } catch (err) {
    $('crImpConfirm').disabled = false;
    await notify(err.message, 'error');
  }
}

/* ============================== eventos ============================= */

function bind() {
  $('crAccount').addEventListener('change', () => {
    localStorage.setItem('cashReconciliation.account', $('crAccount').value);
    loadImports();
  });
  $('crImport').addEventListener('change', loadResult);
  $('crTolerance').addEventListener('change', loadResult);
  $('crSearch').addEventListener('input', render);
  $('crTabs').addEventListener('click', (e) => {
    const t = e.target.closest('.tab');
    if (!t) return;
    state.tab = t.dataset.tab;
    render();
  });
  $('crTbody').addEventListener('click', onTableClick);
  $('crTable').addEventListener('change', (e) => {
    if (e.target.id === 'crSelectAll') {
      document.querySelectorAll('#crTbody [data-select]').forEach((cb) => {
        cb.checked = e.target.checked;
        const id = Number(cb.dataset.select);
        if (cb.checked) state.selected.add(id); else state.selected.delete(id);
      });
    } else if (e.target.dataset.select) {
      const id = Number(e.target.dataset.select);
      if (e.target.checked) state.selected.add(id); else state.selected.delete(id);
    }
    updateSelectedButton();
  });
  $('crTbody').addEventListener('dblclick', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr && state.tab === 'missing') openPostModal(tr.dataset.id);
  });
  $('crPostSelected').addEventListener('click', () => postSelected().catch((err) => notify(err.message, 'error')));
  $('crDeleteImport').addEventListener('click', async () => {
    const id = $('crImport').value;
    if (!id) return;
    if (!await askConfirm('Excluir esta importação? As linhas não conciliadas saem da lista. O que já foi lançado no Caixa continua lá.', 'Excluir importação', 'Excluir')) return;
    try {
      await api(`/importacoes/${id}`, { method: 'DELETE' });
      await loadImports();
    } catch (err) { await notify(err.message, 'error'); }
  });

  $('crOpenImport').addEventListener('click', openImportModal);
  $('crFillNames').addEventListener('click', openNamesModal);
  $('crNamesConfirm').addEventListener('click', confirmNames);
  $('crNamesAll').addEventListener('change', (e) => {
    document.querySelectorAll('#crNamesList [data-name-id]').forEach((cb) => { cb.checked = e.target.checked; });
  });
  $('crImpFormat').addEventListener('change', onFormatChange);
  $('crImpFile').addEventListener('change', () => onFileChange().catch((err) => notify(err.message, 'error')));
  $('crImpAccount').addEventListener('change', () => { if (state.fileB64) readFile(); });
  $('crImpMappingBox').addEventListener('change', (e) => {
    if (e.target.id === 'crMapMode') toggleModeFields();
    readFile(currentMapping());
  });
  $('crImpPreview').addEventListener('change', onPreviewEdit);
  $('crImpConfirm').addEventListener('click', confirmImport);

  $('crPostConfirm').addEventListener('click', confirmPost);
  $('crPostForm').addEventListener('submit', (e) => { e.preventDefault(); confirmPost(); });

  $('crLinkList').addEventListener('change', () => { $('crLinkConfirm').disabled = !document.querySelector('input[name="crLinkPick"]:checked'); });
  $('crLinkConfirm').addEventListener('click', async () => {
    const pick = document.querySelector('input[name="crLinkPick"]:checked');
    if (!pick || !state.linkLineId) return;
    linkModal.close();
    await linkTo(state.linkLineId, pick.value);
  });
}

async function init() {
  bind();
  try {
    await loadBase();
    await loadImports();
    if (!state.imports.length && state.accounts.length) openImportModal();
  } catch (err) {
    await notify(err.message, 'error');
  }
}

init();
