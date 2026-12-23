/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.cost.js — Composição do custo de entrada         ║
   ║ CONSART ERP | ESM puro (sem DOM): usado pela tela e pelo backend ║
   ║ (postInvoiceInternal), para os dois calcularem exatamente igual. ║
   ╚══════════════════════════════════════════════════════════════════╝

   Custo total do item =
       valor dos produtos (vProd)
     − desconto (vDesc)
     + frete da NF-e (vFrete) + seguro (vSeg) + outras despesas (vOutro)
     + IPI (vIPI)
     + ICMS-ST e FCP-ST cobrados NESTA nota (ST retido antes não soma)
     + parte do frete do CT-e (rateado por valor ou por quantidade)
     + parte das outras despesas digitadas na nota (mesmo rateio do CT-e;
       somam ao vOutro do XML e seguem o parâmetro "outras despesas")
     + DIFAL da compra de outro estado (UF do fornecedor lida da chave da
       NF-e ≠ UF da empresa; item sem ST cobrado nem ST retido). Base dupla
       ("por dentro") ou base única; ou o valor da guia paga, rateado pelo
       DIFAL calculado de cada item.
   Cada parcela pode ser desligada nos parâmetros.
   Custo unitário (unidade da nota) = custo total ÷ quantidade.
   O backend ainda divide pelo fator da unidade para chegar à unidade base. */

import {
  normalizeInboundOperations,
  normalizeDefaultOperation,
} from './inboundInvoices.operations.js';

export const COST_APPORTION_VALUE = 'VALUE';
export const COST_APPORTION_QUANTITY = 'QUANTITY';

export const DEFAULT_COST_SETTINGS = Object.freeze({
  subtract_discount: true,
  add_item_freight: true,
  add_insurance: true,
  add_other_expenses: true,
  add_ipi: true,
  add_icms_st: true,
  add_fcp_st: true,
  add_cte_freight: true,
  cte_apportion: COST_APPORTION_VALUE,
  // DIFAL nas compras de outro estado
  add_difal: true,
  company_uf: '',               // vazio = UF da empresa do cadastro (enterprises)
  difal_internal_rate: 18,      // alíquota interna padrão quando o produto não tem no cadastro fiscal
  difal_method: 'DOUBLE',       // DOUBLE = base dupla (por dentro) | SINGLE = base única
  difal_base_extras: true,      // frete, seguro, outras e IPI entram na base
  add_difal_fcp: false,
  difal_fcp_rate: 0,
});

export const DIFAL_METHOD_DOUBLE = 'DOUBLE';
export const DIFAL_METHOD_SINGLE = 'SINGLE';
export const DIFAL_MODE_CALC = 'CALC';
export const DIFAL_MODE_GUIDE = 'GUIDE';
export const DIFAL_MODE_NONE = 'NONE';

// Código IBGE da UF (2 primeiros dígitos da chave da NF-e) → sigla
const UF_BY_CODE = Object.freeze({
  11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO',
  21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA',
  31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP',
  41: 'PR', 42: 'SC', 43: 'RS',
  50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF',
});
const UF_SET = new Set(Object.values(UF_BY_CODE));
// Sul e Sudeste, exceto ES: daqui para N/NE/CO/ES a interestadual é 7%
const UF_SOUTH_SOUTHEAST = new Set(['MG', 'RJ', 'SP', 'PR', 'SC', 'RS']);
// Origem 1, 2, 3, 8 = importado (Resolução do Senado 13/2012): 4%
const IMPORTED_ORIGINS = new Set(['1', '2', '3', '8']);
// ST retido anteriormente: o ICMS já foi encerrado, não há DIFAL
const ST_RETAINED_CODES = new Set(['60', '500']);

// ICMS-ST cobrado na própria nota. CST 60 / CSOSN 500 = ST retido anteriormente,
// já embutido no preço: não soma de novo.
const ST_CHARGED_CODES = new Set(['10', '30', '70', '90', '201', '202', '203', '900']);

function num(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  let s = String(value).trim();
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function round2(value) {
  return Math.round((num(value) + Number.EPSILON) * 100) / 100;
}

export function normalizeCostSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { ...DEFAULT_COST_SETTINGS };
  const special = new Set(['cte_apportion', 'company_uf', 'difal_internal_rate', 'difal_method', 'difal_fcp_rate']);
  for (const key of Object.keys(DEFAULT_COST_SETTINGS)) {
    if (special.has(key)) continue;
    if (src[key] !== undefined && src[key] !== null) out[key] = Boolean(src[key]);
  }
  out.cte_apportion = normalizeApportion(src.cte_apportion);
  out.company_uf = normalizeUf(src.company_uf);
  const internal = num(src.difal_internal_rate);
  out.difal_internal_rate = internal > 0 && internal < 100 ? internal : DEFAULT_COST_SETTINGS.difal_internal_rate;
  out.difal_method = String(src.difal_method || '').toUpperCase() === DIFAL_METHOD_SINGLE
    ? DIFAL_METHOD_SINGLE
    : DIFAL_METHOD_DOUBLE;
  const fcp = num(src.difal_fcp_rate);
  out.difal_fcp_rate = fcp > 0 && fcp < 100 ? fcp : 0;
  // Operações de entrada → plano de contas, categoria, grupo... do Contas a Pagar
  out.operations = normalizeInboundOperations(src.operations);
  out.default_operation = normalizeDefaultOperation(src.default_operation, out.operations);
  return out;
}

export function normalizeUf(value) {
  const uf = String(value || '').trim().toUpperCase();
  return UF_SET.has(uf) ? uf : '';
}

export function normalizeDifalMode(value) {
  const v = String(value || '').toUpperCase();
  if (v === DIFAL_MODE_GUIDE || v === DIFAL_MODE_NONE) return v;
  return DIFAL_MODE_CALC;
}

/** UF do emitente pelos 2 primeiros dígitos da chave de acesso (cUF). */
export function ufFromAccessKey(key) {
  const digits = String(key || '').replace(/\D/g, '');
  if (digits.length < 2) return '';
  return UF_BY_CODE[Number(digits.slice(0, 2))] || '';
}

/** Alíquota interestadual quando o XML não traz (fornecedor do Simples). */
export function interstateRateFallback(origin, fromUf, toUf) {
  if (IMPORTED_ORIGINS.has(String(origin ?? '').trim())) return 4;
  if (UF_SOUTH_SOUTHEAST.has(fromUf) && !UF_SOUTH_SOUTHEAST.has(toUf)) return 7;
  return 12;
}

function isStRetained(item) {
  const code = String(item?.icms_cst ?? '').trim();
  if (!code) return false;
  if (ST_RETAINED_CODES.has(code)) return true;
  if (code.length === 3 && ST_RETAINED_CODES.has(code.slice(1))) return true;
  return ST_RETAINED_CODES.has(String(Number(code)));
}

/**
 * DIFAL calculado de um item (sem rateio de guia).
 * @returns {{ value:number, eligible:boolean, reason?:string, ... }}
 */
export function itemDifal(item, ctx = {}) {
  const s = normalizeCostSettings(ctx.settings);
  const fromUf = normalizeUf(ctx.issuerUf);
  const toUf = normalizeUf(ctx.companyUf);
  const none = (reason) => ({ value: 0, eligible: false, reason });
  if (!s.add_difal) return none('OFF');
  if (!fromUf || !toUf) return none('NO_UF');
  if (fromUf === toUf) return none('SAME_UF');
  if (isStChargedInInvoice(item)) return none('ST_CHARGED');
  if (isStRetained(item)) return none('ST_RETAINED');

  const xmlRate = num(item?.icms_rate);
  const inter = xmlRate > 0 && xmlRate <= 25
    ? xmlRate
    : interstateRateFallback(item?.icms_origin, fromUf, toUf);
  // Alíquota do cadastro fiscal do produto; abaixo de 7% é crédito do Simples/isenção, não interna.
  const productRate = num(item?.internal_icms_rate);
  const internal = productRate >= 7 && productRate < 100 ? productRate : s.difal_internal_rate;
  if (!(internal > inter)) return none('RATE_NOT_HIGHER');

  let base = productValue(item) - num(item?.discount_value);
  if (s.difal_base_extras) {
    base += num(item?.freight_value) + num(item?.insurance_value) + num(item?.other_expenses)
      + num(item?.ipi_value ?? item?.ipi);
  }
  base = round2(base);
  if (!(base > 0)) return none('NO_BASE');

  const fcpRate = s.add_difal_fcp ? s.difal_fcp_rate : 0;
  const icmsOrigin = round2((base * inter) / 100);
  let destBase = base;
  let value;
  if (s.difal_method === DIFAL_METHOD_SINGLE) {
    value = (base * (internal - inter)) / 100;
  } else {
    destBase = round2((base - icmsOrigin) / (1 - internal / 100));
    value = (destBase * internal) / 100 - icmsOrigin;
  }
  const fcp = round2((destBase * fcpRate) / 100);
  return {
    value: round2(Math.max(0, value) + fcp),
    eligible: true,
    method: s.difal_method,
    from_uf: fromUf,
    to_uf: toUf,
    inter_rate: inter,
    inter_rate_from_xml: xmlRate > 0 && xmlRate <= 25,
    internal_rate: internal,
    internal_from_product: productRate >= 7 && productRate < 100,
    base,
    dest_base: destBase,
    icms_origin: icmsOrigin,
    icms_dest: round2((destBase * internal) / 100),
    fcp,
    fcp_rate: fcpRate,
  };
}

export function normalizeApportion(value) {
  return String(value || '').toUpperCase() === COST_APPORTION_QUANTITY
    ? COST_APPORTION_QUANTITY
    : COST_APPORTION_VALUE;
}

export function isStChargedInInvoice(item) {
  const code = String(item?.icms_cst ?? '').trim();
  if (!code) return false;
  // CST vem com a origem às vezes (ex.: "010"): usa os 2 últimos dígitos se tiver 3 e não for CSOSN conhecido.
  if (ST_CHARGED_CODES.has(code)) return true;
  if (code.length === 3 && ST_CHARGED_CODES.has(code.slice(1))) return true;
  return ST_CHARGED_CODES.has(String(Number(code)));
}

function productValue(item) {
  const total = num(item?.total_price ?? item?.gross_total);
  if (total > 0) return total;
  return num(item?.quantity) * num(item?.unit_price);
}

/** Parcelas do item sem o CT-e. */
export function itemCostParts(item, settings = DEFAULT_COST_SETTINGS) {
  const s = normalizeCostSettings(settings);
  const stCharged = isStChargedInInvoice(item);
  return {
    product: round2(productValue(item)),
    discount: s.subtract_discount ? round2(item?.discount_value) : 0,
    freight: s.add_item_freight ? round2(item?.freight_value) : 0,
    insurance: s.add_insurance ? round2(item?.insurance_value) : 0,
    other: s.add_other_expenses ? round2(item?.other_expenses) : 0,
    ipi: s.add_ipi ? round2(item?.ipi_value ?? item?.ipi) : 0,
    icms_st: s.add_icms_st && stCharged ? round2(item?.icms_st_value) : 0,
    fcp_st: s.add_fcp_st && stCharged ? round2(item?.fcp_st_value) : 0,
    st_charged: stCharged,
  };
}

/** Rateia `total` entre os itens pelos pesos; a sobra de centavos vai para o maior peso. */
export function apportion(total, weights) {
  const amount = round2(total);
  const w = weights.map((x) => Math.max(0, num(x)));
  const sum = w.reduce((a, b) => a + b, 0);
  if (!(amount > 0) || !w.length) return w.map(() => 0);
  const base = sum > 0 ? w : w.map(() => 1);
  const baseSum = sum > 0 ? sum : w.length;
  const shares = base.map((x) => round2((amount * x) / baseSum));
  const diff = round2(amount - shares.reduce((a, b) => a + b, 0));
  if (diff !== 0) {
    let idx = 0;
    base.forEach((x, i) => { if (x > base[idx]) idx = i; });
    shares[idx] = round2(shares[idx] + diff);
  }
  return shares;
}

/**
 * Calcula o custo de todos os itens da nota.
 * @param {Array} items itens da nota (campos do inboundInvoiceItems)
 * @param {Object} opts { settings, cteFreight, apportion, manualOther,
 *                        difal: { mode, guideValue, issuerUf, companyUf } }
 */
export function computeInboundCosts(items = [], opts = {}) {
  const settings = normalizeCostSettings(opts.settings);
  const list = Array.isArray(items) ? items : [];
  const mode = normalizeApportion(opts.apportion ?? settings.cte_apportion);
  const cteFreight = settings.add_cte_freight ? round2(opts.cteFreight) : 0;
  const manualOther = settings.add_other_expenses ? Math.max(0, round2(opts.manualOther)) : 0;

  const parts = list.map((it) => itemCostParts(it, settings));
  const weights = list.map((it, i) => (
    mode === COST_APPORTION_QUANTITY ? num(it?.quantity) : parts[i].product
  ));
  const cteShares = apportion(cteFreight, weights);
  const otherShares = apportion(manualOther, weights);

  // DIFAL: calculado por item ou valor da guia rateado pelo DIFAL calculado
  const d = opts.difal || {};
  const difalMode = normalizeDifalMode(d.mode);
  const difalCalc = list.map((it) => (
    difalMode === DIFAL_MODE_NONE
      ? { value: 0, eligible: false, reason: 'NOTE_OFF' }
      : itemDifal(it, { settings, issuerUf: d.issuerUf, companyUf: d.companyUf })
  ));
  let difalShares = difalCalc.map((x) => x.value);
  const difalCalculated = round2(difalShares.reduce((a, b) => a + b, 0));
  const guideValue = Math.max(0, round2(d.guideValue));
  if (difalMode === DIFAL_MODE_GUIDE && settings.add_difal && guideValue > 0) {
    const eligibleWeights = difalCalc.map((x, i) => (x.eligible ? (x.value || parts[i].product) : 0));
    const anyEligible = eligibleWeights.some((w) => w > 0);
    difalShares = apportion(guideValue, anyEligible ? eligibleWeights : parts.map((p) => p.product));
  }

  const weightSum = weights.reduce((a, b) => a + Math.max(0, num(b)), 0);

  const totals = {
    product: 0, discount: 0, freight: 0, insurance: 0, other: 0,
    ipi: 0, icms_st: 0, fcp_st: 0, cte_freight: 0, difal: 0, total: 0,
  };

  const rows = list.map((it, i) => {
    const manual = otherShares[i] || 0;
    const p = { ...parts[i], other_xml: parts[i].other, other_manual: manual };
    p.other = round2(p.other + manual);
    const cte = cteShares[i] || 0;
    const difal = round2(difalShares[i] || 0);
    const total = round2(
      p.product - p.discount + p.freight + p.insurance + p.other
      + p.ipi + p.icms_st + p.fcp_st + cte + difal
    );
    const qty = num(it?.quantity);
    const unitCost = qty > 0 ? total / qty : null;

    totals.product += p.product;
    totals.discount += p.discount;
    totals.freight += p.freight;
    totals.insurance += p.insurance;
    totals.other += p.other;
    totals.ipi += p.ipi;
    totals.icms_st += p.icms_st;
    totals.fcp_st += p.fcp_st;
    totals.cte_freight += cte;
    totals.difal += difal;
    totals.total += total;

    return {
      ...p,
      cte_freight: cte,
      difal,
      difal_info: { ...difalCalc[i], mode: difalMode, guide: difalMode === DIFAL_MODE_GUIDE && guideValue > 0 },
      cte_weight_percent: weightSum > 0 ? (Math.max(0, num(weights[i])) / weightSum) * 100 : 0,
      total,
      quantity: qty,
      // custo na unidade da nota (sem fator); 6 casas para não perder centavos no estoque
      unit_cost: unitCost === null ? null : Math.round(unitCost * 1e6) / 1e6,
    };
  });

  for (const k of Object.keys(totals)) totals[k] = round2(totals[k]);

  return {
    settings, apportion: mode, cteFreight, manualOther, rows, totals,
    difal: {
      mode: difalMode,
      issuerUf: normalizeUf(d.issuerUf),
      companyUf: normalizeUf(d.companyUf),
      calculated: difalCalculated,
      guideValue,
      eligibleCount: difalCalc.filter((x) => x.eligible).length,
    },
  };
}

/**
 * Parte do frete do CT-e que cabe a uma NF-e.
 * Se o CT-e cita só esta nota → valor cheio.
 * Se cita várias → proporcional ao valor da carga (vCarga);
 * sem vCarga, proporcional aos totais das notas conhecidas.
 */
export function cteShareForInvoice({ cteTotal, cargoValue, invoiceTotal, nfeKeys = [], invoiceKey = '', knownTotals = {} } = {}) {
  const total = round2(cteTotal);
  const keys = (Array.isArray(nfeKeys) ? nfeKeys : []).map((k) => String(k).replace(/\D/g, '')).filter(Boolean);
  const key = String(invoiceKey || '').replace(/\D/g, '');
  const cites = key ? keys.includes(key) : false;

  if (!(total > 0)) return { share: 0, method: 'NONE', cites };
  if (keys.length <= 1) return { share: total, method: 'SINGLE', cites };

  const own = num(invoiceTotal);
  const cargo = num(cargoValue);
  if (cargo > 0 && own > 0) {
    return { share: round2(Math.min(total, (total * own) / cargo)), method: 'CARGO', cites };
  }

  const known = keys.map((k) => (k === key ? own : num(knownTotals[k]))).filter((v) => v > 0);
  const knownSum = known.reduce((a, b) => a + b, 0);
  if (knownSum > 0 && own > 0) {
    return { share: round2((total * own) / knownSum), method: 'KNOWN_INVOICES', cites };
  }

  return { share: total, method: 'FULL', cites };
}
