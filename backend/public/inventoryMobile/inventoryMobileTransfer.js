// ╔══════════════════════════════════════════════════════════════════════╗
// ║ inventoryMobileTransfer.js — Coletor: aba "⇄ Transferir"            ║
// ║ Só aparece com a funcionalidade STOCK_BY_LOCATION ligada.            ║
// ║ Passos: 1 origem (LOC-, opcional) · 2 produto · 3 lote/saldo ·       ║
// ║         4 quantidade · 5 destino (LOC-) → Confirmar.                 ║
// ║ API: /api/products-stock-locations (status, location/:bc,            ║
// ║      product/:code, product/:code/at-location, transfer)             ║
// ║      /api/products-mobile/search/:code (mesmo da contagem).          ║
// ║ Câmera: window.inventoryMobileScan(cb) do inventoryMobile.js.        ║
// ╚══════════════════════════════════════════════════════════════════════╝

const API = '/api/products-stock-locations';
const $ = (id) => document.getElementById(id);

const state = { origin: null, product: null, rows: [], dest: null, busy: false };

const fmtQty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

function fmtDate(v) {
  if (!v) return '';
  const [y, m, d] = String(v).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function authHeaders(extra = {}) {
  const token = localStorage.getItem('auth_token') || localStorage.getItem('token');
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: authHeaders({ 'Content-Type': 'application/json', ...(options.headers || {}) }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false || json.success === false) {
    const err = new Error(json.error || json.message || `Erro HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

function message(text, type = 'error') {
  const box = $('messageBox');
  if (!box) return;
  box.textContent = text;
  box.className = `message ${type}`;
  box.classList.remove('hidden');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearMessage() {
  const box = $('messageBox');
  if (box) box.className = 'message hidden';
}

function info(id, text, kind = '') {
  const el = $(id);
  el.textContent = text;
  el.className = `step-info${kind ? ` ${kind}` : ''}`;
}

const sameText = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();

/* ───────────── passos ───────────── */

async function readOrigin(value) {
  const code = String(value ?? $('trOrigin').value).trim();
  $('trOrigin').value = code;
  state.origin = null;
  if (!code) {
    info('trOriginInfo', 'Sem origem: escolha o saldo do produto em qualquer local.');
    await loadRows();
    return;
  }
  try {
    const { location } = await api(`${API}/location/${encodeURIComponent(code)}`);
    state.origin = location;
    info('trOriginInfo', `✓ ${location.label}`, 'ok');
    await loadRows();
    if (!state.product) $('trProduct').focus();
  } catch (err) {
    info('trOriginInfo', err.status === 404 ? `Etiqueta ${code} não encontrada.` : err.message, 'error');
  }
}

async function readProduct(value) {
  const code = String(value ?? $('trProduct').value).trim();
  $('trProduct').value = code;
  state.product = null;
  state.rows = [];
  renderRows();
  if (!code) return;
  try {
    const json = await api(`/api/products-mobile/search/${encodeURIComponent(code)}`);
    if (!json.product?.product_code) throw new Error('Produto não encontrado.');
    state.product = json.product;
    await loadRows();
    $('trQty').focus();
  } catch (err) {
    info('trProductInfo', err.message || 'Produto não encontrado.', 'error');
  }
}

/** Saldos do produto: só no local de origem (se lido) ou em todos os locais. */
async function loadRows() {
  if (!state.product) { renderRows(); return; }
  const code = encodeURIComponent(state.product.product_code);
  try {
    if (state.origin) {
      const data = await api(`${API}/product/${code}/at-location?barcode=${encodeURIComponent(state.origin.barcode)}`);
      state.rows = (data.rows || []).map((r) => ({ ...r, location_label: state.origin.label }));
    } else {
      const data = await api(`${API}/product/${code}?_=${Date.now()}`);
      state.rows = data.rows || [];
    }
  } catch (err) {
    state.rows = [];
    message(err.message);
  }
  renderRows();
}

function renderRows() {
  const p = state.product;
  if (!p) {
    $('trLot').innerHTML = '<option value="">Leia o produto primeiro</option>';
    info('trProductInfo', '');
    return;
  }
  const total = state.rows.reduce((s, r) => s + Number(r.qty_on_hand || 0), 0);
  const where = state.origin ? 'neste local' : 'em estoque';
  info('trProductInfo', `✓ ${p.product_code} · ${p.description || ''} — ${where}: ${fmtQty(total)} un.`, total > 0 ? 'ok' : 'error');
  if (!state.rows.length) {
    $('trLot').innerHTML = `<option value="">Sem saldo ${where}</option>`;
    $('trQty').value = '';
    return;
  }
  $('trLot').innerHTML = state.rows.map((r) => {
    const parts = [
      state.origin ? '' : r.location_label,
      r.grade_name ? `Grade ${r.grade_name}` : '',
      r.lot_code ? `Lote ${r.lot_code}` : 'Sem lote',
      r.expires_at ? `vence ${fmtDate(r.expires_at)}` : '',
      `${fmtQty(r.qty_on_hand)} un.`,
    ].filter(Boolean);
    return `<option value="${esc(r.stock_location_id)}">${esc(parts.join(' · '))}</option>`;
  }).join('');
  syncQty();
}

function selectedRow() {
  return state.rows.find((r) => String(r.stock_location_id) === $('trLot').value) || null;
}

function syncQty() {
  const r = selectedRow();
  if (r) $('trQty').value = Number(r.qty_on_hand);
}

async function readDest(value) {
  const code = String(value ?? $('trDest').value).trim();
  $('trDest').value = code;
  state.dest = null;
  if (!code) { info('trDestInfo', ''); return; }
  try {
    const { location } = await api(`${API}/location/${encodeURIComponent(code)}`);
    state.dest = location;
    info('trDestInfo', `✓ ${location.label}`, 'ok');
  } catch (err) {
    info('trDestInfo', err.status === 404 ? `Etiqueta ${code} não encontrada.` : err.message, 'error');
  }
}

async function confirm() {
  if (state.busy) return;
  clearMessage();
  if ($('trDest').value.trim() && !state.dest) await readDest();
  const row = selectedRow();
  const qty = Number($('trQty').value || 0);
  if (!state.product) return message('Leia o produto.');
  if (!row) return message('Escolha o lote / saldo de origem.');
  if (!(qty > 0)) return message('Informe a quantidade.');
  if (qty > Number(row.qty_on_hand)) return message(`Só há ${fmtQty(row.qty_on_hand)} na origem.`);
  if (!state.dest) return message('Escaneie a etiqueta do local de destino.');
  if (state.origin && sameText(state.origin.barcode, state.dest.barcode)) return message('Origem e destino são o mesmo local.');

  state.busy = true;
  $('btnTrConfirm').disabled = true;
  try {
    const result = await api(`${API}/transfer`, {
      method: 'POST',
      body: JSON.stringify({
        origin: 'coletor',
        user_name: localStorage.getItem('username') || '',
        items: [{ stock_location_id: Number(row.stock_location_id), qty }],
        to: { location_barcode: state.dest.barcode },
        reason: $('trReason').value.trim(),
      }),
    });
    const t = result.transferred?.[0];
    message(`✅ ${fmtQty(t?.qty)} un. de ${t?.product_code}${t?.lot_code ? ` (lote ${t.lot_code})` : ''}: ${t?.from} → ${t?.to}`, 'success');
    // pronto para o próximo produto do mesmo local de origem
    $('trProduct').value = '';
    $('trQty').value = '';
    $('trReason').value = '';
    state.product = null;
    state.rows = [];
    renderRows();
    $('trProduct').focus();
  } catch (err) {
    message(err.message || 'Erro ao transferir.');
  } finally {
    state.busy = false;
    $('btnTrConfirm').disabled = false;
  }
  return undefined;
}

/* ───────────── abas ───────────── */

function setMode(mode) {
  const transfer = mode === 'transfer';
  $('countView').classList.toggle('hidden', transfer);
  $('transferView').classList.toggle('hidden', !transfer);
  $('tabCount').className = `btn ${transfer ? 'secondary' : 'primary'}`;
  $('tabTransfer').className = `btn ${transfer ? 'primary' : 'secondary'}`;
  const title = document.querySelector('.header h1');
  if (title) title.textContent = transfer ? '⇄ Transferir entre locais' : '📦 Inventário Mobile';
  clearMessage();
  if (transfer) $('trOrigin').focus();
}

function onEnter(id, fn) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); fn(); }
  });
}

function scanInto(fn) {
  if (typeof window.inventoryMobileScan === 'function') window.inventoryMobileScan((code) => fn(code));
}

async function init() {
  let status = null;
  try {
    status = await fetch(`${API}/status?_=${Date.now()}`).then((r) => (r.ok ? r.json() : null));
  } catch { status = null; }
  if (!status?.on) return;

  $('modeTabs').classList.remove('hidden');
  $('tabCount').addEventListener('click', () => setMode('count'));
  $('tabTransfer').addEventListener('click', () => setMode('transfer'));

  onEnter('trOrigin', () => readOrigin());
  onEnter('trProduct', () => readProduct());
  onEnter('trDest', () => readDest());
  $('trOrigin').addEventListener('change', () => readOrigin());
  $('trProduct').addEventListener('change', () => readProduct());
  $('trDest').addEventListener('change', () => readDest());
  $('trLot').addEventListener('change', syncQty);
  $('btnTrOriginScan').addEventListener('click', () => scanInto(readOrigin));
  $('btnTrProductScan').addEventListener('click', () => scanInto(readProduct));
  $('btnTrDestScan').addEventListener('click', () => scanInto(readDest));
  $('btnTrConfirm').addEventListener('click', confirm);

  if (new URLSearchParams(window.location.search).get('mode') === 'transferir') setMode('transfer');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
