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
   Cada parcela pode ser desligada nos parâmetros.
   Custo unitário (unidade da nota) = custo total ÷ quantidade.
   O backend ainda divide pelo fator da unidade para chegar à unidade base. */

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
});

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
  for (const key of Object.keys(DEFAULT_COST_SETTINGS)) {
    if (key === 'cte_apportion') continue;
    if (src[key] !== undefined && src[key] !== null) out[key] = Boolean(src[key]);
  }
  out.cte_apportion = normalizeApportion(src.cte_apportion);
  return out;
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
 * @param {Object} opts { settings, cteFreight, apportion, manualOther }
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
  const weightSum = weights.reduce((a, b) => a + Math.max(0, num(b)), 0);

  const totals = {
    product: 0, discount: 0, freight: 0, insurance: 0, other: 0,
    ipi: 0, icms_st: 0, fcp_st: 0, cte_freight: 0, total: 0,
  };

  const rows = list.map((it, i) => {
    const manual = otherShares[i] || 0;
    const p = { ...parts[i], other_xml: parts[i].other, other_manual: manual };
    p.other = round2(p.other + manual);
    const cte = cteShares[i] || 0;
    const total = round2(
      p.product - p.discount + p.freight + p.insurance + p.other
      + p.ipi + p.icms_st + p.fcp_st + cte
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
    totals.total += total;

    return {
      ...p,
      cte_freight: cte,
      cte_weight_percent: weightSum > 0 ? (Math.max(0, num(weights[i])) / weightSum) * 100 : 0,
      total,
      quantity: qty,
      // custo na unidade da nota (sem fator); 6 casas para não perder centavos no estoque
      unit_cost: unitCost === null ? null : Math.round(unitCost * 1e6) / 1e6,
    };
  });

  for (const k of Object.keys(totals)) totals[k] = round2(totals[k]);

  return { settings, apportion: mode, cteFreight, manualOther, rows, totals };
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
