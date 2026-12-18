// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseQuotation.editor.js — editor da Cotação de Compra            ║
// ║ Passo 1: itens (manual / reposição / abaixo do mínimo) e             ║
// ║          fornecedores (busca / sugeridos pelos produtos) + pedido    ║
// ║          de cotação (PDF ou e-mail)                                  ║
// ║ Passo 2: grade de preços (produtos × fornecedores), menor preço em   ║
// ║          verde, vencedor por item, totais e economia                 ║
// ║ Passo 3: gerar 1 ordem de compra por fornecedor vencedor             ║
// ║ Tudo é salvo de uma vez (PUT /api/purchasing/quotations/:id).        ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';
import {
  api, notify, confirmCenter, escapeHtml, fmtMoney, fmtNum, fmtQty, fmtPrice, fmtDate, fmtPct, fmtTaxId,
  todayIso, addDaysIso, statusPill, QUOTATION_STATUS, ORDER_STATUS, openPdf, withBusy, createAutocomplete,
  sendEmailDialog,
} from './purchasing.shared.js';
import { computeComparison, priceOf, bestOf, toNumber } from './purchaseQuotations.calc.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

let keySeq = 0;
const newKey = () => `k${++keySeq}`;

const state = {
  id: null,
  quotation: null,
  items: [],
  suppliers: [],
  orders: [],
  step: 1,
  dirty: false,
  saving: false,
  cmp: null,
};

const readOnly = () => ['FINISHED', 'CANCELLED'].includes(state.quotation?.status);

/* ──────────────────────────────────────────────────────────────
   Carga / gravação
────────────────────────────────────────────────────────────── */
function applyData(data) {
  state.id = data.quotation.quotation_id;
  state.quotation = data.quotation;
  const oldSup = new Map(state.items.map((i) => [i.product_id, i.productSuppliers]));
  state.items = data.items.map((i) => ({ ...i, key: newKey(), productSuppliers: oldSup.get(i.product_id) || null }));
  state.suppliers = data.suppliers.map((s) => ({ ...s }));
  state.orders = data.orders || [];
  setDirty(false);
}

async function loadProductSuppliers() {
  const missing = state.items.filter((i) => i.product_id && !i.productSuppliers).map((i) => i.product_id);
  if (!missing.length) return;
  try {
    const list = await api.get(`/products/by-ids?ids=${missing.join(',')}`);
    const byId = new Map(list.map((p) => [p.product_id, p]));
    state.items.forEach((i) => {
      const p = byId.get(i.product_id);
      if (p && !i.productSuppliers) i.productSuppliers = p.suppliers || [];
    });
  } catch (error) {
    console.warn('[cotação] fornecedores dos produtos', error);
  }
}

async function load() {
  const id = Number(new URLSearchParams(window.location.search).get('id'));
  if (id > 0) {
    try {
      applyData(await api.get(`/quotations/${id}`));
      await loadProductSuppliers();
    } catch (error) {
      notify(`Não foi possível abrir a cotação: ${error.message}`, 'error');
      return;
    }
  } else {
    state.quotation = { status: 'DRAFT', quotation_date: todayIso(), title: '', notes: '' };
  }
  fillHeader();
  if (state.id && state.items.length && state.suppliers.length) {
    const hasPrices = state.items.some((i) => i.prices.length);
    state.step = state.orders.length ? 3 : (hasPrices ? 2 : 1);
  }
  renderAll();
}

function readHeader() {
  return {
    title: $('#qTitle').value.trim(),
    quotation_date: $('#qDate').value || null,
    response_due: $('#qDue').value || null,
    notes: $('#qNotes').value.trim(),
  };
}

function payload() {
  return {
    ...readHeader(),
    suppliers: state.suppliers.map((s) => ({
      supplier_id: s.supplier_id,
      supplier_email: s.supplier_email,
      delivery_days: s.delivery_days,
      payment_terms: s.payment_terms,
      freight_type: s.freight_type,
      freight_value: s.freight_value,
      valid_until: s.valid_until,
      notes: s.notes,
    })),
    items: state.items.map((i) => ({
      item_id: i.item_id || null,
      product_id: i.product_id,
      product_code: i.product_code,
      description: i.description,
      unit: i.unit,
      quantity: i.quantity,
      last_cost: i.last_cost,
      winner_supplier_id: i.winner_supplier_id,
      notes: i.notes,
      prices: i.prices.filter((p) => state.suppliers.some((s) => s.supplier_id === p.supplier_id)),
    })),
  };
}

async function save({ quiet = false } = {}) {
  if (state.saving) return false;
  if (readOnly()) return true;
  const bad = state.items.find((i) => !(Number(i.quantity) > 0));
  if (bad) {
    notify(`Informe a quantidade de "${bad.description}".`, 'warning');
    goStep(1);
    return false;
  }
  state.saving = true;
  try {
    const body = payload();
    const data = await withBusy($('#btnSave'), () => (state.id
      ? api.put(`/quotations/${state.id}`, body)
      : api.post('/quotations', body)), 'Salvando...');
    const isNew = !state.id;
    applyData(data);
    await loadProductSuppliers();
    if (isNew) window.history.replaceState(null, '', `?id=${state.id}`);
    fillHeader();
    renderAll();
    if (!quiet) notify(`Cotação ${state.quotation.quotation_number} salva.`);
    return true;
  } catch (error) {
    notify(`Erro ao salvar: ${error.message}`, 'error');
    return false;
  } finally {
    state.saving = false;
  }
}

/** Salva antes de PDF / e-mail / gerar ordens. */
async function ensureSaved() {
  if (state.id && !state.dirty) return true;
  return save({ quiet: true });
}

function setDirty(v = true) {
  state.dirty = v;
  const el = $('#qDirty');
  if (el) el.hidden = !v;
}

/* ──────────────────────────────────────────────────────────────
   Cabeçalho / passos
────────────────────────────────────────────────────────────── */
function fillHeader() {
  const q = state.quotation || {};
  $('#qNumber').value = q.quotation_number || '';
  $('#qTitle').value = q.title || '';
  $('#qDate').value = q.quotation_date || todayIso();
  $('#qDue').value = q.response_due || '';
  $('#qNotes').value = q.notes || '';
  document.title = `${q.quotation_number ? `COTAÇÃO ${q.quotation_number}` : 'NOVA COTAÇÃO DE COMPRA'} | CONSART ERP`;
}

function renderHeaderState() {
  const q = state.quotation || {};
  $('#qStatus').innerHTML = statusPill(QUOTATION_STATUS, q.status || 'DRAFT');
  const ro = readOnly();
  ['#qTitle', '#qDate', '#qDue', '#qNotes', '#addProduct', '#addSupplier', '#btnImportRepl', '#btnImportMin',
    '#btnSuggestSup', '#btnLowest', '#selSingle', '#btnSave'].forEach((s) => { const el = $(s); if (el) el.disabled = ro; });
  const cancel = $('#btnCancelQ');
  cancel.hidden = !state.id;
  cancel.querySelector('span').textContent = ro ? 'Reabrir cotação' : 'Cancelar cotação';
  cancel.className = `btn ${ro ? 'btn-toolbar' : 'btn-danger'} btn-sm`;
  $('#btnDuplicate').hidden = !state.id;
  $('#btnComparisonPdf').disabled = !state.id;
  $('#btnGenerate').disabled = q.status === 'CANCELLED';

  const hasItems = state.items.length > 0;
  const hasSup = state.suppliers.length > 0;
  const priced = state.items.some((i) => i.prices.some((p) => p.unit_price > 0));
  $('#step1').textContent = `${hasItems && hasSup ? '✓ ' : ''}1. Itens (${state.items.length}) e fornecedores (${state.suppliers.length})`;
  $('#step2').textContent = `${priced ? '✓ ' : ''}2. Preços e comparativo`;
  $('#step3').textContent = `${state.orders.length ? '✓ ' : ''}3. Ordens de compra${state.orders.length ? ` (${state.orders.length})` : ''}`;
  $('#step1').classList.toggle('is-ok', hasItems && hasSup);
  $('#step2').classList.toggle('is-ok', priced);
  $('#step3').classList.toggle('is-ok', state.orders.length > 0);
}

function goStep(n) {
  state.step = n;
  [1, 2, 3].forEach((k) => {
    $(`#panel${k}`).hidden = k !== n;
    $(`#step${k}`).classList.toggle('is-on', k === n);
  });
  if (n === 2) renderMatrix();
  if (n === 3) renderOrders();
}

function renderAll() {
  renderHeaderState();
  renderItems();
  renderSuppliers();
  renderMatrix();
  renderOrders();
  goStep(state.step);
}

/* ──────────────────────────────────────────────────────────────
   Passo 1 — itens
────────────────────────────────────────────────────────────── */
function productSupplierChips(item) {
  const list = item.productSuppliers || [];
  if (!list.length) return '<span class="pc-muted">—</span>';
  const inQ = new Set(state.suppliers.map((s) => s.supplier_id));
  return `<div class="pc-chips">${list.slice(0, 5).map((s) => `<span class="pc-chip${s.is_primary ? ' is-primary' : ''}${inQ.has(s.supplier_id) ? ' is-in' : ''}" title="${escapeHtml(s.name)}">${escapeHtml(shortName(s.name))}${s.is_primary ? ' ★' : ''}</span>`).join('')}${list.length > 5 ? `<span class="pc-chip">+${list.length - 5}</span>` : ''}</div>`;
}

function shortName(name) {
  const words = String(name || '').replace(/\b(LTDA|EIRELI|ME|EPP|S\/?A|COMERCIO|COM\.?|IND\.?|INDUSTRIA|DISTRIBUIDORA|ATACADO|DE|DA|DO|E)\b\.?/gi, ' ').trim().split(/\s+/).filter(Boolean);
  return (words.slice(0, 2).join(' ') || String(name || '')).slice(0, 18);
}

function renderItems() {
  const body = $('#itemsBody');
  const ro = readOnly();
  if (!state.items.length) {
    body.innerHTML = '<tr><td colspan="9" class="pc-empty">Nenhum produto. Busque acima ou importe a sugestão de reposição.</td></tr>';
    return;
  }
  body.innerHTML = state.items.map((i, idx) => `
    <tr data-key="${i.key}">
      <td>${idx + 1}</td>
      <td class="pc-left"><b>${escapeHtml(i.description)}</b><small>${escapeHtml(i.product_code || 'sem código')}</small></td>
      <td>${escapeHtml(i.unit || '')}</td>
      <td>${fmtQty(i.stock_qty)}</td>
      <td class="pc-nowrap">${fmtQty(i.stock_min)} / ${fmtQty(i.stock_max)}</td>
      <td><input class="pc-input" data-f="quantity" value="${fmtQty(i.quantity)}" inputmode="decimal"${ro ? ' disabled' : ''}></td>
      <td><input class="pc-input" data-f="last_cost" value="${i.last_cost === null || i.last_cost === undefined ? '' : fmtPrice(i.last_cost)}" inputmode="decimal" title="Custo atual do produto (usado para calcular a economia)"${ro ? ' disabled' : ''}></td>
      <td>${productSupplierChips(i)}</td>
      <td>${ro ? '' : '<button type="button" class="pc-del" data-del title="Remover">🗑</button>'}</td>
    </tr>`).join('');
}

function onItemsInput(event) {
  const input = event.target.closest('input[data-f]');
  if (!input) return;
  const item = state.items.find((i) => i.key === input.closest('tr').dataset.key);
  if (!item) return;
  const n = toNumber(input.value);
  if (input.dataset.f === 'quantity') item.quantity = n;
  else item.last_cost = n;
  setDirty();
}

function onItemsClick(event) {
  if (!event.target.closest('[data-del]')) return;
  const key = event.target.closest('tr').dataset.key;
  state.items = state.items.filter((i) => i.key !== key);
  setDirty();
  renderItems();
  renderSuppliers();
  renderHeaderState();
}

function addProducts(products) {
  let added = 0;
  let updated = 0;
  products.forEach((p) => {
    const qty = Number(p.quantity ?? p.suggestion) > 0 ? Number(p.quantity ?? p.suggestion) : 1;
    const existing = state.items.find((i) => i.product_id && i.product_id === p.product_id);
    if (existing) {
      if (p.quantity !== undefined || p.suggestion !== undefined) { existing.quantity = qty; updated += 1; }
      return;
    }
    state.items.push({
      key: newKey(),
      item_id: null,
      product_id: p.product_id,
      product_code: p.product_code,
      description: p.description,
      unit: p.unit || 'UN',
      quantity: qty,
      last_cost: p.cost_price > 0 ? p.cost_price : null,
      stock_qty: p.stock_qty,
      stock_min: p.stock_min,
      stock_max: p.stock_max,
      winner_supplier_id: null,
      notes: '',
      prices: [],
      productSuppliers: p.suppliers || [],
    });
    added += 1;
  });
  if (added || updated) setDirty();
  renderItems();
  renderSuppliers();
  renderHeaderState();
  return { added, updated };
}

/* importar: reposição / abaixo do mínimo */
let importRows = [];
function renderImport() {
  const f = $('#importFilter').value.trim().toLowerCase();
  const inQ = new Set(state.items.map((i) => i.product_id));
  const rows = importRows.filter((r) => !f || `${r.description} ${r.product_code} ${(r.suppliers || []).map((s) => s.name).join(' ')}`.toLowerCase().includes(f));
  $('#importBody').innerHTML = rows.length ? rows.map((r) => {
    const primary = (r.suppliers || []).find((s) => s.is_primary) || (r.suppliers || [])[0];
    return `<tr data-pid="${r.product_id}">
      <td><input type="checkbox" data-pick${r.picked ? ' checked' : ''}></td>
      <td class="pc-left"><b>${escapeHtml(r.description)}</b><small>${escapeHtml(r.product_code || '')}${inQ.has(r.product_id) ? ' · já está na cotação' : ''}</small></td>
      <td>${escapeHtml(r.unit || '')}</td>
      <td>${fmtQty(r.stock_qty)}</td>
      <td class="pc-nowrap">${fmtQty(r.stock_min)} / ${fmtQty(r.stock_max)}</td>
      <td><input class="pc-input" data-qty value="${fmtQty(r.qty)}" inputmode="decimal"></td>
      <td>${primary ? escapeHtml(primary.name) : '<span class="pc-muted">—</span>'}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="7" class="pc-empty">Nenhum produto.</td></tr>';
  $('#importInfo').textContent = `${importRows.filter((r) => r.picked).length} de ${importRows.length} marcados`;
}

async function openImport(kind) {
  const button = kind === 'repl' ? $('#btnImportRepl') : $('#btnImportMin');
  try {
    const list = await withBusy(button, () => api.get(kind === 'repl' ? '/products/replenishment' : '/products/below-minimum'), 'Carregando...');
    if (!list.length) {
      notify(kind === 'repl'
        ? 'A Reposição de estoque não tem produtos para comprar agora (confira mínimo/máximo em Estoque).'
        : 'Nenhum produto com estoque no mínimo ou abaixo.', 'info');
      return;
    }
    importRows = list.map((p) => ({ ...p, qty: p.suggestion || 1, picked: true }));
    $('#importTitle').textContent = kind === 'repl' ? '📦 Sugestão da Reposição de estoque' : '⚠️ Produtos abaixo do mínimo';
    $('#importFilter').value = '';
    $('#importAll').checked = true;
    renderImport();
    Modal.open('importModal', { focusSelector: '#importFilter' });
  } catch (error) {
    notify(`Não foi possível carregar: ${error.message}`, 'error');
  }
}

/* ──────────────────────────────────────────────────────────────
   Passo 1 — fornecedores
────────────────────────────────────────────────────────────── */
function itemsSuppliedBy(supplierId) {
  return state.items.filter((i) => (i.productSuppliers || []).some((s) => s.supplier_id === supplierId)).length;
}

function renderSuppliers() {
  const body = $('#supBody');
  const ro = readOnly();
  if (!state.suppliers.length) {
    body.innerHTML = '<tr><td colspan="5" class="pc-empty">Nenhum fornecedor. Busque acima ou use "Sugerir pelos produtos".</td></tr>';
    return;
  }
  body.innerHTML = state.suppliers.map((s) => {
    const n = itemsSuppliedBy(s.supplier_id);
    const sent = s.request_sent_at
      ? `<span class="summary-pill summary-pill--success" title="Pedido enviado/baixado">ENVIADO ${fmtDate(String(s.request_sent_at).slice(0, 10)).slice(0, 5)}</span>`
      : '';
    return `<tr data-sid="${s.supplier_id}">
      <td class="pc-left"><b>${escapeHtml(s.supplier_name || `Fornecedor ${s.supplier_id}`)}</b><small>${escapeHtml(fmtTaxId(s.supplier_tax_id) || '')}</small></td>
      <td>${state.items.length ? `${n} de ${state.items.length}` : '—'}</td>
      <td><input class="pc-input pc-input--wide pc-email" data-email value="${escapeHtml(s.supplier_email || '')}" placeholder="e-mail para cotação"${ro ? ' disabled' : ''}></td>
      <td class="pc-nowrap">${sent}
        <button type="button" class="pc-link" data-req="pdf" title="Baixar o PDF do pedido de cotação">PDF</button> ·
        <button type="button" class="pc-link" data-req="email" title="Enviar o pedido de cotação por e-mail">E-mail</button></td>
      <td>${ro ? '' : '<button type="button" class="pc-del" data-del title="Remover da cotação">🗑</button>'}</td>
    </tr>`;
  }).join('');
}

function addSupplier(s) {
  if (state.suppliers.some((x) => x.supplier_id === s.supplier_id)) return false;
  state.suppliers.push({
    supplier_id: s.supplier_id,
    supplier_name: s.name,
    supplier_tax_id: s.tax_id,
    supplier_email: s.email || '',
    delivery_days: s.lead_time_days ?? null,
    payment_terms: '',
    freight_type: 'CIF',
    freight_value: 0,
    valid_until: null,
    notes: '',
    request_sent_at: null,
  });
  setDirty();
  return true;
}

async function onSuppliersClick(event) {
  const tr = event.target.closest('tr[data-sid]');
  if (!tr) return;
  const sid = Number(tr.dataset.sid);
  if (event.target.closest('[data-del]')) {
    const s = state.suppliers.find((x) => x.supplier_id === sid);
    const hasPrices = state.items.some((i) => priceOf(i, sid) !== null);
    if (hasPrices && !await confirmCenter(`Remover ${s.supplier_name} da cotação? Os preços dele serão apagados.`, { title: 'Remover fornecedor', confirmLabel: 'Remover' })) return;
    state.suppliers = state.suppliers.filter((x) => x.supplier_id !== sid);
    state.items.forEach((i) => {
      i.prices = i.prices.filter((p) => p.supplier_id !== sid);
      if (i.winner_supplier_id === sid) i.winner_supplier_id = null;
    });
    autoWinners();
    setDirty();
    renderSuppliers();
    renderItems();
    renderHeaderState();
    return;
  }
  const req = event.target.closest('[data-req]')?.dataset.req;
  if (!req) return;
  if (!state.items.length) { notify('Adicione os produtos antes de pedir a cotação.', 'warning'); return; }
  if (!await ensureSaved()) return;
  const s = state.suppliers.find((x) => x.supplier_id === sid);
  try {
    if (req === 'pdf') {
      await openPdf(`/quotations/${state.id}/request-pdf?supplier_id=${sid}&mark=1&download=1`, {
        filename: `pedido-cotacao-${state.quotation.quotation_number.replace('/', '-')}-${shortName(s.supplier_name).replace(/\s+/g, '-')}.pdf`,
        download: true,
      });
    } else {
      const sent = await sendEmailDialog({
        title: `Pedido de cotação para ${s.supplier_name}`,
        defaultsPath: `/quotations/${state.id}/request-email?supplier_id=${sid}`,
        sendPath: `/quotations/${state.id}/request-email`,
        extraBody: { supplier_id: sid },
        hint: 'O PDF do pedido de cotação (produtos e quantidades, sem preços) vai anexado.',
      });
      if (!sent) return;
    }
    applyData(await api.get(`/quotations/${state.id}`));
    await loadProductSuppliers();
    renderAll();
  } catch (error) {
    notify(error.message, 'error');
  }
}

function onSuppliersInput(event) {
  const input = event.target.closest('[data-email]');
  if (!input) return;
  const s = state.suppliers.find((x) => x.supplier_id === Number(input.closest('tr').dataset.sid));
  if (s) { s.supplier_email = input.value.trim().toLowerCase(); setDirty(); }
}

let suggestRows = [];
async function openSuggest() {
  if (!state.items.length) { notify('Adicione os produtos primeiro.', 'warning'); return; }
  const ids = state.items.map((i) => i.product_id).filter(Boolean);
  try {
    const list = await withBusy($('#btnSuggestSup'), () => api.post('/suppliers/suggest', { product_ids: ids }), 'Buscando...');
    const inQ = new Set(state.suppliers.map((s) => s.supplier_id));
    suggestRows = list.filter((s) => !inQ.has(s.supplier_id));
    if (!suggestRows.length) {
      notify(list.length ? 'Todos os fornecedores dos produtos já estão na cotação.' : 'Nenhum fornecedor vinculado a esses produtos. Busque pelo nome.', 'info');
      return;
    }
    $('#suggestBody').innerHTML = suggestRows.map((s, k) => `
      <tr><td><input type="checkbox" data-k="${k}" checked></td>
      <td class="pc-left"><b>${escapeHtml(s.name)}</b><small>${escapeHtml(fmtTaxId(s.tax_id))}</small></td>
      <td>${s.items} de ${state.items.length}</td><td>${s.primary_items || '—'}</td>
      <td>${escapeHtml(s.email || '—')}</td></tr>`).join('');
    Modal.open('suggestModal');
  } catch (error) {
    notify(error.message, 'error');
  }
}

/* ──────────────────────────────────────────────────────────────
   Passo 2 — grade de preços
────────────────────────────────────────────────────────────── */
function setPrice(item, supplierId, { unit_price, unavailable }) {
  let p = item.prices.find((x) => x.supplier_id === supplierId);
  if (!p) { p = { supplier_id: supplierId, unit_price: null, unavailable: false }; item.prices.push(p); }
  if (unit_price !== undefined) p.unit_price = unit_price;
  if (unavailable !== undefined) p.unavailable = unavailable;
  if (p.unavailable) p.unit_price = null;
}

/** Item sem vencedor (ou vencedor sem preço) fica com o menor preço. */
function autoWinners() {
  state.items.forEach((i) => {
    if (i.winner_supplier_id && priceOf(i, i.winner_supplier_id) !== null
      && state.suppliers.some((s) => s.supplier_id === i.winner_supplier_id)) return;
    i.winner_supplier_id = bestOf(i, state.suppliers)?.supplier_id ?? null;
  });
}

function supHeader(s) {
  const parts = [
    Number(s.delivery_days) > 0 ? `Entrega ${s.delivery_days}d` : null,
    s.payment_terms || null,
    s.freight_type === 'FOB' ? `FOB ${fmtMoney(s.freight_value)}` : 'CIF',
  ].filter(Boolean).join(' · ');
  return `<th class="pc-sup" data-sid="${s.supplier_id}" title="Clique para editar prazo, pagamento, frete e validade">${escapeHtml(s.supplier_name || '')}<small>${escapeHtml(parts)} ✎</small></th>`;
}

function renderMatrix() {
  const head = $('#mHead');
  const body = $('#mBody');
  const foot = $('#mFoot');
  const ro = readOnly();
  // select "tudo com um fornecedor"
  const sel = $('#selSingle');
  sel.innerHTML = '<option value="">Tudo com um fornecedor…</option>'
    + state.suppliers.map((s) => `<option value="${s.supplier_id}">${escapeHtml(s.supplier_name)}</option>`).join('');

  if (!state.items.length || !state.suppliers.length) {
    head.innerHTML = '';
    foot.innerHTML = '';
    body.innerHTML = `<tr><td class="pc-empty">${!state.items.length ? 'Adicione produtos' : 'Adicione fornecedores'} no passo 1.</td></tr>`;
    updateComputed();
    return;
  }

  head.innerHTML = `<tr><th>#</th><th class="pc-left">Produto</th><th>UM</th><th>Qtd</th><th>Últ. custo</th>
    ${state.suppliers.map(supHeader).join('')}<th>Vencedor</th><th>Total</th><th>vs últ. custo</th></tr>`;

  body.innerHTML = state.items.map((i, r) => `
    <tr data-key="${i.key}">
      <td>${r + 1}</td>
      <td class="pc-left"><b>${escapeHtml(i.description)}</b><small>${escapeHtml(i.product_code || '')}</small></td>
      <td>${escapeHtml(i.unit || '')}</td>
      <td>${fmtQty(i.quantity)}</td>
      <td>${i.last_cost ? fmtPrice(i.last_cost) : '—'}</td>
      ${state.suppliers.map((s, c) => {
        const p = i.prices.find((x) => x.supplier_id === s.supplier_id);
        const unav = !!p?.unavailable;
        return `<td class="pc-cell" data-sid="${s.supplier_id}">
          <span class="pc-cell-wrap">
            <button type="button" class="pc-win" data-win title="Escolher como vencedor"${ro ? ' disabled' : ''}></button>
            <input class="pc-input" data-price data-r="${r}" data-c="${c}" inputmode="decimal" value="${unav ? '' : fmtPrice(p?.unit_price)}" placeholder="${unav ? 'não cota' : ''}"${ro ? ' disabled' : ''}>
            <button type="button" class="pc-na" data-na title="${unav ? 'Voltar a cotar' : 'Não cota este produto'}"${ro ? ' disabled' : ''}>${unav ? '↺' : '⊘'}</button>
          </span></td>`;
      }).join('')}
      <td data-winner>—</td><td data-total>—</td><td data-diff>—</td>
    </tr>`).join('');

  const n = state.suppliers.length;
  foot.innerHTML = `
    <tr><td></td><td class="pc-left" colspan="4">Total cotado (itens com preço)</td>${'<td data-ft="quoted"></td>'.repeat(n)}<td></td><td data-tt="items"></td><td></td></tr>
    <tr><td></td><td class="pc-left" colspan="4">Frete (FOB)</td>${'<td data-ft="freight"></td>'.repeat(n)}<td></td><td data-tt="freight"></td><td></td></tr>
    <tr><td></td><td class="pc-left" colspan="4"><b>Total com frete</b></td>${'<td data-ft="total"></td>'.repeat(n)}<td></td><td data-tt="total"></td><td data-tt="diff"></td></tr>
    <tr><td></td><td class="pc-left" colspan="4">Itens vencidos</td>${'<td data-ft="won"></td>'.repeat(n)}<td></td><td data-tt="orders"></td><td></td></tr>`;
  updateComputed();
}

/** Atualiza cores, vencedores, totais e cards sem redesenhar os inputs. */
function updateComputed() {
  const cmp = computeComparison(state.items, state.suppliers);
  state.cmp = cmp;
  const t = cmp.totals;
  const supById = new Map(state.suppliers.map((s) => [s.supplier_id, s]));

  $$('#mBody tr[data-key]').forEach((tr, r) => {
    const row = cmp.rows[r];
    const item = state.items[r];
    if (!row || !item) return;
    $$('td.pc-cell', tr).forEach((td) => {
      const sid = Number(td.dataset.sid);
      const p = item.prices.find((x) => x.supplier_id === sid);
      td.classList.toggle('is-best', row.best_ties.includes(sid));
      td.classList.toggle('is-win', row.winner_supplier_id === sid);
      td.classList.toggle('is-unavailable', !!p?.unavailable);
      $('.pc-win', td).classList.toggle('is-on', row.winner_supplier_id === sid);
    });
    $('[data-winner]', tr).textContent = row.winner_supplier_id ? shortName(supById.get(row.winner_supplier_id)?.supplier_name) : '—';
    $('[data-total]', tr).textContent = row.winner_total !== null ? fmtNum(row.winner_total) : '—';
    const diff = $('[data-diff]', tr);
    diff.textContent = row.diff_pct !== null ? fmtPct(row.diff_pct) : '—';
    diff.className = row.diff_pct === null ? '' : (row.diff_pct <= 0 ? 'pc-down' : 'pc-up');
  });

  const bySup = cmp.suppliers;
  const setFt = (kind, fn) => $$(`#mFoot [data-ft="${kind}"]`).forEach((td, c) => { td.innerHTML = fn(bySup[c]); });
  if (bySup.length) {
    setFt('quoted', (s) => `${fmtNum(s.quoted_total)}${s.complete ? '' : ` <small>(${s.quoted_count} de ${t.items})</small>`}`);
    setFt('freight', (s) => (s.freight ? fmtNum(s.freight) : '—'));
    setFt('total', (s) => (s.complete ? `<b>${fmtNum(s.total_with_freight)}</b>` : '—'));
    setFt('won', (s) => String(s.won_count));
    const tt = (k, v) => { const el = $(`#mFoot [data-tt="${k}"]`); if (el) el.innerHTML = v; };
    tt('items', fmtNum(t.winners_items_total));
    tt('freight', t.winners_freight ? fmtNum(t.winners_freight) : '—');
    tt('total', `<b>${fmtNum(t.winners_total)}</b>`);
    tt('diff', t.savings_pct !== null ? `<span class="${t.savings >= 0 ? 'pc-down' : 'pc-up'}">${fmtPct(-t.savings_pct)}</span>` : '');
    tt('orders', `${t.winners_suppliers} ${t.winners_suppliers === 1 ? 'ordem' : 'ordens'}`);
  }

  $('#kLast').textContent = t.last_cost_total ? fmtMoney(t.last_cost_total) : '—';
  $('#kWin').textContent = t.winners_total ? fmtMoney(t.winners_total) : '—';
  $('#kWinSup').textContent = t.winners_suppliers ? `${t.winners_suppliers} fornecedor${t.winners_suppliers > 1 ? 'es' : ''}` : '';
  $('#kWinSup').style.display = t.winners_suppliers ? '' : 'none';
  $('#kSingle').textContent = t.best_single_total !== null ? fmtMoney(t.best_single_total) : '—';
  const single = supById.get(t.best_single_supplier_id);
  $('#kSingleSup').textContent = single ? shortName(single.supplier_name) : 'ninguém cotou tudo';
  const save = $('#kSave');
  save.textContent = t.savings !== null ? `${fmtMoney(t.savings)} (${fmtNum(Math.abs(t.savings_pct), 1)}%)` : '—';
  save.className = t.savings === null ? '' : (t.savings >= 0 ? 'pc-down' : 'pc-up');
  renderHeaderState();
}

function onMatrixInput(event) {
  const input = event.target.closest('input[data-price]');
  if (!input) return;
  const item = state.items.find((i) => i.key === input.closest('tr').dataset.key);
  const sid = Number(input.closest('td').dataset.sid);
  const raw = input.value.trim();
  if (/^[x\-–]$/i.test(raw)) {
    setPrice(item, sid, { unavailable: true });
    input.value = '';
    input.placeholder = 'não cota';
  } else {
    const n = toNumber(raw);
    setPrice(item, sid, { unit_price: n !== null && n > 0 ? n : null, unavailable: false });
    input.placeholder = '';
  }
  autoWinners();
  setDirty();
  updateComputed();
}

function onMatrixKeydown(event) {
  const input = event.target.closest('input[data-price]');
  if (!input || event.key !== 'Enter') return;
  event.preventDefault();
  const r = Number(input.dataset.r);
  const c = Number(input.dataset.c);
  const next = $(`#mBody input[data-r="${r + 1}"][data-c="${c}"]`) || $(`#mBody input[data-r="0"][data-c="${c + 1}"]`);
  next?.focus();
  next?.select();
}

function onMatrixBlur(event) {
  const input = event.target.closest?.('input[data-price]');
  if (!input) return;
  const n = toNumber(input.value);
  if (n !== null && n > 0) input.value = fmtPrice(n);
}

function onMatrixClick(event) {
  const th = event.target.closest('th.pc-sup');
  if (th) { openSupplierModal(Number(th.dataset.sid)); return; }
  const td = event.target.closest('td.pc-cell');
  if (!td || readOnly()) return;
  const item = state.items.find((i) => i.key === td.closest('tr').dataset.key);
  const sid = Number(td.dataset.sid);
  if (event.target.closest('[data-na]')) {
    const p = item.prices.find((x) => x.supplier_id === sid);
    const unav = !p?.unavailable;
    setPrice(item, sid, { unavailable: unav, unit_price: unav ? null : undefined });
    const input = $('input[data-price]', td);
    input.value = '';
    input.placeholder = unav ? 'não cota' : '';
    const btn = $('[data-na]', td);
    btn.textContent = unav ? '↺' : '⊘';
    btn.title = unav ? 'Voltar a cotar' : 'Não cota este produto';
    autoWinners();
    setDirty();
    updateComputed();
    return;
  }
  if (event.target.closest('[data-win]')) {
    if (priceOf(item, sid) === null) { notify('Digite o preço deste fornecedor antes de escolher como vencedor.', 'warning'); return; }
    item.winner_supplier_id = sid;
    setDirty();
    updateComputed();
  }
}

/* condições do fornecedor */
let editingSupplier = null;
function openSupplierModal(sid) {
  const s = state.suppliers.find((x) => x.supplier_id === sid);
  if (!s) return;
  editingSupplier = s;
  $('#supModalTitle').textContent = `Condições — ${s.supplier_name}`;
  $('#supDays').value = s.delivery_days ?? '';
  $('#supPayment').value = s.payment_terms || '';
  $('#supFreightType').value = s.freight_type || 'CIF';
  $('#supFreightValue').value = s.freight_value ? fmtNum(s.freight_value) : '';
  $('#supValid').value = s.valid_until || '';
  $('#supNotes').value = s.notes || '';
  $('#supFreightValue').disabled = $('#supFreightType').value !== 'FOB';
  $$('#supForm input, #supForm select, #supForm textarea').forEach((el) => { if (readOnly()) el.disabled = true; });
  Modal.open('supModal', { focusSelector: '#supDays' });
}

function applySupplierModal(event) {
  event.preventDefault();
  const s = editingSupplier;
  if (!s || readOnly()) { Modal.close('supModal'); return; }
  const days = $('#supDays').value === '' ? null : Math.max(0, Math.trunc(Number($('#supDays').value)));
  s.delivery_days = Number.isFinite(days) ? days : null;
  s.payment_terms = $('#supPayment').value.trim();
  s.freight_type = $('#supFreightType').value;
  s.freight_value = s.freight_type === 'FOB' ? (toNumber($('#supFreightValue').value) || 0) : 0;
  s.valid_until = $('#supValid').value || null;
  s.notes = $('#supNotes').value.trim();
  setDirty();
  Modal.close('supModal');
  renderMatrix();
}

/* ──────────────────────────────────────────────────────────────
   Passo 3 — ordens de compra
────────────────────────────────────────────────────────────── */
function renderOrders() {
  const box = $('#ordersList');
  if (!state.orders.length) {
    box.innerHTML = `<div class="pc-order-card"><span class="pc-muted">Nenhuma ordem gerada ainda. Escolha os vencedores no passo 2 e clique em "Gerar ordens de compra".</span></div>`;
    return;
  }
  box.innerHTML = state.orders.map((o) => `
    <div class="pc-order-card">
      <b>OC ${escapeHtml(o.order_number)}</b>
      <span>${escapeHtml(o.supplier_name || '')}</span>
      ${statusPill(ORDER_STATUS, o.status)}
      <span class="pc-muted">Emissão ${fmtDate(o.issue_date)}${o.expected_date ? ` · entrega ${fmtDate(o.expected_date)}` : ''}</span>
      <span class="pc-spacer"></span>
      <b>${fmtMoney(o.total)}</b>
      <button type="button" class="btn btn-toolbar btn-sm" data-oc-pdf="${o.purchase_order_id}" data-num="${escapeHtml(o.order_number)}"><span>PDF</span></button>
      <a class="btn btn-new btn-sm" href="../purchaseOrders/purchaseOrders.html?id=${o.purchase_order_id}"><span>Abrir</span></a>
    </div>`).join('');
}

function openGenerate() {
  const cmp = computeComparison(state.items, state.suppliers);
  const already = new Map(state.orders.filter((o) => o.status !== 'CANCELLED').map((o) => [o.supplier_id, o.order_number]));
  const groups = state.suppliers.map((s) => {
    const idx = cmp.rows.map((r, k) => (r.winner_supplier_id === s.supplier_id ? k : -1)).filter((k) => k >= 0);
    if (!idx.length) return null;
    const itemsTotal = idx.reduce((t, k) => t + (cmp.rows[k].winner_total || 0), 0);
    const freight = s.freight_type === 'FOB' ? Number(s.freight_value || 0) : 0;
    return { s, idx, itemsTotal, freight, total: itemsTotal + freight, done: already.get(s.supplier_id) };
  }).filter(Boolean);

  if (!groups.length) { notify('Nenhum item tem vencedor com preço. Digite os preços no passo 2.', 'warning'); goStep(2); return; }

  $('#genTitle').textContent = `🧾 Gerar ordens de compra — Cotação ${state.quotation.quotation_number}`;
  $('#genBody').innerHTML = groups.map((g) => `
    <tr data-sid="${g.s.supplier_id}">
      <td><input type="checkbox" data-gen ${g.done ? 'disabled' : 'checked'}></td>
      <td class="pc-left"><b>${escapeHtml(g.s.supplier_name)}</b>${g.done ? `<small>já tem a ordem ${escapeHtml(g.done)}</small>` : (g.s.supplier_email ? `<small>${escapeHtml(g.s.supplier_email)}</small>` : '<small>sem e-mail</small>')}</td>
      <td>${g.idx.length}</td>
      <td class="pc-left">${g.idx.map((k) => escapeHtml(state.items[k].description)).join(' · ')}</td>
      <td>${g.freight ? fmtNum(g.freight) : '—'}</td>
      <td><b>${fmtNum(g.total)}</b></td>
      <td><input type="date" class="pc-input pc-input--date" data-exp value="${g.s.delivery_days !== null && g.s.delivery_days !== undefined && g.s.delivery_days !== '' ? addDaysIso(g.s.delivery_days) : ''}"${g.done ? ' disabled' : ''}></td>
      <td><input class="pc-input pc-input--wide" data-pay value="${escapeHtml(g.s.payment_terms || '')}" placeholder="a combinar"${g.done ? ' disabled' : ''}></td>
    </tr>`).join('');
  const pending = groups.filter((g) => !g.done);
  $('#genFoot').innerHTML = `<tr><td></td><td class="pc-left" colspan="4"><b>Total das ${pending.length} ordens</b></td><td><b>${fmtNum(pending.reduce((t, g) => t + g.total, 0))}</b></td><td colspan="2"></td></tr>`;
  const missing = cmp.totals.without_winner;
  $('#genWarn').textContent = missing ? `Atenção: ${missing} item(ns) sem vencedor (sem preço) não entram em nenhuma ordem.` : '';
  $('#btnGenConfirm span').textContent = `Gerar ${pending.length} ${pending.length === 1 ? 'ordem' : 'ordens'} de compra`;
  $('#btnGenConfirm').disabled = !pending.length;
  Modal.open('genModal');
}

async function confirmGenerate() {
  const orders = $$('#genBody tr').filter((tr) => $('[data-gen]', tr).checked && !$('[data-gen]', tr).disabled).map((tr) => ({
    supplier_id: Number(tr.dataset.sid),
    expected_date: $('[data-exp]', tr).value || null,
    payment_terms: $('[data-pay]', tr).value.trim() || null,
  }));
  if (!orders.length) { notify('Marque pelo menos um fornecedor.', 'warning'); return; }
  try {
    const result = await withBusy($('#btnGenConfirm'), () => api.post(`/quotations/${state.id}/generate-orders`, {
      orders,
      update_product_suppliers: $('#genLink').checked,
      send_email: $('#genEmail').checked,
      finish: $('#genFinish').checked,
    }), 'Gerando...');
    Modal.close('genModal');
    applyData(result.quotation);
    await loadProductSuppliers();
    state.step = 3;
    renderAll();
    const failed = (result.emails || []).filter((e) => !e.ok);
    const sentOk = (result.emails || []).filter((e) => e.ok).length;
    let msg = `${result.orders.length} ${result.orders.length === 1 ? 'ordem gerada' : 'ordens geradas'}: ${result.orders.map((o) => o.order_number).join(', ')}.`;
    if (sentOk) msg += ` ${sentOk} enviada(s) por e-mail.`;
    if (failed.length) msg += ` Não enviadas: ${failed.map((e) => `${e.order_number} (${e.error})`).join('; ')}.`;
    notify(msg, failed.length ? 'warning' : 'success');
  } catch (error) {
    notify(error.message, 'error');
  }
}

/* ──────────────────────────────────────────────────────────────
   Eventos
────────────────────────────────────────────────────────────── */
function bind() {
  $$('.pc-step').forEach((b) => b.addEventListener('click', () => goStep(Number(b.dataset.step))));
  ['#qTitle', '#qDate', '#qDue', '#qNotes'].forEach((s) => $(s).addEventListener('input', () => setDirty()));
  $('#btnSave').addEventListener('click', () => save());
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  });
  window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  createAutocomplete($('#addProduct'), {
    search: (q) => api.get(`/products/search?q=${encodeURIComponent(q)}`),
    render: (p) => `<b>${escapeHtml(p.description)}</b><small>${escapeHtml(p.product_code || '')} · ${escapeHtml(p.unit)} · estoque ${fmtQty(p.stock_qty)} · custo ${fmtPrice(p.cost_price)}</small>`,
    onPick: (p) => {
      const { added } = addProducts([p]);
      $('#addProduct').value = '';
      if (!added) notify('Este produto já está na cotação.', 'info');
      else $(`#itemsBody tr[data-key="${state.items.at(-1).key}"] input[data-f="quantity"]`)?.select();
    },
  });
  createAutocomplete($('#addSupplier'), {
    search: (q) => api.get(`/suppliers/search?q=${encodeURIComponent(q)}`),
    render: (s) => `<b>${escapeHtml(s.name)}</b><small>${escapeHtml(fmtTaxId(s.tax_id))}${s.email ? ` · ${escapeHtml(s.email)}` : ''}${s.city ? ` · ${escapeHtml(s.city)}/${escapeHtml(s.state || '')}` : ''}</small>`,
    onPick: (s) => {
      $('#addSupplier').value = '';
      if (!addSupplier(s)) { notify('Este fornecedor já está na cotação.', 'info'); return; }
      renderSuppliers();
      renderItems();
      renderMatrix();
    },
  });

  $('#itemsBody').addEventListener('input', onItemsInput);
  $('#itemsBody').addEventListener('click', onItemsClick);
  $('#supBody').addEventListener('click', onSuppliersClick);
  $('#supBody').addEventListener('input', onSuppliersInput);
  $('#btnImportRepl').addEventListener('click', () => openImport('repl'));
  $('#btnImportMin').addEventListener('click', () => openImport('min'));
  $('#btnSuggestSup').addEventListener('click', openSuggest);

  $('#importFilter').addEventListener('input', renderImport);
  $('#importAll').addEventListener('change', (e) => { importRows.forEach((r) => { r.picked = e.target.checked; }); renderImport(); });
  $('#importBody').addEventListener('change', (e) => {
    const tr = e.target.closest('tr[data-pid]');
    if (!tr) return;
    const row = importRows.find((r) => r.product_id === Number(tr.dataset.pid));
    if (e.target.matches('[data-pick]')) row.picked = e.target.checked;
    if (e.target.matches('[data-qty]')) row.qty = toNumber(e.target.value) || 0;
    $('#importInfo').textContent = `${importRows.filter((r) => r.picked).length} de ${importRows.length} marcados`;
  });
  $('#btnImportConfirm').addEventListener('click', () => {
    const picked = importRows.filter((r) => r.picked && r.qty > 0);
    if (!picked.length) { notify('Marque pelo menos um produto.', 'warning'); return; }
    const { added, updated } = addProducts(picked.map((r) => ({ ...r, quantity: r.qty })));
    Modal.close('importModal');
    notify(`${added} produto(s) adicionado(s)${updated ? `, ${updated} com quantidade atualizada` : ''}.`);
  });

  $('#btnSuggestConfirm').addEventListener('click', () => {
    let n = 0;
    $$('#suggestBody input[data-k]').forEach((cb) => { if (cb.checked && addSupplier(suggestRows[Number(cb.dataset.k)])) n += 1; });
    Modal.close('suggestModal');
    renderSuppliers();
    renderItems();
    renderMatrix();
    if (n) notify(`${n} fornecedor(es) adicionado(s).`);
  });

  $('#mBody').addEventListener('input', onMatrixInput);
  $('#mBody').addEventListener('keydown', onMatrixKeydown);
  $('#mBody').addEventListener('focusout', onMatrixBlur);
  $('#matrix').addEventListener('click', onMatrixClick);
  $('#supForm').addEventListener('submit', applySupplierModal);
  $('#supFreightType').addEventListener('change', (e) => { $('#supFreightValue').disabled = e.target.value !== 'FOB' || readOnly(); });

  $('#btnLowest').addEventListener('click', () => {
    state.items.forEach((i) => { i.winner_supplier_id = bestOf(i, state.suppliers)?.supplier_id ?? null; });
    setDirty();
    updateComputed();
  });
  $('#selSingle').addEventListener('change', (e) => {
    const sid = Number(e.target.value);
    if (!sid) return;
    let missing = 0;
    state.items.forEach((i) => {
      if (priceOf(i, sid) !== null) i.winner_supplier_id = sid;
      else { missing += 1; i.winner_supplier_id = bestOf(i, state.suppliers)?.supplier_id ?? null; }
    });
    e.target.value = '';
    setDirty();
    updateComputed();
    if (missing) notify(`${missing} item(ns) sem preço desse fornecedor ficaram com o menor preço dos outros.`, 'info');
  });

  $('#btnGenerate').addEventListener('click', async () => {
    if (!state.items.length || !state.suppliers.length) { notify('Adicione produtos e fornecedores primeiro.', 'warning'); return; }
    if (!await ensureSaved()) return;
    openGenerate();
  });
  $('#btnGenConfirm').addEventListener('click', confirmGenerate);
  $('#ordersList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-oc-pdf]');
    if (!b) return;
    try { await openPdf(`/orders/${b.dataset.ocPdf}/pdf`, { filename: `ordem-compra-${b.dataset.num}.pdf` }); } catch (error) { notify(error.message, 'error'); }
  });

  $('#btnComparisonPdf').addEventListener('click', async (e) => {
    if (!await ensureSaved()) return;
    try {
      await withBusy(e.currentTarget, () => openPdf(`/quotations/${state.id}/comparison-pdf`, { filename: `mapa-comparativo-${state.quotation.quotation_number}.pdf` }), 'Gerando...');
    } catch (error) { notify(error.message, 'error'); }
  });
  $('#btnDuplicate').addEventListener('click', async () => {
    if (state.dirty && !await ensureSaved()) return;
    if (!await confirmCenter('Criar uma nova cotação com os mesmos itens e fornecedores (sem os preços)?', { title: 'Duplicar cotação', confirmLabel: 'Duplicar' })) return;
    try {
      const data = await api.post(`/quotations/${state.id}/duplicate`);
      window.location.href = `purchaseQuotation.html?id=${data.quotation.quotation_id}`;
    } catch (error) { notify(error.message, 'error'); }
  });
  $('#btnCancelQ').addEventListener('click', async () => {
    const reopen = readOnly();
    const msg = reopen
      ? 'Reabrir a cotação para alterar preços ou gerar ordens para outros fornecedores? As ordens já geradas continuam valendo.'
      : 'Cancelar esta cotação? As ordens de compra já geradas não são canceladas.';
    if (!await confirmCenter(msg, { title: reopen ? 'Reabrir cotação' : 'Cancelar cotação', confirmLabel: reopen ? 'Reabrir' : 'Cancelar cotação' })) return;
    try {
      if (!reopen && state.dirty) await save({ quiet: true });
      applyData(await api.post(`/quotations/${state.id}/status`, { status: reopen ? 'REOPEN' : 'CANCELLED' }));
      await loadProductSuppliers();
      renderAll();
      notify(reopen ? 'Cotação reaberta.' : 'Cotação cancelada.');
    } catch (error) { notify(error.message, 'error'); }
  });
}

function boot() {
  Modal.setup();
  bind();
  load();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
