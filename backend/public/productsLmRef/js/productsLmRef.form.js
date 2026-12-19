// productsLmRef.form.js — modal Novo/Editar vínculo (modals.css) — CONSART ERP
import { initSuggestList, esc as escSuggest } from '/public/includes/js/suggestList.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';
import { openSuppliersModalSearch } from '/public/modalsSearch/suppliersModalSearch.js';
import { createLmRef, updateLmRef } from './productsLmRef.api.js';
import { apiBase, fmtDoc, qs, showToast } from './productsLmRef.utils.js';

const current = { id: null, supplier: null, product: null };
let onSaved = null;

const supplierLabel = (s) => (s ? `${s.name || `Fornecedor #${s.supplier_id}`}${s.tax_id ? ` · ${fmtDoc(s.tax_id)}` : ''}` : '');
const productLabel = (p) => (p ? `${p.product_code}${p.description ? ` — ${p.description}` : ''}` : '');

async function getJson(url) {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  const json = res.ok ? await res.json().catch(() => null) : null;
  const data = json?.ok && json.data ? json.data : json;
  return data?.rows || data?.data || data?.items || (Array.isArray(data) ? data : []);
}

function setSupplier(s) {
  current.supplier = s && s.supplier_id ? { supplier_id: s.supplier_id, name: s.name, tax_id: s.tax_id } : null;
  qs('#fSupplier').value = supplierLabel(current.supplier);
}

function setProduct(p) {
  const code = String(p?.product_code ?? '').trim();
  current.product = code ? { product_code: code, description: String(p.description ?? p.product_description ?? '').trim() } : null;
  qs('#fProduct').value = productLabel(current.product);
}

function restoreOnBlur(input, label) {
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement !== input && isOpen()) input.value = label();
  }, 200));
}

const modal = () => qs('#lmRefModal');
const isOpen = () => modal().classList.contains('is-open');

export function closeModal() {
  modal().classList.remove('is-open');
}

export function openModal(row = null) {
  current.id = row?.product_lm_ref_id ?? null;
  qs('#lmRefTitle').textContent = current.id ? `Editar vínculo #${current.id}` : 'Novo vínculo';
  setSupplier(row ? { supplier_id: row.supplier_id, name: row.supplier_name, tax_id: row.supplier_tax_id } : null);
  setProduct(row ? { product_code: row.product_code, description: row.product_description } : null);
  qs('#fNfCode').value = row?.nf_product_code ?? '';
  qs('#fDescription').value = row?.description ?? '';
  qs('#fActive').checked = row ? row.is_active !== false : true;
  modal().classList.add('is-open');
  (current.supplier ? qs('#fNfCode') : qs('#fSupplier')).focus();
}

async function pickSupplierFull() {
  const selected = await openSuppliersModalSearch();
  if (selected) setSupplier({ supplier_id: selected.supplier_id ?? selected.id, name: selected.name, tax_id: selected.tax_id });
}

function pickProductFull() {
  const typed = qs('#fProduct').value.trim();
  openProductsModalSearch({
    apiBase: apiBase(),
    autoHydrate: false,
    initialQuery: typed === productLabel(current.product) ? '' : typed,
    onPick: (p) => setProduct(p),
  });
}

async function submit(event) {
  event?.preventDefault();
  const nfProductCode = qs('#fNfCode').value.trim();
  const missing = [];
  if (!current.supplier) missing.push('o fornecedor');
  if (!nfProductCode) missing.push('o código NF-e');
  if (!current.product) missing.push('o produto do cadastro');
  if (missing.length) {
    await showToast(`Informe ${missing.join(', ')}.`, 'warning');
    return;
  }

  const payload = {
    supplierId: current.supplier.supplier_id,
    nfProductCode,
    productCode: current.product.product_code,
    description: qs('#fDescription').value.trim() || current.product.description || nfProductCode,
    isActive: qs('#fActive').checked,
  };

  const btn = qs('#btnSave');
  btn.disabled = true;
  try {
    if (current.id) await updateLmRef(current.id, payload);
    else await createLmRef(payload);
    closeModal();
    await onSaved?.();
    await showToast(current.id ? 'Vínculo atualizado.' : 'Vínculo criado. As próximas Notas de Entrada deste fornecedor já vêm com o produto.', 'success');
  } catch (error) {
    await showToast(error.message || 'Não foi possível salvar o vínculo.', 'error');
  } finally {
    btn.disabled = false;
  }
}

export function initForm({ reload }) {
  onSaved = reload;

  initSuggestList({
    input: qs('#fSupplier'),
    fixed: true,
    id: 'lmRefSupplierSuggest',
    head: ['Fornecedor', 'CNPJ / CPF'],
    emptyText: 'Nenhum fornecedor encontrado para',
    async fetchRows(q) {
      const rows = await getJson(`${apiBase()}/api/suppliers?q=${encodeURIComponent(q)}&limit=20&page=1&sort=name&dir=asc`).catch(() => []);
      return { rows };
    },
    renderRow: (s) => `
      <span class="suggest-list__main">${escSuggest(s.name || '')}</span>
      <span class="suggest-list__muted">${escSuggest(fmtDoc(s.tax_id))}</span>`,
    async onPick(s) { setSupplier(s); qs('#fNfCode').focus(); },
    onOpenFullSearch: pickSupplierFull,
  });

  initSuggestList({
    input: qs('#fProduct'),
    fixed: true,
    id: 'lmRefProductSuggest',
    variant: 'suggest-list--product-link',
    head: ['SKU', 'Descrição', 'U.M', 'Estoque'],
    emptyText: 'Nenhum produto encontrado para',
    async fetchRows(q) {
      const url = `${apiBase()}/api/products/search?q=${encodeURIComponent(q)}&limit=20&sort=description&dir=asc`;
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).catch(() => null);
      const json = res?.ok ? await res.json().catch(() => null) : null;
      const rows = json?.rows || json?.data || [];
      return { rows, more: Number(json?.total) > rows.length };
    },
    renderRow(p) {
      const qty = Number(p.stock_qty ?? p.stock ?? 0) || 0;
      const cls = qty > 0 ? 'is-pos' : (qty < 0 ? 'is-neg' : 'is-zero');
      const ref = p.manufacturer_ref ?? '';
      return `
        <span class="suggest-list__muted">${escSuggest(p.product_code ?? '')}</span>
        <span class="suggest-list__main">${escSuggest(p.description ?? '')}${ref ? ` <small>· Ref. ${escSuggest(ref)}</small>` : ''}</span>
        <span class="suggest-list__muted">${escSuggest(p.unit || '')}</span>
        <span class="suggest-list__stock ${cls}">${qty.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</span>`;
    },
    async onPick(p) { setProduct(p); },
    onOpenFullSearch: pickProductFull,
  });

  restoreOnBlur(qs('#fSupplier'), () => supplierLabel(current.supplier));
  restoreOnBlur(qs('#fProduct'), () => productLabel(current.product));

  qs('#btnPickSupplier').addEventListener('click', pickSupplierFull);
  qs('#btnPickProduct').addEventListener('click', pickProductFull);
  qs('#lmRefForm').addEventListener('submit', submit);
  ['#btnCloseModal', '#btnCancelModal', '#lmRefBackdrop'].forEach((sel) => qs(sel).addEventListener('click', closeModal));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    if (document.querySelector('.suggest-list:not([hidden])')) return;
    if (document.querySelector('.modal.is-open:not(#lmRefModal), [id*="SearchLayer"], .sms-layer')) return;
    closeModal();
  });
}
