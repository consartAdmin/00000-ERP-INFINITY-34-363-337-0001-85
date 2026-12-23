/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.costUi.js — Custo final dos itens + frete CT-e   ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║ • engrenagem "Composição do custo" (parâmetros globais)          ║
   ║ • faixa do CT-e (importar XML, valor manual, rateio)             ║
   ║ • colunas de custo da grade, resumo e detalhe (ⓘ) por item       ║
   ║ • faixa do DIFAL (compra de outro estado: calcular/guia/não)     ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

import {
  DEFAULT_COST_SETTINGS,
  computeInboundCosts,
  cteShareForInvoice,
  normalizeApportion,
  normalizeCostSettings,
  normalizeDifalMode,
  normalizeUf,
  ufFromAccessKey,
} from './inboundInvoices.cost.js?v=20261223-operacao-1';

const BRL = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? BRL.format(n) : '';
}

const COST4 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

// Custo por unidade do estoque: até 4 casas (ex.: 135,24 ÷ 25 = 5,4096).
function fmtCost(value) {
  const n = Number(value);
  return Number.isFinite(n) ? COST4.format(n) : '';
}

// Fator da U.M do item (CX c/25 = 25). O estoque e o custo do produto ficam na unidade base.
function itemFactor(item) {
  const n = Number(item?.conversion_factor);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// Custo Unit. Final = custo na U.M da nota ÷ fator (preço 100 por CX c/25 = 4,00).
function baseUnitCost(c, item) {
  if (c?.unit_cost == null) return null;
  return c.unit_cost / itemFactor(item);
}

// Nome da unidade base (fator 1) entre as unidades do produto.
function baseUnitName(item) {
  const base = (item?._productUnits || []).find((u) => Number(u?.fator) === 1);
  return base?.unit || 'unidade';
}

function fmtQty(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : '';
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function zoom() {
  const z = Number(window.CONSART_UI_ZOOM || 1);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

export function initCostUi({ core, ROUTES, state, refs }) {
  const API = ROUTES.inboundBase();
  const $ = (sel) => document.querySelector(sel);

  const f = {
    key: $('#cte_access_key'),
    number: $('#cte_number'),
    carrier: $('#cte_carrier_name'),
    carrierTaxId: $('#cte_carrier_tax_id'),
    totalValue: $('#cte_total_value'),
    freight: $('#cte_freight_value'),
    apportion: $('#cte_apportion'),
    other: $('#manual_other_expenses'),
    info: $('#cteInfo'),
    btnImport: $('#btnImportCte'),
    btnClear: $('#btnClearCte'),
    file: $('#cteFileInput'),
    summary: $('#costSummary'),
    popover: $('#costPopover'),
    settingsModal: $('#costSettingsModal'),
    btnSettings: $('#btnCostSettings'),
    btnSaveSettings: $('#btnSaveCostSettings'),
    difalBox: $('#difalBox'),
    difalMode: $('#difal_mode'),
    difalGuide: $('#difal_guide_value'),
    difalCalculated: $('#difal_calculated'),
    difalInfo: $('#difalInfo'),
    difalUfHint: $('#difalUfHint'),
    companyUfHint: $('#costCompanyUfHint'),
  };

  // fora do modal: evita que transform/overflow do painel prendam o position:fixed
  if (f.popover && f.popover.parentElement !== document.body) document.body.appendChild(f.popover);

  state.costSettings = normalizeCostSettings(DEFAULT_COST_SETTINGS);
  state.companyUfAuto = '';
  let lastCalc = null;

  // ---------------------------------------------------------------
  // Parâmetros
  // ---------------------------------------------------------------
  async function loadSettings() {
    try {
      const r = await fetch(`${API}/cost-settings`);
      const j = await r.json().catch(() => null);
      if (r.ok && j?.settings) state.costSettings = normalizeCostSettings(j.settings);
      if (r.ok) state.companyUfAuto = normalizeUf(j?.company_uf_auto);
    } catch (err) {
      console.warn('[INBOUND][COST_SETTINGS][LOAD]', err);
    }
    if (f.apportion && !f.apportion.dataset.touched) f.apportion.value = state.costSettings.cte_apportion;
    // Nota nova aberta antes dos parâmetros chegarem: assume a operação padrão
    const opSelect = document.getElementById('operation_code');
    state.actions.refreshOperationSelect?.(
      opSelect?.value || (refs.fldId?.value ? '' : state.costSettings.default_operation)
    );
    refreshCosts();
  }

  function fillSettingsForm() {
    f.settingsModal?.querySelectorAll('[data-cost-setting]').forEach((el) => {
      const key = el.dataset.costSetting;
      if (el.type === 'checkbox') el.checked = Boolean(state.costSettings[key]);
      else el.value = state.costSettings[key];
    });
  }

  function openSettings() {
    fillSettingsForm();
    state.actions.showSettingsTab?.('operations');
    state.actions.renderOperationsSettings?.();
    if (f.companyUfHint) {
      f.companyUfHint.textContent = state.companyUfAuto
        ? `Automática = ${state.companyUfAuto} (UF da empresa no cadastro de Empresas).`
        : 'Automática = UF da empresa no cadastro de Empresas (não encontrada: escolha a UF).';
    }
    f.settingsModal.hidden = false;
  }

  function closeSettings() {
    f.settingsModal.hidden = true;
  }

  async function saveSettings() {
    const next = {};
    f.settingsModal.querySelectorAll('[data-cost-setting]').forEach((el) => {
      next[el.dataset.costSetting] = el.type === 'checkbox' ? el.checked : el.value;
    });
    // Operações de entrada (aba 1); sem a tabela carregada, mantém as salvas
    const ops = state.actions.readOperationsSettings?.() || {};
    next.operations = ops.operations ?? state.costSettings.operations;
    next.default_operation = ops.default_operation ?? state.costSettings.default_operation;
    f.btnSaveSettings.disabled = true;
    try {
      const r = await fetch(`${API}/cost-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: next }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || j?.message || 'Falha ao salvar os parâmetros.');
      state.costSettings = normalizeCostSettings(j?.settings || next);
      closeSettings();
      state.actions.refreshOperationSelect?.();
      refreshCosts();
      core.toast.success('Parâmetros salvos', 'Operações de entrada e composição do custo atualizadas.');
    } catch (err) {
      core.toast.error('Erro', err?.message || 'Falha ao salvar os parâmetros.');
    } finally {
      f.btnSaveSettings.disabled = false;
    }
  }

  f.btnSettings?.addEventListener('click', openSettings);
  f.btnSaveSettings?.addEventListener('click', saveSettings);
  f.settingsModal?.querySelectorAll('[data-close-cost-settings]').forEach((el) => {
    el.addEventListener('click', closeSettings);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && f.settingsModal && !f.settingsModal.hidden) {
      ev.stopImmediatePropagation();
      closeSettings();
    }
  }, true);

  // ---------------------------------------------------------------
  // CT-e
  // ---------------------------------------------------------------
  function showInfo(html, warning = false) {
    if (!f.info) return;
    f.info.innerHTML = html;
    f.info.classList.toggle('is-warning', warning);
    f.info.hidden = !html;
  }

  function resetCte() {
    ['key', 'number', 'carrier', 'carrierTaxId', 'totalValue', 'freight', 'other'].forEach((k) => {
      if (f[k]) f[k].value = '';
    });
    if (f.apportion) {
      f.apportion.value = state.costSettings.cte_apportion;
      delete f.apportion.dataset.touched;
    }
    if (f.difalMode) f.difalMode.value = 'CALC';
    if (f.difalGuide) f.difalGuide.value = '';
    // Nota nova: operação padrão da engrenagem
    state.actions.setInvoiceOperation?.('');
    showInfo('');
    hidePopover();
  }

  function fillCte(row = {}) {
    if (f.key) f.key.value = row.cte_access_key || '';
    if (f.number) f.number.value = row.cte_number || '';
    if (f.carrier) f.carrier.value = row.cte_carrier_name || '';
    if (f.carrierTaxId) f.carrierTaxId.value = row.cte_carrier_tax_id || '';
    if (f.totalValue) f.totalValue.value = row.cte_total_value ?? '';
    if (f.freight) {
      const v = Number(row.cte_freight_value || 0);
      f.freight.value = v > 0 ? v.toFixed(2) : '';
    }
    if (f.other) {
      const v = Number(row.manual_other_expenses || 0);
      f.other.value = v > 0 ? v.toFixed(2) : '';
    }
    if (f.apportion) {
      f.apportion.value = row.cte_apportion
        ? normalizeApportion(row.cte_apportion)
        : state.costSettings.cte_apportion;
    }
    if (f.difalMode) f.difalMode.value = normalizeDifalMode(row.difal_mode);
    if (f.difalGuide) {
      const v = Number(row.difal_guide_value || 0);
      f.difalGuide.value = v > 0 ? v.toFixed(2) : '';
    }
    // Operação gravada na nota (nota antiga sem operação = padrão)
    state.actions.setInvoiceOperation?.(row.operation_code);
    showInfo('');
    refreshCosts();
  }

  function readCtePayload() {
    return {
      cte_access_key: String(f.key?.value || '').replace(/\D/g, '') || null,
      cte_number: String(f.number?.value || '').trim() || null,
      cte_carrier_name: String(f.carrier?.value || '').trim() || null,
      cte_carrier_tax_id: String(f.carrierTaxId?.value || '').replace(/\D/g, '') || null,
      cte_total_value: f.totalValue?.value === '' ? null : Number(f.totalValue?.value || 0),
      cte_freight_value: Math.max(0, Number(String(f.freight?.value || '0').replace(',', '.')) || 0),
      cte_apportion: normalizeApportion(f.apportion?.value),
      manual_other_expenses: Math.max(0, Number(String(f.other?.value || '0').replace(',', '.')) || 0),
      difal_mode: normalizeDifalMode(f.difalMode?.value),
      difal_guide_value: Math.max(0, Number(String(f.difalGuide?.value || '0').replace(',', '.')) || 0),
      // Operação de entrada → plano de contas, categoria, grupo... do Contas a Pagar
      operation_code: state.actions.getInvoiceOperation?.(),
    };
  }

  // UF do fornecedor (chave da NF-e) e UF da empresa (parâmetro ou cadastro)
  function difalUfs() {
    return {
      issuerUf: ufFromAccessKey(refs.fldKey?.value),
      companyUf: normalizeUf(state.costSettings.company_uf) || state.companyUfAuto || '',
    };
  }

  const METHOD_LABEL = {
    SINGLE: 'o CT-e cita só esta nota',
    CARGO: 'proporcional ao valor da carga',
    KNOWN_INVOICES: 'proporcional ao total das notas já importadas',
    FULL: 'valor cheio (não foi possível ratear entre as notas)',
  };

  async function importCte(file) {
    const fd = new FormData();
    fd.append('xml', file);
    try {
      const r = await fetch(`${API}/cte/parse`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.data) throw new Error(j?.error || j?.message || 'Falha ao ler o XML do CT-e.');
      const d = j.data;

      const invoiceKey = String(refs.fldKey?.value || '').replace(/\D/g, '');
      const invoiceTotal = Number(refs.fldTotal?.value || 0);
      const share = cteShareForInvoice({
        cteTotal: d.cte_total_value,
        cargoValue: d.cargo_value,
        invoiceTotal,
        nfeKeys: d.nfe_keys,
        invoiceKey,
        knownTotals: d.known_totals || {},
      });

      f.key.value = d.cte_access_key || '';
      f.number.value = d.cte_number || '';
      f.carrier.value = d.cte_carrier_name || '';
      f.carrierTaxId.value = d.cte_carrier_tax_id || '';
      f.totalValue.value = d.cte_total_value ?? '';
      f.freight.value = Number(share.share || 0).toFixed(2);

      const n = (d.nfe_keys || []).length;
      let msg = `✔ CT-e ${esc(d.cte_number || '')} importado: valor da prestação R$ ${fmt(d.cte_total_value)}`
        + (n ? `, cita ${n} NF-e${n > 1 ? 's' : ''}` : '')
        + (Number(d.cargo_value) > 0 ? ` (carga R$ ${fmt(d.cargo_value)})` : '')
        + `. Parte desta nota: R$ ${fmt(share.share)} (${METHOD_LABEL[share.method] || ''}).`
        + ' Você pode alterar o valor manualmente.';
      let warn = false;
      if (invoiceKey && n && !share.cites) {
        msg += ' ⚠️ Este CT-e não cita a chave desta NF-e; confira se é o CT-e certo.';
        warn = true;
      }
      showInfo(msg, warn);
      refreshCosts();
    } catch (err) {
      core.toast.error('CT-e', err?.message || 'Falha ao importar o CT-e.');
    }
  }

  f.btnImport?.addEventListener('click', () => {
    if (state.inboundInvoiceReadOnly) return;
    f.file?.click();
  });
  f.file?.addEventListener('change', async () => {
    const file = f.file.files?.[0];
    if (file) await importCte(file);
    f.file.value = '';
  });
  f.btnClear?.addEventListener('click', () => {
    if (state.inboundInvoiceReadOnly) return;
    // "Limpar" é do CT-e: as outras despesas digitadas ficam
    const keepOther = f.other ? f.other.value : '';
    resetCte();
    if (f.other) f.other.value = keepOther;
    refreshCosts();
  });
  f.freight?.addEventListener('input', () => refreshCosts());
  f.other?.addEventListener('input', () => refreshCosts());
  f.apportion?.addEventListener('change', () => {
    f.apportion.dataset.touched = '1';
    refreshCosts();
  });
  f.difalMode?.addEventListener('change', () => refreshCosts());
  f.difalGuide?.addEventListener('input', () => refreshCosts());
  refs.fldKey?.addEventListener('change', () => refreshCosts());

  // ---------------------------------------------------------------
  // Cálculo e grade
  // ---------------------------------------------------------------
  function storedCalc(items) {
    // Nota já lançada: mostra o custo gravado no lançamento.
    if (!items.length || !items.every((it) => it?.cost_breakdown && typeof it.cost_breakdown === 'object')) {
      return null;
    }
    const rows = items.map((it) => it.cost_breakdown);
    const totals = {};
    ['product', 'discount', 'freight', 'insurance', 'other', 'ipi', 'icms_st', 'fcp_st', 'cte_freight', 'difal', 'total']
      .forEach((k) => {
        totals[k] = Math.round(rows.reduce((a, r) => a + Number(r?.[k] || 0), 0) * 100) / 100;
      });
    return { rows, totals, stored: true };
  }

  function computeCurrent() {
    const items = Array.isArray(state.currentItems) ? state.currentItems : [];
    if (state.inboundInvoiceReadOnly) {
      const stored = storedCalc(items);
      if (stored) return stored;
    }
    const cte = readCtePayload();
    return computeInboundCosts(items, {
      settings: state.costSettings,
      cteFreight: cte.cte_freight_value,
      apportion: cte.cte_apportion,
      manualOther: cte.manual_other_expenses,
      difal: {
        mode: cte.difal_mode,
        guideValue: cte.difal_guide_value,
        ...difalUfs(),
      },
    });
  }

  const DIFAL_REASON = {
    ST_CHARGED: 'ICMS-ST cobrado na nota',
    ST_RETAINED: 'ST retido antes (CST 60/CSOSN 500)',
    RATE_NOT_HIGHER: 'alíquota interna não é maior que a interestadual',
    NO_BASE: 'sem valor',
  };

  function renderDifalBox(calc) {
    if (!f.difalBox) return;
    const items = state.currentItems || [];
    const { issuerUf, companyUf } = difalUfs();
    const otherState = Boolean(issuerUf && companyUf && issuerUf !== companyUf);
    const show = items.length > 0
      && (Number(calc?.totals?.difal || 0) > 0 || (state.costSettings.add_difal && otherState));
    f.difalBox.hidden = !show;
    if (!show) return;

    if (f.difalUfHint) {
      f.difalUfHint.innerHTML = otherState
        ? `fornecedor de <b>${esc(issuerUf)}</b> → empresa em <b>${esc(companyUf)}</b> (lido da chave da NF-e)`
        : 'valor gravado no lançamento';
    }

    const rows = calc?.rows || [];
    const calculated = calc?.difal
      ? calc.difal.calculated
      : rows.reduce((a, r) => a + Number(r?.difal_info?.value || 0), 0);
    if (f.difalCalculated) f.difalCalculated.value = fmt(calculated);

    const mode = normalizeDifalMode(f.difalMode?.value);
    const eligible = rows.filter((r) => r?.difal_info?.eligible).length;
    const skipped = rows
      .map((r, i) => ({ i, reason: r?.difal_info?.reason }))
      .filter((x) => DIFAL_REASON[x.reason]);
    const first = rows.find((r) => r?.difal_info?.eligible)?.difal_info;
    const methodTxt = first
      ? `${first.method === 'SINGLE' ? 'base única' : 'base dupla'}, interna ${fmt(first.internal_rate)}%`
      : '';

    let msg;
    if (mode === 'NONE') {
      msg = 'DIFAL não soma no custo desta nota.';
    } else if (!state.costSettings.add_difal && !calc?.stored) {
      msg = 'DIFAL desligado na engrenagem "Composição do custo".';
    } else {
      msg = `${eligible} de ${rows.length} ite${rows.length === 1 ? 'm' : 'ns'} com DIFAL${methodTxt ? ` (${methodTxt})` : ''}.`;
      if (skipped.length) {
        msg += ' Sem DIFAL: ' + skipped.slice(0, 4).map((x) => `item ${x.i + 1} (${DIFAL_REASON[x.reason]})`).join(', ')
          + (skipped.length > 4 ? '…' : '') + '.';
      }
      if (mode === 'GUIDE') {
        msg += Number(f.difalGuide?.value || 0) > 0
          ? ` Valor da guia R$ ${fmt(calc?.totals?.difal)} rateado pelo DIFAL calculado de cada item.`
          : ' Informe o valor da guia; enquanto isso vale o calculado.';
      }
    }
    if (f.difalInfo) {
      f.difalInfo.textContent = msg;
      f.difalInfo.hidden = false;
    }
  }

  function renderSummary(calc) {
    if (!f.summary) return;
    const items = state.currentItems || [];
    if (!items.length) {
      f.summary.hidden = true;
      f.summary.innerHTML = '';
      return;
    }
    const t = calc.totals;
    f.summary.innerHTML = `<b>Composição do custo${calc.stored ? ' (gravada no lançamento)' : ''}:</b>
      <span>Produtos R$ ${fmt(t.product)}</span>
      <span class="minus">− Descontos R$ ${fmt(t.discount)}</span>
      <span class="plus">+ Frete NF-e R$ ${fmt(t.freight)}</span>
      <span class="plus">+ Seguro R$ ${fmt(t.insurance)}</span>
      <span class="plus">+ Outras desp. R$ ${fmt(t.other)}</span>
      <span class="plus">+ IPI R$ ${fmt(t.ipi)}</span>
      <span class="plus">+ ICMS-ST R$ ${fmt(t.icms_st)}</span>
      <span class="plus">+ FCP-ST R$ ${fmt(t.fcp_st)}</span>
      <span class="plus">+ Frete CT-e R$ ${fmt(t.cte_freight)}</span>
      ${Number(t.difal || 0) > 0 || (f.difalBox && !f.difalBox.hidden) ? `<span class="difal">+ DIFAL R$ ${fmt(t.difal)}</span>` : ''}
      <span class="total">= Custo total R$ ${fmt(t.total)}</span>`;
    f.summary.hidden = false;
  }

  function refreshCosts() {
    const calc = computeCurrent();
    lastCalc = calc;
    const rows = refs.itemsTbody ? refs.itemsTbody.querySelectorAll('tr') : [];
    rows.forEach((tr, idx) => {
      const c = calc.rows[idx];
      if (!c) return;
      const set = (role, value) => {
        const cell = tr.querySelector(`[data-cost="${role}"]`);
        if (cell) cell.textContent = value;
      };
      set('discount', fmt(c.discount));
      set('freight', fmt(c.freight));
      set('icms_st', fmt(c.icms_st));
      set('cte_freight', fmt(c.cte_freight));
      set('difal', Number(c.difal || 0) > 0 ? `DIFAL ${fmt(c.difal)}` : '');
      const btn = tr.querySelector('[data-cost="unit"]');
      const base = baseUnitCost(c, state.currentItems?.[idx]);
      if (btn) btn.textContent = base == null ? '—' : `${fmtCost(base)} ⓘ`;
    });
    renderDifalBox(calc);
    renderSummary(calc);
    hidePopover();
    return calc;
  }

  // ---------------------------------------------------------------
  // Detalhe do custo (ⓘ)
  // ---------------------------------------------------------------
  function hidePopover() {
    if (f.popover) f.popover.hidden = true;
  }

  function showPopover(idx, anchor) {
    const c = lastCalc?.rows?.[idx];
    const it = state.currentItems?.[idx];
    if (!c || !it || !f.popover) return;
    const lines = [[`Produtos (${fmtQty(it.quantity)} × ${fmt(it.unit_price)})`, fmt(c.product)]];
    if (c.discount) lines.push(['− Desconto', fmt(c.discount)]);
    if (c.freight) lines.push(['+ Frete NF-e', fmt(c.freight)]);
    if (c.insurance) lines.push(['+ Seguro', fmt(c.insurance)]);
    if (c.other) {
      const manual = Number(c.other_manual || 0);
      const label = manual > 0
        ? `+ Outras despesas (XML ${fmt(c.other_xml)} + digitado ${fmt(manual)})`
        : '+ Outras despesas';
      lines.push([label, fmt(c.other)]);
    }
    if (c.ipi) lines.push(['+ IPI', fmt(c.ipi)]);
    if (c.icms_st) lines.push([`+ ICMS-ST (CST ${esc(it.icms_cst || '')})`, fmt(c.icms_st)]);
    if (c.fcp_st) lines.push(['+ FCP-ST', fmt(c.fcp_st)]);
    if (c.cte_freight) {
      lines.push([`+ Frete CT-e (${fmt(c.cte_weight_percent)}% do rateio)`, fmt(c.cte_freight)]);
    }
    if (Number(c.difal || 0) > 0) {
      const di = c.difal_info || {};
      const route = di.from_uf ? ` ${esc(di.from_uf)}→${esc(di.to_uf)}` : '';
      let label;
      if (di.guide) {
        label = `+ DIFAL${route} (valor da guia rateado; calculado ${fmt(di.value)})`;
      } else if (di.method === 'SINGLE') {
        label = `+ DIFAL${route} (${fmt(di.internal_rate)}% − ${fmt(di.inter_rate)}%, base única)`
          + `<br><small>${fmt(di.base)} × ${fmt(di.internal_rate - di.inter_rate)}%</small>`;
      } else {
        label = `+ DIFAL${route} (${fmt(di.internal_rate)}% − ${fmt(di.inter_rate)}%, base dupla)`
          + `<br><small>base (${fmt(di.base)} − ${fmt(di.icms_origin)}) ÷ ${fmt(1 - di.internal_rate / 100)} = ${fmt(di.dest_base)}`
          + `<br>ICMS ${esc(di.to_uf || '')} ${fmt(di.icms_dest)} − ICMS ${esc(di.from_uf || '')} ${fmt(di.icms_origin)}`
          + `${Number(di.fcp || 0) > 0 ? ` + FCP ${fmt(di.fcp)}` : ''}</small>`;
      }
      if (!di.guide && !di.internal_from_product) label += '<br><small>alíquota interna padrão (produto sem alíquota no cadastro fiscal)</small>';
      lines.push([label, fmt(c.difal), 'difal']);
    }
    if (!c.st_charged && Number(it.icms_st_value || 0) > 0) {
      lines.push([`ST retido antes (CST ${esc(it.icms_cst || '')}) — não soma`, fmt(0)]);
    }

    f.popover.innerHTML = `<b>Custo do item ${idx + 1} — ${esc(it.description || '')}</b>
      <table>
        ${lines.map(([a, b, cls]) => `<tr${cls ? ` class="${cls}"` : ''}><td>${a}</td><td>${b}</td></tr>`).join('')}
        <tr class="t"><td>Custo total do item</td><td>${fmt(c.total)}</td></tr>
        <tr><td>÷ ${fmtQty(it.quantity)} ${esc(it.unit || '')}</td><td>${c.unit_cost == null ? '—' : fmt(c.unit_cost)} / ${esc(it.unit || 'UN')}</td></tr>
        <tr><td>÷ fator ${fmtQty(itemFactor(it))} (${esc(it.unit || 'UN')} c/ ${fmtQty(itemFactor(it))} ${esc(baseUnitName(it))})</td><td><b>${c.unit_cost == null ? '—' : fmtCost(baseUnitCost(c, it))} / ${esc(baseUnitName(it))}</b></td></tr>
      </table>`;
    f.popover.hidden = false;

    // position: fixed dentro de html{zoom}: coordenadas do rect ÷ zoom
    const z = zoom();
    const r = anchor.getBoundingClientRect();
    const popW = f.popover.offsetWidth;
    const popH = f.popover.offsetHeight;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    let left = r.right / z - popW;
    let top = r.bottom / z + 4;
    if (left < 8) left = 8;
    if (left + popW > vw - 8) left = vw - popW - 8;
    if (top + popH > vh - 8) top = r.top / z - popH - 4;
    f.popover.style.left = `${left}px`;
    f.popover.style.top = `${Math.max(8, top)}px`;
  }

  refs.itemsTbody?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cost="unit"]');
    if (!btn) return;
    ev.preventDefault();
    const idx = Number(btn.dataset.index);
    if (!f.popover.hidden && f.popover.dataset.index === String(idx)) {
      hidePopover();
      return;
    }
    f.popover.dataset.index = String(idx);
    showPopover(idx, btn);
  });
  document.addEventListener('mousedown', (ev) => {
    if (f.popover && !f.popover.hidden && !f.popover.contains(ev.target) && !ev.target.closest('[data-cost="unit"]')) {
      hidePopover();
    }
  });
  document.querySelector('#tab-form .modal__body')?.addEventListener('scroll', hidePopover, { passive: true });

  state.actions.refreshCosts = refreshCosts;
  state.actions.resetCte = resetCte;
  state.actions.fillCte = fillCte;
  state.actions.readCtePayload = readCtePayload;

  loadSettings();
}
