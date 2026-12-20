/* ╔══════════════════════════════════════════════════════════════════╗
   ║ costMemory.lines.js — Memória de cálculo do custo (linhas)       ║
   ║ CONSART ERP | ESM puro (sem DOM): usado pelo modal do produto e  ║
   ║ pelo PDF/Excel do backend, para mostrarem a mesma conta.         ║
   ╚══════════════════════════════════════════════════════════════════╝ */

export const SOURCE_LABELS = Object.freeze({
  NFE: 'NF-e',
  MANUAL: 'Manual',
  INDUSTRIALIZADO: 'Industrializado',
  CADASTRO: 'Cadastro',
});

const n = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export function fmtMoney(v, digits = 2) {
  return n(v).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtQty(v) {
  return n(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

export function fmtDateTime(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
  }).replace(',', '');
}

/** Texto curto da coluna "Origem". */
export function sourceLabel(entry = {}) {
  if (entry.source === 'NFE') {
    const num = entry.invoice?.number ?? entry.details?.invoice_number;
    return num ? `NF-e ${num}` : 'NF-e';
  }
  return SOURCE_LABELS[entry.source] || entry.source || '';
}

/** Variação % entre custo anterior e novo (null se não der para calcular). */
export function variationPercent(entry = {}) {
  const a = Number(entry.old_cost);
  const b = Number(entry.new_cost);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0) return null;
  return ((b - a) / a) * 100;
}

/** Cabeçalho (origem) da memória de cálculo, em linhas de texto. */
export function headerLines(entry = {}) {
  const d = entry.details || {};
  const inv = entry.invoice || {};
  const out = [];
  if (entry.source === 'NFE') {
    const num = inv.number ?? d.invoice_number ?? '';
    const ser = inv.series ?? d.series;
    out.push(`NF-e de entrada nº ${num}${ser ? ` série ${ser}` : ''}${inv.supplier_name ? ` · ${inv.supplier_name}` : ''}`);
    const bits = [`Lançada em ${fmtDateTime(entry.created_at)}${entry.user_name ? ` por ${entry.user_name}` : ''}`];
    if (d.cfop) bits.push(`CFOP ${d.cfop}`);
    if (d.icms_cst) bits.push(`CST ${d.icms_cst}`);
    out.push(bits.join(' · '));
    if (n(d.parts?.cte_freight) > 0 || inv.cte_number) {
      const ap = d.apportion === 'QUANTITY' ? 'quantidade' : 'valor';
      out.push(`CT-e${inv.cte_number ? ` nº ${inv.cte_number}` : ''}${inv.cte_carrier_name ? ` · ${inv.cte_carrier_name}` : ''} · frete R$ ${fmtMoney(inv.cte_freight_value)} · rateio por ${ap}`);
    }
    if (d.applied_simple) out.push('Nota lançada antes de 17/12/2026: o custo considerava só o valor unitário do produto.');
    else if (d.recalculated) out.push('Valores refeitos com os dados gravados no item da nota.');
  } else if (entry.source === 'INDUSTRIALIZADO') {
    out.push(`Recalculado pelas matérias-primas em ${fmtDateTime(entry.created_at)}`);
  } else if (entry.source === 'CADASTRO') {
    out.push(`Custo informado no cadastro em ${fmtDateTime(entry.created_at)}${entry.user_name ? ` por ${entry.user_name}` : ''}`);
  } else {
    out.push(`Alterado manualmente em ${fmtDateTime(entry.created_at)}${entry.user_name ? ` por ${entry.user_name}` : ''}`);
  }
  return out;
}

/**
 * Linhas da conta: [{ label, value, kind }]
 * kind: 'base' | 'minus' | 'plus' | 'zero' | 'total' | 'step' | 'final' | 'info'
 */
export function memoryLines(entry = {}, { productUnit = 'UN' } = {}) {
  const d = entry.details || {};
  const lines = [];

  if (entry.source === 'NFE' && d.parts && d.applied_simple) {
    const p = d.parts;
    const unit = d.unit || 'UN';
    lines.push({ label: `Valor unitário do produto na nota (vUnCom)`, value: `${fmtMoney(d.unit_price, 4)} / ${unit}`, kind: 'base' });
    if (n(d.factor) > 1) {
      lines.push({ label: `÷ ${fmtQty(d.factor)} (1 ${unit} = ${fmtQty(d.factor)} ${productUnit})`, value: `${fmtMoney(n(d.unit_price) / n(d.factor), 4)} / ${productUnit}`, kind: 'step' });
    }
    lines.push({ label: '= Preço Custo gravado', value: `${fmtMoney(entry.new_cost)} / ${productUnit}`, kind: 'final' });
    const full = n(p.unit_cost) / (n(d.factor) || 1);
    const extras = [['frete', p.freight], ['IPI', p.ipi], ['ICMS-ST', p.icms_st], ['FCP-ST', p.fcp_st], ['CT-e', p.cte_freight], ['DIFAL', p.difal], ['seguro', p.insurance], ['outras', p.other]]
      .filter(([, v]) => n(v) > 0).map(([l, v]) => `${l} ${fmtMoney(v)}`);
    if (extras.length) {
      lines.push({ label: `Com a composição completa de hoje (${extras.join(', ')}) seria`, value: `${fmtMoney(full, 4)} / ${productUnit}`, kind: 'info' });
    }
    return lines;
  }

  if (entry.source === 'NFE' && d.parts) {
    const p = d.parts;
    const unit = d.unit || 'UN';
    const add = (label, value, sign) => {
      const v = n(value);
      lines.push({ label: `${sign} ${label}`, value: fmtMoney(v), kind: v ? (sign === '−' ? 'minus' : 'plus') : 'zero' });
    };
    lines.push({ label: `Produtos (${fmtQty(d.quantity)} ${unit} × ${fmtMoney(d.unit_price, 4)})`, value: fmtMoney(p.product), kind: 'base' });
    add('Desconto', p.discount, '−');
    add('Frete da NF-e', p.freight, '+');
    add('Seguro', p.insurance, '+');
    add('Outras despesas', p.other, '+');
    const ipiPct = n(p.product) > 0 && n(p.ipi) > 0 ? ` (${fmtMoney((n(p.ipi) / n(p.product)) * 100)}%)` : '';
    add(`IPI${ipiPct}`, p.ipi, '+');
    add(`ICMS-ST${d.icms_cst ? ` (CST ${d.icms_cst})` : ''}`, p.icms_st, '+');
    add('FCP-ST', p.fcp_st, '+');
    const ctePct = n(p.cte_freight) > 0 ? ` (${fmtMoney(p.cte_weight_percent)}% do rateio)` : '';
    add(`Frete CT-e${ctePct}`, p.cte_freight, '+');
    if (n(p.difal) > 0) {
      const di = p.difal_info || {};
      const how = di.guide
        ? 'valor da guia rateado'
        : `${fmtMoney(di.internal_rate)}% − ${fmtMoney(di.inter_rate)}%, ${di.method === 'SINGLE' ? 'base única' : 'base dupla'}`;
      add(`DIFAL${di.from_uf ? ` ${di.from_uf}→${di.to_uf}` : ''} (${how})`, p.difal, '+');
    }
    if (n(d.st_value_not_added) > 0) {
      lines.push({ label: `ST retido antes (CST ${d.icms_cst || ''}) — não soma (R$ ${fmtMoney(d.st_value_not_added)})`, value: '0,00', kind: 'zero' });
    }
    lines.push({ label: '= Custo total do item', value: fmtMoney(p.total), kind: 'total' });
    const unitCost = p.unit_cost ?? (n(d.quantity) > 0 ? n(p.total) / n(d.quantity) : 0);
    lines.push({ label: `÷ ${fmtQty(d.quantity)} ${unit}`, value: `${fmtMoney(unitCost, 4)} / ${unit}`, kind: 'step' });
    if (n(d.factor) > 1) {
      lines.push({ label: `÷ ${fmtQty(d.factor)} (1 ${unit} = ${fmtQty(d.factor)} ${productUnit})`, value: `${fmtMoney(n(unitCost) / n(d.factor), 4)} / ${productUnit}`, kind: 'step' });
    }
    lines.push({ label: '= Preço Custo gravado', value: `${fmtMoney(entry.new_cost)} / ${productUnit}`, kind: 'final' });
    return lines;
  }

  if (entry.source === 'INDUSTRIALIZADO' && Array.isArray(d.components)) {
    d.components.forEach((c) => {
      lines.push({
        label: `${c.code || ''} ${c.description || ''} (${fmtQty(c.quantity)} × ${fmtMoney(c.cost, 4)})`.trim(),
        value: fmtMoney(c.subtotal, 4),
        kind: 'plus',
      });
    });
    lines.push({ label: '= Preço Custo gravado', value: `${fmtMoney(entry.new_cost)} / ${productUnit}`, kind: 'final' });
    return lines;
  }

  if (entry.old_cost != null) lines.push({ label: 'Custo anterior', value: fmtMoney(entry.old_cost), kind: 'base' });
  lines.push({ label: '= Preço Custo gravado', value: `${fmtMoney(entry.new_cost)} / ${productUnit}`, kind: 'final' });
  return lines;
}

/** Texto dos parâmetros da Composição do custo usados naquele lançamento. */
export function settingsText(entry = {}) {
  const s = entry.details?.settings;
  if (!s || entry.details?.applied_simple) return '';
  const names = [
    ['subtract_discount', 'desconto'], ['add_item_freight', 'frete'], ['add_insurance', 'seguro'],
    ['add_other_expenses', 'outras'], ['add_ipi', 'IPI'], ['add_icms_st', 'ICMS-ST'],
    ['add_fcp_st', 'FCP-ST'], ['add_cte_freight', 'CT-e'], ['add_difal', 'DIFAL'],
  ].filter(([k]) => k !== 'add_difal' || s[k] !== undefined);
  const on = names.filter(([k]) => s[k] !== false).map(([, l]) => l);
  const off = names.filter(([k]) => s[k] === false).map(([, l]) => l);
  if (!off.length) return `Parâmetros da Composição do custo no dia: todos ligados (${on.join(', ')}).`;
  return `Parâmetros da Composição do custo no dia: ligados ${on.join(', ') || 'nenhum'}; desligados ${off.join(', ')}.`;
}
