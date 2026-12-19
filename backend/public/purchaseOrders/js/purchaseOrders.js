// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseOrders.js — Ordens de Compra (lista + modal da ordem)        ║
// ║ Lista: filtro no servidor, ordenação/paginação na tela.              ║
// ║ Modal: cria (sem cotação) ou edita; itens, frete, PDF, e-mail,       ║
// ║ status e vínculo manual com Notas de Entrada do fornecedor.          ║
// ║ ?id=N abre a ordem direto (link vindo da Cotação).                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';
import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import {
  api, notify, confirmCenter, escapeHtml, fmtMoney, fmtDate, fmtQty, fmtPrice, fmtTaxId, todayIso,
  statusPill, ORDER_STATUS, openPdf, withBusy, createAutocomplete, sendEmailDialog,
} from '/public/purchaseQuotations/js/purchasing.shared.js';
import { toNumber, round2 } from '/public/purchaseQuotations/js/purchaseQuotations.calc.js';

const $ = (s) => document.querySelector(s);
const COLS = 10;
const rowById = new Map();
const state = { rows: [], sorted: [], sortColumn: 'order_number', sortDirection: 'desc', page: 1, pageSize: 50 };

/* ──────────────────────────── LISTA ──────────────────────────── */
const isLate = (r) => ['OPEN', 'SENT', 'PARTIAL'].includes(r.status) && r.expected_date && r.expected_date < todayIso();

function sortValue(row, col) {
  switch (col) {
    case 'order_number': return row.purchase_order_id;
    case 'items_count': case 'total': case 'received_pct': return Number(row[col]) || 0;
    case 'status': return ['OPEN', 'SENT', 'PARTIAL', 'RECEIVED', 'CANCELLED'].indexOf(row.status);
    default: return String(row[col] ?? '');
  }
}

function refresh() {
  const f = state.sortDirection === 'desc' ? -1 : 1;
  state.sorted = [...state.rows].sort((a, b) => {
    const va = sortValue(a, state.sortColumn);
    const vb = sortValue(b, state.sortColumn);
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * f;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * f;
  });
  const pages = Math.max(1, Math.ceil(state.sorted.length / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), pages);
  renderList(state.sorted.slice((state.page - 1) * state.pageSize, state.page * state.pageSize));
  const total = state.sorted.length;
  $('#ocInfo').textContent = `${total} ${total === 1 ? 'registro encontrado' : 'registros encontrados'}`;
  $('#pageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('#btnPrev').disabled = state.page <= 1;
  $('#btnNext').disabled = state.page >= pages;
  const open = state.rows.filter((r) => ['OPEN', 'SENT'].includes(r.status)).length;
  const partial = state.rows.filter((r) => r.status === 'PARTIAL').length;
  const late = state.rows.filter(isLate).length;
  $('#sumOpen').textContent = `${open} em aberto`;
  $('#sumPartial').textContent = `${partial} recebida${partial === 1 ? '' : 's'} parcial`;
  $('#sumPartial').style.display = partial ? '' : 'none';
  $('#sumLate').textContent = `${late} atrasada${late === 1 ? '' : 's'}`;
  $('#sumLate').style.display = late ? '' : 'none';
}

function renderList(rows) {
  const body = $('#ocBody');
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="${COLS}">${state.rows.length ? 'Nenhuma ordem nesta página.' : 'Nenhuma ordem de compra encontrada. Gere pela Cotação de Compra ou clique em "Nova ordem".'}</td></tr>`;
    return;
  }
  body.innerHTML = '';
  rowById.clear();
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    const late = isLate(r);
    tr.innerHTML = `
      <td><b>${escapeHtml(r.order_number)}</b></td>
      <td class="td-left"><span style="display:block;max-width:clamp(180px,22vw,520px);overflow:hidden;text-overflow:ellipsis"><b>${escapeHtml(r.supplier_name)}</b></span><small>${escapeHtml(fmtTaxId(r.supplier_tax_id))}</small></td>
      <td>${r.quotation_id ? `<a href="../purchaseQuotations/purchaseQuotation.html?id=${r.quotation_id}" data-stop="1">${escapeHtml(r.quotation_number || '')}</a>` : '<span class="pc-muted">manual</span>'}</td>
      <td>${fmtDate(r.issue_date)}</td>
      <td${late ? ' class="pc-late" title="Entrega atrasada"' : ''}>${fmtDate(r.expected_date) || '—'}${late ? ' ⚠' : ''}</td>
      <td>${escapeHtml(r.payment_terms || '—')}</td>
      <td>${r.items_count}</td>
      <td><b>${fmtMoney(r.total)}</b></td>
      <td>${statusPill(ORDER_STATUS, r.status)}</td>
      <td>${r.status === 'CANCELLED' ? '—' : `${r.received_pct}%`}</td>
`;
    tr.dataset.id = r.purchase_order_id;
    tr.style.whiteSpace = 'nowrap';
    rowById.set(String(r.purchase_order_id), r);
    body.appendChild(tr);
  });
}

async function handleAction(action, row) {
  try {
    if (action === 'open') { await openOrder(row.purchase_order_id); return; }
    if (action === 'pdf') { await openPdf(`/orders/${row.purchase_order_id}/pdf`, { filename: `ordem-compra-${row.order_number}.pdf` }); return; }
    if (action === 'delete') {
      if (!await confirmCenter(`Excluir a ordem de compra ${row.order_number}?`, { title: 'Excluir ordem', confirmLabel: 'Excluir' })) return;
      await api.del(`/orders/${row.purchase_order_id}`);
      notify('Ordem excluída.');
      await load();
    }
  } catch (error) {
    notify(error.message, 'error');
  }
}

function filterParams() {
  const params = new URLSearchParams();
  const q = $('#ocSearch').value.trim();
  if (q) params.set('q', q);
  if ($('#ocStatus').value) params.set('status', $('#ocStatus').value);
  if ($('#ocFrom').value) params.set('from', $('#ocFrom').value);
  if ($('#ocTo').value) params.set('to', $('#ocTo').value);
  return params;
}

async function load() {
  $('#ocBody').innerHTML = `<tr><td colspan="${COLS}">Carregando ordens...</td></tr>`;
  try {
    state.rows = await api.get(`/orders?${filterParams()}`);
  } catch (error) {
    state.rows = [];
    $('#ocBody').innerHTML = `<tr><td colspan="${COLS}">Erro ao carregar: ${escapeHtml(error.message)}</td></tr>`;
    return;
  }
  state.page = 1;
  refresh();
}

async function exportList(format, button) {
  const params = filterParams();
  params.set('format', format);
  try {
    await withBusy(button, () => openPdf(`/orders/export?${params}`, {
      filename: `ordens-de-compra.${format === 'xlsx' ? 'xlsx' : 'pdf'}`,
      download: format === 'xlsx',
    }), 'Gerando...');
  } catch (error) {
    notify(error.message, 'error');
  }
}

/* ──────────────────────────── MODAL ──────────────────────────── */
const modal = () => $('#ocModal');
const om = { order: null, supplier: null, items: [], dirty: false, seq: 0 };

const editable = () => !om.order || ['OPEN', 'SENT', 'PARTIAL'].includes(om.order.status);

function newKey() { om.seq += 1; return `k${om.seq}`; }

function fillHeader() {
  const o = om.order;
  $('#ocTitle').textContent = o ? `Ordem de compra ${o.order_number}${o.quotation_number ? ` · cotação ${o.quotation_number}` : ''}` : 'Nova ordem de compra';
  $('#ocSupplier').value = om.supplier ? `${om.supplier.name}${om.supplier.tax_id ? ` · ${fmtTaxId(om.supplier.tax_id)}` : ''}` : '';
  $('#ocSupplier').disabled = !!o;
  $('#ocEmail').value = o?.supplier_email || om.supplier?.email || '';
  $('#ocStatusPill').innerHTML = o ? statusPill(ORDER_STATUS, o.status) : statusPill({ NEW: { label: 'Nova', pill: '' } }, 'NEW');
  $('#ocIssue').value = o?.issue_date || todayIso();
  $('#ocExpected').value = o?.expected_date || '';
  $('#ocPayment').value = o?.payment_terms || '';
  $('#ocFreightType').value = o?.freight_type || 'CIF';
  $('#ocFreight').value = o && o.freight_type === 'FOB' ? fmtPrice(o.freight_value) : '';
  $('#ocNotes').value = o?.notes || '';
}

function setButtons() {
  const o = om.order;
  const st = o?.status;
  const canEdit = editable();
  const hasReceipts = !!o?.receipts?.length;
  ['#ocEmail', '#ocIssue', '#ocExpected', '#ocPayment', '#ocFreightType', '#ocNotes'].forEach((s) => { $(s).disabled = !canEdit; });
  $('#ocFreight').disabled = !canEdit || $('#ocFreightType').value !== 'FOB';
  $('#ocAddWrap').style.display = canEdit ? '' : 'none';
  $('#btnOcSave').style.display = canEdit ? '' : 'none';
  $('#btnOcPdf').style.display = o ? '' : 'none';
  $('#btnOcEmail').style.display = o && st !== 'CANCELLED' ? '' : 'none';
  $('#btnOcSent').style.display = st === 'OPEN' ? '' : 'none';
  $('#btnOcReceived').style.display = st === 'PARTIAL' || st === 'SENT' || st === 'OPEN' ? '' : 'none';
  $('#btnOcDelete').style.display = o && !hasReceipts ? '' : 'none';
  const cancel = $('#btnOcCancel');
  cancel.style.display = o ? '' : 'none';
  cancel.querySelector('span').textContent = ['CANCELLED', 'RECEIVED'].includes(st) ? 'Reabrir ordem' : 'Cancelar ordem';
  cancel.classList.toggle('btn-danger', !['CANCELLED', 'RECEIVED'].includes(st));
  cancel.classList.toggle('btn-toolbar', ['CANCELLED', 'RECEIVED'].includes(st));
  const showRec = !!o;
  ['#ocRecDivider', '#ocRecHead', '#ocReceipts'].forEach((s) => { $(s).style.display = showRec ? '' : 'none'; });
  $('#ocInboundSel').disabled = st === 'CANCELLED';
  $('#btnLinkInbound').disabled = st === 'CANCELLED';
}

function itemTotal(it) {
  const q = toNumber(it.quantity);
  const p = toNumber(it.unit_price);
  return q > 0 && p !== null ? round2(q * p) : 0;
}

function renderItems() {
  const body = $('#ocItems');
  const canEdit = editable();
  if (!om.items.length) {
    body.innerHTML = '<tr><td colspan="8" class="pc-muted">Nenhum item. Use "+ adicionar produto" acima.</td></tr>';
  } else {
    body.innerHTML = om.items.map((it, i) => {
      const received = Number(it.received_qty || 0);
      const qty = toNumber(it.quantity) || 0;
      const recCls = received <= 0 ? 'pc-muted' : (received + 1e-9 >= qty ? 'pc-ok' : 'pc-warn');
      const qtyVal = typeof it.quantity === 'number' ? fmtQty(it.quantity) : it.quantity;
      const priceVal = typeof it.unit_price === 'number' ? fmtPrice(it.unit_price) : it.unit_price;
      return `<tr data-key="${it.key}">
        <td>${i + 1}</td>
        <td class="pc-left"><b>${escapeHtml(it.description)}</b>${it.product_code ? `<br><small>${escapeHtml(it.product_code)}</small>` : ''}</td>
        <td>${escapeHtml(it.unit || 'UN')}</td>
        <td>${canEdit ? `<input class="pc-input" data-f="quantity" inputmode="decimal" value="${escapeHtml(qtyVal)}">` : fmtQty(it.quantity)}</td>
        <td>${canEdit ? `<input class="pc-input" data-f="unit_price" inputmode="decimal" value="${escapeHtml(priceVal)}">` : fmtPrice(it.unit_price)}</td>
        <td data-total><b>${fmtMoney(itemTotal(it))}</b></td>
        <td class="${recCls}">${received > 0 ? fmtQty(received) : '—'}</td>
        <td>${canEdit && !(received > 0) ? '<button type="button" class="pc-del" data-del title="Remover item">🗑</button>' : ''}</td>
      </tr>`;
    }).join('');
  }
  renderTotals();
}

function renderTotals() {
  const items = om.items.reduce((s, it) => s + itemTotal(it), 0);
  const fob = $('#ocFreightType').value === 'FOB';
  const freight = fob ? Math.max(toNumber($('#ocFreight').value) || 0, 0) : 0;
  $('#ocItemsTotal').textContent = fmtMoney(items);
  $('#ocFreightTotal').textContent = fob ? fmtMoney(freight) : 'CIF (incluso)';
  $('#ocTotal').textContent = fmtMoney(round2(items + freight));
}

function renderReceipts(candidates = null) {
  const o = om.order;
  if (!o) return;
  const box = $('#ocReceipts');
  box.innerHTML = o.receipts.length
    ? `<table class="pc-table"><thead><tr><th>Nota</th><th>Vinculada em</th><th>Origem</th><th>Linhas</th><th>Quantidade</th><th></th></tr></thead><tbody>${
      o.receipts.map((r) => `<tr>
        <td><b>NF ${escapeHtml(r.invoice_number || r.inbound_id)}</b></td>
        <td>${fmtDate(r.created_at)}</td>
        <td>${r.source === 'MANUAL' ? 'manual' : 'automática'}</td>
        <td>${r.lines}</td>
        <td>${fmtQty(r.quantity)}</td>
        <td>${o.status !== 'CANCELLED' ? `<button type="button" class="btn btn-toolbar btn-sm" data-unlink="${r.inbound_id}"><span>Desvincular</span></button>` : ''}</td>
      </tr>`).join('')}</tbody></table>`
    : '<div class="pc-muted">Nenhuma nota vinculada ainda. Ao lançar a Nota de Entrada deste fornecedor, a baixa é automática.</div>';
  if (candidates) {
    const free = candidates.filter((c) => !c.linked);
    $('#ocInboundSel').innerHTML = free.length
      ? free.map((c) => `<option value="${c.inbound_id}">NF ${escapeHtml(c.invoice_number || '')}${c.series ? `-${escapeHtml(c.series)}` : ''} · ${fmtDate(c.issue_date)} · ${fmtMoney(c.total_amount)}${c.status && c.status !== 'POSTED' ? ` · ${escapeHtml(c.status)}` : ''}</option>`).join('')
      : '<option value="">Nenhuma nota deste fornecedor para vincular</option>';
    $('#btnLinkInbound').disabled = !free.length || o.status === 'CANCELLED';
  }
}

async function loadCandidates() {
  if (!om.order) return;
  try {
    renderReceipts(await api.get(`/orders/${om.order.purchase_order_id}/inbound-invoices`));
  } catch (error) {
    $('#ocInboundSel').innerHTML = '<option value="">Erro ao buscar notas</option>';
    console.warn('[compras] notas do fornecedor', error);
  }
}

function applyOrder(order) {
  om.order = order;
  om.supplier = order ? { supplier_id: order.supplier_id, name: order.supplier_name, tax_id: order.supplier_tax_id, email: order.supplier_email } : null;
  om.items = (order?.items || []).map((it) => ({ ...it, key: newKey() }));
  om.dirty = false;
  fillHeader();
  renderItems();
  renderReceipts();
  setButtons();
}

async function openOrder(id) {
  try {
    const order = await api.get(`/orders/${id}`);
    applyOrder(order);
    Modal.open(modal());
    loadCandidates();
  } catch (error) {
    notify(error.message, 'error');
  }
}

function openNew() {
  applyOrder(null);
  Modal.open(modal(), { focusSelector: '#ocSupplier' });
}

function payload() {
  return {
    supplier_id: om.supplier?.supplier_id,
    supplier_email: $('#ocEmail').value.trim().toLowerCase() || null,
    issue_date: $('#ocIssue').value || null,
    expected_date: $('#ocExpected').value || null,
    payment_terms: $('#ocPayment').value.trim(),
    freight_type: $('#ocFreightType').value,
    freight_value: $('#ocFreightType').value === 'FOB' ? (toNumber($('#ocFreight').value) || 0) : 0,
    notes: $('#ocNotes').value,
    items: om.items.map((it) => ({
      purchase_order_item_id: it.purchase_order_item_id || null,
      quotation_item_id: it.quotation_item_id || null,
      product_id: it.product_id || null,
      product_code: it.product_code || null,
      description: it.description,
      unit: it.unit,
      quantity: toNumber(it.quantity),
      unit_price: toNumber(it.unit_price),
    })),
  };
}

async function save({ quiet = false } = {}) {
  if (!om.supplier?.supplier_id) { notify('Escolha o fornecedor.', 'warning'); return null; }
  if (!om.items.length) { notify('Adicione pelo menos um item.', 'warning'); return null; }
  try {
    const order = await withBusy($('#btnOcSave'), () => (om.order
      ? api.put(`/orders/${om.order.purchase_order_id}`, payload())
      : api.post('/orders', payload())), 'Salvando...');
    const isNew = !om.order;
    applyOrder(order);
    if (isNew) loadCandidates();
    if (!quiet) notify(isNew ? `Ordem ${order.order_number} criada.` : 'Ordem salva.');
    load();
    return order;
  } catch (error) {
    notify(error.message, 'error');
    return null;
  }
}

async function ensureSaved() {
  if (om.order && !om.dirty) return om.order;
  if (om.order && !editable()) return om.order;
  return save({ quiet: true });
}

async function setStatus(status, message) {
  try {
    const order = await api.post(`/orders/${om.order.purchase_order_id}/status`, { status });
    applyOrder(order?.purchase_order_id ? order : await api.get(`/orders/${om.order.purchase_order_id}`));
    loadCandidates();
    notify(message);
    load();
  } catch (error) {
    notify(error.message, 'error');
  }
}

function setDirty() { om.dirty = true; }

function bindModal() {
  createAutocomplete($('#ocSupplier'), {
    search: (q) => api.get(`/suppliers/search?q=${encodeURIComponent(q)}`),
    render: (s) => `<b>${escapeHtml(s.name)}</b><small>${escapeHtml(fmtTaxId(s.tax_id))}${s.email ? ` · ${escapeHtml(s.email)}` : ''}${s.city ? ` · ${escapeHtml(s.city)}/${escapeHtml(s.state || '')}` : ''}</small>`,
    onPick: (s) => {
      om.supplier = s;
      $('#ocSupplier').value = `${s.name}${s.tax_id ? ` · ${fmtTaxId(s.tax_id)}` : ''}`;
      if (!$('#ocEmail').value) $('#ocEmail').value = s.email || '';
      setDirty();
      $('#ocAddProduct').focus();
    },
  });
  createAutocomplete($('#ocAddProduct'), {
    search: (q) => api.get(`/products/search?q=${encodeURIComponent(q)}`),
    render: (p) => `<b>${escapeHtml(p.description)}</b><small>${escapeHtml(p.product_code || '')} · ${escapeHtml(p.unit)} · estoque ${fmtQty(p.stock_qty)} · custo ${fmtPrice(p.cost_price)}</small>`,
    onPick: (p) => {
      $('#ocAddProduct').value = '';
      if (om.items.some((it) => it.product_id && Number(it.product_id) === Number(p.product_id))) {
        notify('Este produto já está na ordem.', 'info');
        return;
      }
      const key = newKey();
      om.items.push({
        key, product_id: p.product_id, product_code: p.product_code, description: p.description,
        unit: p.unit || 'UN', quantity: 1, unit_price: Number(p.cost_price || 0), received_qty: 0,
      });
      setDirty();
      renderItems();
      $(`#ocItems tr[data-key="${key}"] input[data-f="quantity"]`)?.select();
    },
  });

  $('#ocItems').addEventListener('input', (e) => {
    const input = e.target.closest('input[data-f]');
    if (!input) return;
    const tr = input.closest('tr');
    const it = om.items.find((x) => x.key === tr.dataset.key);
    if (!it) return;
    it[input.dataset.f] = input.value;
    tr.querySelector('[data-total]').innerHTML = `<b>${fmtMoney(itemTotal(it))}</b>`;
    setDirty();
    renderTotals();
  });
  $('#ocItems').addEventListener('keydown', (e) => {
    const input = e.target.closest('input[data-f]');
    if (!input || e.key !== 'Enter') return;
    e.preventDefault();
    const next = input.closest('tr').nextElementSibling?.querySelector(`input[data-f="${input.dataset.f}"]`);
    if (next) next.select(); else $('#ocAddProduct').focus();
  });
  $('#ocItems').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const key = del.closest('tr').dataset.key;
    om.items = om.items.filter((x) => x.key !== key);
    setDirty();
    renderItems();
  });
  ['#ocEmail', '#ocIssue', '#ocExpected', '#ocPayment', '#ocNotes'].forEach((s) => $(s).addEventListener('input', setDirty));
  $('#ocFreightType').addEventListener('change', () => {
    if ($('#ocFreightType').value !== 'FOB') $('#ocFreight').value = '';
    $('#ocFreight').disabled = !editable() || $('#ocFreightType').value !== 'FOB';
    setDirty();
    renderTotals();
  });
  $('#ocFreight').addEventListener('input', () => { setDirty(); renderTotals(); });

  $('#btnOcSave').addEventListener('click', () => save());
  modal().addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (editable()) save(); }
  });

  $('#btnOcPdf').addEventListener('click', async () => {
    const order = await ensureSaved();
    if (!order) return;
    try {
      await withBusy($('#btnOcPdf'), () => openPdf(`/orders/${order.purchase_order_id}/pdf`, { filename: `ordem-compra-${order.order_number}.pdf` }), 'Gerando...');
    } catch (error) { notify(error.message, 'error'); }
  });
  $('#btnOcEmail').addEventListener('click', async () => {
    const order = await ensureSaved();
    if (!order) return;
    try {
      const sent = await sendEmailDialog({
        title: `Enviar ordem ${order.order_number} por e-mail`,
        defaultsPath: `/orders/${order.purchase_order_id}/email`,
        sendPath: `/orders/${order.purchase_order_id}/email`,
        hint: 'O PDF da ordem vai anexado. Ao enviar, a ordem fica como "Enviada".',
      });
      if (sent) {
        applyOrder(await api.get(`/orders/${order.purchase_order_id}`));
        loadCandidates();
        load();
      }
    } catch (error) { notify(error.message, 'error'); }
  });
  $('#btnOcSent').addEventListener('click', async () => {
    if (!await ensureSaved()) return;
    setStatus('SENT', 'Ordem marcada como enviada.');
  });
  $('#btnOcReceived').addEventListener('click', async () => {
    if (!await confirmCenter('Encerrar a ordem como recebida? Use quando o fornecedor não vai entregar o restante.', { title: 'Encerrar ordem', confirmLabel: 'Encerrar' })) return;
    if (!await ensureSaved()) return;
    setStatus('RECEIVED', 'Ordem encerrada.');
  });
  $('#btnOcCancel').addEventListener('click', async () => {
    const st = om.order?.status;
    if (['CANCELLED', 'RECEIVED'].includes(st)) { setStatus('REOPEN', 'Ordem reaberta.'); return; }
    if (!await confirmCenter(`Cancelar a ordem ${om.order.order_number}? Ela deixa de receber baixas das Notas de Entrada.`, { title: 'Cancelar ordem', confirmLabel: 'Cancelar ordem' })) return;
    setStatus('CANCELLED', 'Ordem cancelada.');
  });
  $('#btnOcDelete').addEventListener('click', async () => {
    if (!await confirmCenter(`Excluir a ordem ${om.order.order_number}? Não dá para desfazer.`, { title: 'Excluir ordem', confirmLabel: 'Excluir' })) return;
    try {
      await api.del(`/orders/${om.order.purchase_order_id}`);
      om.dirty = false;
      Modal.close(modal());
      notify('Ordem excluída.');
      load();
    } catch (error) { notify(error.message, 'error'); }
  });

  $('#btnLinkInbound').addEventListener('click', async () => {
    const inboundId = Number($('#ocInboundSel').value);
    if (!inboundId) return;
    try {
      const order = await withBusy($('#btnLinkInbound'), () => api.post(`/orders/${om.order.purchase_order_id}/inbound-invoices`, { inbound_id: inboundId }), 'Vinculando...');
      applyOrder(order);
      loadCandidates();
      notify('Nota vinculada; quantidades recebidas atualizadas.');
      load();
    } catch (error) { notify(error.message, 'error'); }
  });
  $('#ocReceipts').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-unlink]');
    if (!btn) return;
    if (!await confirmCenter('Desvincular esta nota da ordem? As quantidades recebidas dela saem da ordem (o estoque não muda).', { title: 'Desvincular nota', confirmLabel: 'Desvincular' })) return;
    try {
      applyOrder(await api.del(`/orders/${om.order.purchase_order_id}/inbound-invoices/${btn.dataset.unlink}`));
      loadCandidates();
      notify('Nota desvinculada.');
      load();
    } catch (error) { notify(error.message, 'error'); }
  });

  modal().addEventListener('modal:close', () => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('id')) { url.searchParams.delete('id'); window.history.replaceState(null, '', url); }
  });
}

/* ──────────────────────────── BOOT ──────────────────────────── */
function boot() {
  Modal.setup();
  $('#btnNova').addEventListener('click', openNew);
  let searchTimer = null;
  $('#ocSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
  $('#ocBody').addEventListener('click', (e) => { if (e.target.closest('[data-stop]')) e.stopPropagation(); });
  bindRowContextMenu($('#ocBody'), {
    rowSelector: 'tr[data-id]',
    onDoubleClick: (tr) => { const r = rowById.get(tr.dataset.id); if (r) handleAction('open', r); },
    getItems: (tr) => {
      const r = rowById.get(tr.dataset.id);
      if (!r) return [];
      return [
        { label: 'Abrir ordem', icon: 'edit', onSelect: () => handleAction('open', r) },
        { label: 'PDF da ordem', icon: 'document', onSelect: () => handleAction('pdf', r) },
        r.quotation_id && { label: `Abrir cotação ${r.quotation_number || ''}`.trim(), icon: 'view', onSelect: () => { window.location.href = `../purchaseQuotations/purchaseQuotation.html?id=${r.quotation_id}`; } },
        { label: 'Excluir', icon: 'delete', danger: true, onSelect: () => handleAction('delete', r) },
      ].filter(Boolean);
    },
  });
  $('#btnLimpar').addEventListener('click', () => {
    $('#ocSearch').value = ''; $('#ocStatus').value = 'ACTIVE'; $('#ocFrom').value = ''; $('#ocTo').value = '';
    load();
  });
  $('#ocSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); load(); } });
  ['#ocStatus', '#ocFrom', '#ocTo'].forEach((s) => $(s).addEventListener('change', load));
  $('#btnPrev').addEventListener('click', () => { state.page -= 1; refresh(); });
  $('#btnNext').addEventListener('click', () => { state.page += 1; refresh(); });
  $('#pageSize').addEventListener('change', (e) => { state.pageSize = Number(e.target.value) || 50; state.page = 1; refresh(); });
  $('#btnExportPdf').addEventListener('click', (e) => exportList('pdf', e.currentTarget));
  $('#btnExportExcel').addEventListener('click', (e) => exportList('xlsx', e.currentTarget));
  createSortableTable({
    table: '#ocTable',
    defaultColumn: state.sortColumn,
    defaultDirection: state.sortDirection,
    allowedColumns: ['order_number', 'supplier_name', 'quotation_number', 'issue_date', 'expected_date', 'payment_terms', 'items_count', 'total', 'status', 'received_pct'],
    onSort: ({ column, direction }) => { state.sortColumn = column; state.sortDirection = direction; state.page = 1; refresh(); },
  });
  bindModal();
  load();
  const id = Number(new URLSearchParams(window.location.search).get('id'));
  if (id) openOrder(id);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
