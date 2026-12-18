// ╔══════════════════════════════════════════════════════════════════════╗
// ║ pdvControl.js — Controle do PDV (Caixas · Vendas salvas · Ocorrências)║
// ╚══════════════════════════════════════════════════════════════════════╝

import { apiFetch } from '/public/includes/js/apiFetch.js';

const API = '/api/pdv-control';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const qty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const at = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const fmtDoc = (v, mask = false) => {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length === 11) return mask ? d.replace(/^(\d{3})\d{3}(\d{3})(\d{2})$/, '$1.***.$2-$3') : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return d;
};
const PAY = { DINHEIRO: 'Dinheiro', PIX: 'PIX', DEBITO: 'Débito', CREDITO: 'Crédito', OUTROS: 'Outros' };
// Prefixo da empresa no gateway (ex.: /sodiminas) para o link público do cliente
const BASE = window.location.pathname.replace(/\/(public\/)?pdvControl\/.*$/i, '');

const state = { tab: 'caixas', data: {} };

function ymd(d) { return d.toISOString().slice(0, 10); }
function defaultRange() {
  const now = new Date();
  return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
}
function setRange(r) {
  $('#pc-range').value = { startDate: r.from, endDate: r.to };
}
function filters() {
  const r = $('#pc-range')?.value || {};
  return { from: r.startDate || '', to: r.endDate || '', terminal: $('#pc-terminal').value };
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

/* ── Carregamento ──────────────────────────────────────────────────── */
async function loadAll() {
  const f = filters();
  const savedStatus = $('#pc-saved-status').value;
  const [caixas, abertos, salvas, ocorr] = await Promise.all([
    apiFetch(`${API}/caixas?${qs(f)}`),
    apiFetch(`${API}/caixas?${qs({ status: 'ABERTO' })}`),
    apiFetch(`${API}/vendas-salvas?${qs({ status: savedStatus, q: $('#pc-saved-q').value, ...(savedStatus === 'ABERTA' ? {} : { from: f.from, to: f.to }) })}`),
    apiFetch(`${API}/ocorrencias?${qs({ ...f, type: $('#pc-occ-type').value })}`),
  ]).catch((error) => { showError(error); return []; });
  if (!caixas) return;
  state.data = { caixas: caixas.data, abertos: abertos.data, salvas: salvas.data, ocorr: ocorr.data };
  fillTerminals(caixas.data.terminals);
  renderCards();
  renderCaixas();
  renderSalvas();
  renderOcorrencias();
  renderInfo();
}

function showError(error) {
  const msg = esc(error?.message || 'Erro ao carregar.');
  ['#pc-tb-caixas', '#pc-tb-salvas', '#pc-tb-ocorrencias'].forEach((id) => {
    const tb = $(id);
    tb.innerHTML = `<tr><td colspan="13" class="pc-empty">${msg}</td></tr>`;
  });
}

function fillTerminals(list = []) {
  const sel = $('#pc-terminal');
  const cur = sel.value;
  sel.innerHTML = `<option value="">Todos os caixas</option>${list.map((t) => `<option ${t === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
}

function renderCards() {
  const { caixas, abertos, salvas, ocorr } = state.data;
  const open = abertos.sessions || [];
  $('#pc-k-open').textContent = open.length;
  $('#pc-k-open-sub').textContent = open.length ? open.map((s) => `${s.terminal} · ${s.operator_name || ''}`).join(' | ') : 'Nenhum caixa aberto';
  const loose = caixas.without_session || { sales: 0, total: 0 };
  const sold = caixas.sessions.reduce((s, x) => s + Number(x.total || 0), 0) + Number(loose.total || 0);
  const count = caixas.sessions.reduce((s, x) => s + Number(x.sales || 0), 0);
  $('#pc-k-sold').textContent = money(sold);
  // Vendas sem caixa (ex.: NFC-e do sistema anterior) somam no total e aparecem à parte no subtítulo
  $('#pc-k-sold-sub').textContent = `${count} venda(s) em ${caixas.sessions.length} caixa(s)`
    + (Number(loose.sales) ? ` + ${loose.sales} sem caixa (${money(loose.total)})` : '');
  const closed = caixas.sessions.filter((s) => s.status === 'FECHADO');
  const diff = closed.reduce((s, x) => s + Number(x.difference || 0), 0);
  const withDiff = closed.filter((s) => Math.abs(Number(s.difference || 0)) >= 0.01).length;
  $('#pc-k-diff').innerHTML = `<span class="${diff < 0 ? 'pc-neg' : diff > 0 ? 'pc-pos' : ''}">${money(diff)}</span>`;
  $('#pc-k-diff-sub').textContent = `${withDiff} de ${closed.length} fechamento(s) com diferença`;
  $('#pc-k-saved').textContent = money(salvas.totals?.open_total);
  $('#pc-k-saved-sub').textContent = `${salvas.totals?.open_count || 0} conta(s) aberta(s)`;
  const canc = ocorr.occurrences.filter((o) => o.kind === 'CANCELADA').length;
  const devs = ocorr.occurrences.filter((o) => o.kind === 'DEVOLUCAO').length;
  $('#pc-k-occ').textContent = `${canc} · ${devs} · ${ocorr.occurrences.length - canc - devs}`;
  $('#pc-k-occ-sub').textContent = money(ocorr.occurrences.reduce((s, o) => s + Number(o.total || 0), 0));
}

function renderInfo() {
  const n = { caixas: state.data.caixas?.sessions.length, salvas: state.data.salvas?.saved.length, ocorrencias: state.data.ocorr?.occurrences.length }[state.tab] || 0;
  $('#pc-info').textContent = `${n} registro(s)`;
}

/* ── Caixas ────────────────────────────────────────────────────────── */
function diffCell(v, status) {
  if (status !== 'FECHADO') return '<span class="pc-sub">—</span>';
  const d = Number(v || 0);
  if (Math.abs(d) < 0.01) return '<span class="pc-pos">OK</span>';
  return `<span class="${d < 0 ? 'pc-neg' : 'pc-pos'}">${d > 0 ? '+' : ''}${money(d)}</span>`;
}

function renderCaixas() {
  const rows = state.data.caixas.sessions;
  $('#pc-tb-caixas').innerHTML = rows.map((s) => `<tr>
    <td>${s.session_id}</td><td>${esc(s.terminal)}</td><td>${esc(s.operator_name || '')}</td>
    <td>${at(s.opened_at)}</td><td>${s.closed_at ? `${at(s.closed_at)}<span class="pc-sub">${esc(s.closed_by_name || '')}</span>` : '—'}</td>
    <td class="r">${money(s.opening_amount)}</td><td class="r">${s.sales}${s.canceled ? `<span class="pc-sub">${s.canceled} cancel.</span>` : ''}</td>
    <td class="r"><b>${money(s.total)}</b>${s.non_fiscal ? `<span class="pc-sub">${s.non_fiscal} sem fiscal</span>` : ''}</td>
    <td class="r">${money(s.sangrias)}</td><td class="r">${money(s.suprimentos)}</td>
    <td class="r">${diffCell(s.difference, s.status)}</td>
    <td>${s.status === 'ABERTO' ? '<span class="pc-chip pc-chip--info">Aberto</span>' : '<span class="pc-chip pc-chip--off">Fechado</span>'}</td>
    <td><button class="pc-link" data-caixa="${s.session_id}">Detalhes</button></td></tr>`).join('')
    || '<tr><td colspan="13" class="pc-empty">Nenhum caixa no período.</td></tr>';
}

async function openCaixa(id) {
  const { data } = await apiFetch(`${API}/caixas/${id}`);
  const s = data.session;
  const counted = s.counted || {};
  const methods = Object.keys(data.expected || {});
  const ind = data.indicators || {};
  modal(`Caixa nº ${s.session_id} · ${esc(s.terminal)}`, `${esc(s.operator_name || '')} · aberto ${at(s.opened_at)}${s.closed_at ? ` · fechado ${at(s.closed_at)} por ${esc(s.closed_by_name || '')}` : ' · em aberto'}`, `
    <div class="pc-kv">
      <div>Vendas<b>${ind.sales || 0}</b></div><div>Total vendido<b>${money(ind.total)}</b></div><div>Ticket médio<b>${money(ind.ticket)}</b></div>
      <div>Canceladas<b>${ind.canceled || 0}</b></div><div>Sem valor fiscal<b>${ind.non_fiscal || 0}</b></div><div>NFC-e autorizadas<b>${ind.nfce_authorized || 0}</b></div>
      <div>Fundo de troco<b>${money(s.opening_amount)}</b></div><div>Sangrias<b>${money(ind.sangrias)}</b></div><div>Suprimentos<b>${money(ind.suprimentos)}</b></div>
    </div>
    <h4>Conferência por forma de pagamento</h4>
    <table class="table table-zebra"><thead><tr><th>Forma</th><th class="r">Sistema</th><th class="r">Contado</th><th class="r">Diferença</th></tr></thead><tbody>
      ${methods.map((m) => { const e = Number(data.expected[m] || 0); const c = counted[m]; const d = c == null ? null : Number(c) - e; return `<tr><td>${PAY[m] || esc(m)}</td><td class="r">${money(e)}</td><td class="r">${c == null ? '—' : money(c)}</td><td class="r">${d == null ? '—' : diffCell(d, 'FECHADO')}</td></tr>`; }).join('')}
    </tbody></table>
    ${s.closing_notes ? `<p class="pc-sub">Obs. do fechamento: ${esc(s.closing_notes)}</p>` : ''}
    <h4>Sangrias e suprimentos</h4>
    <table class="table table-zebra"><thead><tr><th>Hora</th><th>Tipo</th><th>Operador</th><th>Motivo</th><th class="r">Valor</th></tr></thead><tbody>
      ${(data.movements || []).map((m) => `<tr><td>${at(m.created_at)}</td><td>${esc(m.movement_type)}</td><td>${esc(m.operator_name || '')}</td><td>${esc(m.reason || '')}</td><td class="r">${money(m.amount)}</td></tr>`).join('') || '<tr><td colspan="5" class="pc-empty">Nenhum movimento.</td></tr>'}
    </tbody></table>
    <h4>Vendas do caixa</h4>
    <table class="table table-zebra"><thead><tr><th>Hora</th><th>Venda</th><th>Cliente</th><th>Pagamento</th><th>Situação</th><th class="r">Total</th></tr></thead><tbody>
      ${(data.sales || []).map((v) => `<tr><td>${at(v.sold_at)}</td><td>#${v.sale_id}${v.nfce_number ? `<span class="pc-sub">NFC-e ${esc(v.nfce_number)}</span>` : ''}</td><td>${esc(v.customer_name || 'Consumidor final')}</td>
        <td>${(v.payments || []).map((p) => PAY[p.method] || esc(p.method)).join(', ')}</td><td>${saleChip(v)}</td><td class="r">${money(v.total)}</td></tr>`).join('') || '<tr><td colspan="6" class="pc-empty">Nenhuma venda.</td></tr>'}
    </tbody></table>`);
}

function saleChip(v) {
  if (v.status === 'CANCELADA') return '<span class="pc-chip pc-chip--danger">Cancelada</span>';
  if (v.nfce_status === 'SEM_VALOR_FISCAL') return '<span class="pc-chip pc-chip--wait">Sem valor fiscal</span>';
  if (v.nfce_status === 'AUTORIZADA') return '<span class="pc-chip pc-chip--ok">NFC-e autorizada</span>';
  return `<span class="pc-chip pc-chip--off">${esc(v.nfce_status || 'Pendente')}</span>`;
}

/* ── Vendas salvas ─────────────────────────────────────────────────── */
function confCell(v) {
  if (v.link_current && v.confirmed_at) return `<span class="pc-chip pc-chip--ok">✓ Confirmado</span><span class="pc-sub">${esc(v.confirmed_name || '')} · ${at(v.confirmed_at)}</span>`;
  if (v.link_current) return `<span class="pc-chip pc-chip--wait">Aguardando</span><span class="pc-sub">link enviado ${at(v.link_at)}</span>`;
  if (v.confirmed_at) return `<span class="pc-chip pc-chip--off">Versão nova sem link</span><span class="pc-sub">anterior confirmada ${at(v.confirmed_at)}</span>`;
  return '<span class="pc-chip pc-chip--off">Sem link</span>';
}
const STATUS_CHIP = { ABERTA: '<span class="pc-chip pc-chip--info">Aberta</span>', CONCLUIDA: '<span class="pc-chip pc-chip--ok">Concluída</span>', EXCLUIDA: '<span class="pc-chip pc-chip--danger">Excluída</span>' };

function renderSalvas() {
  const rows = state.data.salvas.saved;
  $('#pc-tb-salvas').innerHTML = rows.map((v) => `<tr>
    <td><b>${esc(v.label || '—')}</b></td>
    <td>${esc(v.customer_name || 'Consumidor final')}${v.customer_doc ? `<span class="pc-sub">${fmtDoc(v.customer_doc)}</span>` : ''}</td>
    <td>${esc(v.terminal || '')}</td><td>${at(v.opened_at)}</td>
    <td>${at(v.saved_at)}<span class="pc-sub">salva ${v.saves_count || 1}x · ${esc(v.last_operator || v.operator_name || '')}</span></td>
    <td class="r">${v.items_count}<span class="pc-sub">${qty(v.units)} un.</span></td><td class="r"><b>${money(v.total)}</b></td>
    <td>${STATUS_CHIP[v.status] || esc(v.status)}</td><td>${confCell(v)}</td>
    <td><button class="pc-link" data-salva="${esc(v.parked_id)}">Ver comprovante</button></td></tr>`).join('')
    || '<tr><td colspan="10" class="pc-empty">Nenhuma venda salva.</td></tr>';
}

/** Comprovante de produtos retirados (mesmo conteúdo do link do cliente) + confirmações com assinatura. */
function receiptBody(sale, receipts) {
  const p = sale.payload || {};
  const groups = new Map();
  for (const it of p.items || []) {
    const key = String(it.added_at || p.created_at || '').slice(0, 16);
    if (!groups.has(key)) groups.set(key, { when: it.added_at || p.created_at, items: [] });
    groups.get(key).items.push(it);
  }
  const blocks = [...groups.values()].sort((a, b) => String(a.when).localeCompare(String(b.when))).map((g) => {
    const sub = g.items.reduce((s, it) => s + it.quantity * it.unit_price - (it.discount || 0), 0);
    return `<div class="pc-grp"><div class="pc-gh"><span>Retirado em ${at(g.when)}</span><span>${money(sub)}</span></div>
      ${g.items.map((it) => `<div class="pc-it"><span>${qty(it.quantity)} ${esc(it.unit)}</span><span>${esc(it.description)}${it.grade_name ? ` · ${esc(it.grade_name)}` : ''}<span class="pc-sub">Cód. ${esc(it.product_code || '')}</span></span><span class="r">${money(it.unit_price)}</span><b class="r">${money(it.quantity * it.unit_price - (it.discount || 0))}</b></div>`).join('')}</div>`;
  }).join('');
  const conf = receipts.map((r) => `<div class="pc-conf"><div>
      <b>${r.confirmed_at ? '✓ Confirmado' : 'Aguardando confirmação'}</b> <span class="pc-sub">Link enviado em ${at(r.created_at)} · versão de ${at(r.saved_at)}${r.viewed_at ? ` · aberto em ${at(r.viewed_at)}` : ' · ainda não aberto'}</span>
      ${r.confirmed_at ? `<span class="pc-sub">${esc(r.confirmed_name || '')} · ${fmtDoc(r.confirmed_doc)} · ${at(r.confirmed_at)}${r.confirmed_ip ? ` · IP ${esc(r.confirmed_ip)}` : ''}</span>` : ''}
      <span class="pc-acts"><button class="pc-link" data-open-link="${esc(r.token)}">Abrir página do cliente</button>${r.confirmed_at ? '' : `<button class="pc-link pc-del" data-del-receipt="${esc(r.token)}">Excluir</button>`}</span>
    </div>${r.signature ? `<img alt="Assinatura" src="${esc(r.signature)}">` : '<span></span>'}</div>`).join('');
  return `
    <span class="pc-tag">NÃO É DOCUMENTO FISCAL · A NOTA SAI NO FECHAMENTO</span>
    <div class="pc-kv" style="margin-top:12px">
      <div>Identificação<b>${esc(sale.label || p.label || '')}</b></div>
      <div>Cliente<b>${esc(sale.customer_name || p.customer?.name || 'Consumidor final')}</b></div>
      <div>CPF/CNPJ<b>${fmtDoc(sale.customer_doc || p.customer?.doc) || '—'}</b></div>
      <div>Aberta em<b>${at(sale.opened_at || p.created_at)}</b></div>
      <div>Atualizada em<b>${at(sale.saved_at || p.saved_at)}</b></div>
      <div>Caixa<b>${esc(sale.terminal || '')}</b></div>
    </div>
    ${p.notes ? `<p class="pc-sub">Observação: ${esc(p.notes)}</p>` : ''}
    ${blocks}
    ${p.discount ? `<div class="pc-gh" style="margin-top:10px"><span>Descontos</span><span>− ${money(p.discount)}</span></div>` : ''}
    <div class="pc-tot"><span>Total</span><span>${money(p.total ?? sale.total)}</span></div>
    <h4>Confirmações do cliente</h4>
    ${conf || '<p class="pc-sub">Nenhum link enviado para esta venda.</p>'}`;
}

async function openSalva(id) {
  const { data } = await apiFetch(`${API}/vendas-salvas/${encodeURIComponent(id)}`);
  const body = receiptBody(data.sale, data.receipts);
  modal('Comprovante de produtos retirados', `${esc(data.sale.label || '')} · ${STATUS_CHIP[data.sale.status] || ''}`, body, [
    `<button class="btn btn-new btn-sm" data-print>🖨️ Imprimir</button>`,
  ]);
  $('#pc-modal [data-print]')?.addEventListener('click', () => printHtml('Comprovante de produtos retirados', body));
  $$('#pc-modal [data-del-receipt]').forEach((b) => b.addEventListener('click', () => deleteReceipt(b, id)));
}

/** Exclui confirmação pendente: 1º clique pede confirmação, 2º clique exclui. */
async function deleteReceipt(btn, parkedId) {
  const reset = () => { btn.disabled = false; btn.classList.toggle('is-armed', false); btn.textContent = 'Excluir'; };
  if (!btn.classList.contains('is-armed')) {
    btn.classList.toggle('is-armed', true);
    btn.textContent = 'Clique de novo para excluir';
    setTimeout(() => { if (btn.isConnected && !btn.disabled) reset(); }, 4000);
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Excluindo…';
  try {
    await apiFetch(`${API}/comprovantes/${encodeURIComponent(btn.dataset.delReceipt)}`, { method: 'DELETE' });
    await openSalva(parkedId);
    loadAll();
  } catch (error) {
    reset();
    alert(error.message);
  }
}

function printHtml(title, body) {
  const css = [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => `<link rel="stylesheet" href="${l.href}">`).join('');
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>${css}<style>body{padding:24px;background:#fff}.pc-link{display:none}</style></head><body><h2>${esc(title)}</h2>${body}</body></html>`);
  w.document.close();
  w.onload = () => w.print();
}

/* ── Ocorrências ───────────────────────────────────────────────────── */
const REFUND_LABEL = { DINHEIRO: 'dinheiro', PIX: 'Pix', DEBITO: 'débito', CREDITO: 'crédito', OUTROS: 'outros', VALE_TROCA: 'vale-troca' };
function renderOcorrencias() {
  const { occurrences, by_operator: ops } = state.data.ocorr;
  $('#pc-tb-ocorrencias').innerHTML = occurrences.map((o) => `<tr>
    <td>${at(o.sold_at)}</td>
    <td>${o.kind === 'CANCELADA' ? `<span class="pc-chip pc-chip--danger">Cancelada</span>${o.nfce_number ? `<span class="pc-sub">NFC-e ${esc(o.nfce_number)}${o.cancel_protocol ? ` · prot. ${esc(o.cancel_protocol)}` : ''}</span>` : ''}`
      : o.kind === 'DEVOLUCAO' ? `<span class="pc-chip pc-chip--wait">Devolução</span><span class="pc-sub">${o.nfe_number ? `NF-e ${esc(o.nfe_number)}` : 'sem nota'} · ${esc(REFUND_LABEL[o.refund_method] || o.refund_method || '')}${o.credit_code ? ` ${esc(o.credit_code)}` : ''}</span>`
      : '<span class="pc-chip pc-chip--wait">Sem valor fiscal</span>'}</td>
    <td>${esc(o.terminal || '')}${o.session_id ? `<span class="pc-sub">caixa nº ${o.session_id}</span>` : ''}</td><td>${esc(o.operator_name || '')}</td>
    <td>#${o.sale_id}</td><td>${esc(o.customer_name || 'Consumidor final')}${o.customer_doc ? `<span class="pc-sub">${fmtDoc(o.customer_doc)}</span>` : ''}</td>
    <td class="r">${o.items}</td><td class="r"><b>${money(o.total)}</b></td>
    <td>${esc(o.cancel_reason || '')}${o.canceled_at ? `<span class="pc-sub">${at(o.canceled_at)}${o.canceled_by ? ` · ${esc(o.canceled_by)}` : ''}${o.authorized_by ? ` · autorizado por ${esc(o.authorized_by)}` : ''}</span>` : ''}${o.nfe_pdf_url ? `<span class="pc-sub"><a href="${esc(o.nfe_pdf_url)}" target="_blank" rel="noopener">DANFE da devolução</a></span>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="9" class="pc-empty">Nenhuma ocorrência no período.</td></tr>';
  $('#pc-tb-operadores').innerHTML = ops.map((o) => `<tr><td>${esc(o.operator_name)}</td><td class="r">${o.canceled}</td><td class="r">${o.returns || 0}</td><td class="r">${o.non_fiscal}</td><td class="r">${money(o.canceled_total + o.non_fiscal_total + (o.returns_total || 0))}</td></tr>`).join('')
    || '<tr><td colspan="5" class="pc-empty">—</td></tr>';
}

/* ── Novo caixa (criado pelo ERP) ──────────────────────────────────── */
const pad = (n) => String(n).padStart(2, '0');
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

async function openNewCaixa() {
  const { data } = await apiFetch(`${API}/vendas-sem-caixa`);
  const loose = data.sales || [];
  const times = loose.map((v) => new Date(v.sold_at)).filter((d) => !Number.isNaN(d.getTime()));
  const first = times.length ? new Date(Math.min(...times)) : new Date();
  const last = times.length ? new Date(Math.max(...times)) : new Date();
  first.setSeconds(0, 0);
  last.setSeconds(0, 0);
  last.setMinutes(last.getMinutes() + 1);
  const legacy = loose.some((v) => v.pdv_origin === 'LEGADO_NS_CLIENT');
  const terminals = state.data.caixas?.terminals || [];
  const body = `
    <div class="pc-form">
      <div class="fields fields-h-6 fields-font-3"><label for="nc-terminal">Caixa (terminal)</label>
        <input id="nc-terminal" list="nc-terminals" value="${esc(loose[0]?.terminal || '')}" maxlength="40" placeholder="Ex.: CAIXA 01" />
        <datalist id="nc-terminals">${terminals.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>
      <div class="fields fields-h-6 fields-font-3"><label for="nc-operator">Operador</label>
        <input id="nc-operator" maxlength="120" value="${esc(loose[0]?.operator_name || '')}" /></div>
      <div class="fields fields-h-6 fields-font-3"><label for="nc-amount">Fundo de troco (R$)</label>
        <input id="nc-amount" inputmode="decimal" value="0,00" /></div>
      <div class="fields fields-h-6 fields-font-3"><label for="nc-opened">Aberto em</label>
        <input id="nc-opened" type="datetime-local" value="${localInput(first)}" /></div>
      <div class="fields fields-h-6 fields-font-3"><label for="nc-closed">Fechado em (vazio = fica aberto)</label>
        <input id="nc-closed" type="datetime-local" value="${localInput(last)}" /></div>
      <div class="fields fields-h-6 fields-font-3"><label for="nc-notes">Observação</label>
        <input id="nc-notes" maxlength="500" value="${legacy ? 'NFC-e importadas do sistema anterior' : ''}" /></div>
    </div>
    <h4>Vendas sem caixa <span class="pc-sub" style="display:inline">· já vêm marcadas as do período entre abertura e fechamento</span></h4>
    <div class="table-scroll" style="max-height:300px">
      <table class="table table-zebra table-sticky-head"><thead><tr>
        <th><input type="checkbox" id="nc-all" aria-label="Marcar todas"></th><th>Data</th><th>Venda</th><th>Cliente</th><th>Pagamento</th><th>Situação</th><th class="r">Total</th>
      </tr></thead><tbody>
      ${loose.map((v) => `<tr><td><input type="checkbox" data-sale="${v.sale_id}" data-at="${esc(v.sold_at)}" data-total="${v.status === 'CANCELADA' ? 0 : Number(v.total || 0)}"></td>
        <td>${at(v.sold_at)}</td><td>#${v.sale_id}${v.nfce_number ? `<span class="pc-sub">NFC-e ${esc(v.nfce_number)}</span>` : ''}</td>
        <td>${esc(v.customer_name || 'Consumidor final')}</td><td>${(v.payments || []).map((p) => PAY[p.method] || esc(p.method)).join(', ')}</td>
        <td>${saleChip(v)}</td><td class="r">${money(v.total)}</td></tr>`).join('') || '<tr><td colspan="7" class="pc-empty">Nenhuma venda sem caixa.</td></tr>'}
      </tbody></table>
    </div>
    <div class="pc-tot"><span id="nc-count">0 venda(s) selecionada(s)</span><span id="nc-total">${money(0)}</span></div>
    <p class="pc-sub">Caixa fechado: esperado e contado ficam iguais ao que o sistema calcula (diferença zero). Estoque e financeiro não mudam.</p>
    <p class="pc-neg" id="nc-error" hidden></p>`;
  modal('Novo caixa', 'Cria um caixa pelo ERP e liga a ele as vendas que estão sem caixa', body, [
    '<button class="btn btn-new btn-sm" id="nc-save">💾 Criar caixa</button>',
  ]);

  const boxes = $$('#pc-modal [data-sale]');
  const sum = () => {
    const on = boxes.filter((b) => b.checked);
    $('#nc-count').textContent = `${on.length} venda(s) selecionada(s)`;
    $('#nc-total').textContent = money(on.reduce((s, b) => s + Number(b.dataset.total || 0), 0));
    $('#nc-all').checked = boxes.length > 0 && on.length === boxes.length;
  };
  const byPeriod = () => {
    const o = new Date($('#nc-opened').value);
    const c = $('#nc-closed').value ? new Date($('#nc-closed').value) : null;
    boxes.forEach((b) => { const d = new Date(b.dataset.at); b.checked = d >= o && (!c || d <= c); });
    sum();
  };
  boxes.forEach((b) => b.addEventListener('change', sum));
  $('#nc-all').addEventListener('change', (e) => { boxes.forEach((b) => { b.checked = e.target.checked; }); sum(); });
  ['#nc-opened', '#nc-closed'].forEach((id) => $(id).addEventListener('change', byPeriod));
  byPeriod();

  $('#nc-save').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const err = $('#nc-error');
    err.hidden = true;
    const opened = $('#nc-opened').value;
    const closed = $('#nc-closed').value;
    const payload = {
      terminal: $('#nc-terminal').value.trim(),
      operator_name: $('#nc-operator').value.trim(),
      opening_amount: $('#nc-amount').value,
      opened_at: opened ? new Date(opened).toISOString() : '',
      closed_at: closed ? new Date(closed).toISOString() : '',
      notes: $('#nc-notes').value.trim(),
      sale_ids: boxes.filter((b) => b.checked).map((b) => Number(b.dataset.sale)),
    };
    btn.disabled = true;
    try {
      const res = await apiFetch(`${API}/caixas`, { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' } });
      closeModal();
      await loadAll();
      openCaixa(res.data.session_id);
    } catch (error) {
      err.textContent = error?.message || 'Não foi possível criar o caixa.';
      err.hidden = false;
      btn.disabled = false;
    }
  });
}

/* ── Modal ─────────────────────────────────────────────────────────── */
function modal(title, sub, body, actions = []) {
  const el = $('#pc-modal');
  el.innerHTML = `<div class="pc-md" role="dialog" aria-modal="true"><div class="pc-mh"><div><b>${title}</b><span>${sub || ''}</span></div><button class="pc-x" data-close aria-label="Fechar">✕</button></div>
    <div class="pc-mb">${body}</div><div class="pc-mf">${actions.join('')}<button class="btn btn-clean btn-sm" data-close>Fechar</button></div></div>`;
  el.hidden = false;
  $$('[data-close]', el).forEach((b) => b.addEventListener('click', closeModal));
  $$('[data-open-link]', el).forEach((b) => b.addEventListener('click', () => window.open(`${window.location.origin}${BASE}/api/pdv/r/${b.dataset.openLink}`, '_blank', 'noopener')));
}
function closeModal() { const el = $('#pc-modal'); el.hidden = true; el.innerHTML = ''; }

/* ── Eventos ───────────────────────────────────────────────────────── */
function setTab(tab) {
  state.tab = tab;
  $$('[role=tab]').forEach((b) => { const on = b.dataset.tab === tab; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
  $$('.pc-panel').forEach((p) => p.classList.toggle('is-active', p.dataset.panel === tab));
  $$('.pc-tab-tools').forEach((t) => { t.hidden = t.dataset.tools !== tab; });
  renderInfo();
}

async function init() {
  await customElements.whenDefined('date-range-field');
  setRange(defaultRange());
  $$('[role=tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('#pc-apply').addEventListener('click', loadAll);
  $('#pc-new-caixa').addEventListener('click', () => openNewCaixa().catch((error) => alert(error.message)));
  $('#pc-reset').addEventListener('click', () => { setRange(defaultRange()); $('#pc-terminal').value = ''; loadAll(); });
  ['#pc-saved-status', '#pc-occ-type', '#pc-terminal'].forEach((s) => $(s).addEventListener('change', loadAll));
  let t;
  $('#pc-saved-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(loadAll, 350); });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-caixa]');
    if (c) openCaixa(c.dataset.caixa).catch((err) => alert(err.message));
    const s = e.target.closest('[data-salva]');
    if (s) openSalva(s.dataset.salva).catch((err) => alert(err.message));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  $('#pc-modal').addEventListener('click', (e) => { if (e.target.id === 'pc-modal') closeModal(); });
  loadAll();
}

init();
