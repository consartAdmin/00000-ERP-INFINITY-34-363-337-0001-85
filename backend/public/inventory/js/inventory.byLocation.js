// ╔══════════════════════════════════════════════════════════════════════╗
// ║ inventory.byLocation.js — Inventário por local (Fase 3)              ║
// ║ Só com a funcionalidade STOCK_BY_LOCATION ligada:                    ║
// ║  • "Local da contagem": cada local do produto mostra o saldo dele;   ║
// ║    opção "📍 Ler etiqueta LOC-" conta num local novo (criado no      ║
// ║    produto ao salvar o item).                                        ║
// ║  • coluna "Sistema" vira "Saldo no local".                           ║
// ║  • Finalizar: prévia por local antes da senha                        ║
// ║    (GET /api/inventories/:id/finalize-preview).                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { getAuthHeaders } from './inventory.auth.js';
import { askText } from '/public/includes/js/listPage.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const SL_API = '/api/products-stock-locations';
export const LOC_READ = '__loc__';
export const BARCODE_PREFIX = 'bc:';

let statusPromise = null;

async function getJson(url) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json', ...getAuthHeaders() } });
  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || `Erro HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** true = inventário por local (uma leitura por página). */
export function isByLocation() {
  if (!statusPromise) {
    statusPromise = getJson(`${SL_API}/status?_=${Date.now()}`)
      .then((d) => d?.on === true)
      .catch(() => false);
  }
  return statusPromise;
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Ajusta os rótulos da tela (Local da contagem / Saldo no local). */
export async function initInventoryByLocation() {
  if (!(await isByLocation())) return;
  const label = document.querySelector('label[for="itemLocation"]');
  if (label) label.textContent = 'Local da contagem';
  const wrap = document.getElementById('itemLocation')?.closest('.fields');
  if (wrap) { wrap.classList.remove('fields-w-12'); wrap.classList.add('fields-w-25'); }
  document.querySelectorAll('#tab-edit thead th').forEach((th) => {
    if (th.textContent.trim() === 'Sistema') {
      th.textContent = 'Saldo no local';
      th.title = 'Saldo do produto (lote) neste local antes da contagem';
    }
  });
}

/** Saldo em cada local do produto + opção de ler etiqueta LOC-. */
export async function decorateLocationOptions(selectEl, productCode) {
  if (!selectEl || selectEl.tagName !== 'SELECT' || !(await isByLocation())) return;
  try {
    const data = await getJson(`${SL_API}/product/${encodeURIComponent(productCode)}/destinations?_=${Date.now()}`);
    const byId = new Map((data.rows || []).map((r) => [String(r.product_location_id), r]));
    [...selectEl.options].forEach((opt) => {
      const r = byId.get(String(opt.value));
      if (!r) return;
      opt.textContent = `${r.is_primary ? '★ ' : ''}${r.label} — saldo ${fmt(r.qty_on_hand)}`;
    });
  } catch { /* só enfeite */ }
  if (![...selectEl.options].some((o) => o.value === LOC_READ)) {
    const opt = document.createElement('option');
    opt.value = LOC_READ;
    opt.textContent = '📍 Ler etiqueta LOC- (local novo)…';
    selectEl.appendChild(opt);
  }
}

/**
 * Escolheu "Ler etiqueta": pede a etiqueta, confere e põe a opção
 * "bc:LOC-…" selecionada. Devolve true se tratou a troca.
 */
export async function handleLocationRead(selectEl) {
  if (!selectEl || selectEl.value !== LOC_READ) return false;
  const code = await askText({
    title: 'Local da contagem',
    label: 'Etiqueta da localização (LOC-…)',
    placeholder: 'Leia ou digite a etiqueta',
    okLabel: 'Usar este local',
  });
  if (!code) {
    selectEl.selectedIndex = 0;
    return true;
  }
  try {
    const { location } = await getJson(`${SL_API}/location/${encodeURIComponent(code)}`);
    const value = `${BARCODE_PREFIX}${location.barcode}`;
    let opt = [...selectEl.options].find((o) => o.value === value);
    if (!opt) {
      opt = document.createElement('option');
      opt.value = value;
      opt.textContent = `📍 ${location.label} (${location.barcode})`;
      selectEl.insertBefore(opt, selectEl.querySelector(`option[value="${LOC_READ}"]`));
    }
    selectEl.value = value;
  } catch (err) {
    selectEl.selectedIndex = 0;
    showCenterModal({
      variant: 'error',
      title: 'Etiqueta não encontrada',
      message: err.status === 404 ? `A etiqueta ${code} não está cadastrada em Código de Barras por Localização.` : err.message,
    });
  }
  return true;
}

/** Etiqueta escolhida no select ("bc:LOC-…") ou null. */
export function selectedLocationBarcode(selectEl) {
  const v = String(selectEl?.value || '');
  return v.startsWith(BARCODE_PREFIX) ? v.slice(BARCODE_PREFIX.length) : null;
}

/** Prévia do Finalizar por local. true = seguir; false = cancelou. */
export async function confirmFinalizeByLocation(inventoryId) {
  if (!(await isByLocation())) return true;
  let data;
  try {
    data = await getJson(`/api/inventories/${inventoryId}/finalize-preview?_=${Date.now()}`);
  } catch (err) {
    await showCenterModal({ variant: 'error', title: 'Não dá para finalizar', message: err.message });
    return false;
  }
  if (!data?.by_location) return true;

  const deltaHtml = (d) => {
    const n = Number(d || 0);
    if (Math.abs(n) < 0.0005) return '0';
    const color = n < 0 ? '#b91c1c' : '#15803d';
    return `<b style="color:${color}">${n > 0 ? '+' : ''}${fmt(n)}</b>`;
  };
  const rows = (data.rows || []).map((r) => `
    <tr>
      <td class="td-left">${esc(r.product_code)} · ${esc(r.product_name)}</td>
      <td>${esc(r.lot_code || '—')}</td>
      <td class="td-left">${r.is_primary ? '★ ' : ''}${esc(r.location_label)}${r.is_new ? ' <span class="summary-pill summary-pill--info"><span>novo</span></span>' : ''}</td>
      <td class="td-right">${fmt(r.before)}</td>
      <td class="td-right">${fmt(r.counted)}</td>
      <td class="td-right">${deltaHtml(r.delta)}</td>
    </tr>`).join('') || '<tr><td colspan="6">Nenhum item contado.</td></tr>';
  const pills = [
    ...(data.products || []).map((p) => `<span class="summary-pill summary-pill--success"><span>${esc(p.product_code)}: total ${fmt(p.before)} → <b>${fmt(p.after)}</b></span></span>`),
    ...(data.lots || []).map((l) => `<span class="summary-pill summary-pill--info"><span>${esc(l.product_code)} lote ${esc(l.lot_code)}: ${fmt(l.before)} → <b>${fmt(l.after)}</b></span></span>`),
  ].join('');

  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal is-open';
    wrap.setAttribute('aria-hidden', 'false');
    wrap.innerHTML = `
      <div class="modal__backdrop" data-fp-cancel></div>
      <div class="modal__dialog">
        <section class="modal__panel modal-width-8" role="dialog" aria-modal="true">
          <div class="modal__header modal-header-color-3">
            <div>
              <h2 class="modal__title">✓ Finalizar inventário por local</h2>
              <p style="color:#64748b;margin:2px 0 0;font-size:.8rem">Só os locais contados mudam. Os locais que não estão no inventário ficam como estão.</p>
            </div>
            <button type="button" class="modal__close" data-fp-cancel aria-label="Fechar">&times;</button>
          </div>
          <div class="modal__body">
            <div class="table-scroll--rounded" style="max-height:55vh;overflow:auto">
              <table class="table table-fixed table-zebra">
                <colgroup><col style="width:24%"><col style="width:9%"><col><col style="width:10%"><col style="width:10%"><col style="width:10%"></colgroup>
                <thead><tr><th class="th-left">Produto</th><th>Lote</th><th class="th-left">Local</th><th class="th-right">Antes</th><th class="th-right">Contado</th><th class="th-right">Ajuste</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
            <div class="btn-inline btn-gap-2" style="flex-wrap:wrap;margin-top:12px">${pills}</div>
            <p style="color:#64748b;font-size:.78rem;margin:10px 0 0">Cada linha vira um registro INVENTÁRIO nos Registros do Produto com o local. Reabrir o inventário volta cada local ao saldo de antes.</p>
          </div>
          <div class="modal__footer">
            <button type="button" class="btn btn-cancel btn-sm" data-fp-cancel>Cancelar</button>
            <button type="button" class="btn btn-save btn-sm" data-fp-ok><span>✓ Continuar (pede a senha)</span></button>
          </div>
        </section>
      </div>`;
    const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    wrap.addEventListener('click', (e) => {
      if (e.target.closest('[data-fp-ok]')) done(true);
      else if (e.target.closest('[data-fp-cancel]')) done(false);
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(wrap);
  });
}
