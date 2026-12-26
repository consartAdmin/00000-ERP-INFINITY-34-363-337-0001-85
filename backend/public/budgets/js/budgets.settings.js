import { openDocumentNumberingModal, loadDocNumberFormats, docNumberingHeaders } from '/public/includes/js/documentNumbering.js';
import { Modal } from '/public/includes/js/modal.js';
import {
  $,
  ROUTES,
  state,
  budgetSettings,
} from './budgets.core.js';
import { normalizePriceTableMode, applyPriceTableModeUI } from './budgets.priceTableMode.js';

// Origem da comissão dos vendedores (Comissões por NF-e).
const COMMISSION_SOURCES = ['PRICE_COMMISSIONS', 'SELLER', 'PRICE_THEN_SELLER'];
function normalizeCommissionSource(value) {
  const v = String(value || '').trim().toUpperCase();
  return COMMISSION_SOURCES.includes(v) ? v : 'PRICE_COMMISSIONS';
}
import {
  initBudgetPdfModels,
  fillBudgetPdfModel,
  selectedBudgetPdfModel,
} from './budgets.pdfModels.js';

import {
  initReceivableByOperation,
  resetReceivableByOperationDraft,
  getReceivableByOperationPayload,
  normalizeReceivableByOperation,
} from './budgets.receivableByOperation.js';

import {
  authHeaders,
  fetchSafe,
  toast,
} from './budgets.infra.js';

import {
  loadActiveBankAccounts,
  getBankAccountLabel,
} from './budgets.bankAccounts.js';

import {
  loadPaymentMethods,
} from './budgets.payments.js';

const OUT_OF_STOCK_MODES = Object.freeze({
  BLOCK: 'BLOCK',
  PASSWORD: 'PASSWORD',
  ALLOW: 'ALLOW',
});

const VALID_OUT_OF_STOCK_MODES = new Set(
  Object.values(OUT_OF_STOCK_MODES)
);

function normalizeOutOfStockMode(value, legacyAllow = null) {
  const normalized = String(value || '').trim().toUpperCase();

  if (VALID_OUT_OF_STOCK_MODES.has(normalized)) {
    return normalized;
  }

  if (legacyAllow === true) return OUT_OF_STOCK_MODES.ALLOW;
  if (legacyAllow === false) return OUT_OF_STOCK_MODES.BLOCK;

  return OUT_OF_STOCK_MODES.BLOCK;
}

const SEPARATION_PDF_FORMATS = new Set(['A4', 'BOBINA_80']);

function normalizeSeparationPdfFormat(value) {
  const format = String(value || '').trim().toUpperCase();
  return SEPARATION_PDF_FORMATS.has(format) ? format : 'A4';
}

function normalizeOptionalId(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fillSelect(select, emptyLabel, rows, selectedId) {
  if (!select) return;

  const selected = selectedId == null ? '' : String(selectedId);
  const options = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
  let found = selected === '';

  for (const row of rows) {
    const value = String(row.value);
    if (value === selected) found = true;
    options.push(`<option value="${escapeHtml(value)}">${escapeHtml(row.label)}</option>`);
  }

  // Mantém o valor salvo visível mesmo se o cadastro foi inativado.
  if (!found) {
    options.push(`<option value="${escapeHtml(selected)}">#${escapeHtml(selected)} (inativo)</option>`);
  }

  select.innerHTML = options.join('');
  select.value = selected;
}

async function loadOperationTypesForSettings() {
  const out = await fetchSafe(
    '/api/nfe-operation-types?active=true&limit=500&offset=0',
    { method: 'GET', headers: authHeaders() },
  );
  if (!out.ok) return [];
  const rows = Array.isArray(out.json?.rows) ? out.json.rows : [];
  return rows.map((row) => ({
    value: row.operation_type_id,
    label: `${row.code} — ${row.name}`,
  }));
}

async function fillDefaultSelects() {
  const [operations, methods, accounts] = await Promise.all([
    loadOperationTypesForSettings().catch(() => []),
    Promise.resolve(loadPaymentMethods()).catch(() => []),
    loadActiveBankAccounts().catch(() => []),
  ]);

  fillSelect(
    $('#settingDefaultOperationTypeId'),
    'Automático (REVENDA)',
    operations,
    budgetSettings.default_operation_type_id,
  );

  fillSelect(
    $('#settingDefaultPaymentMethodId'),
    'Automático (PIX à vista)',
    (methods || []).map((m) => ({ value: m.id, label: m.name })),
    budgetSettings.default_payment_method_id,
  );

  fillSelect(
    $('#settingDefaultBankAccountId'),
    'Sem conta bancária',
    (accounts || []).map((a) => ({ value: a.id, label: getBankAccountLabel(a) })),
    budgetSettings.default_bank_account_id,
  );
}

function applySettingsToEditor() {
  applyPriceTableModeUI();

  const unitPrice = $('#valor');

  if (unitPrice) {
    unitPrice.readOnly =
      !budgetSettings.allow_manual_unit_price;

    unitPrice.classList.toggle(
      'field-readonly',
      !budgetSettings.allow_manual_unit_price
    );

    unitPrice.title =
      budgetSettings.allow_manual_unit_price
        ? 'Preço manual permitido'
        : 'Preço definido pela tabela vinculada ao cliente';
  }

  const discount = $('#desconto');

  if (discount) {
    discount.dataset.maxPercent = String(
      budgetSettings.max_discount_percent
    );

    discount.title =
      `Desconto máximo: ${budgetSettings.max_discount_percent
      }%`;
  }

  const requireStockLot = $('#settingRequireStockLot');

  if (requireStockLot) {
    const featureControlsLot = state.stockMode?.loaded === true;
    const requireLot = featureControlsLot
      ? state.stockMode?.requireLot === true
      : !!budgetSettings.require_stock_lot;

    requireStockLot.checked = requireLot;
    requireStockLot.disabled = featureControlsLot;
    requireStockLot.title = featureControlsLot
      ? `Controlado por PRODUCT_STOCK_MODE (${state.stockMode?.mode || 'N/D'}).`
      : 'Configuração legada de exigência de lote.';
  }

  const button = $('#btnBudgetSettings');

  button?.classList.toggle(
    'hidden',
    !budgetSettings.can_manage
  );
  // Engrenagem na barra de filtros da lista (ao lado do Buscar)
  document.querySelectorAll('.js-budget-settings-list').forEach((el) => {
    el.classList.toggle('hidden', !budgetSettings.can_manage);
  });
}

function fillModal() {
  const outOfStockMode =
    $('#settingOutOfStockMode');

  if (outOfStockMode) {
    outOfStockMode.value =
      normalizeOutOfStockMode(
        budgetSettings.out_of_stock_mode,
        budgetSettings.allow_out_of_stock
      );
  }

  const requireStockLot =
    $('#settingRequireStockLot');

  if (requireStockLot) {
    const featureControlsLot = state.stockMode?.loaded === true;

    requireStockLot.checked = featureControlsLot
      ? state.stockMode?.requireLot === true
      : !!budgetSettings.require_stock_lot;

    requireStockLot.disabled = featureControlsLot;
    requireStockLot.title = featureControlsLot
      ? `Controlado por PRODUCT_STOCK_MODE (${state.stockMode?.mode || 'N/D'}).`
      : 'Configuração legada de exigência de lote.';
  }

  const allowManualUnitPrice =
    $('#settingAllowManualUnitPrice');

  if (allowManualUnitPrice) {
    allowManualUnitPrice.checked =
      !!budgetSettings.allow_manual_unit_price;
  }

  const maxDiscountPercent =
    $('#settingMaxDiscountPercent');

  if (maxDiscountPercent) {
    maxDiscountPercent.value = String(
      budgetSettings.max_discount_percent ?? 0
    );
  }

  const separationPdfFormat =
    $('#settingSeparationPdfFormat');

  if (separationPdfFormat) {
    separationPdfFormat.value =
      normalizeSeparationPdfFormat(
        budgetSettings.separation_pdf_format
      );
  }

  const commissionSource = $('#settingCommissionSource');
  if (commissionSource) {
    commissionSource.value = normalizeCommissionSource(budgetSettings.commission_source);
  }

  const priceTableMode = $('#settingPriceTableMode');
  if (priceTableMode) {
    priceTableMode.value = normalizePriceTableMode(budgetSettings.price_table_mode);
  }

  const budgetPdfOrientation = $('#settingBudgetPdfOrientation');
  if (budgetPdfOrientation) {
    budgetPdfOrientation.value =
      budgetSettings.budget_pdf_orientation === 'landscape' ? 'landscape' : 'portrait';
  }

  fillBudgetPdfModel();

  const directSaleTicketFormat = $('#settingDirectSaleTicketFormat');
  if (directSaleTicketFormat) {
    directSaleTicketFormat.value =
      budgetSettings.direct_sale_ticket_format === 'A4' ? 'A4' : 'BOBINA_80';
  }
}

async function openModal() {
  if (!budgetSettings.can_manage) {
    toast.warn(
      'Acesso restrito',
      'Somente administradores podem alterar os parâmetros.'
    );

    return;
  }

  fillModal();
  initNumberingSetting();
  void refreshNumberingPreview();
  sepDraft = null;
  vdDraft = null;
  resetReceivableByOperationDraft();

  try {
    await fillDefaultSelects();
  } catch (error) {
    console.warn('[budgets][settings] padrões:', error?.message || error);
  }

  Modal.open('budgetSettingsModal');
}

// ⚙ Numeração dos orçamentos: mostra o próximo número e abre o modal comum
async function refreshNumberingPreview() {
  const el = $('#settingNumberingPreview');
  if (!el) return;
  try {
    const res = await fetch('/api/document-numbering/BUDGETS', { credentials: 'include', cache: 'no-store', headers: docNumberingHeaders() });
    const data = await res.json();
    el.textContent = res.ok && data?.data?.preview ? data.data.preview : '—';
  } catch {
    el.textContent = '—';
  }
}

function initNumberingSetting() {
  const btn = $('#btnBudgetNumbering');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    openDocumentNumberingModal('BUDGETS', {
      onSaved: async () => {
        await refreshNumberingPreview();
        await loadDocNumberFormats({ refresh: true });
        document.dispatchEvent(new CustomEvent('budgets:numbering-changed'));
      },
    });
  });
}

function closeModal() {
  Modal.close('budgetSettingsModal');
}

export async function loadBudgetSettings() {
  const out = await fetchSafe(
    ROUTES.budgetSettings,
    {
      method: 'GET',
      headers: authHeaders(),
    }
  );

  if (!out.ok) {
    applySettingsToEditor();
    return budgetSettings;
  }

  const data =
    out.json?.data ||
    out.json ||
    {};

  const outOfStockMode =
    normalizeOutOfStockMode(
      data.out_of_stock_mode,
      data.allow_out_of_stock
    );

  Object.assign(budgetSettings, {
    out_of_stock_mode:
      outOfStockMode,

    /*
     * Mantido temporariamente para compatibilidade
     * com as demais partes do módulo.
     */
    allow_out_of_stock:
      outOfStockMode !==
      OUT_OF_STOCK_MODES.BLOCK,

    require_stock_lot:
      state.stockMode?.loaded === true
        ? state.stockMode?.requireLot === true
        : !!data.require_stock_lot,

    allow_manual_unit_price:
      data.allow_manual_unit_price !== false,

    max_discount_percent:
      Math.min(
        100,
        Math.max(
          0,
          Number(
            data.max_discount_percent ?? 100
          )
        )
      ),

    separation_pdf_format:
      normalizeSeparationPdfFormat(
        data.separation_pdf_format
      ),

    default_operation_type_id:
      normalizeOptionalId(data.default_operation_type_id),

    default_payment_method_id:
      normalizeOptionalId(data.default_payment_method_id),

    default_bank_account_id:
      normalizeOptionalId(data.default_bank_account_id),

    separation_print_settings:
      clone(data.separation_print_settings),

    separation_print_defaults:
      clone(data.separation_print_defaults),

    direct_sale_ticket_format:
      data.direct_sale_ticket_format === 'A4' ? 'A4' : 'BOBINA_80',

    direct_sale_print_settings:
      clone(data.direct_sale_print_settings),

    direct_sale_print_defaults:
      clone(data.direct_sale_print_defaults),

    budget_pdf_orientation:
      data.budget_pdf_orientation === 'landscape' ? 'landscape' : 'portrait',

    budget_pdf_model:
      data.budget_pdf_model || 'STANDARD',

    budget_pdf_with_images:
      data.budget_pdf_with_images === true,

    price_table_mode:
      normalizePriceTableMode(data.price_table_mode),

    commission_source:
      normalizeCommissionSource(data.commission_source),

    receivable_by_operation:
      normalizeReceivableByOperation(data.receivable_by_operation),

    can_manage:
      !!data.can_manage,
  });

  applySettingsToEditor();

  return budgetSettings;
}

async function saveSettings() {
  const outOfStockMode =
    normalizeOutOfStockMode(
      $('#settingOutOfStockMode')?.value
    );

  const maxDiscount = Number(
    $('#settingMaxDiscountPercent')?.value
  );

  if (
    !Number.isFinite(maxDiscount) ||
    maxDiscount < 0 ||
    maxDiscount > 100
  ) {
    return toast.warn(
      'Parâmetros',
      'O desconto máximo deve estar entre 0% e 100%.'
    );
  }

  const payload = {
    out_of_stock_mode:
      outOfStockMode,

    /*
     * Compatibilidade temporária com o backend antigo.
     * Pode ser removido quando toda a API utilizar
     * somente out_of_stock_mode.
     */
    allow_out_of_stock:
      outOfStockMode !==
      OUT_OF_STOCK_MODES.BLOCK,

    // Compatibilidade do endpoint antigo. A fonte de verdade é
    // PRODUCT_STOCK_MODE; o valor enviado aqui é apenas o espelho atual.
    require_stock_lot:
      state.stockMode?.loaded === true
        ? state.stockMode?.requireLot === true
        : !!$('#settingRequireStockLot')?.checked,

    allow_manual_unit_price:
      !!$('#settingAllowManualUnitPrice')?.checked,

    max_discount_percent:
      maxDiscount,

    separation_pdf_format:
      normalizeSeparationPdfFormat(
        $('#settingSeparationPdfFormat')?.value
      ),

    default_operation_type_id:
      normalizeOptionalId($('#settingDefaultOperationTypeId')?.value),

    default_payment_method_id:
      normalizeOptionalId($('#settingDefaultPaymentMethodId')?.value),

    default_bank_account_id:
      normalizeOptionalId($('#settingDefaultBankAccountId')?.value),

    separation_print_settings:
      clone(sepDraft || budgetSettings.separation_print_settings),

    direct_sale_ticket_format:
      $('#settingDirectSaleTicketFormat')?.value === 'A4' ? 'A4' : 'BOBINA_80',

    direct_sale_print_settings:
      clone(vdDraft || budgetSettings.direct_sale_print_settings),

    budget_pdf_orientation:
      $('#settingBudgetPdfOrientation')?.value === 'landscape' ? 'landscape' : 'portrait',

    budget_pdf_model:
      selectedBudgetPdfModel(),

    price_table_mode:
      normalizePriceTableMode($('#settingPriceTableMode')?.value),

    commission_source:
      normalizeCommissionSource($('#settingCommissionSource')?.value),

    receivable_by_operation:
      getReceivableByOperationPayload(),
  };

  const out = await fetchSafe(
    ROUTES.budgetSettings,
    {
      method: 'PUT',

      headers: authHeaders({
        'Content-Type': 'application/json',
      }),

      body: JSON.stringify(payload),
    }
  );

  if (!out.ok) {
    return toast.error(
      'Parâmetros',
      out.json?.error ||
      out.json?.message ||
      'Não foi possível salvar os parâmetros.'
    );
  }

  const responseData =
    out.json?.data ||
    out.json ||
    payload;

  const savedMode =
    normalizeOutOfStockMode(
      responseData.out_of_stock_mode,
      responseData.allow_out_of_stock
    );

  Object.assign(
    budgetSettings,
    responseData,
    {
      out_of_stock_mode:
        savedMode,

      allow_out_of_stock:
        savedMode !==
        OUT_OF_STOCK_MODES.BLOCK,

      require_stock_lot:
        state.stockMode?.loaded === true
          ? state.stockMode?.requireLot === true
          : !!responseData.require_stock_lot,

      default_operation_type_id:
        normalizeOptionalId(responseData.default_operation_type_id),

      default_payment_method_id:
        normalizeOptionalId(responseData.default_payment_method_id),

      default_bank_account_id:
        normalizeOptionalId(responseData.default_bank_account_id),

      can_manage: true,
    }
  );

  sepDraft = null;
  vdDraft = null;
  budgetSettings.receivable_by_operation =
    normalizeReceivableByOperation(responseData.receivable_by_operation);
  resetReceivableByOperationDraft();
  applySettingsToEditor();
  closeModal();

  toast.success(
    'Parâmetros',
    'Configurações globais atualizadas.'
  );
}

// ── Parâmetros de impressão do PDF de separação (um conjunto por formato) ──
let sepDraft = null;
let vdDraft = null;

const clone = (v) => JSON.parse(JSON.stringify(v ?? {}));

function sepFormatSelected() {
  return $('#settingSeparationPdfFormat')?.value === 'BOBINA_80' ? 'BOBINA_80' : 'A4';
}

function sepDefaults(fmt) {
  return clone(budgetSettings.separation_print_defaults?.[fmt] || {});
}

function fillSeparationPrintForm(cfg) {
  const modal = $('#separationPrintModal');
  if (!modal) return;
  modal.querySelectorAll('tr[data-sep-text]').forEach((tr) => {
    const t = cfg?.texts?.[tr.dataset.sepText];
    if (!t) return;
    tr.querySelector('[data-f="show"]').checked = t.show !== false;
    tr.querySelector('[data-f="size"]').value = t.size;
    tr.querySelector('[data-f="bold"]').checked = !!t.bold;
  });
  modal.querySelectorAll('[data-sep-col]').forEach((el) => {
    el.checked = cfg?.columns?.[el.dataset.sepCol] !== false;
  });
  const sort = $('#sepPrintSort');
  if (sort) sort.value = cfg?.sort === 'BUDGET' ? 'BUDGET' : 'LOCATION';
  const summary = $('#sepPrintSummary');
  if (summary) summary.checked = cfg?.summary !== false;
  const orientation = $('#sepPrintOrientation');
  if (orientation) orientation.value = cfg?.orientation === 'portrait' ? 'portrait' : 'landscape';
}

function readSeparationPrintForm() {
  const modal = $('#separationPrintModal');
  const texts = {};
  modal.querySelectorAll('tr[data-sep-text]').forEach((tr) => {
    texts[tr.dataset.sepText] = {
      show: tr.querySelector('[data-f="show"]').checked,
      size: Number(tr.querySelector('[data-f="size"]').value) || 8,
      bold: tr.querySelector('[data-f="bold"]').checked,
    };
  });
  const columns = {};
  modal.querySelectorAll('[data-sep-col]').forEach((el) => {
    columns[el.dataset.sepCol] = el.checked;
  });
  return {
    texts,
    columns,
    sort: $('#sepPrintSort')?.value === 'BUDGET' ? 'BUDGET' : 'LOCATION',
    summary: !!$('#sepPrintSummary')?.checked,
    ...(modal.getAttribute('data-format') === 'A4'
      ? { orientation: $('#sepPrintOrientation')?.value === 'portrait' ? 'portrait' : 'landscape' }
      : {}),
  };
}

function showSeparationPrint(show) {
  $('#separationPrintBackdrop')?.classList.toggle('hidden', !show);
  $('#separationPrintModal')?.classList.toggle('hidden', !show);
}

function initSeparationPrintModal() {
  $('#btnSeparationPrintSettings')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    // Os parâmetros seguem o formato escolhido no select (A4 ou bobina 80 mm)
    const fmt = sepFormatSelected();
    if (!sepDraft) sepDraft = clone(budgetSettings.separation_print_settings);
    const tag = $('#separationPrintFormatTag');
    if (tag) tag.textContent = fmt === 'BOBINA_80' ? 'Bobina 80 mm' : 'A4';
    document.querySelectorAll('#separationPrintModal .js-sep-a4-only')
      .forEach((el) => el.classList.toggle('hidden', fmt !== 'A4'));
    $('#separationPrintModal')?.setAttribute('data-format', fmt);
    fillSeparationPrintForm(sepDraft[fmt] || sepDefaults(fmt));
    showSeparationPrint(true);
  });

  $('#btnResetSeparationText')?.addEventListener('click', () => {
    const fmt = $('#separationPrintModal')?.getAttribute('data-format') || 'A4';
    const current = readSeparationPrintForm();
    fillSeparationPrintForm({ ...current, texts: sepDefaults(fmt).texts });
  });

  $('#btnApplySeparationPrint')?.addEventListener('click', () => {
    const fmt = $('#separationPrintModal')?.getAttribute('data-format') || 'A4';
    if (!sepDraft) sepDraft = clone(budgetSettings.separation_print_settings);
    sepDraft[fmt] = readSeparationPrintForm();
    showSeparationPrint(false);
  });

  ['#btnCloseSeparationPrint', '#btnCancelSeparationPrint', '#separationPrintBackdrop']
    .forEach((sel) => $(sel)?.addEventListener('click', () => showSeparationPrint(false)));
}

// ── Parâmetros de impressão do ticket da Venda Direta ──
function vdFormatSelected() {
  return $('#settingDirectSaleTicketFormat')?.value === 'A4' ? 'A4' : 'BOBINA_80';
}

function vdDefaults() {
  return clone(budgetSettings.direct_sale_print_defaults || {});
}

function fillDirectSalePrintForm(cfg) {
  const modal = $('#directSalePrintModal');
  if (!modal) return;
  const bob = cfg?.BOBINA_80 || {};
  modal.querySelectorAll('tr[data-vd-text]').forEach((tr) => {
    const t = bob.texts?.[tr.dataset.vdText];
    if (!t) return;
    tr.querySelector('[data-f="show"]').checked = t.show !== false;
    tr.querySelector('[data-f="size"]').value = t.size;
    tr.querySelector('[data-f="bold"]').checked = !!t.bold;
  });
  const sku = $('#vdPrintShowSku');
  if (sku) sku.checked = bob.show_sku !== false;
  const sig = $('#vdPrintSignature');
  if (sig) sig.checked = bob.signature !== false;
  const orientation = $('#vdPrintOrientation');
  if (orientation) orientation.value = cfg?.A4?.orientation === 'landscape' ? 'landscape' : 'portrait';
}

function readDirectSalePrintForm() {
  const modal = $('#directSalePrintModal');
  const texts = {};
  modal.querySelectorAll('tr[data-vd-text]').forEach((tr) => {
    texts[tr.dataset.vdText] = {
      show: tr.querySelector('[data-f="show"]').checked,
      size: Number(tr.querySelector('[data-f="size"]').value) || 8,
      bold: tr.querySelector('[data-f="bold"]').checked,
    };
  });
  return {
    A4: { orientation: $('#vdPrintOrientation')?.value === 'landscape' ? 'landscape' : 'portrait' },
    BOBINA_80: {
      texts,
      show_sku: !!$('#vdPrintShowSku')?.checked,
      signature: !!$('#vdPrintSignature')?.checked,
    },
  };
}

function showDirectSalePrint(show) {
  $('#directSalePrintBackdrop')?.classList.toggle('hidden', !show);
  $('#directSalePrintModal')?.classList.toggle('hidden', !show);
}

function initDirectSalePrintModal() {
  $('#btnDirectSalePrintSettings')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const fmt = vdFormatSelected();
    if (!vdDraft) vdDraft = clone(budgetSettings.direct_sale_print_settings);
    const tag = $('#directSalePrintFormatTag');
    if (tag) tag.textContent = fmt === 'BOBINA_80' ? 'Bobina 80 mm' : 'A4';
    document.querySelectorAll('#directSalePrintModal .js-vd-a4-only')
      .forEach((el) => el.classList.toggle('hidden', fmt !== 'A4'));
    document.querySelectorAll('#directSalePrintModal .js-vd-bob-only')
      .forEach((el) => el.classList.toggle('hidden', fmt !== 'BOBINA_80'));
    fillDirectSalePrintForm(vdDraft);
    showDirectSalePrint(true);
  });

  $('#btnResetDirectSaleText')?.addEventListener('click', () => {
    const current = readDirectSalePrintForm();
    current.BOBINA_80.texts = vdDefaults().BOBINA_80?.texts || current.BOBINA_80.texts;
    fillDirectSalePrintForm(current);
  });

  $('#btnApplyDirectSalePrint')?.addEventListener('click', () => {
    vdDraft = readDirectSalePrintForm();
    showDirectSalePrint(false);
  });

  ['#btnCloseDirectSalePrint', '#btnCancelDirectSalePrint', '#directSalePrintBackdrop']
    .forEach((sel) => $(sel)?.addEventListener('click', () => showDirectSalePrint(false)));
}

export function initBudgetSettings() {
  // O modal fica dentro do painel do editor no HTML; move para o <body>
  // para abrir também pela engrenagem da lista (editor oculto).
  ['#budgetSettingsModal', '#separationPrintBackdrop', '#separationPrintModal',
    '#directSalePrintBackdrop', '#directSalePrintModal', '#pdfModelsModal'].forEach((sel) => {
    const el = $(sel);
    if (el && el.parentElement !== document.body) document.body.appendChild(el);
  });

  $('#btnBudgetSettings')
    ?.addEventListener(
      'click',
      openModal
    );

  initSeparationPrintModal();
  initDirectSalePrintModal();
  initBudgetPdfModels();
  initReceivableByOperation();

  $('#btnBudgetSettingsList')
    ?.addEventListener(
      'click',
      openModal
    );

  // Esc fecha os parâmetros: os sub-modais abertos por cima vão junto.
  $('#budgetSettingsModal')?.addEventListener('modal:close', () => {
    showSeparationPrint(false);
    showDirectSalePrint(false);
    ['#finOpBackdrop', '#finOpModal'].forEach((sel) => $(sel)?.classList.add('hidden'));
  });

  $('#btnSaveBudgetSettings')
    ?.addEventListener(
      'click',
      saveSettings
    );

  return loadBudgetSettings();
}
