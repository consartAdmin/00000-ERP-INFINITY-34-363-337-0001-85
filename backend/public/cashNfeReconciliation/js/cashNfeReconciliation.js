// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashNfeReconciliation.js — Conciliação Saídas do Caixa x DF-e        ║
// ║ CONSART ERP                                                          ║
// ║ - NF-e recebidas no CNPJ (Gestão DF-e) x SAÍDAS do Caixa             ║
// ║ - Abas: Notas sem pagamento / Saídas sem nota / Valor diferente /    ║
// ║   Conciliadas / Ignoradas                                             ║
// ║ - Vincular (N saídas ↔ nota), Aceitar sugestões, Ignorar, Sem nota   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { apiFetch } from '/public/includes/js/apiFetch.js';
import { notify, askConfirm, bindModal, escHtml, normText } from '/public/includes/js/listPage.js';

const API = '/api/caixa/conciliacao-dfe';
const $ = (id) => document.getElementById(id);

const state = {
  result: null,
  tab: 'missing',
  selected: new Set(),  // notas marcadas (aceitar sugestão)
  linkNote: null,       // { note, movements } do modal Vincular
  pickMovement: null,   // { movement, notes } do modal Escolher nota
};

/* ============================ formatação ============================ */

const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brDate = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const pill = (text, tone) => `<span class="summary-pill summary-pill--${tone}">${escHtml(text)}</span>`;
const money = (n) => `<b>${brl(n)}</b>`;
const help = (text) => (text ? `<br><span class="fields-help">${escHtml(text)}</span>` : '');
const alertText = (text) => (text ? `<br><span class="fields-error-message">${escHtml(text)}</span>` : '');
const cnpjMask = (d) => {
  const s = String(d || '');
  return s.length === 14 ? s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : s;
};
const noteLabel = (n) => `NF-e ${n.number}${n.series ? ` · Série ${n.series}` : ''}`;
const movName = (m) => m.name || '(sem nome)';
const btn = (label, action, id, tone = 'btn-view') => `<button type="button" class="btn ${tone} btn-sm" data-action="${action}" data-id="${id}">${label}</button>`;

async function api(path, options = {}) {
  const res = await apiFetch(`${API}${path}`, options);
  return res?.data ?? res;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });

/* ============================== dados =============================== */

function period() {
  const v = $('cdMonth').value; // AAAA-MM
  if (!/^\d{4}-\d{2}$/.test(v)) return {};
  const [y, m] = v.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${v}-01`, end: `${v}-${String(last).padStart(2, '0')}` };
}

async function loadBase() {
  const now = new Date();
  const params = new URLSearchParams(location.search);
  $('cdMonth').value = params.get('mes') || localStorage.getItem('cashNfeReconciliation.month')
    || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [accounts, groups] = await Promise.all([
    apiFetch('/api/bank-accounts?active=true').then((r) => r?.data || []).catch(() => []),
    api('/grupos-plano').catch(() => []),
  ]);
  $('cdAccount').innerHTML = '<option value="">Todas as contas</option>'
    + accounts.map((a) => `<option value="${a.id}">${escHtml(a.name)}${a.bank_name ? ` · ${escHtml(a.bank_name)}` : ''}</option>`).join('');
  $('cdChart').innerHTML = '<option value="">Todas as saídas</option>'
    + (groups || []).map((g) => `<option value="${escHtml(g.code)}">Plano ${escHtml(g.code)}.x · ${escHtml(g.name)}</option>`).join('');
  const savedChart = localStorage.getItem('cashNfeReconciliation.chart');
  if (savedChart && [...$('cdChart').options].some((o) => o.value === savedChart)) $('cdChart').value = savedChart;
}

async function loadResult() {
  const { start, end } = period();
  state.selected.clear();
  if (!start) {
    state.result = null;
    render();
    return;
  }
  localStorage.setItem('cashNfeReconciliation.month', $('cdMonth').value);
  localStorage.setItem('cashNfeReconciliation.chart', $('cdChart').value);
  $('cdTbody').innerHTML = '<tr><td>Comparando as notas com o Caixa…</td></tr>';
  const qs = new URLSearchParams({ inicio: start, fim: end, dias: $('cdDays').value });
  if ($('cdAccount').value) qs.set('conta', $('cdAccount').value);
  if ($('cdChart').value) qs.set('plano', $('cdChart').value);
  try {
    state.result = await api(`?${qs}`);
  } catch (err) {
    state.result = null;
    $('cdTbody').innerHTML = `<tr><td>${escHtml(err.message)}</td></tr>`;
    return;
  }
  render();
}

/* ============================== render ============================== */

function renderSummary() {
  const r = state.result;
  if (!r) { $('cdSummary').innerHTML = ''; return; }
  const k = r.kpis;
  $('cdSummary').innerHTML = `
    <div class="summary-pill summary-pill--primary" title="NF-e recebidas no CNPJ, autorizadas, emitidas no mês (sem as ignoradas)"><span>DF-e:</span><strong>${k.notes} notas ${brl(k.notes_total)}</strong></div>
    <div class="summary-pill summary-pill--success"><span>Conciliadas:</span><strong>${k.matched}</strong></div>
    <div class="summary-pill summary-pill--danger"><span>Notas sem pagamento:</span><strong>${k.missing} ${brl(k.missing_total)}</strong></div>
    <div class="summary-pill summary-pill--warning"><span>Saídas sem nota:</span><strong>${k.only_cash} ${brl(k.only_cash_total)}</strong></div>
    <div class="summary-pill summary-pill--info"><span>Valor diferente:</span><strong>${k.value_diff}</strong></div>`;
}

function renderTabs() {
  const k = state.result?.kpis || {};
  const labels = {
    missing: `Notas sem pagamento (${k.missing || 0})`,
    only_cash: `Saídas sem nota (${k.only_cash || 0})`,
    value_diff: `Valor diferente (${k.value_diff || 0})`,
    matched: `Conciliadas (${k.matched || 0})`,
    ignored: `Ignoradas (${k.ignored || 0})`,
  };
  document.querySelectorAll('#cdTabs .tab').forEach((b) => {
    b.textContent = labels[b.dataset.tab];
    b.classList.toggle('is-active', b.dataset.tab === state.tab);
    b.setAttribute('aria-selected', b.dataset.tab === state.tab ? 'true' : 'false');
  });
}

function matchesSearch(...texts) {
  const term = normText($('cdSearch').value);
  if (!term) return true;
  const termDigits = term.replace(/\D+/g, '');
  return texts.some((t) => {
    const s = String(t ?? '');
    return normText(s).includes(term) || normText(s.replace('.', ',')).includes(term)
      || (termDigits.length >= 4 && s.replace(/\D+/g, '').includes(termDigits));
  });
}

const noteSearch = (n) => [n.number, n.issuer_name, n.issuer_cnpj, n.total, n.key];
const movSearch = (m) => [m.name, m.notes, m.document_number, m.amount, m.account];

function noteCell(n) {
  return `<td class="th-left"><b>${escHtml(n.issuer_name || '—')}</b>${help(cnpjMask(n.issuer_cnpj))}</td>`;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Parcelas do Contas a Pagar: vencimento, valor e o dia em que foi paga */
function payablesHtml(row) {
  const p = row.payables || [];
  if (!p.length) return '';
  const today = todayIso();
  return p.map((x, i) => {
    const head = `${p.length > 1 ? `Parcela ${i + 1}/${p.length} · ` : ''}vence ${brDate(x.due_date)} · ${brl(x.total)}`;
    if (x.paid) {
      return `<br><span class="fields-help">${escHtml(head)} · <b>paga em ${x.payment_date ? brDate(x.payment_date) : '(sem data)'}</b></span>`;
    }
    const partial = x.amount_paid > 0 ? ` · pago ${brl(x.amount_paid)}${x.payment_date ? ` em ${brDate(x.payment_date)}` : ''}` : '';
    const late = x.due_date && x.due_date < today;
    return late
      ? `<br><span class="fields-error-message">${escHtml(`${head}${partial} · em aberto (vencida)`)}</span>`
      : `<br><span class="fields-help">${escHtml(`${head}${partial} · em aberto`)}</span>`;
  }).join('');
}

function statusCell(row) {
  const tone = { 'Ainda não venceu': 'info', 'Sem entrada': 'warning', 'Conta a pagar vencida': 'danger' }[row.status] || 'warning';
  const entry = row.note.has_entry ? 'Nota de Entrada lançada' : '';
  const head = row.status === 'Sem conta a pagar'
    ? `${escHtml(entry)}${help('Não está no Contas a Pagar')}`
    : `${pill(row.status, tone)}${entry && row.status !== 'Sem entrada' ? help(entry) : ''}`;
  return `${head}${payablesHtml(row)}`;
}

/** Saída do Caixa: dia do pagamento (Caixa) e, se conciliada, o dia no extrato */
function movLine(m) {
  const bank = m.statement_date ? ` · no extrato ${brDate(m.statement_date)}` : '';
  return `Pago em <b>${brDate(m.date)}</b> · ${escHtml(m.account || '—')} · ${escHtml(movName(m))}${m.document_number ? ` · doc ${escHtml(m.document_number)}` : ''} · ${brl(m.amount)}${escHtml(bank)}`;
}

function rowsFor(tab) {
  const r = state.result;
  if (!r) return { head: '', rows: [] };
  if (tab === 'missing') {
    const rows = r.missing.filter((x) => matchesSearch(...noteSearch(x.note), x.suggestion?.movement?.name));
    return {
      head: '<tr><th class="table-col-select"><input type="checkbox" id="cdSelectAll" title="Marcar as que têm sugestão"></th><th>Emissão</th><th>Nota</th><th class="th-left">Emitente</th><th>Total</th><th>Entrada / Contas a Pagar</th><th class="th-left">Sugestão no Caixa</th><th>Ação</th></tr>',
      rows: rows.map((x) => {
        const s = x.suggestion;
        return `<tr data-note="${x.note.id}">
          <td class="table-col-select">${s ? `<input type="checkbox" data-select="${x.note.id}" ${state.selected.has(x.note.id) ? 'checked' : ''}>` : ''}</td>
          <td>${brDate(x.note.issue_date)}</td>
          <td>${escHtml(noteLabel(x.note))}</td>
          ${noteCell(x.note)}
          <td>${money(x.note.total)}</td>
          <td>${statusCell(x)}</td>
          <td class="th-left">${s ? `${movLine(s.movement)}${alertText(s.reason)}` : '—'}</td>
          <td>${s ? btn('Aceitar', 'accept', x.note.id, 'btn-save') : ''} ${btn('Vincular', 'link', x.note.id)} ${x.note.has_entry ? '' : btn('Entrada', 'entry', x.note.id)} ${btn('Ignorar', 'ignore', x.note.id)}</td>
        </tr>`;
      }),
    };
  }
  if (tab === 'only_cash') {
    const rows = r.only_cash.filter((x) => matchesSearch(...movSearch(x.movement), x.suggestion?.note?.issuer_name, x.suggestion?.note?.number));
    return {
      head: '<tr><th>Pago em</th><th>Nº Doc</th><th>Conta</th><th class="th-left">Nome</th><th>Valor</th><th class="th-left">Plano de contas</th><th class="th-left">Sugestão de nota</th><th>Ação</th></tr>',
      rows: rows.map((x) => {
        const m = x.movement;
        const s = x.suggestion;
        return `<tr data-movement="${m.id}">
          <td><b>${brDate(m.date)}</b>${m.statement_date ? help(`extrato ${brDate(m.statement_date)}`) : ''}</td>
          <td>${escHtml(m.document_number || '—')}</td>
          <td>${escHtml(m.account || '—')}</td>
          <td class="th-left"><b>${escHtml(movName(m))}</b>${help(m.notes)}</td>
          <td>${money(m.amount)}</td>
          <td class="th-left">${escHtml(m.chart || '—')}</td>
          <td class="th-left">${s ? `${escHtml(noteLabel(s.note))} · ${escHtml(s.note.issuer_name)} · ${brl(s.note.total)}${alertText(s.reason)}` : '—'}</td>
          <td>${s ? btn('Aceitar', `acceptm:${s.note.id}`, m.id, 'btn-save') : ''} ${btn('Vincular nota', 'pick', m.id)} ${btn('Sem nota', 'noinvoice', m.id)}</td>
        </tr>`;
      }),
    };
  }
  if (tab === 'value_diff' || tab === 'matched') {
    const list = tab === 'value_diff' ? r.value_diff : r.matched;
    const rows = list.filter((x) => matchesSearch(...noteSearch(x.note), ...x.movements.flatMap(movSearch)));
    return {
      head: `<tr><th>Emissão</th><th>Nota</th><th class="th-left">Emitente</th><th>Total</th><th class="th-left">Pagamento(s) no Caixa / Contas a Pagar</th><th>${tab === 'value_diff' ? 'Diferença' : 'Como casou'}</th><th>Ação</th></tr>`,
      rows: rows.map((x) => `<tr data-note="${x.note.id}">
        <td>${brDate(x.note.issue_date)}</td>
        <td>${escHtml(noteLabel(x.note))}</td>
        ${noteCell(x.note)}
        <td>${money(x.note.total)}</td>
        <td class="th-left">${x.movements.map(movLine).join('<br>')}${help(x.partial || '')}${payablesHtml(x)}</td>
        <td>${tab === 'value_diff' ? `<b class="fields-error-message">${escHtml(x.diff_text)}</b>${help(x.how)}` : pill(x.how, x.manual ? 'primary' : (x.partial ? 'info' : 'success'))}</td>
        <td>${btn(tab === 'value_diff' ? 'Vincular mais' : 'Vincular', 'link', x.note.id)} ${x.manual ? btn('Desfazer', 'unlink', x.note.id) : ''}</td>
      </tr>`),
    };
  }
  const rows = r.ignored.filter((x) => (x.kind === 'NOTE' ? matchesSearch(...noteSearch(x.note)) : matchesSearch(...movSearch(x.movement))));
  return {
    head: '<tr><th>O quê</th><th>Data</th><th class="th-left">Nota / Saída</th><th>Valor</th><th>Ação</th></tr>',
    rows: rows.map((x) => (x.kind === 'NOTE'
      ? `<tr><td>${pill('Nota ignorada', 'info')}</td><td>${brDate(x.note.issue_date)}</td>
          <td class="th-left"><b>${escHtml(noteLabel(x.note))} · ${escHtml(x.note.issuer_name)}</b>${help(cnpjMask(x.note.issuer_cnpj))}</td>
          <td>${money(x.note.total)}</td><td>${btn('Voltar para a lista', 'unignore', x.note.id)}</td></tr>`
      : `<tr><td>${pill('Saída sem nota', 'warning')}</td><td>Pago em ${brDate(x.movement.date)}</td>
          <td class="th-left"><b>${escHtml(movName(x.movement))}</b>${help(`${x.movement.account}${x.movement.chart ? ` · ${x.movement.chart}` : ''}`)}</td>
          <td>${money(x.movement.amount)}</td><td>${btn('Voltar para a lista', 'reinvoice', x.movement.id)}</td></tr>`)),
  };
}

const HINTS = {
  missing: 'Notas recebidas no CNPJ sem saída no Caixa. Canceladas, denegadas e notas com Desconhecimento ou Operação não realizada ficam de fora.',
  only_cash: 'Saídas do mês sem nota. "Sem nota" marca a saída como conferida (ex.: compra no cartão sem NF-e no CNPJ).',
  value_diff: 'A soma das saídas não bate com a nota e não há parcela a vencer que explique a diferença.',
  matched: 'Uma nota pode ter várias saídas (parcelas). Desfazer só aparece no que foi vinculado à mão.',
  ignored: 'Notas ignoradas (ex.: bonificação, remessa) e saídas marcadas Sem nota.',
};

function render() {
  renderSummary();
  renderTabs();
  const { head, rows } = rowsFor(state.tab);
  $('cdThead').innerHTML = head;
  $('cdTbody').innerHTML = rows.length
    ? rows.join('')
    : `<tr><td colspan="8">${state.result ? 'Nada aqui. 👍' : 'Escolha o mês.'}</td></tr>`;
  $('cdInfo').textContent = `${rows.length} registro${rows.length === 1 ? '' : 's'}`;
  $('cdHint').textContent = state.result ? HINTS[state.tab] : '';
  updateSelectedButton();
}

function updateSelectedButton() {
  const n = state.selected.size;
  const b = $('cdAcceptSelected');
  b.disabled = state.tab !== 'missing' || !n;
  b.querySelector('.btn-tool-label').textContent = `Aceitar sugestões (${n})`;
}

/* ============================== ações =============================== */

const findMissing = (id) => state.result?.missing.find((x) => x.note.id === Number(id));
const findNoteAnywhere = (id) => {
  const r = state.result;
  for (const list of [r?.missing, r?.value_diff, r?.matched]) {
    const hit = (list || []).find((x) => x.note.id === Number(id));
    if (hit) return hit.note;
  }
  return null;
};

async function link(noteId, movementIds, fill = true) {
  const out = await post(`/notas/${noteId}/vincular`, { cash_movement_ids: movementIds, preencher: !!fill });
  return out;
}

async function acceptSuggestions(noteIds) {
  let ok = 0;
  const errors = [];
  for (const id of noteIds) {
    const x = findMissing(id);
    if (!x?.suggestion) continue;
    try {
      await link(id, [x.suggestion.movement.id], true);
      ok += 1;
    } catch (err) { errors.push(`${noteLabel(x.note)}: ${err.message}`); }
  }
  await notify(errors.length ? `${ok} vinculada(s). Erros:\n${errors.join('\n')}` : `${ok} nota(s) vinculada(s) à saída sugerida.`, errors.length ? 'warning' : 'success');
  await loadResult();
}

const linkModal = bindModal($('cdLinkModal'), { closeButtons: [...$('cdLinkModal').querySelectorAll('[data-cd-close]')] });
const noteModal = bindModal($('cdNoteModal'), { closeButtons: [...$('cdNoteModal').querySelectorAll('[data-cd-close]')] });

function updateLinkSum() {
  const st = state.linkNote;
  if (!st) return;
  const picked = [...document.querySelectorAll('#cdLinkList [data-pick]:checked')].map((cb) => Number(cb.dataset.pick));
  const total = picked.reduce((s, id) => s + (st.movements.find((m) => m.id === id)?.amount || 0), 0);
  const already = st.movements.filter((m) => m.linked_here).length;
  $('cdLinkSum').innerHTML = `<span>Marcadas:</span><strong>${picked.length} saída${picked.length === 1 ? '' : 's'} ${brl(total)} de ${brl(st.note.total)}</strong>${already ? `<span>(${already} já vinculada${already > 1 ? 's' : ''})</span>` : ''}`;
  $('cdLinkConfirm').disabled = !picked.some((id) => !st.movements.find((m) => m.id === id)?.linked_here);
}

async function openLinkModal(noteId) {
  let data;
  try {
    data = await api(`/notas/${noteId}/candidatos?dias=${$('cdDays').value}`);
  } catch (err) { await notify(err.message, 'error'); return; }
  state.linkNote = data;
  const n = data.note;
  $('cdLinkNote').innerHTML = `${escHtml(noteLabel(n))} · <b>${escHtml(n.issuer_name)}</b> · emissão ${brDate(n.issue_date)} · total <b>${brl(n.total)}</b>`;
  $('cdLinkDups').textContent = n.dups?.length
    ? `${n.dups.length} duplicata${n.dups.length > 1 ? 's' : ''}: ${n.dups.map((d) => `${brDate(d.due_date)} ${brl(d.value)}`).join(' · ')}`
    : 'Nota sem duplicatas no XML.';
  $('cdLinkFillText').textContent = `Preencher Nome e Nº Doc vazios da saída com os dados da nota (${n.issuer_name} · ${n.number})`;
  $('cdLinkList').innerHTML = data.movements.length
    ? data.movements.map((m) => `<tr>
        <td><input type="checkbox" data-pick="${m.id}" ${m.linked_here ? 'checked disabled' : ''} ${m.linked_to ? 'title="Já vinculada a outra nota"' : ''}></td>
        <td>${brDate(m.date)}${m.statement_date ? help(`extrato ${brDate(m.statement_date)}`) : ''}</td><td>${escHtml(m.account || '—')}</td>
        <td class="th-left"><b>${escHtml(movName(m))}</b>${m.linked_to ? alertText(`já é da ${m.linked_to}`) : ''}${m.no_invoice ? help('marcada Sem nota') : ''}</td>
        <td>${escHtml(m.document_number || '—')}</td>
        <td>${money(m.amount)}${m.value_match ? help('valor da nota/duplicata') : ''}</td>
        <td class="th-left">${escHtml(m.notes || '')}</td></tr>`).join('')
    : '<tr><td colspan="7">Nenhuma saída parecida no período. Aumente o prazo do pagamento no filtro.</td></tr>';
  updateLinkSum();
  linkModal.open();
}

async function confirmLink() {
  const st = state.linkNote;
  if (!st) return;
  const ids = [...document.querySelectorAll('#cdLinkList [data-pick]:checked:not(:disabled)')].map((cb) => Number(cb.dataset.pick));
  if (!ids.length) return;
  $('cdLinkConfirm').disabled = true;
  try {
    linkModal.close();
    const out = await link(st.note.id, ids, $('cdLinkFill').checked);
    await notify(`${out.linked} saída(s) vinculada(s)${out.filled ? `, ${out.filled} com Nome/Nº Doc preenchido` : ''}.`, 'success');
  } catch (err) { await notify(err.message, 'error'); }
  await loadResult();
}

function renderNoteList() {
  const st = state.pickMovement;
  if (!st) return;
  const term = normText($('cdNoteSearch').value);
  const list = st.notes.filter((n) => !term || matchesSearchTerm(term, noteSearch(n)));
  $('cdNoteList').innerHTML = list.length
    ? list.map((n) => {
      const why = [n.value_match ? 'valor' : '', n.supplier_match ? 'fornecedor' : ''].filter(Boolean).join(' + ');
      return `<tr><td><input type="radio" name="cdNotePick" value="${n.id}"></td>
        <td>${brDate(n.issue_date)}</td><td>${escHtml(noteLabel(n))}</td>
        <td class="th-left"><b>${escHtml(n.issuer_name)}</b>${help(cnpjMask(n.issuer_cnpj))}</td>
        <td>${money(n.total)}</td><td>${why ? pill(why, 'success') : '—'}</td></tr>`;
    }).join('')
    : '<tr><td colspan="6">Nenhuma nota encontrada.</td></tr>';
  $('cdNoteConfirm').disabled = true;
}

function matchesSearchTerm(term, texts) {
  const termDigits = term.replace(/\D+/g, '');
  return texts.some((t) => {
    const s = String(t ?? '');
    return normText(s).includes(term) || (termDigits.length >= 3 && s.replace(/\D+/g, '').includes(termDigits));
  });
}

async function openNoteModal(movementId) {
  let data;
  try {
    data = await api(`/saidas/${movementId}/candidatos?dias=${$('cdDays').value}`);
  } catch (err) { await notify(err.message, 'error'); return; }
  state.pickMovement = data;
  $('cdNoteMovement').innerHTML = movLine(data.movement);
  $('cdNoteSearch').value = '';
  renderNoteList();
  noteModal.open($('cdNoteSearch'));
}

async function confirmNote() {
  const st = state.pickMovement;
  const pick = document.querySelector('input[name="cdNotePick"]:checked');
  if (!st || !pick) return;
  $('cdNoteConfirm').disabled = true;
  try {
    noteModal.close();
    const out = await link(pick.value, [st.movement.id], $('cdNoteFill').checked);
    await notify(`Saída vinculada à nota${out.filled ? ' e Nome/Nº Doc preenchidos' : ''}.`, 'success');
  } catch (err) { await notify(err.message, 'error'); }
  await loadResult();
}

async function openEntry(noteId) {
  const n = findNoteAnywhere(noteId);
  if (!n) return;
  try { await navigator.clipboard.writeText(n.key); } catch { /* sem permissão: segue */ }
  window.open('/public/nfeInbox/nfeInbox.html', '_blank', 'noopener');
  await notify(`A Gestão DF-e abriu em outra aba. A chave da ${noteLabel(n)} foi copiada: cole na busca e use "Entrada NF".\n${n.key}`, 'info');
}

async function onTableClick(e) {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  const id = Number(b.dataset.id);
  const action = b.dataset.action;
  try {
    if (action === 'accept') return await acceptSuggestions([id]);
    if (action.startsWith('acceptm:')) {
      await link(Number(action.split(':')[1]), [id], true);
      await notify('Saída vinculada à nota sugerida.', 'success');
      return await loadResult();
    }
    if (action === 'link') return await openLinkModal(id);
    if (action === 'pick') return await openNoteModal(id);
    if (action === 'entry') return await openEntry(id);
    if (action === 'ignore') {
      await post(`/notas/${id}/ignorar`, { ignored: true });
      return await loadResult();
    }
    if (action === 'unignore') {
      await post(`/notas/${id}/ignorar`, { ignored: false });
      return await loadResult();
    }
    if (action === 'noinvoice') {
      await post(`/saidas/${id}/sem-nota`, { no_invoice: true });
      return await loadResult();
    }
    if (action === 'reinvoice') {
      await post(`/saidas/${id}/sem-nota`, { no_invoice: false });
      return await loadResult();
    }
    if (action === 'unlink') {
      if (!await askConfirm('Desfazer os vínculos feitos à mão desta nota? As saídas voltam para a lista.', 'Desfazer vínculo', 'Desfazer')) return;
      await post(`/notas/${id}/desvincular`, {});
      return await loadResult();
    }
  } catch (err) {
    await notify(err.message, 'error');
  }
}

/* ============================== eventos ============================= */

function bind() {
  ['cdMonth', 'cdAccount', 'cdChart', 'cdDays'].forEach((id) => $(id).addEventListener('change', loadResult));
  $('cdSearch').addEventListener('input', render);
  $('cdTabs').addEventListener('click', (e) => {
    const t = e.target.closest('.tab');
    if (!t) return;
    state.tab = t.dataset.tab;
    render();
  });
  $('cdTbody').addEventListener('click', onTableClick);
  $('cdTable').addEventListener('change', (e) => {
    if (e.target.id === 'cdSelectAll') {
      document.querySelectorAll('#cdTbody [data-select]').forEach((cb) => {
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
  $('cdAcceptSelected').addEventListener('click', async () => {
    const ids = [...state.selected];
    if (!ids.length) return;
    if (!await askConfirm(`Vincular ${ids.length} nota(s) à saída sugerida de cada uma? Nome e Nº Doc vazios das saídas são preenchidos com os dados da nota.`, 'Aceitar sugestões', 'Vincular')) return;
    await acceptSuggestions(ids);
  });

  $('cdLinkList').addEventListener('change', updateLinkSum);
  $('cdLinkConfirm').addEventListener('click', confirmLink);
  $('cdNoteSearch').addEventListener('input', renderNoteList);
  $('cdNoteList').addEventListener('change', () => { $('cdNoteConfirm').disabled = !document.querySelector('input[name="cdNotePick"]:checked'); });
  $('cdNoteConfirm').addEventListener('click', confirmNote);
}

async function init() {
  bind();
  try {
    await loadBase();
    await loadResult();
  } catch (err) {
    await notify(err.message, 'error');
  }
}

init();
