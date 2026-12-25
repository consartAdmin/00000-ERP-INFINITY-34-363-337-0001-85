/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.form.js — Form + Itens + Parcelas + renders             ║
   ║ CONSART ERP | Frontend (ESM)                                    ║
   ║ ✅ Usa product_code canônico do ERP                              ║
   ║ ✅ Nunca usa nf_product_code como fallback de product_code       ║
   ║ ✅ Compatível com STOCK_SIMPLE                                   ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

import { getStockMode, isSimpleStockMode, clearItemLotState } from './inboundInvoices.stock.js';

import {
  buildUnitOptionsHtml,
  buildProductUnitOptionsHtml,
  loadProductUnits,
  pickProductUnit,
} from './inboundInvoices.api.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js?v=20261219-link-1';
import { formatCpfCnpj, attachCpfCnpjMask } from '/public/includes/js/documentMask.js';
import { initSuggestList, esc as escSuggest } from '/public/includes/js/suggestList.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';

import {
  buildLotOptionsHtml,
  loadLotsForItem,
  clearLotsCaches,
} from './inboundInvoices.api.js';

function formatDateOnlyBR(value) {
  if (!value) return '';

  const raw = String(value).trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (match) {
    const [, year, month, day] = match;
    return `${day}/${month}/${year}`;
  }

  return raw;
}

// Unidade do cadastro do produto: o fator entra na conversão do estoque.
function applyProductUnit(item, unit) {
  if (!unit) return;
  item.unit = unit.unit;
  item.barcode_id = unit.barcode_id ?? null;
  item.barcode_unit = unit.unit;
  item.conversion_factor = unit.fator || 1;
}

// Busca de produto ao digitar (igual ao Orçamento): SKU, descrição, U.M e estoque.
function stockQtyOf(p) {
  const n = Number(p?.is_composite ? p?.composite_available_qty : (p?.stock_qty ?? p?.stock ?? p?.qty_available ?? 0));
  return Number.isFinite(n) ? n : 0;
}

function initItemProductSuggest({ state, input, index, item }) {
  if (!input) return;
  const apiBase = window.API_BASE || window.location.origin;
  const linked = input.value;
  const link = async (product) => {
    await state.actions?.linkProductToItem?.(index, item, product);
  };
  initSuggestList({
    input,
    fixed: true,
    id: `inboundProductSuggest${index}`,
    variant: 'suggest-list--product-link',
    head: ['SKU', 'Descrição', 'U.M', 'Estoque'],
    emptyText: 'Nenhum produto encontrado para',
    async fetchRows(q) {
      const url = `${apiBase}/api/products/search?q=${encodeURIComponent(q)}&limit=20&sort=description&dir=asc&composite=1`;
      try {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
        const json = res.ok ? await res.json() : null;
        const rows = json?.rows || json?.data || [];
        return { rows, more: Number(json?.total) > rows.length };
      } catch {
        return { rows: [] };
      }
    },
    renderRow(p) {
      const qty = stockQtyOf(p);
      const cls = qty > 0 ? 'is-pos' : (qty < 0 ? 'is-neg' : 'is-zero');
      const ref = p.manufacturer_ref ?? '';
      return `
        <span class="suggest-list__muted">${escSuggest(p.product_code ?? p.sku ?? '')}</span>
        <span class="suggest-list__main">${escSuggest(p.description ?? p.descricao ?? '')}${ref ? ` <small>· Ref. ${escSuggest(ref)}</small>` : ''}</span>
        <span class="suggest-list__muted">${escSuggest(p.unit || '')}</span>
        <span class="suggest-list__stock ${cls}">${qty.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</span>`;
    },
    onPick: link,
    onOpenFullSearch() {
      openProductsModalSearch({
        apiBase,
        initialQuery: input.value.trim() === linked ? '' : input.value.trim(),
        onPick: link,
      });
    },
  });
  input.addEventListener('focus', () => input.select());
  // Saiu sem escolher: volta a mostrar o produto vinculado.
  input.addEventListener('blur', () => setTimeout(() => {
    if (input.isConnected && document.activeElement !== input) input.value = linked;
  }, 200));
}

// CEST da NF-e no formato 00.000.00.
function formatCest(value) {
  const d = String(value ?? '').replace(/\D/g, '');
  return d.length === 7 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}` : d;
}

// Consultas simultâneas ao carregar os itens da nota.
const ITEM_LOAD_CONCURRENCY = 8;

/** Executa `task` para todos os itens, no máximo `limit` por vez, na ordem; para se `isCancelled()`. */
async function mapWithLimit(list, limit, task, isCancelled) {
  const results = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length && !isCancelled()) {
      const index = next++;
      results[index] = await task(list[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return results;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Status gravado em inboundInvoices.status → texto do campo Status do modal.
const INBOUND_STATUS_LABELS = Object.freeze({
  PENDING: 'Rascunho',
  POSTED: 'Lan\u00e7ada',
  CANCELLED: 'Cancelada',
  CANCELED: 'Cancelada',
});

/** Nota com estoque lançado (POSTED / stock_applied) fica só leitura; o resto é rascunho editável. */
export function isInboundPosted(row) {
  return row?.stock_applied === true ||
    String(row?.stock_applied).toLowerCase() === 'true' ||
    String(row?.status ?? '').trim().toUpperCase() === 'POSTED';
}

export function inboundStatusLabel(status, row = null) {
  if (row && isInboundPosted(row)) return 'Lan\u00e7ada';
  const key = String(status ?? '').trim().toUpperCase();
  if (!key) return 'Rascunho';
  return INBOUND_STATUS_LABELS[key] || key;
}

const PICK_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function selectedOptionLabel(select) {
  const opt = select?.options?.[select.selectedIndex];
  return String(opt?.dataset?.pickText || opt?.textContent || '').replace(/\s+/g, ' ').trim();
}

/**
 * Select "texto + setinha" da tabela (classe global .tbl-pick-wrap, selectSoft.css),
 * igual à tabela do Orçamento: o <select> nativo fica transparente por cima do texto.
 */
function pickLabel(select, emptyLabel = '') {
  if (!select.value) return emptyLabel || selectedOptionLabel(select);
  // U.M mostra só a sigla (GL), sem a descrição da opção ("GL — Galão").
  if (select.dataset.pickLabel === 'value') return select.value;
  return selectedOptionLabel(select);
}

function tablePickHtml({ optionsHtml, title, disabled = false, emptyLabel = '', selectAttrs = '', labelFromValue = false }) {
  const probe = document.createElement('select');
  probe.innerHTML = optionsHtml || '';
  if (labelFromValue) probe.dataset.pickLabel = 'value';
  const label = pickLabel(probe, emptyLabel);
  if (labelFromValue) selectAttrs += ' data-pick-label="value"';
  return `<span class="tbl-pick-wrap${disabled ? ' is-disabled' : ''}" title="${escapeHtml(title)}">` +
    `<span class="tbl-pick-label">${escapeHtml(label)}</span>${PICK_ARROW}` +
    `<select class="tbl-pick" aria-label="${escapeHtml(title)}" ${selectAttrs}${disabled ? ' disabled' : ''}>${optionsHtml || ''}</select>` +
    '</span>';
}

/** Atualiza o texto visível do .tbl-pick-wrap depois de trocar a opção. */
function syncTablePick(select, emptyLabel = '') {
  const wrap = select?.closest('.tbl-pick-wrap');
  const labelEl = wrap?.querySelector('.tbl-pick-label');
  if (!labelEl) return;
  labelEl.textContent = pickLabel(select, emptyLabel);
  wrap.classList.toggle('is-disabled', Boolean(select.disabled));
}

export function initForm({ core, ROUTES, state, refs, switchTab }) {
  const API_INBOUND = ROUTES.inboundBase();
  // Emitente/Destinatário com máscara de CNPJ/CPF (o Salvar manda só os números).
  attachCpfCnpjMask(refs.fldIssuer);
  attachCpfCnpjMask(refs.fldRec);
  let renderVersion = 0;
  let openVersion = 0; // descarta a resposta de uma nota fechada ou trocada durante o carregamento

  function applyReadOnlyMode(readOnly) {
    const enabled = Boolean(readOnly);
    const form = refs.form || document.querySelector('#formInvoice');

    state.inboundInvoiceReadOnly = enabled;
    refs.editModal?.classList.toggle('is-read-only', enabled);

    form?.querySelectorAll('input, textarea, select').forEach((field) => {
      if (field.type === 'hidden') return;

      if (field.matches('select, input[type="checkbox"], input[type="radio"], input[type="file"]')) {
        if (enabled) {
          if (!('inboundPreviousDisabled' in field.dataset)) {
            field.dataset.inboundPreviousDisabled = String(field.disabled);
          }
          field.disabled = true;
        } else if ('inboundPreviousDisabled' in field.dataset) {
          field.disabled = field.dataset.inboundPreviousDisabled === 'true';
          delete field.dataset.inboundPreviousDisabled;
        }
      } else {
        if (enabled) {
          if (!('inboundPreviousReadOnly' in field.dataset)) {
            field.dataset.inboundPreviousReadOnly = String(field.readOnly);
          }
          field.readOnly = true;
        } else if ('inboundPreviousReadOnly' in field.dataset) {
          field.readOnly = field.dataset.inboundPreviousReadOnly === 'true';
          delete field.dataset.inboundPreviousReadOnly;
        }
      }

      field.setAttribute('aria-readonly', String(enabled));
    });

    form?.querySelectorAll('[data-head-act]').forEach((button) => { button.hidden = enabled; });

    form?.querySelectorAll('[data-act="link-product"], [data-act="create-product"]').forEach((button) => {
      if (enabled) {
        if (!('inboundPreviousDisabled' in button.dataset)) {
          button.dataset.inboundPreviousDisabled = String(button.disabled);
        }
        if (!('inboundPreviousHidden' in button.dataset)) {
          button.dataset.inboundPreviousHidden = String(button.hidden);
        }
        button.disabled = true;
        button.hidden = true;
      } else {
        button.disabled = button.dataset.inboundPreviousDisabled === 'true';
        button.hidden = button.dataset.inboundPreviousHidden === 'true';
        delete button.dataset.inboundPreviousDisabled;
        delete button.dataset.inboundPreviousHidden;
      }
    });

    [refs.btnSaveInvoice || document.querySelector('#btnSaveInvoice'), document.querySelector('#btnSaveDraft')]
      .forEach((saveButton) => {
        if (!saveButton) return;
        saveButton.disabled = enabled;
        saveButton.hidden = enabled;
      });

    const cancelButton = refs.btnCancelForm || document.querySelector('#btnCancelForm');
    if (cancelButton) {
      const cancelLabel = enabled ? 'Fechar' : 'Cancelar';
      const cancelSpan = cancelButton.querySelector('span');
      if (cancelSpan) cancelSpan.textContent = cancelLabel;
      else cancelButton.textContent = cancelLabel;
      cancelButton.title = cancelLabel;
      cancelButton.setAttribute('aria-label', enabled ? 'Fechar visualização' : 'Cancelar edição');
    }
  }

  async function enrichItem(item) {
    if (isSimpleStockMode(state)) {
      clearItemLotState(item);
      return item;
    }
    // Nota lançada sem lote gravado: não há o que consultar.
    if (state.inboundInvoiceReadOnly && !item?.lot_id) {
      item._lots = [];
      item._grades = [];
      item._lotsLoadError = null;
      return item;
    }

    const productCode = String(item?.product_code ?? '').trim();
    const stockId = item?.product_stock_id ?? item?.stock_id ?? item?.productStockId ?? null;
    const gradeId = item.product_grade_id ?? null;
    // A newer product pick can arrive while the previous request is pending.
    const isCurrent = () =>
      String(item?.product_code ?? '').trim() === productCode &&
      (item?.product_stock_id ?? item?.stock_id ?? item?.productStockId ?? null) === stockId &&
      (item.product_grade_id ?? null) === gradeId;

    try {
      const lots = await loadLotsForItem({ core, ROUTES, state }, item, gradeId);
      const grades = Array.from(new Map(
        lots.filter((lot) => lot.product_grade_id).map((lot) => [
          Number(lot.product_grade_id),
          {
            product_grade_id: Number(lot.product_grade_id),
            grade_id: Number(lot.grade_id || 0) || null,
            name: lot.grade_name || 'Padr\u00e3o',
          },
        ])
      ).values());
      if (!isCurrent()) return item;
      item._lots = lots;
      item._grades = grades;
      item._lotsLoadError = null;

      if (!state.inboundInvoiceReadOnly) {
        let selected = lots.find((lot) => Number(lot.lot_id) === Number(item.lot_id));
        if (!selected && lots.length === 1) selected = lots[0];
        item.lot_id = selected?.lot_id ?? null;
        if (selected) {
          item.product_grade_id = selected.product_grade_id ?? null;
          item.grade_id = selected.grade_id ?? null;
        }
      }
    } catch (error) {
      if (!isCurrent()) return item;
      item._lots = [];
      item._grades = [];
      item._lotsLoadError = error?.message || 'Falha ao consultar lotes.';
      if (!state.inboundInvoiceReadOnly) item.lot_id = null;
      console.error('[INBOUND][LOTS_LOAD_ERROR]', { productCode, stockId, error });
    }
    return item;
  }

  // Vínculo cProd x fornecedor já gravado e igual ao produto da linha: não mostra o ícone.
  function hasSupplierLink(item) {
    const linked = String(item?.lm_ref_product_code ?? '').trim();
    return Boolean(linked) && linked === String(item?.product_code ?? '').trim();
  }

  // Lotes e unidades de um item. A nota lançada não usa a lista de unidades do produto.
  async function loadItemData(originalItem) {
    const item = await enrichItem(originalItem);
    const productCode = String(item?.product_code ?? '').trim();
    let productUnits = [];
    if (productCode && !state.inboundInvoiceReadOnly) {
      try {
        productUnits = await loadProductUnits({ core, ROUTES, state }, productCode);
      } catch (error) {
        console.warn('[INBOUND][PRODUCT_UNITS]', { erpProductCode: productCode, error });
      }
    }
    return { item, productUnits };
  }

  async function renderItemsTable(items) {
    if (!refs.itemsTbody) return;
    const currentRender = ++renderVersion;

    refs.itemsTbody.innerHTML = '';
    state.actions.syncLinkAllButton?.();

    const simpleMode = isSimpleStockMode(state);

    document.querySelectorAll('[data-role="lot-column"]').forEach((element) => {
      element.hidden = simpleMode;
      element.style.display = simpleMode ? 'none' : '';
    });

    if (!items || !items.length) {
      if (refs.itemsEmpty) refs.itemsEmpty.style.display = '';
      state.actions.refreshCosts?.();
      return;
    }

    if (refs.itemsEmpty) refs.itemsEmpty.style.display = 'none';

    console.log('[INBOUND][STOCK_MODE][RESOLVED]', {
      stockMode: state?.stockMode ?? null,
      productStockMode: state?.productStockMode ?? null,
      PRODUCT_STOCK_MODE: state?.PRODUCT_STOCK_MODE ?? null,
      resolvedMode: getStockMode(state),
      simpleMode,
    });

    // Busca os dados de todos os itens em paralelo e só depois monta a tabela.
    const isStale = () => currentRender !== renderVersion;
    const loadedItems = await mapWithLimit([...items], ITEM_LOAD_CONCURRENCY, loadItemData, isStale);
    if (isStale()) return;

    for (const [idx, { item, productUnits }] of loadedItems.entries()) {
      const tr = document.createElement('tr');

      const finalLots = Array.isArray(item._lots) ? item._lots : [];
      const lotOptions = simpleMode
        ? ''
        : buildLotOptionsHtml({ core }, finalLots, item.lot_id);

      const erpProductCode = String(item?.product_code ?? '').trim();
      const erpProductDescription = String(
        item?.product_description ??
        item?.product_name ??
        item?.erp_description ??
        ''
      ).trim();
      // Com produto vinculado, a U.M lista só as unidades cadastradas nele.
      const useProductUnits = productUnits.length > 0 && !state.inboundInvoiceReadOnly;
      item._productUnits = useProductUnits ? productUnits : null;
      if (useProductUnits) {
        applyProductUnit(item, pickProductUnit(productUnits, item.unit, { preferInbound: item._preferInboundUnit === true }));
        delete item._preferInboundUnit;
      }

      const erpProductLabel = erpProductCode
        ? `${erpProductCode}${erpProductDescription ? ` — ${erpProductDescription}` : ''}`
        : 'Nenhum produto vinculado';
      const nfeDescription = String(item.description ?? '').trim();
      const readOnly = Boolean(state.inboundInvoiceReadOnly);
      const lotDisabled = readOnly || !erpProductCode || Boolean(item._lotsLoadError);
      const lotEmptyLabel = item._lotsLoadError
        || (readOnly ? '—' : (erpProductCode ? 'Selecione o lote' : 'Vincule o produto'));
      const unitOptionsHtml = useProductUnits
        ? buildProductUnitOptionsHtml(productUnits, item.unit)
        : buildUnitOptionsHtml({ state }, item.unit);

      tr.innerHTML = `
        <td>${idx + 1}</td>


        <td data-role="product-cell">
          <div class="table-cell-inline">
            ${readOnly ? `
            <span class="table-cell-inline__text" title="${escapeHtml(erpProductLabel)}">
              ${escapeHtml(erpProductLabel)}
            </span>` : `
            <div class="fields fields-grow fields-h-6 fields-font-3">
              <input type="text" data-role="product-search" data-index="${idx}" autocomplete="off"
                value="${erpProductCode ? escapeHtml(erpProductLabel) : ''}"
                placeholder="Buscar produto: SKU ou descrição"
                title="Digite o SKU ou parte da descrição para buscar no cadastro" />
            </div>`}

            ${readOnly ? '' : actionIconsHtml([
              {
                action: 'search',
                title: 'Vincular produto',
                attrs: { 'data-act': 'link-product', 'data-index': idx },
              },
              ...(erpProductCode ? [] : [{
                action: 'add',
                title: 'Cadastrar produto a partir deste item da NF-e',
                attrs: { 'data-act': 'create-product', 'data-index': idx },
              }]),
            ])}
          </div>

          ${nfeDescription || String(item.nf_product_code ?? '').trim() ? `
          <div class="table-cell-inline" style="gap:4px; margin-top:2px;">
            ${readOnly || !String(item.nf_product_code ?? '').trim() || hasSupplierLink(item) ? '' : actionIconsHtml([{
              action: 'link',
              title: `Vincular o código ${item.nf_product_code} deste fornecedor a um produto do cadastro (vale para as próximas notas)`,
              attrs: { 'data-act': 'link-by-ref', 'data-index': idx },
            }])}
            <span style="color:var(--primary); font-size:.75rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0;"
              title="C\u00f3digo ${escapeHtml(item.nf_product_code ?? '')} \u2022 descri\u00e7\u00e3o na NF-e: ${escapeHtml(nfeDescription)}">
              NF-e ${escapeHtml(item.nf_product_code ?? '')}${nfeDescription ? `: ${escapeHtml(nfeDescription)}` : ''}
            </span>
          </div>` : ''}
        </td>

        <td>
          <div class="table-cell-inline" style="justify-content:center;">
            ${tablePickHtml({
              optionsHtml: unitOptionsHtml,
              title: 'Trocar a U.M',
              disabled: readOnly,
              labelFromValue: true,
              selectAttrs: `data-role="unit-select" data-index="${idx}"`,
            })}
            ${readOnly || !erpProductCode ? '' : actionIconsHtml([{
              action: 'add',
              title: 'Nova unidade para o produto deste item',
              attrs: { 'data-act': 'create-unit', 'data-index': idx },
            }])}

          </div>
        </td>

        <td>${item.quantity ?? ''}</td>

        ${simpleMode ? '' : `
        <td>
          <div class="table-cell-inline" style="justify-content:center;">
            ${tablePickHtml({
              optionsHtml: lotOptions,
              title: erpProductCode ? 'Trocar o lote' : 'Vincule o produto',
              disabled: lotDisabled,
              emptyLabel: lotEmptyLabel,
              selectAttrs: `data-role="lot-select" data-index="${idx}"`,
            })}
            ${readOnly || !erpProductCode ? '' : actionIconsHtml([{
              action: 'add',
              title: 'Novo lote para o produto deste item',
              attrs: { 'data-act': 'create-lot', 'data-index': idx },
            }])}

          </div>
        </td>
        `}

        <td title="NCM ${escapeHtml(item.ncm || '—')} • CEST ${escapeHtml(formatCest(item.cest) || 'não informado na NF-e')}">
          <div>${escapeHtml(item.ncm || '')}</div>
          <div style="color:#5b6b80; font-size:.75rem; margin-top:2px; white-space:nowrap;">CEST ${escapeHtml(formatCest(item.cest) || '—')}</div>
          <div style="color:#5b6b80; font-size:.75rem; white-space:nowrap;" title="CFOP">CFOP ${escapeHtml(item.cfop || '—')}</div>
        </td>
        <td data-fiscal-cell data-index="${idx}"></td>

        <td>
          <div>${item.unit_price != null ? Number(item.unit_price).toFixed(2) : ''}</div>
          <div style="color:#5b6b80; font-size:.75rem; margin-top:2px;" title="Valor total do item">${item.total_price != null ? Number(item.total_price).toFixed(2) : ''}</div>
        </td>
        <td>
          <div title="IPI">${item.ipi != null ? Number(item.ipi).toFixed(2) : ''}</div>
          <div style="color:#5b6b80; font-size:.75rem; margin-top:2px;" title="ICMS-ST" data-cost="icms_st"></div>
          <div class="cost-difal-cell" title="DIFAL (compra de outro estado)" data-cost="difal"></div>
        </td>
        <td>
          <div title="Frete da NF-e" data-cost="freight"></div>
          <div style="color:#5b6b80; font-size:.75rem; margin-top:2px;" title="Frete do CT-e rateado" data-cost="cte_freight"></div>
          <div style="color:#b42318; font-size:.75rem;" title="Desconto" data-cost="discount"></div>
        </td>
        <td class="cost-col">
          <button type="button" class="cost-cell-btn" data-cost="unit" data-index="${idx}"
            title="Ver a composição do custo deste item"></button>
        </td>
      `;

      tr.dataset.productGradeId = item.product_grade_id || '';
      tr.dataset.productId = item.product_id || '';
      tr.dataset.productCode = erpProductCode;

      refs.itemsTbody.appendChild(tr);
      if (!readOnly) {
        initItemProductSuggest({ state, input: tr.querySelector('[data-role="product-search"]'), index: idx, item });
      }
    }

    syncSelectedItemRow();
    applyReadOnlyMode(Boolean(state.inboundInvoiceReadOnly));
    state.actions.refreshCosts?.();
    void state.actions.refreshFiscalCheck?.();
  }

  function renderInstallmentsTable(rows) {
    const list = Array.isArray(rows) ? rows : [];

    refs.instTbody.innerHTML = '';

    list.forEach((it, idx) => {
      const tr = document.createElement('tr');

      tr.innerHTML = `
        <td>${idx + 1}</td>
        <td>${it.installment_code || ''}</td>
        <td>${formatDateOnlyBR(it.due_date)}</td>
        <td>${it.amount != null ? Number(it.amount).toFixed(2) : ''}</td>
        <td>${it.is_paid ? 'Sim' : 'Não'}</td>
      `;

      refs.instTbody.appendChild(tr);
    });

    if (refs.instEmpty) refs.instEmpty.hidden = list.length > 0;
  }

  function setLoading(loading) {
    refs.editModal?.classList.toggle('is-loading', loading);
    if (loading) refs.editModal?.setAttribute('aria-busy', 'true');
    else refs.editModal?.removeAttribute('aria-busy');
  }

  async function resetFormState() {
    openVersion += 1;
    setLoading(false);
    applyReadOnlyMode(false);
    refs.form?.reset?.();

    if (refs.fldId) refs.fldId.value = '';
    if (refs.xmlFileInput) refs.xmlFileInput.value = '';

    state.currentItems = [];
    state.currentInstallments = [];
    state.actions.resetCte?.();

    // Título/subtítulo não podem ficar com os dados da última nota aberta.
    if (refs.editModalTitle) refs.editModalTitle.textContent = 'Nova NF-e de entrada';
    if (refs.editModalSubtitle) {
      refs.editModalSubtitle.textContent = 'Preencha os dados e os itens ou importe o XML da NF-e.';
    }

    clearLotsCaches(state);

    await renderItemsTable(state.currentItems);
    renderInstallmentsTable(state.currentInstallments);
  }

  async function openFormNew() {
    await resetFormState();

    applyReadOnlyMode(false);

    switchTab('form');
  }

  async function openFormEdit(id) {
    const inboundId = Number(id);
    if (!Number.isInteger(inboundId) || inboundId <= 0) {
      return core.toast.error('Erro', 'Identificador da nota inválido.');
    }

    const currentOpen = ++openVersion;
    clearLotsCaches(state);
    applyReadOnlyMode(true);
    setLoading(true);
    switchTab('form');

    if (refs.editModalTitle) refs.editModalTitle.textContent = 'Carregando NF-e de entrada…';
    if (refs.editModalSubtitle) refs.editModalSubtitle.textContent = `Registro #${inboundId}`;

    try {
      const [invoiceRes, itemsRes, installmentsRes] = await Promise.all([
        fetch(`${API_INBOUND}/${encodeURIComponent(inboundId)}`),
        fetch(`${API_INBOUND}/${encodeURIComponent(inboundId)}/items`),
        fetch(`${API_INBOUND}/${encodeURIComponent(inboundId)}/installments`),
      ]);

      const [row, itemsJson, installmentsJson] = await Promise.all([
        invoiceRes.json().catch(() => null),
        itemsRes.json().catch(() => []),
        installmentsRes.json().catch(() => []),
      ]);

      if (currentOpen !== openVersion) return;

      if (!invoiceRes.ok || !row) {
        throw new Error(row?.error || row?.detail || 'Não foi possível abrir a nota.');
      }

      if (!itemsRes.ok) {
        console.warn('[INBOUND][EDIT_MODAL][ITEMS_ERROR]', itemsJson);
      }

      if (!installmentsRes.ok) {
        console.warn('[INBOUND][EDIT_MODAL][INSTALLMENTS_ERROR]', installmentsJson);
      }

      const resolvedId = row.inbound_id ?? row.id ?? inboundId;
      refs.fldId.value = resolvedId;
      refs.fldKey.value = row.access_key || '';
      refs.fldNum.value = row.invoice_number || '';
      refs.fldSeries.value = row.series || '';
      refs.fldIssuer.value = formatCpfCnpj(row.issuer || '');
      refs.fldRec.value = formatCpfCnpj(row.recipient || '');
      // Rascunho (estoque ainda não lançado) abre editável para terminar a nota.
      const isPosted = isInboundPosted(row);
      applyReadOnlyMode(isPosted);
      refs.fldTotal.value = row.total_amount ?? 0;
      if (refs.fldIssueDate) refs.fldIssueDate.value = String(row.issue_date || '').slice(0, 10);
      if (refs.fldEntryDate) refs.fldEntryDate.value = String(row.entry_date || '').slice(0, 10);
      if (refs.fldStatus) {
        refs.fldStatus.value = inboundStatusLabel(row.status, row);
        refs.fldStatus.title = row.status ? `Status: ${row.status}` : '';
      }
      state.actions.fillCte?.(row);

      state.currentItems = (Array.isArray(itemsJson) ? itemsJson : []).map((it) => ({
        ...it,
        inbound_item_id: it.inbound_item_id ?? it.id ?? null,
        id: it.id ?? it.inbound_item_id ?? null,
        nf_product_code: it.nf_product_code ?? null,
        product_code: it.product_code ?? null,
        product_description:
          it.product_description ?? it.product_name ?? it.erp_description ?? null,
        product_id: it.product_id ?? null,
        product_stock_id: it.product_stock_id ?? null,
        product_grade_id: isSimpleStockMode(state) ? null : (it.product_grade_id ?? null),
        lot_id: isSimpleStockMode(state) ? null : (it.lot_id ?? null),
        _lots: [],
        _grades: [],
      }));

      state.currentInstallments = Array.isArray(installmentsJson)
        ? installmentsJson.map((installment) => ({
          ...installment,
          inbound_installment_id:
            installment.inbound_installment_id ?? installment.id ?? null,
          id: installment.id ?? installment.inbound_installment_id ?? null,
        }))
        : [];

      renderInstallmentsTable(state.currentInstallments);
      await renderItemsTable(state.currentItems);
      if (currentOpen !== openVersion) return;
      applyReadOnlyMode(isPosted);

      if (refs.editModalTitle) {
        refs.editModalTitle.textContent = `NF-e de Entrada ${row.invoice_number || ''}`.trim();
      }
      if (refs.editModalSubtitle) {
        refs.editModalSubtitle.textContent =
          `${isPosted ? 'Somente leitura' : 'Rascunho \u2022 termine e clique em Finalizar e lan\u00e7ar'} • ID ${resolvedId} • Série ${row.series || '-'} • ${row.supplier_name || row.issuer || 'Fornecedor não identificado'}`;
      }

      refs.btnCloseInvoiceModal?.focus();
    } catch (error) {
      if (currentOpen !== openVersion) return;
      console.error('[INBOUND][EDIT_MODAL][OPEN_ERROR]', error);
      switchTab('list');
      core.toast.error('Erro', error?.message || 'Não foi possível abrir a nota.');
    } finally {
      if (currentOpen === openVersion) setLoading(false);
    }
  }

  async function closeEditModal({ reload = false } = {}) {
    switchTab('list');
    await resetFormState();
    if (reload) await state.actions.loadInvoices?.();
  }

  refs.form?.addEventListener('submit', (event) => {
    if (!state.inboundInvoiceReadOnly) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    core.toast.warn('Somente leitura', 'Esta nota de entrada não pode ser alterada.');
  }, true);

  refs.btnCancelForm?.addEventListener('click', async () => {
    await closeEditModal({ reload: true });
  });

  refs.btnCloseInvoiceModal?.addEventListener('click', () => {
    void closeEditModal();
  });

  refs.editModal?.addEventListener('mousedown', (event) => {
    if (refs.editModal.classList.contains('is-page')) return;
    if (event.target === refs.editModal) void closeEditModal();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || refs.editModal?.hidden) return;
    // Página de edição: Esc não descarta a nota; use "Voltar para a lista".
    if (refs.editModal?.classList.contains('is-page')) return;
    event.preventDefault();
    void closeEditModal();
  });

  // ===============================================================
  // "+" no cabeçalho (Produto / U.M / Lote) age na linha selecionada.
  // Clique numa linha para selecioná-la; com um item só, ele já vale.
  // ===============================================================
  function syncSelectedItemRow() {
    const rows = [...(refs.itemsTbody?.querySelectorAll(':scope > tr') || [])];
    const count = state.currentItems?.length || 0;
    if (!(state.selectedItemIndex >= 0 && state.selectedItemIndex < count)) {
      state.selectedItemIndex = count === 1 ? 0 : null;
    }
    rows.forEach((tr, i) => tr.classList.toggle('is-selected', i === state.selectedItemIndex));
  }

  refs.itemsTbody?.addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr');
    if (!tr || !refs.itemsTbody.contains(tr)) return;
    const index = [...refs.itemsTbody.children].indexOf(tr);
    if (index < 0 || index === state.selectedItemIndex) return;
    state.selectedItemIndex = index;
    syncSelectedItemRow();
  });

  // Ícone de link ao lado do Código NF-e: modal de vínculo em inboundInvoices.lmRef.js.

  refs.itemsTbody?.closest('table')?.tHead?.addEventListener('click', (ev) => {
    const button = ev.target.closest('button[data-head-act]');
    if (!button || state.inboundInvoiceReadOnly) return;
    ev.preventDefault();
    ev.stopPropagation(); // não ordena a coluna
    const act = button.dataset.headAct;
    const index = state.selectedItemIndex;
    const item = Number.isInteger(index) ? state.currentItems?.[index] : null;
    if (!item) {
      core.toast.warn('Selecione um item', 'Clique na linha do item da nota e depois no +.');
      return;
    }
    const hasProduct = String(item.product_code ?? '').trim() !== '';
    if (act === 'create-product') {
      if (hasProduct) {
        core.toast.warn('Produto já vinculado', `O item ${index + 1} já está vinculado a um produto do cadastro.`);
        return;
      }
      void state.actions.openQuickProductModal?.(index);
      return;
    }
    if (!hasProduct) {
      core.toast.warn('Vincule o produto', `Vincule o item ${index + 1} a um produto antes de criar ${act === 'create-lot' ? 'o lote' : 'a unidade'}.`);
      return;
    }
    if (act === 'create-unit') state.actions.openQuickUnitModal?.(index);
    if (act === 'create-lot') state.actions.openQuickLotModal?.(index);
  });

  refs.itemsTbody?.addEventListener('change', (ev) => {
    if (state.inboundInvoiceReadOnly) return;

    const sel = ev.target.closest('select[data-role="unit-select"]');
    if (!sel) return;
    syncTablePick(sel);

    const idx = Number(sel.dataset.index);
    if (!state.currentItems[idx]) return;

    const item = state.currentItems[idx];
    const productUnit = item._productUnits?.find((unit) => unit.unit === sel.value);
    if (productUnit) applyProductUnit(item, productUnit);
    else item.unit = sel.value || null;
    // Custo Unit. Final é por unidade do estoque: muda com o fator da U.M.
    state.actions.refreshCosts?.();
  });

  refs.itemsTbody?.addEventListener('change', async (ev) => {
    if (state.inboundInvoiceReadOnly) return;
    if (isSimpleStockMode(state)) return;

    const sel = ev.target.closest('select[data-role="grade-select"]');
    if (!sel) return;

    const idx = Number(sel.dataset.index);
    const item = state.currentItems[idx];
    if (!item) return;

    item.product_grade_id = Number(sel.value || 0) || null;
    item.lot_id = null;

    await enrichItem(item);
    if (state.inboundInvoiceReadOnly || state.currentItems[idx] !== item) return;

    const tr = sel.closest('tr');
    const lotSelect = tr?.querySelector('select[data-role="lot-select"]');

    if (lotSelect) {
      lotSelect.innerHTML = buildLotOptionsHtml(
        { core },
        item._lots,
        item.lot_id
      );
      lotSelect.disabled = !String(item.product_code ?? '').trim() || Boolean(item._lotsLoadError);
      syncTablePick(lotSelect, item._lotsLoadError || 'Selecione o lote');
    }
  });

  refs.itemsTbody?.addEventListener('change', (ev) => {
    if (state.inboundInvoiceReadOnly) return;
    if (isSimpleStockMode(state)) return;

    const sel = ev.target.closest('select[data-role="lot-select"]');
    if (!sel) return;
    syncTablePick(sel, 'Selecione o lote');

    const idx = Number(sel.dataset.index);
    const item = state.currentItems[idx];
    if (!item) return;

    const opt = sel.options[sel.selectedIndex];

    const lotId = sel.value ? Number(sel.value) : null;
    const productGradeId = opt?.dataset?.productGradeId
      ? Number(opt.dataset.productGradeId)
      : null;

    const gradeId = opt?.dataset?.gradeId
      ? Number(opt.dataset.gradeId)
      : null;

    item.lot_id = lotId;
    item.product_grade_id = productGradeId;
    item.grade_id = gradeId;

    const tr = sel.closest('tr');
    if (tr) {
      tr.dataset.productGradeId = productGradeId || '';
      tr.dataset.gradeId = gradeId || '';
    }

    console.log('[INBOUND][LOT_SELECT][GRADE_IMPORTED]', {
      idx,
      lot_id: item.lot_id,
      product_grade_id: item.product_grade_id,
      grade_id: item.grade_id,
    });
  });

  state.actions.openFormNew = openFormNew;
  state.actions.openFormEdit = openFormEdit;
  state.actions.resetFormState = resetFormState;
  state.actions.renderItemsTable = renderItemsTable;
  state.actions.renderInstallmentsTable = renderInstallmentsTable;
  state.actions.applyInvoiceReadOnlyMode = applyReadOnlyMode;
}
