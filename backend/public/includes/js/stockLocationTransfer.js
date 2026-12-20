// ╔══════════════════════════════════════════════════════════════════════╗
// ║ stockLocationTransfer.js — Transferir entre localizações (Fase 2)    ║
// ║ Modais usados na tela Estoque por Localização e na aba Localização  ║
// ║ da Edição de Produtos (funcionalidade STOCK_BY_LOCATION).            ║
// ║  openTransferModal(code, { stockLocationId, onDone })                ║
// ║    → um produto: origem (select), destino (etiqueta LOC- ou local    ║
// ║      do produto), quantidade, motivo, prévia do depois.              ║
// ║  openBatchTransferModal(rows, { onDone })                            ║
// ║    → vários saldos para UM destino (etiqueta LOC-), qtd por linha.   ║
// ║ API: POST /api/products-stock-locations/transfer (+ /location/:bc,   ║
// ║      /product/:code, /product/:code/destinations).                   ║
// ║ Modais montados aqui (modals.css), abertos/fechados sem Modal.setup  ║
// ║ para não mexer nos modais da página que importar.                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { esc, fmtQty } from '/public/includes/js/stockByLocationProduct.js?v=psl-01';

const API = '/api/products-stock-locations';
const $ = (id) => document.getElementById(id);

function authHeaders(extra = {}) {
  const token = localStorage.getItem('auth_token') || localStorage.getItem('token');
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

async function getJson(url) {
  const res = await fetch(url, { credentials: 'include', headers: authHeaders() });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error || `Erro HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function postTransfer(payload) {
  const user = localStorage.getItem('username') || '';
  const res = await fetch(`${API}/transfer`, {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ origin: 'web', user_name: user, ...payload }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `Erro HTTP ${res.status}`);
  return data;
}

export function lookupLocationBarcode(barcode) {
  return getJson(`${API}/location/${encodeURIComponent(barcode)}`).then((d) => d.location);
}

const shortLabel = (label) => {
  const s = String(label || '');
  return s.length > 34 ? `${s.slice(0, 18)}…${s.slice(-14)}` : s;
};

/* ───────────── abrir / fechar (sem Modal.setup) ───────────── */

function openEl(el) {
  el.classList.add('is-open');
  el.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  setTimeout(() => el.querySelector('[data-autofocus]')?.focus(), 30);
}

function closeEl(el) {
  el.classList.remove('is-open');
  el.setAttribute('aria-hidden', 'true');
  if (!document.querySelector('.modal.is-open')) document.body.classList.remove('modal-open');
}

function ensureModal(id, html) {
  let el = $(id);
  if (el) return el;
  document.body.insertAdjacentHTML('beforeend', html);
  el = $(id);
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-slt-close]')) closeEl(el);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.classList.contains('is-open')) { e.stopPropagation(); closeEl(el); }
  }, true);
  return el;
}

const HINT = 'color:#64748b;margin:2px 0 0;font-size:.8rem';

const SINGLE_HTML = `
<div id="sltModal" class="modal" aria-hidden="true">
  <div class="modal__backdrop" data-slt-close></div>
  <div class="modal__dialog">
    <section class="modal__panel modal-width-6" role="dialog" aria-modal="true" aria-labelledby="sltTitle" tabindex="-1">
      <div class="modal__header modal-header-color-3">
        <div>
          <h2 id="sltTitle" class="modal__title">⇄ Transferir entre locais</h2>
          <p id="sltSub" style="${HINT}">o saldo total do produto não muda</p>
        </div>
        <button type="button" class="modal__close" data-slt-close aria-label="Fechar">&times;</button>
      </div>
      <div class="modal__body">
        <div class="fields-inline fields-inline-wrap fields-gap-3">
          <div class="fields fields-h-6 fields-w-full fields-font-3">
            <label for="sltFrom">De (origem)</label>
            <select id="sltFrom"></select>
          </div>
          <div class="fields fields-h-6 fields-w-full fields-font-3">
            <label for="sltBarcode">Para (destino) · leia a etiqueta LOC- ou escolha</label>
            <div style="display:flex;gap:6px">
              <input id="sltBarcode" type="text" autocomplete="off" placeholder="LOC-…" style="flex:0 0 190px" data-autofocus />
              <select id="sltTo" style="flex:1"></select>
            </div>
          </div>
          <div class="fields fields-h-6 fields-w-12 fields-font-3">
            <label for="sltQty">Quantidade</label>
            <input id="sltQty" type="number" min="0" step="any" />
          </div>
          <div class="fields fields-h-6 fields-w-30 fields-font-3">
            <label for="sltReason">Motivo (opcional)</label>
            <input id="sltReason" type="text" maxlength="200" />
          </div>
        </div>
        <div id="sltPreview" class="btn-inline btn-gap-2" style="flex-wrap:wrap;margin-top:12px"></div>
        <p id="sltMsg" style="font-size:.8rem;margin:8px 0 0;color:#b91c1c"></p>
        <p style="color:#64748b;font-size:.78rem;margin:6px 0 0">Fica registrado nos Registros do Produto como TRANSFERÊNCIA (de → para, usuário, data). Destino que o produto ainda não tem é criado na hora a partir da etiqueta.</p>
      </div>
      <div class="modal__footer">
        <button type="button" class="btn btn-cancel btn-sm" data-slt-close>Cancelar</button>
        <button type="button" id="sltSave" class="btn btn-save btn-sm"><span>⇄ Transferir</span></button>
      </div>
    </section>
  </div>
</div>`;

const BATCH_HTML = `
<div id="sltBatchModal" class="modal" aria-hidden="true">
  <div class="modal__backdrop" data-slt-close></div>
  <div class="modal__dialog">
    <section class="modal__panel modal-width-8" role="dialog" aria-modal="true" aria-labelledby="sltBatchTitle" tabindex="-1">
      <div class="modal__header modal-header-color-3">
        <div>
          <h2 id="sltBatchTitle" class="modal__title">⇄ Transferir selecionados</h2>
          <p style="${HINT}">Todos vão para o mesmo destino. Ajuste a quantidade de cada linha se não for tudo.</p>
        </div>
        <button type="button" class="modal__close" data-slt-close aria-label="Fechar">&times;</button>
      </div>
      <div class="modal__body">
        <div class="fields-inline fields-inline-wrap fields-gap-3" style="margin-bottom:10px">
          <div class="fields fields-h-6 fields-w-20 fields-font-3">
            <label for="sltBatchBarcode">Destino · etiqueta LOC-</label>
            <input id="sltBatchBarcode" type="text" autocomplete="off" placeholder="LOC-…" data-autofocus />
          </div>
          <div class="fields fields-h-6 fields-w-40 fields-font-3">
            <label for="sltBatchAddr">Endereço do destino</label>
            <input id="sltBatchAddr" type="text" readonly placeholder="Leia ou digite a etiqueta e tecle Enter" />
          </div>
          <div class="fields fields-h-6 fields-w-30 fields-font-3">
            <label for="sltBatchReason">Motivo (opcional)</label>
            <input id="sltBatchReason" type="text" maxlength="200" />
          </div>
        </div>
        <div class="table-scroll--rounded" style="max-height:50vh;overflow:auto">
          <table class="table table-fixed table-zebra" aria-label="Itens a transferir">
            <colgroup><col><col style="width:110px"><col style="width:34%"><col style="width:90px"><col style="width:120px"></colgroup>
            <thead><tr><th class="th-left">Produto</th><th>Lote</th><th class="th-left">De (origem)</th><th class="th-right">Saldo</th><th class="th-right">Transferir</th></tr></thead>
            <tbody id="sltBatchBody"></tbody>
          </table>
        </div>
        <p id="sltBatchMsg" style="font-size:.8rem;margin:8px 0 0;color:#b91c1c"></p>
      </div>
      <div class="modal__footer">
        <button type="button" class="btn btn-cancel btn-sm" data-slt-close>Cancelar</button>
        <button type="button" id="sltBatchSave" class="btn btn-save btn-sm"><span>⇄ Transferir</span></button>
      </div>
    </section>
  </div>
</div>`;

/* ───────────── um produto ───────────── */

const single = { code: '', rows: [], dests: [], barcodeLoc: null, onDone: null, busy: false };

function sourceRow() {
  return single.rows.find((r) => String(r.stock_location_id) === $('sltFrom').value) || null;
}

function renderSingleDest() {
  const src = sourceRow();
  const srcLoc = src?.product_location_id == null ? '' : String(src.product_location_id);
  const opts = ['<option value="">Escolha o destino…</option>'];
  if (single.barcodeLoc) {
    opts.push(`<option value="bc">📍 ${esc(single.barcodeLoc.barcode)} · ${esc(single.barcodeLoc.label)}</option>`);
  }
  single.dests.forEach((d) => {
    if (String(d.product_location_id) === srcLoc) return;
    const extra = Number(d.qty_on_hand) > 0 ? ` (já tem ${fmtQty(d.qty_on_hand)} un.)` : '';
    opts.push(`<option value="${esc(d.product_location_id)}">${d.is_primary ? '★ ' : ''}${esc(d.label)}${extra}</option>`);
  });
  const prev = $('sltTo').value;
  $('sltTo').innerHTML = opts.join('');
  if (single.barcodeLoc) $('sltTo').value = 'bc';
  else if ([...$('sltTo').options].some((o) => o.value === prev)) $('sltTo').value = prev;
  renderSinglePreview();
}

function destLabel() {
  const v = $('sltTo').value;
  if (!v) return '';
  if (v === 'bc') return single.barcodeLoc?.label || '';
  return single.dests.find((d) => String(d.product_location_id) === v)?.label || '';
}

function destQty() {
  const v = $('sltTo').value;
  if (v && v !== 'bc') return Number(single.dests.find((d) => String(d.product_location_id) === v)?.qty_on_hand || 0);
  if (v === 'bc') {
    const same = single.dests.find((d) => d.label === single.barcodeLoc?.label);
    return Number(same?.qty_on_hand || 0);
  }
  return 0;
}

function renderSinglePreview() {
  const src = sourceRow();
  const qty = Number($('sltQty').value || 0);
  const to = destLabel();
  if (!src) { $('sltPreview').innerHTML = ''; return; }
  const left = Number(src.qty_on_hand) - qty;
  $('sltPreview').innerHTML = [
    `<span class="summary-pill summary-pill--${left < 0 ? 'danger' : 'info'}"><span>Depois: ${esc(shortLabel(src.location_label))} <b>${fmtQty(left)} un.</b></span></span>`,
    to ? `<span class="summary-pill summary-pill--success"><span>${esc(shortLabel(to))} <b>${fmtQty(destQty() + qty)} un.</b></span></span>` : '',
  ].join('');
}

async function readSingleBarcode() {
  const code = $('sltBarcode').value.trim();
  $('sltMsg').textContent = '';
  single.barcodeLoc = null;
  if (!code) { renderSingleDest(); return; }
  try {
    single.barcodeLoc = await lookupLocationBarcode(code);
  } catch (err) {
    $('sltMsg').textContent = err.status === 404 ? `Etiqueta ${code} não encontrada.` : err.message;
  }
  renderSingleDest();
}

async function saveSingle() {
  if (single.busy) return;
  const src = sourceRow();
  const qty = Number($('sltQty').value || 0);
  const v = $('sltTo').value;
  $('sltMsg').textContent = '';
  if (!src) { $('sltMsg').textContent = 'Escolha a origem.'; return; }
  if (!(qty > 0)) { $('sltMsg').textContent = 'Informe a quantidade.'; return; }
  if (qty > Number(src.qty_on_hand)) { $('sltMsg').textContent = `Só há ${fmtQty(src.qty_on_hand)} na origem.`; return; }
  if (!v) { $('sltMsg').textContent = 'Leia a etiqueta LOC- ou escolha o destino.'; return; }

  const to = v === 'bc' ? { location_barcode: single.barcodeLoc.barcode } : { product_location_id: Number(v) };
  single.busy = true;
  $('sltSave').disabled = true;
  try {
    const result = await postTransfer({
      items: [{ stock_location_id: Number(src.stock_location_id), qty }],
      to,
      reason: $('sltReason').value.trim(),
    });
    closeEl($('sltModal'));
    single.onDone?.(result);
  } catch (err) {
    $('sltMsg').textContent = err.message;
  } finally {
    single.busy = false;
    $('sltSave').disabled = false;
  }
}

function bindSingle(el) {
  if (el.dataset.bound) return;
  el.dataset.bound = '1';
  $('sltFrom').addEventListener('change', () => {
    const src = sourceRow();
    if (src) $('sltQty').value = Number(src.qty_on_hand);
    renderSingleDest();
  });
  $('sltTo').addEventListener('change', renderSinglePreview);
  $('sltQty').addEventListener('input', renderSinglePreview);
  $('sltBarcode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); readSingleBarcode(); } });
  $('sltBarcode').addEventListener('change', readSingleBarcode);
  $('sltSave').addEventListener('click', saveSingle);
}

/**
 * Transferir de um produto. stockLocationId pré-seleciona a origem.
 * onDone(result) é chamado após transferir.
 */
export async function openTransferModal(productCode, { stockLocationId = null, onDone = null } = {}) {
  const el = ensureModal('sltModal', SINGLE_HTML);
  bindSingle(el);
  Object.assign(single, { code: productCode, rows: [], dests: [], barcodeLoc: null, onDone });
  $('sltSub').textContent = `${productCode} · o saldo total do produto não muda`;
  $('sltFrom').innerHTML = '<option>Carregando…</option>';
  $('sltTo').innerHTML = '';
  $('sltBarcode').value = '';
  $('sltQty').value = '';
  $('sltReason').value = '';
  $('sltMsg').textContent = '';
  $('sltPreview').innerHTML = '';
  openEl(el);
  try {
    const [prod, dests] = await Promise.all([
      getJson(`${API}/product/${encodeURIComponent(productCode)}?_=${Date.now()}`),
      getJson(`${API}/product/${encodeURIComponent(productCode)}/destinations?_=${Date.now()}`),
    ]);
    single.rows = prod.rows || [];
    single.dests = dests.rows || [];
    $('sltSub').textContent = `${prod.product.product_code} ${prod.product.description || ''} · o saldo total do produto não muda`;
    if (!single.rows.length) {
      $('sltFrom').innerHTML = '<option value="">Produto sem saldo para transferir</option>';
      return;
    }
    $('sltFrom').innerHTML = single.rows.map((r) => {
      const parts = [r.location_label, r.grade_name && `Grade ${r.grade_name}`, r.lot_code && `Lote ${r.lot_code}`, `${fmtQty(r.qty_on_hand)} un.`];
      return `<option value="${esc(r.stock_location_id)}">${esc(parts.filter(Boolean).join(' · '))}</option>`;
    }).join('');
    if (stockLocationId != null && single.rows.some((r) => String(r.stock_location_id) === String(stockLocationId))) {
      $('sltFrom').value = String(stockLocationId);
    }
    $('sltQty').value = Number(sourceRow()?.qty_on_hand || 0);
    renderSingleDest();
  } catch (err) {
    $('sltMsg').textContent = `Erro ao carregar: ${err.message}`;
  }
}

/* ───────────── vários saldos → um destino ───────────── */

const batch = { rows: [], loc: null, onDone: null, busy: false };

async function readBatchBarcode() {
  const code = $('sltBatchBarcode').value.trim();
  $('sltBatchMsg').textContent = '';
  batch.loc = null;
  $('sltBatchAddr').value = '';
  if (!code) return;
  try {
    batch.loc = await lookupLocationBarcode(code);
    $('sltBatchAddr').value = batch.loc.label;
  } catch (err) {
    $('sltBatchMsg').textContent = err.status === 404 ? `Etiqueta ${code} não encontrada.` : err.message;
  }
}

async function saveBatch() {
  if (batch.busy) return;
  $('sltBatchMsg').textContent = '';
  if (!batch.loc) await readBatchBarcode();
  if (!batch.loc) { if (!$('sltBatchMsg').textContent) $('sltBatchMsg').textContent = 'Leia a etiqueta LOC- do destino.'; return; }
  const items = [];
  for (const input of $('sltBatchBody').querySelectorAll('input[data-id]')) {
    const qty = Number(input.value || 0);
    const max = Number(input.dataset.max || 0);
    if (qty > max) { $('sltBatchMsg').textContent = `Quantidade maior que o saldo em ${input.dataset.code}.`; input.focus(); return; }
    if (qty > 0) items.push({ stock_location_id: Number(input.dataset.id), qty });
  }
  if (!items.length) { $('sltBatchMsg').textContent = 'Nenhuma quantidade para transferir.'; return; }
  batch.busy = true;
  $('sltBatchSave').disabled = true;
  try {
    const result = await postTransfer({ items, to: { location_barcode: batch.loc.barcode }, reason: $('sltBatchReason').value.trim() });
    closeEl($('sltBatchModal'));
    batch.onDone?.(result);
  } catch (err) {
    $('sltBatchMsg').textContent = err.message;
  } finally {
    batch.busy = false;
    $('sltBatchSave').disabled = false;
  }
}

function bindBatch(el) {
  if (el.dataset.bound) return;
  el.dataset.bound = '1';
  $('sltBatchBarcode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); readBatchBarcode(); } });
  $('sltBatchBarcode').addEventListener('change', readBatchBarcode);
  $('sltBatchSave').addEventListener('click', saveBatch);
}

/** rows: linhas da lista (stock_location_id, product_code, product_description, lot_code, location_label, qty_on_hand). */
export function openBatchTransferModal(rows, { onDone = null } = {}) {
  const el = ensureModal('sltBatchModal', BATCH_HTML);
  bindBatch(el);
  Object.assign(batch, { rows, loc: null, onDone });
  $('sltBatchTitle').textContent = `⇄ Transferir selecionados (${rows.length})`;
  $('sltBatchBarcode').value = '';
  $('sltBatchAddr').value = '';
  $('sltBatchReason').value = '';
  $('sltBatchMsg').textContent = '';
  $('sltBatchSave').querySelector('span').textContent = `⇄ Transferir ${rows.length} ${rows.length === 1 ? 'item' : 'itens'}`;
  $('sltBatchBody').innerHTML = rows.map((r) => `
    <tr>
      <td class="td-left" title="${esc(r.product_description)}">${esc(r.product_code)} · ${esc(r.product_description || '')}</td>
      <td>${esc(r.lot_code || '—')}</td>
      <td class="td-left" title="${esc(r.location_label)}">${esc(r.location_label)}</td>
      <td class="td-right">${fmtQty(r.qty_on_hand)}</td>
      <td class="td-right"><input type="number" min="0" step="any" value="${Number(r.qty_on_hand)}" data-id="${esc(r.stock_location_id)}"
        data-max="${Number(r.qty_on_hand)}" data-code="${esc(r.product_code)}" style="width:90px;text-align:right" /></td>
    </tr>`).join('');
  openEl(el);
}

/** Texto curto do resultado para o aviso de sucesso. */
export function describeTransfer(result) {
  const list = result?.transferred || [];
  const skipped = result?.skipped?.length ? ` ${result.skipped.length} já estava(m) no destino e foi(ram) pulado(s).` : '';
  if (!list.length) return 'Nada transferido.';
  if (list.length === 1 && !skipped) {
    const t = list[0];
    return `${fmtQty(t.qty)} un. de ${t.product_code}${t.lot_code ? ` (lote ${t.lot_code})` : ''}: ${t.from} → ${t.to}.`;
  }
  return `${list.length} ${list.length === 1 ? 'item transferido' : 'itens transferidos'} para ${list[0].to}.${skipped}`;
}
