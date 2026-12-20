// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsStockLocations.js — tela Estoque por Localização             ║
// ║ API: /api/products-stock-locations (STOCK_BY_LOCATION)               ║
// ║ Filtros (busca, local, corredor, tipo), sortableTable, paginação,    ║
// ║ PDF/Excel, duplo clique/botão direito abre o saldo do produto.       ║
// ║ Fase 2: checkbox + "Transferir selecionados" (um destino LOC-),     ║
// ║ botão direito "Transferir deste local", botão no modal do produto.  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { createSortableTable } from '/public/includes/js/sortableTable.js';
import { bindRowContextMenu } from '/public/includes/js/rowContextMenu.js?v=2';
import { Modal } from '/public/includes/js/modal.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import {
  esc, fmtDate, fmtQty, kindPill,
  fetchProductStockLocations, renderProductStockLocations,
} from '/public/includes/js/stockByLocationProduct.js?v=psl-01';
import {
  describeTransfer, openBatchTransferModal, openTransferModal,
} from '/public/includes/js/stockLocationTransfer.js?v=psl-02';

const API = '/api/products-stock-locations';
const $ = (id) => document.getElementById(id);

const state = {
  q: '', store: '', corredor: '', kind: '',
  orderBy: 'product', orderDir: 'asc',
  page: 1, pageSize: 50, total: 0,
  rows: [],
  selected: new Map(), // stock_location_id → linha
  modalCode: '',
};

function notify(message, variant = 'error') {
  showCenterModal({
    variant,
    title: { error: 'Erro', success: 'Transferido' }[variant] || 'Atenção',
    message,
    timeoutMs: null,
    buttons: [{ label: 'OK', variant: 'ok' }],
  }).catch(() => {});
}

function params(extra = {}) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.store) p.set('store', state.store);
  if (state.corredor) p.set('corredor', state.corredor);
  if (state.kind) p.set('kind', state.kind);
  p.set('orderBy', state.orderBy);
  p.set('orderDir', state.orderDir);
  Object.entries(extra).forEach(([k, v]) => p.set(k, v));
  return p;
}

function renderDisabled(message) {
  $('locTbody').innerHTML = `<tr><td colspan="8" class="text-center" style="padding:24px">
    ${esc(message)}<br><a href="/public/appFeatures/appFeatures.html">Abrir Funcionalidades</a></td></tr>`;
  $('kpis').innerHTML = '<span class="summary-pill summary-pill--warning"><span>Funcionalidade STOCK_BY_LOCATION desligada</span></span>';
  $('tableInfo').textContent = '0 saldos';
  $('tableQty').textContent = '0';
}

function renderKpis(data) {
  const t = data.totals || {};
  $('kpis').innerHTML = [
    `<span class="summary-pill summary-pill--info"><span>Produtos <b>${t.products || 0}</b></span></span>`,
    `<span class="summary-pill summary-pill--info"><span>Locais com saldo <b>${t.locations || 0}</b></span></span>`,
    `<span class="summary-pill summary-pill--warning"><span>Sem local <b>${t.withoutLocation || 0}</b></span></span>`,
    data.mismatches
      ? `<span class="summary-pill summary-pill--danger"><span>⚠ Soma dos locais diferente do saldo em ${data.mismatches}</span></span>`
      : '<span class="summary-pill summary-pill--success"><span>Soma dos locais = saldo dos lotes ✓</span></span>',
  ].join('');
}

function renderRows() {
  const tbody = $('locTbody');
  if (!state.rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center">Nenhum saldo encontrado com os filtros escolhidos.</td></tr>';
    syncSelectionUi();
    return;
  }
  let prev = null;
  tbody.innerHTML = state.rows.map((r, i) => {
    const same = r.product_code === prev;
    prev = r.product_code;
    const prod = `${esc(r.product_code)} · ${esc(r.product_description || '')}`;
    const checked = state.selected.has(String(r.stock_location_id)) ? ' checked' : '';
    return `<tr data-index="${i}" data-code="${esc(r.product_code)}" data-sl="${esc(r.stock_location_id)}">
      <td><input type="checkbox" class="row-check" data-index="${i}" aria-label="Selecionar"${checked} /></td>
      <td class="td-left" title="${prod}"${same ? ' style="opacity:.55"' : ''}>${prod}</td>
      <td>${esc(r.grade_name || '—')}</td>
      <td>${esc(r.lot_code || '—')}</td>
      <td>${fmtDate(r.expires_at)}</td>
      <td class="td-left" title="${esc(r.location_label)}">${esc(r.location_label)}</td>
      <td>${kindPill(r.location_kind, r.location_active)}</td>
      <td><b>${fmtQty(r.qty_on_hand)}</b></td>
    </tr>`;
  }).join('');
  syncSelectionUi();
}

function syncSelectionUi() {
  const n = state.selected.size;
  const btn = $('btnTransferSelected');
  btn.disabled = n === 0;
  btn.querySelector('span').textContent = n ? `⇄ Transferir selecionados (${n})` : '⇄ Transferir selecionados';
  const boxes = [...$('locTbody').querySelectorAll('.row-check')];
  $('chkAll').checked = boxes.length > 0 && boxes.every((b) => b.checked);
}

function toggleRow(index, on) {
  const r = state.rows[index];
  if (!r) return;
  const key = String(r.stock_location_id);
  if (on) state.selected.set(key, r);
  else state.selected.delete(key);
}

function afterTransfer(result) {
  state.selected.clear();
  notify(describeTransfer(result), 'success');
  load();
  if (state.modalCode && $('productLocModal').classList.contains('is-open')) openProduct(state.modalCode);
}

function transferFrom(row) {
  openTransferModal(row.product_code, { stockLocationId: row.stock_location_id, onDone: afterTransfer });
}

function renderFooter(data) {
  const pages = Math.max(1, Math.ceil(state.total / state.pageSize));
  $('tableInfo').textContent = `${state.total} ${state.total === 1 ? 'saldo encontrado' : 'saldos encontrados'}`;
  $('tableQty').textContent = `${fmtQty(data.totals?.qty)} un.`;
  $('pageInfo').textContent = `Página ${state.page} de ${pages}`;
  $('btnPrev').disabled = state.page <= 1;
  $('btnNext').disabled = state.page >= pages;
}

async function load() {
  const p = params({ limit: state.pageSize, offset: (state.page - 1) * state.pageSize });
  try {
    const res = await fetch(`${API}?${p}`, { credentials: 'include' });
    const data = await res.json().catch(() => null);
    if (res.status === 403 && data?.code === 'STOCK_BY_LOCATION_DISABLED') return renderDisabled(data.error);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `Erro HTTP ${res.status}`);
    state.rows = data.rows || [];
    state.total = Number(data.total || 0);
    renderKpis(data);
    renderRows();
    renderFooter(data);
  } catch (err) {
    console.error('[productsStockLocations]', err);
    $('locTbody').innerHTML = `<tr><td colspan="8" class="text-center">Erro ao carregar: ${esc(err.message)}</td></tr>`;
  }
  return undefined;
}

async function loadFilters() {
  try {
    const res = await fetch(`${API}/filters`, { credentials: 'include' });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return;
    $('fStore').insertAdjacentHTML('beforeend',
      (data.locals || []).map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join(''));
    $('fCorredor').insertAdjacentHTML('beforeend',
      (data.corridors || []).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
  } catch { /* filtros são opcionais */ }
}

async function openProduct(code) {
  if (!code) return;
  state.modalCode = code;
  $('productLocTitle').textContent = `📍 Saldo por localização · ${code}`;
  $('productLocBody').innerHTML = '<p>Carregando…</p>';
  Modal.open('productLocModal');
  try {
    const data = await fetchProductStockLocations(code);
    $('productLocTitle').textContent = `📍 Saldo por localização · ${data.product.product_code} ${data.product.description || ''}`;
    $('productLocBody').innerHTML = renderProductStockLocations(data);
  } catch (err) {
    $('productLocBody').innerHTML = `<p>Erro ao carregar: ${esc(err.message)}</p>`;
  }
}

async function exportList(format, button) {
  const p = params({ format });
  const storeSel = $('fStore');
  if (state.store && state.store !== 'none') p.set('storeName', storeSel.options[storeSel.selectedIndex]?.text || '');
  const label = button?.querySelector('.btn-tool-label');
  const original = label?.textContent;
  if (button) button.disabled = true;
  if (label) label.textContent = 'Gerando...';
  try {
    const res = await fetch(`${API}/export?${p}`, { credentials: 'include' });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error || `Erro HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `estoque-por-localizacao-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (err) {
    notify(`Não foi possível exportar: ${err.message}`);
  } finally {
    if (button) button.disabled = false;
    if (label) label.textContent = original;
  }
}

function debounce(fn, ms) {
  let t = null;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

function reload() {
  state.page = 1;
  load();
}

function init() {
  Modal.setup();
  state.pageSize = Number($('rowsPerPage').value) || 50;

  $('fQ').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); reload(); }, 300));
  $('fStore').addEventListener('change', (e) => { state.store = e.target.value; reload(); });
  $('fCorredor').addEventListener('change', (e) => { state.corredor = e.target.value; reload(); });
  $('fKind').addEventListener('change', (e) => { state.kind = e.target.value; reload(); });
  $('rowsPerPage').addEventListener('change', (e) => { state.pageSize = Number(e.target.value) || 50; reload(); });
  $('btnPrev').addEventListener('click', () => { if (state.page > 1) { state.page -= 1; load(); } });
  $('btnNext').addEventListener('click', () => { state.page += 1; load(); });
  $('btnExportPdf').addEventListener('click', (e) => exportList('pdf', e.currentTarget));
  $('btnExportExcel').addEventListener('click', (e) => exportList('xlsx', e.currentTarget));

  createSortableTable({
    table: $('locTable'),
    defaultColumn: state.orderBy,
    defaultDirection: state.orderDir,
    onSort: ({ column, direction }) => { state.orderBy = column; state.orderDir = direction; reload(); },
  });

  $('locTbody').addEventListener('change', (e) => {
    const box = e.target.closest('.row-check');
    if (!box) return;
    toggleRow(Number(box.dataset.index), box.checked);
    syncSelectionUi();
  });
  $('chkAll').addEventListener('change', (e) => {
    $('locTbody').querySelectorAll('.row-check').forEach((b) => {
      b.checked = e.target.checked;
      toggleRow(Number(b.dataset.index), b.checked);
    });
    syncSelectionUi();
  });
  $('btnTransferSelected').addEventListener('click', () => {
    if (!state.selected.size) return;
    openBatchTransferModal([...state.selected.values()], { onDone: afterTransfer });
  });
  $('btnProductTransfer').addEventListener('click', () => {
    if (state.modalCode) openTransferModal(state.modalCode, { onDone: afterTransfer });
  });

  bindRowContextMenu($('locTbody'), {
    onDoubleClick: (tr) => openProduct(tr.dataset.code),
    getItems: (tr) => {
      const code = tr.dataset.code;
      if (!code) return [];
      const row = state.rows[Number(tr.dataset.index)];
      return [
        { label: 'Transferir deste local', icon: 'sync', onSelect: () => transferFrom(row) },
        { label: 'Ver saldo do produto por local', icon: 'view', onSelect: () => openProduct(code) },
        { label: 'Abrir Edição de Produtos', icon: 'edit', onSelect: () => window.open(`/public/editProducts/editProducts.html?product_code=${encodeURIComponent(code)}`, '_blank') },
      ];
    },
  });

  load().then(loadFilters);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
