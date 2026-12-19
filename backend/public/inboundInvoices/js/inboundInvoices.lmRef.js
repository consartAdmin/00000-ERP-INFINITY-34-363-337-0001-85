/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.lmRef.js — Vínculo item x fornecedor x produto   ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║                                                                  ║
   ║ Ícone de link ao lado do Código NF-e: abre #lmRefModal para      ║
   ║ gravar em productsLmRef que o código do produto deste            ║
   ║ fornecedor (cProd) é o produto X do cadastro. Ao salvar, o item  ║
   ║ já fica vinculado e as próximas notas do mesmo fornecedor chegam ║
   ║ com o produto preenchido.                                        ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

import { formatCpfCnpj } from '/public/includes/js/documentMask.js';
import { initSuggestList, esc } from '/public/includes/js/suggestList.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js?v=20261219-link-1';

const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '');
const normRef = (v) => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

function stockQtyOf(p) {
  const n = Number(p?.is_composite ? p?.composite_available_qty : (p?.stock_qty ?? p?.stock ?? p?.qty_available ?? 0));
  return Number.isFinite(n) ? n : 0;
}

const productLabel = (p) => {
  const code = String(p?.product_code ?? '').trim();
  const desc = String(p?.description ?? p?.product_description ?? '').trim();
  return code ? `${code}${desc ? ` — ${desc}` : ''}` : '';
};

export function initLmRef({ core, state, refs }) {
  const modal = core.qs('#lmRefModal');
  const form = core.qs('#formLmRef');
  if (!modal || !form) {
    console.warn('[INBOUND][LM_REF] Modal de vínculo ausente no HTML.');
    return;
  }

  const apiBase = () => window.API_BASE || window.location.origin;
  const f = {
    subtitle: core.qs('#lmRefSubtitle'),
    supplier: core.qs('#lr_supplier'),
    nfCode: core.qs('#lr_nf_code'),
    nfUnit: core.qs('#lr_nf_unit'),
    nfDesc: core.qs('#lr_nf_desc'),
    product: core.qs('#lr_product'),
    btnSearch: core.qs('#btnLmRefSearch'),
    hint: core.qs('#lr_hint'),
    btnSave: core.qs('#btnSaveLmRef'),
  };

  let current = null; // { index, item, supplier, product }

  function setHint(html, tone = '') {
    f.hint.innerHTML = html || '';
    f.hint.hidden = !html;
    f.hint.style.color = tone === 'warn' ? 'var(--warning, #b45309)'
      : tone === 'ok' ? 'var(--success, #15803d)' : '';
  }

  function setProduct(product) {
    if (!current) return;
    current.product = product && String(product.product_code ?? '').trim() ? product : null;
    f.product.value = current.product ? productLabel(current.product) : '';
    f.btnSave.disabled = !current.product || !current.supplier;
  }

  async function fetchJson(url) {
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || `Erro HTTP ${res.status}.`);
    return json;
  }

  async function searchProducts(q, limit = 20) {
    const url = `${apiBase()}/api/products/search?q=${encodeURIComponent(q)}&limit=${limit}&sort=description&dir=asc&composite=1`;
    const json = await fetchJson(url);
    return { rows: json?.rows || json?.data || [], total: Number(json?.total) || 0 };
  }

  initSuggestList({
    input: f.product,
    fixed: true,
    id: 'lmRefProductSuggest',
    variant: 'suggest-list--product-link',
    head: ['SKU', 'Descrição', 'U.M', 'Estoque'],
    emptyText: 'Nenhum produto encontrado para',
    async fetchRows(q) {
      try {
        const { rows, total } = await searchProducts(q);
        return { rows, more: total > rows.length };
      } catch {
        return { rows: [] };
      }
    },
    renderRow(p) {
      const qty = stockQtyOf(p);
      const cls = qty > 0 ? 'is-pos' : (qty < 0 ? 'is-neg' : 'is-zero');
      const ref = p.manufacturer_ref ?? '';
      return `
        <span class="suggest-list__muted">${esc(p.product_code ?? '')}</span>
        <span class="suggest-list__main">${esc(p.description ?? '')}${ref ? ` <small>· Ref. ${esc(ref)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(p.unit || '')}</span>
        <span class="suggest-list__stock ${cls}">${qty.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</span>`;
    },
    async onPick(product) { setProduct(product); },
    onOpenFullSearch: openFullSearch,
  });
  f.product.addEventListener('focus', () => f.product.select());
  f.product.addEventListener('blur', () => setTimeout(() => {
    if (current && f.product.isConnected && document.activeElement !== f.product) {
      f.product.value = current.product ? productLabel(current.product) : f.product.value;
    }
  }, 200));

  function openFullSearch() {
    const typed = f.product.value.trim();
    openProductsModalSearch({
      apiBase: apiBase(),
      initialQuery: current?.product && typed === productLabel(current.product) ? '' : typed,
      onPick: (product) => setProduct(product),
    });
  }

  function closeModal() {
    modal.classList.remove('is-open');
    current = null;
  }

  async function openLmRefModal(index) {
    const item = state.currentItems?.[index];
    if (!item || state.inboundInvoiceReadOnly) return;
    const nfCode = String(item.nf_product_code ?? '').trim();
    if (!nfCode) {
      core.toast.warn('Sem código', 'Este item não tem código do produto na NF-e.');
      return;
    }

    current = { index, item, supplier: null, product: null };
    form.reset();
    const issuerTaxId = onlyDigits(refs.fldIssuer?.value);

    f.subtitle.textContent = `Item ${index + 1} da NF-e`;
    f.supplier.value = issuerTaxId ? formatCpfCnpj(issuerTaxId) : 'Fornecedor não informado';
    f.nfCode.value = nfCode;
    f.nfUnit.value = String(item.xml_unit || item.unit || '').trim().toUpperCase();
    f.nfDesc.value = String(item.description ?? '').trim();
    f.nfDesc.title = f.nfDesc.value;
    f.btnSave.disabled = true;
    setHint('Buscando vínculo…');

    // Produto já vinculado na linha vira o sugerido.
    if (String(item.product_code ?? '').trim()) {
      setProduct({ product_code: item.product_code, description: item.product_description || '' });
    }

    modal.classList.add('is-open');
    f.product.focus();

    const mine = current;
    try {
      const qs = new URLSearchParams({ issuer_tax_id: issuerTaxId, nf_product_code: nfCode });
      const json = await fetchJson(`${apiBase()}/api/inbound-invoices/lm-ref?${qs}`);
      if (current !== mine) return;
      const { supplier, mapping } = json?.data || {};
      mine.supplier = supplier || null;

      if (!supplier) {
        setHint(`⚠ Fornecedor com CNPJ ${esc(formatCpfCnpj(issuerTaxId) || '—')} não está cadastrado. Cadastre o fornecedor para gravar o vínculo.`, 'warn');
        setProduct(mine.product);
        return;
      }
      f.supplier.value = `${supplier.name || ''} · ${formatCpfCnpj(onlyDigits(supplier.tax_id) || issuerTaxId)}`;

      if (mapping?.product_code && mapping.is_active !== false) {
        if (!mine.product) setProduct({ product_code: mapping.product_code, description: mapping.product_description || mapping.description });
        setHint(`Vínculo atual: <b>${esc(productLabel({ product_code: mapping.product_code, description: mapping.product_description }))}</b>. Salvar troca pelo produto escolhido.`);
        setProduct(mine.product);
        return;
      }

      // Sem vínculo: sugere o produto cuja Ref. fábrica é igual ao código da NF-e.
      if (!mine.product) {
        const { rows } = await searchProducts(nfCode, 50).catch(() => ({ rows: [] }));
        if (current !== mine) return;
        const matches = rows.filter((p) => normRef(p.manufacturer_ref) && normRef(p.manufacturer_ref) === normRef(nfCode));
        if (matches.length === 1) {
          setProduct(matches[0]);
          setHint(`Sugerido pela Ref. fábrica ${esc(nfCode)}. Confira e salve.`, 'ok');
          return;
        }
        if (matches.length > 1) {
          setHint(`${matches.length} produtos têm a Ref. fábrica ${esc(nfCode)}. Escolha o produto na busca.`, 'warn');
          setProduct(null);
          return;
        }
      }
      setHint('Ainda não existe vínculo para este código. Escolha o produto do cadastro.');
      setProduct(mine.product);
    } catch (error) {
      if (current !== mine) return;
      console.error('[INBOUND][LM_REF][LOAD]', error);
      setHint(`⚠ ${esc(error?.message || 'Não foi possível buscar o vínculo.')}`, 'warn');
    }
  }

  async function submitLmRef(event) {
    event?.preventDefault();
    if (!current?.product || !current.supplier) return;
    const { index, item, supplier, product } = current;

    f.btnSave.disabled = true;
    const label = f.btnSave.querySelector('span');
    if (label) label.textContent = 'Salvando…';
    try {
      const res = await fetch(`${apiBase()}/api/inbound-invoices/lm-ref`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          supplier_id: supplier.supplier_id,
          nf_product_code: String(item.nf_product_code ?? '').trim(),
          product_code: product.product_code,
          description: String(item.description ?? '').trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) throw new Error(json?.error || `Erro HTTP ${res.status}.`);

      closeModal();
      item.lm_ref_product_code = product.product_code;
      if (state.currentItems?.[index] === item && String(item.product_code ?? '').trim() !== product.product_code) {
        await state.actions.linkProductToItem?.(index, item, product);
      } else if (state.currentItems?.[index] === item) {
        await state.actions.renderItemsTable?.(state.currentItems);
      }
      core.toast.success(
        json?.data?.created ? 'Vínculo criado' : 'Vínculo atualizado',
        `Código ${item.nf_product_code} de ${supplier.name || 'fornecedor'} → ${productLabel(product)}. As próximas notas já vêm com este produto.`,
      );
    } catch (error) {
      console.error('[INBOUND][LM_REF][SAVE]', error);
      core.toast.error('Erro ao salvar vínculo', error?.message || 'Não foi possível salvar o vínculo.');
    } finally {
      if (label) label.textContent = 'Salvar vínculo';
      if (current) f.btnSave.disabled = !current.product || !current.supplier;
    }
  }

  refs.itemsTbody?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act="link-by-ref"]');
    if (!button || button.disabled || state.inboundInvoiceReadOnly) return;
    event.stopPropagation();
    void openLmRefModal(Number(button.dataset.index));
  });

  form.addEventListener('submit', submitLmRef);
  f.btnSearch?.addEventListener('click', openFullSearch);
  core.qs('#btnCloseLmRef')?.addEventListener('click', closeModal);
  core.qs('#btnCancelLmRef')?.addEventListener('click', closeModal);
  core.qs('#lmRefBackdrop')?.addEventListener('click', closeModal);

  // Captura antes do Esc do modal da NF-e: fecha só este modal.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !modal.classList.contains('is-open')) return;
    if (document.querySelector('.suggest-list:not([hidden])')) return; // Esc fecha a lista primeiro
    event.preventDefault();
    event.stopPropagation();
    closeModal();
  }, true);

  // ── Vincular todos: ícone no cabeçalho "Código NF-e" ─────────────────────
  // Grava o vínculo cProd x fornecedor x produto de todos os itens de uma vez.
  // Só libera se todos os itens com código NF-e já têm produto do cadastro.
  const thLinkAll = core.qs('#thNfCodeLinkAll');
  if (thLinkAll) {
    thLinkAll.insertAdjacentHTML('beforeend', actionIconsHtml([{
      action: 'link',
      title: 'Vincular todos os itens: grava o código NF-e de cada item deste fornecedor no produto escolhido (vale para as próximas notas)',
      attrs: { 'data-act': 'link-all', id: 'btnLinkAllItems' },
    }]));
  }
  const btnLinkAll = core.qs('#btnLinkAllItems');

  const nfCodeOf = (item) => String(item?.nf_product_code ?? '').trim();
  const skuOf = (item) => String(item?.product_code ?? '').trim();
  const isLinked = (item) => {
    const linked = String(item?.lm_ref_product_code ?? '').trim();
    return Boolean(linked) && linked === skuOf(item);
  };

  function syncLinkAllButton() {
    if (!btnLinkAll) return;
    const items = (state.currentItems || []).filter((it) => nfCodeOf(it));
    const wrap = btnLinkAll.closest('.action-icons') || btnLinkAll;
    wrap.hidden = Boolean(state.inboundInvoiceReadOnly) || !items.length || items.every(isLinked);
  }

  async function linkAllItems() {
    if (state.inboundInvoiceReadOnly) return;
    const issuerTaxId = onlyDigits(refs.fldIssuer?.value);
    const items = (state.currentItems || []).filter((it) => nfCodeOf(it));
    if (!items.length) return;

    if (!issuerTaxId) {
      await showCenterModal({ variant: 'warning', title: 'Emitente não informado', message: 'Informe o CNPJ do emitente da nota para vincular os itens ao fornecedor.', timeoutMs: null });
      return;
    }

    const missing = items.filter((it) => !skuOf(it));
    if (missing.length) {
      const list = missing.map((it) => {
        const n = (state.currentItems || []).indexOf(it) + 1;
        return `<li>Item ${n} · ${esc(nfCodeOf(it))} · ${esc(String(it.description ?? '').trim() || '—')}</li>`;
      }).join('');
      await showCenterModal({
        variant: 'warning',
        title: 'Vínculo não autorizado',
        message: `${missing.length === 1 ? 'Este item está' : `Estes ${missing.length} itens estão`} sem produto do cadastro. `
          + `Preencha o produto de todos os itens antes de vincular.<ul style="text-align:left;margin:8px 0 0;padding-left:18px;">${list}</ul>`,
        timeoutMs: null,
      });
      return;
    }

    const pending = items.filter((it) => !isLinked(it));
    if (!pending.length) {
      core.toast.info('Tudo vinculado', 'Todos os itens já estão vinculados a este fornecedor.');
      syncLinkAllButton();
      return;
    }

    const ok = await showCenterModal({
      variant: 'info',
      title: 'Vincular todos os itens',
      message: `Gravar o vínculo de <strong>${pending.length}</strong> ${pending.length === 1 ? 'item' : 'itens'} com o fornecedor `
        + `<strong>${esc(formatCpfCnpj(issuerTaxId))}</strong>? As próximas notas dele já chegam com estes produtos.`,
      okText: 'Vincular todos',
      closeText: 'Cancelar',
      timeoutMs: null,
    });
    if (ok !== true) return;

    btnLinkAll.disabled = true;
    let saved = 0;
    try {
      for (const item of pending) {
        const res = await fetch(`${apiBase()}/api/inbound-invoices/lm-ref`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            issuer_tax_id: issuerTaxId,
            nf_product_code: nfCodeOf(item),
            product_code: skuOf(item),
            description: String(item.description ?? '').trim() || null,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json?.ok === false) throw new Error(json?.error || `Erro HTTP ${res.status}.`);
        item.lm_ref_product_code = skuOf(item);
        saved += 1;
      }
      core.toast.success('Itens vinculados', `${saved} ${saved === 1 ? 'vínculo gravado' : 'vínculos gravados'}. As próximas notas deste fornecedor já vêm com os produtos.`);
    } catch (error) {
      console.error('[INBOUND][LM_REF][LINK_ALL]', error);
      await showCenterModal({
        variant: 'error',
        title: 'Erro ao vincular',
        message: `${saved ? `${saved} ${saved === 1 ? 'item foi vinculado' : 'itens foram vinculados'} antes do erro.<br><br>` : ''}${esc(error?.message || 'Não foi possível gravar os vínculos.')}`,
        timeoutMs: null,
      });
    } finally {
      btnLinkAll.disabled = false;
      await state.actions.renderItemsTable?.(state.currentItems);
    }
  }

  btnLinkAll?.addEventListener('click', (event) => {
    event.stopPropagation();
    void linkAllItems();
  });

  state.actions.openLmRefModal = openLmRefModal;
  state.actions.syncLinkAllButton = syncLinkAllButton;
  syncLinkAllButton();
}
