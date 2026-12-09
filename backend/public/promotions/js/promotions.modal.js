// ╔══════════════════════════════════════════════════════════════════════╗
// ║ promotions.modal.js — Modal "Colocar em promoção" e Parâmetros       ║
// ║ Modos do modal de promoção:                                          ║
// ║   create  1 ou vários produtos (Nova promoção, Sugestões, Repetir)   ║
// ║   edit    uma promoção (preço do item pode ser digitado)             ║
// ║   batch   várias promoções com os mesmos campos                      ║
// ║ Campo Campanha: escolher a campanha traz período e desconto padrão.  ║
// ║ Modal Campanha: criar / alterar (openCampaignModal).                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Modal } from '/public/includes/js/modal.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { enhanceBrDateTime } from '/public/includes/js/brDateTimeInput.js';
import { openProductsModalSearch } from '/public/modalsSearch/productsModalSearch.js';
import { API_BASE, promotionsApi } from './promotions.api.js';
import { addDaysIso, brl, esc, kpi, parseDecimal, pct, qty, state, todayIso } from './promotions.state.js';

const $ = (sel) => document.querySelector(sel);

const el = {
  title: $('#promoTitle'),
  campaign: $('#promoCampaign'),
  type: $('#discountType'),
  value: $('#discountValue'),
  valueLabel: $('#discountValueLabel'),
  startsAt: $('#startsAt'),
  endsAt: $('#endsAt'),
  reason: $('#promoReason'),
  notes: $('#promoNotes'),
  items: $('#promoItems'),
  itemsInfo: $('#promoItemsInfo'),
  warnings: $('#promoWarnings'),
  btnAdd: $('#btnAddProduct'),
  addWrap: $('#addProductWrap'),
  btnSave: $('#btnSavePromo'),
  setMinMargin: $('#setMinMargin'),
  setEndingSoon: $('#setEndingSoon'),
  setStaleDays: $('#setStaleDays'),
  setExpiringDays: $('#setExpiringDays'),
  btnSaveSettings: $('#btnSaveSettings'),
  campTitle: $('#campaignTitle'),
  campName: $('#campName'),
  campStartsAt: $('#campStartsAt'),
  campEndsAt: $('#campEndsAt'),
  campType: $('#campDiscountType'),
  campValue: $('#campDiscountValue'),
  campValueLabel: $('#campDiscountValueLabel'),
  campDescription: $('#campDescription'),
  campApplyWrap: $('#campApplyWrap'),
  campApplyDates: $('#campApplyDates'),
  btnSaveCampaign: $('#btnSaveCampaign'),
};

// Campanha em edição (null = nova) e retorno depois de salvar
const campaignForm = { current: null, onSaved: null };

// mode, ids (promoções), items: [{ ...productsInfo, promo_price, overridden }]
const modal = { mode: 'create', ids: [], items: [], onSaved: null };

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function formatInput(n) {
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
}

function computePrice(item) {
  const value = parseDecimal(el.value.value);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (el.type.value === 'FIXED') return round2(value);
  if (!(item.regular_price > 0)) return null;
  return round2(item.regular_price * (1 - value / 100));
}

function itemPrice(item) {
  return item.overridden ? item.promo_price : computePrice(item);
}

// ----------------------------------------------------------------------
// Tabela de itens + avisos
// ----------------------------------------------------------------------

function renderItems() {
  const minMargin = state.settings.min_margin_pct;
  const canEditPrice = modal.mode !== 'batch';
  const canRemove = modal.mode === 'create';
  let below = 0;
  let invalid = 0;
  let replacing = 0;

  el.items.innerHTML = modal.items.length
    ? modal.items.map((it, idx) => {
      const price = itemPrice(it);
      const disc = price !== null && it.regular_price > 0 ? (1 - price / it.regular_price) * 100 : null;
      const margin = price > 0 ? ((price - it.cost_price) / price) * 100 : null;
      const isBelow = margin !== null && margin < minMargin;
      const isInvalid = price === null || !(price > 0) || (it.regular_price > 0 && price >= it.regular_price);
      if (isBelow) below += 1;
      if (isInvalid) invalid += 1;
      if (modal.mode === 'create' && it.open_promotion_id) replacing += 1;

      const priceCell = canEditPrice
        ? `<div class="fields fields-h-6 fields-font-3"><input type="text" inputmode="decimal" data-price="${idx}" value="${esc(formatInput(price))}" aria-label="Preço promocional" title="Digite para definir o preço só deste item"></div>`
        : `<b>${brl(price)}</b>`;
      const marginCell = margin === null
        ? '—'
        : (isBelow ? `<span class="read-only-text__value--danger">${pct(margin)} ⚠</span>` : pct(margin));
      const flag = modal.mode === 'create' && it.open_promotion_id
        ? ` <span class="summary-pill summary-height-1 summary-pill--info" title="Já tem promoção aberta (${brl(it.open_promo_price)}). A nova substitui a atual.">substitui</span>`
        : '';

      return `<tr>
        <td class="td-left"><b>${esc(it.product_code)}</b> · ${esc(it.description)}${flag}</td>
        <td class="td-right">${brl(it.cost_price)}</td>
        <td class="td-right">${brl(it.regular_price)}</td>
        <td class="td-right">${priceCell}</td>
        <td class="td-right">${disc === null ? '—' : pct(disc, 0)}</td>
        <td class="td-right">${marginCell}</td>
        <td class="td-right">${qty(it.stock_qty)}</td>
        <td class="td-center">${canRemove ? `<button type="button" class="action-icon action-icon--cancel" data-remove="${idx}" title="Tirar da lista" aria-label="Tirar da lista"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>` : ''}</td>
      </tr>`;
    }).join('')
    : '<tr><td colspan="8" class="td-center">Nenhum produto. Use "Adicionar produto".</td></tr>';

  el.itemsInfo.innerHTML = kpi('info', 'Produtos', String(modal.items.length));
  const warn = [];
  if (below) warn.push(kpi('warning', `⚠ ${below} ${below === 1 ? 'item fica' : 'itens ficam'} abaixo da margem mínima de`, pct(minMargin, 0)));
  if (invalid && parseDecimal(el.value.value) > 0) warn.push(kpi('danger', `${invalid} ${invalid === 1 ? 'item sem' : 'itens sem'} preço promocional válido (menor que o normal)`, ''));
  if (replacing) warn.push(kpi('info', `${replacing} ${replacing === 1 ? 'produto já tem' : 'produtos já têm'} promoção aberta: a nova substitui`, ''));
  el.warnings.innerHTML = warn.join('');
}

function updateTypeLabel() {
  el.valueLabel.textContent = el.type.value === 'FIXED' ? 'Preço promocional (R$)' : 'Desconto (%)';
  el.value.placeholder = el.type.value === 'FIXED' ? 'Ex.: 19,90' : 'Ex.: 15';
}

// ----------------------------------------------------------------------
// Abrir
// ----------------------------------------------------------------------

async function loadItems(codes) {
  if (!codes.length) return [];
  const res = await promotionsApi.productsInfo(codes);
  if (res.settings) state.settings = res.settings;
  return (res.data || []).map((p) => ({ ...p, promo_price: null, overridden: false }));
}

function fillCampaignSelect(selected, mode) {
  const current = selected === null || selected === undefined ? '' : String(selected);
  const open = state.campaigns.filter((c) => c.status !== 'ENDED' || String(c.campaign_id) === current);
  el.campaign.innerHTML = (mode === 'batch' ? '<option value="KEEP">Manter a campanha de cada uma</option>' : '')
    + '<option value="">Sem campanha</option>'
    + open.map((c) => `<option value="${c.campaign_id}">${esc(c.name)}${c.status === 'ENDED' ? ' (encerrada)' : ''}</option>`).join('');
  el.campaign.value = mode === 'batch' && !current ? 'KEEP' : current;
  if (el.campaign.value !== (mode === 'batch' && !current ? 'KEEP' : current)) el.campaign.value = '';
}

// Escolher a campanha traz o período e o desconto padrão dela
function applyCampaignDefaults() {
  const c = state.campaigns.find((x) => String(x.campaign_id) === el.campaign.value);
  if (!c) return;
  el.startsAt.value = c.starts_at && c.starts_at > todayIso() ? c.starts_at : todayIso();
  el.endsAt.value = c.ends_at || '';
  el.startsAt.dispatchEvent(new Event('change', { bubbles: true }));
  el.endsAt.dispatchEvent(new Event('change', { bubbles: true }));
  if (c.discount_value > 0) {
    el.type.value = c.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT';
    el.value.value = formatInput(Number(c.discount_value)).replace(/,00$/, '');
    modal.items.forEach((it) => { it.overridden = false; });
    updateTypeLabel();
  }
  if (!el.reason.value) el.reason.value = 'CAMPAIGN';
  renderItems();
}

function fillFields(f = {}) {
  el.type.value = f.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT';
  el.value.value = f.discount_value ? formatInput(Number(f.discount_value)).replace(/,00$/, '') : '';
  el.startsAt.value = f.starts_at || todayIso();
  el.endsAt.value = f.ends_at === undefined ? addDaysIso(todayIso(), 30) : (f.ends_at || '');
  el.reason.value = f.reason || '';
  el.notes.value = f.notes || '';
  updateTypeLabel();
}

/**
 * openPromoModal({ mode, codes, ids, fields, title, onSaved })
 */
export async function openPromoModal({ mode = 'create', codes = [], ids = [], fields = {}, title, onSaved } = {}) {
  modal.mode = mode;
  modal.ids = ids;
  modal.onSaved = onSaved;
  try {
    modal.items = await loadItems(codes);
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível abrir', message: err.message });
    return;
  }

  // Edição de uma promoção: preço digitado vira preço do item
  if (mode === 'edit' && modal.items[0] && fields.discount_type === 'FIXED' && fields.promo_price) {
    modal.items[0].promo_price = Number(fields.promo_price);
    modal.items[0].overridden = false;
  }

  fillFields(fields);
  fillCampaignSelect(fields.campaign_id, mode);
  if (mode === 'create' && fields.campaign_id && fields.useCampaignDefaults) applyCampaignDefaults();
  const n = modal.items.length;
  el.title.textContent = title || (mode === 'batch'
    ? `✏️ Alterar ${ids.length} ${ids.length === 1 ? 'promoção' : 'promoções'}`
    : mode === 'edit'
      ? '✏️ Alterar promoção'
      : `🏷️ Colocar em promoção${n ? ` — ${n} ${n === 1 ? 'produto' : 'produtos'}` : ''}`);
  el.addWrap.hidden = mode !== 'create';
  renderItems();
  Modal.open('promoModal', { focusSelector: '#discountValue' });
}

// ----------------------------------------------------------------------
// Salvar
// ----------------------------------------------------------------------

function readFields() {
  return {
    discount_type: el.type.value,
    discount_value: parseDecimal(el.value.value),
    starts_at: el.startsAt.value,
    ends_at: el.endsAt.value || null,
    reason: el.reason.value || null,
    notes: el.notes.value.trim() || null,
    campaign_id: el.campaign.value || null,
  };
}

async function save() {
  const fields = readFields();
  if (!Number.isFinite(fields.discount_value) || fields.discount_value <= 0) {
    showCenterModal({ variant: 'warning', title: 'Informe o desconto', message: 'Digite o desconto em % ou o preço promocional.' });
    return;
  }
  if (!modal.items.length) {
    showCenterModal({ variant: 'warning', title: 'Sem produtos', message: 'Adicione pelo menos um produto.' });
    return;
  }

  const below = modal.items.filter((it) => {
    const p = itemPrice(it);
    return p > 0 && ((p - it.cost_price) / p) * 100 < state.settings.min_margin_pct;
  }).length;
  if (below) {
    const ok = await showCenterModal({
      variant: 'warning',
      title: 'Margem abaixo da mínima',
      message: `${below} ${below === 1 ? 'item fica' : 'itens ficam'} abaixo da margem mínima de ${pct(state.settings.min_margin_pct, 0)}. Salvar mesmo assim?`,
      buttons: [
        { label: 'Revisar', variant: 'cancel', action: () => false },
        { label: 'Salvar assim', variant: 'primary', action: () => true },
      ],
    });
    if (ok !== true) return;
  }

  el.btnSave.disabled = true;
  try {
    if (modal.mode === 'batch') {
      await promotionsApi.updateBatch(modal.ids, fields);
    } else if (modal.mode === 'edit') {
      const it = modal.items[0];
      await promotionsApi.update(modal.ids[0], { ...fields, ...(it?.overridden ? { promo_price: it.promo_price } : {}) });
    } else {
      await promotionsApi.create({
        ...fields,
        items: modal.items.map((it) => ({
          product_code: it.product_code,
          ...(it.overridden ? { promo_price: it.promo_price } : {}),
        })),
      });
    }
    Modal.close('promoModal');
    showCenterModal({ variant: 'success', title: 'Promoção salva', message: modal.mode === 'create' ? `${modal.items.length} ${modal.items.length === 1 ? 'produto em promoção' : 'produtos em promoção'}.` : 'Alterações salvas.' });
    await modal.onSaved?.();
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível salvar', message: err.message });
  } finally {
    el.btnSave.disabled = false;
  }
}

// ----------------------------------------------------------------------
// Parâmetros
// ----------------------------------------------------------------------

export function openSettingsModal(onSaved) {
  const s = state.settings;
  el.setMinMargin.value = s.min_margin_pct;
  el.setEndingSoon.value = s.ending_soon_days;
  el.setStaleDays.value = s.stale_days;
  el.setExpiringDays.value = s.expiring_days;
  el.btnSaveSettings.onclick = async () => {
    el.btnSaveSettings.disabled = true;
    try {
      const res = await promotionsApi.saveSettings({
        min_margin_pct: el.setMinMargin.value,
        ending_soon_days: el.setEndingSoon.value,
        stale_days: el.setStaleDays.value,
        expiring_days: el.setExpiringDays.value,
      });
      state.settings = res.data;
      Modal.close('settingsModal');
      showCenterModal({ variant: 'success', title: 'Parâmetros salvos', message: 'As sugestões e os avisos já usam os novos valores.' });
      await onSaved?.();
    } catch (err) {
      showCenterModal({ variant: 'error', title: 'Não foi possível salvar', message: err.message });
    } finally {
      el.btnSaveSettings.disabled = false;
    }
  };
  Modal.open('settingsModal', { focusSelector: '#setMinMargin' });
}

// ----------------------------------------------------------------------
// Campanha (criar / alterar)
// ----------------------------------------------------------------------

function updateCampTypeLabel() {
  el.campValueLabel.textContent = el.campType.value === 'FIXED' ? 'Preço fixo (R$) — opcional' : 'Desconto (%) — opcional';
  el.campValue.placeholder = el.campType.value === 'FIXED' ? 'Ex.: 9,90' : 'Ex.: 20';
}

function setDate(input, value) {
  input.value = value || '';
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * openCampaignModal({ campaign, onSaved })
 * onSaved(campaign, { created }) — chamada depois de salvar
 */
export function openCampaignModal({ campaign = null, onSaved } = {}) {
  campaignForm.current = campaign;
  campaignForm.onSaved = onSaved;
  el.campTitle.textContent = campaign ? `✏️ Alterar campanha — ${campaign.name}` : '🎯 Nova campanha';
  el.campName.value = campaign?.name || '';
  setDate(el.campStartsAt, campaign?.starts_at || todayIso());
  setDate(el.campEndsAt, campaign ? (campaign.ends_at || '') : addDaysIso(todayIso(), 30));
  el.campType.value = campaign?.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT';
  el.campValue.value = campaign?.discount_value > 0 ? formatInput(Number(campaign.discount_value)).replace(/,00$/, '') : '';
  el.campDescription.value = campaign?.description || '';
  el.campApplyWrap.hidden = !(campaign && campaign.products_open > 0);
  el.campApplyDates.checked = true;
  updateCampTypeLabel();
  Modal.open('campaignModal', { focusSelector: '#campName' });
}

async function saveCampaign() {
  const value = parseDecimal(el.campValue.value);
  const payload = {
    name: el.campName.value.trim(),
    description: el.campDescription.value.trim() || null,
    starts_at: el.campStartsAt.value,
    ends_at: el.campEndsAt.value || null,
    discount_type: el.campType.value,
    discount_value: Number.isFinite(value) && value > 0 ? value : null,
  };
  if (!payload.name) {
    showCenterModal({ variant: 'warning', title: 'Informe o nome', message: 'Dê um nome para a campanha, por exemplo "Black Friday 2026".' });
    return;
  }
  const current = campaignForm.current;
  el.btnSaveCampaign.disabled = true;
  try {
    let saved;
    let extra = '';
    if (current) {
      const applyDates = !el.campApplyWrap.hidden && el.campApplyDates.checked;
      const res = await promotionsApi.updateCampaign(current.campaign_id, { ...payload, apply_dates: applyDates });
      saved = res.data;
      if (applyDates && res.promotions_updated) {
        extra = ` ${res.promotions_updated} ${res.promotions_updated === 1 ? 'promoção recebeu' : 'promoções receberam'} o novo período.`;
      }
    } else {
      saved = (await promotionsApi.createCampaign(payload)).data;
    }
    Modal.close('campaignModal');
    await campaignForm.onSaved?.(saved, { created: !current, message: extra });
  } catch (err) {
    showCenterModal({ variant: 'error', title: 'Não foi possível salvar', message: err.message });
  } finally {
    el.btnSaveCampaign.disabled = false;
  }
}

// ----------------------------------------------------------------------
// Eventos
// ----------------------------------------------------------------------

export function setupModals() {
  Modal.setup();
  enhanceBrDateTime(el.startsAt);
  enhanceBrDateTime(el.endsAt);
  enhanceBrDateTime(el.campStartsAt);
  enhanceBrDateTime(el.campEndsAt);

  el.campaign.addEventListener('change', () => {
    if (modal.mode === 'create') applyCampaignDefaults();
  });
  el.campType.addEventListener('change', updateCampTypeLabel);
  el.btnSaveCampaign.addEventListener('click', saveCampaign);

  el.type.addEventListener('change', () => {
    modal.items.forEach((it) => { it.overridden = false; });
    updateTypeLabel();
    renderItems();
  });
  el.value.addEventListener('input', () => {
    modal.items.forEach((it) => { it.overridden = false; });
    renderItems();
    el.value.focus();
  });

  el.items.addEventListener('change', (event) => {
    const input = event.target.closest('input[data-price]');
    if (!input) return;
    const it = modal.items[Number(input.dataset.price)];
    const value = parseDecimal(input.value);
    if (!it) return;
    if (Number.isFinite(value) && value > 0) {
      it.promo_price = round2(value);
      it.overridden = true;
    } else {
      it.overridden = false;
    }
    renderItems();
  });

  el.items.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;
    modal.items.splice(Number(btn.dataset.remove), 1);
    renderItems();
  });

  el.btnAdd.addEventListener('click', () => {
    openProductsModalSearch({
      apiBase: API_BASE,
      onPick: async (product) => {
        const code = String(product?.product_code || '').trim();
        if (!code || modal.items.some((it) => it.product_code === code)) return;
        try {
          modal.items.push(...await loadItems([code]));
          renderItems();
        } catch (err) {
          showCenterModal({ variant: 'error', title: 'Produto não carregado', message: err.message });
        }
      },
    });
  });

  el.btnSave.addEventListener('click', save);
}
