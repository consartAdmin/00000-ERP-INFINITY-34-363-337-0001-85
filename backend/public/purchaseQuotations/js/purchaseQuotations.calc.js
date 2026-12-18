// ╔══════════════════════════════════════════════════════════════════════╗
// ║ purchaseQuotations.calc.js — cálculo do comparativo da cotação       ║
// ║ Puro (sem DOM): usado pela tela E pelo backend (PDF / gerar ordens). ║
// ║                                                                      ║
// ║ item:     { quantity, last_cost, winner_supplier_id,                 ║
// ║             prices: [{ supplier_id, unit_price, unavailable }] }     ║
// ║ supplier: { supplier_id, freight_type ('CIF'|'FOB'), freight_value } ║
// ║                                                                      ║
// ║ Frete: só FOB soma (valor informado pelo fornecedor); entra no total ║
// ║ do fornecedor e, nos vencedores, uma vez por fornecedor com item.    ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value).trim().replace(/[^\d,.-]/g, '');
  if (!s) return null;
  // "1.234,56" → 1234.56 ; "1234.56" → 1234.56 ; "2,1" → 2.1
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Preço válido do fornecedor no item (null = sem preço / não cota). */
export function priceOf(item, supplierId) {
  const p = (item?.prices || []).find((x) => Number(x.supplier_id) === Number(supplierId));
  if (!p || p.unavailable) return null;
  const n = toNumber(p.unit_price);
  return n !== null && n > 0 ? n : null;
}

export function freightOf(supplier) {
  if (!supplier) return 0;
  return String(supplier.freight_type || 'CIF').toUpperCase() === 'FOB'
    ? Math.max(toNumber(supplier.freight_value) || 0, 0)
    : 0;
}

/** Menor preço do item entre os fornecedores da cotação. */
export function bestOf(item, suppliers) {
  let best = null;
  (suppliers || []).forEach((s) => {
    const price = priceOf(item, s.supplier_id);
    if (price === null) return;
    if (!best || price < best.price - 1e-9) best = { supplier_id: Number(s.supplier_id), price, ties: [Number(s.supplier_id)] };
    else if (Math.abs(price - best.price) <= 1e-9) best.ties.push(Number(s.supplier_id));
  });
  return best;
}

export function computeComparison(items = [], suppliers = []) {
  const sup = (suppliers || []).map((s) => ({ ...s, supplier_id: Number(s.supplier_id) }));
  const perSupplier = new Map(sup.map((s) => [s.supplier_id, {
    supplier_id: s.supplier_id,
    quoted_total: 0,
    quoted_count: 0,
    won_count: 0,
    won_total: 0,
    freight: freightOf(s),
  }]));

  let lastCostTotal = 0;
  let lastCostWon = 0;
  let winnersItemsTotal = 0;
  let withoutWinner = 0;

  const rows = (items || []).map((item) => {
    const qty = Math.max(toNumber(item.quantity) || 0, 0);
    const lastCost = toNumber(item.last_cost);
    const best = bestOf(item, sup);

    sup.forEach((s) => {
      const price = priceOf(item, s.supplier_id);
      if (price === null) return;
      const acc = perSupplier.get(s.supplier_id);
      acc.quoted_total += qty * price;
      acc.quoted_count += 1;
    });

    const winnerId = Number(item.winner_supplier_id) || null;
    const winnerPrice = winnerId && perSupplier.has(winnerId) ? priceOf(item, winnerId) : null;
    const winnerTotal = winnerPrice !== null ? round2(qty * winnerPrice) : null;

    if (lastCost && lastCost > 0) lastCostTotal += qty * lastCost;

    if (winnerPrice !== null) {
      const acc = perSupplier.get(winnerId);
      acc.won_count += 1;
      acc.won_total += qty * winnerPrice;
      winnersItemsTotal += qty * winnerPrice;
      if (lastCost && lastCost > 0) lastCostWon += qty * lastCost;
    } else {
      withoutWinner += 1;
    }

    return {
      key: item.key ?? item.item_id,
      item_id: item.item_id ?? null,
      quantity: qty,
      last_cost: lastCost,
      best_supplier_id: best?.supplier_id ?? null,
      best_ties: best?.ties ?? [],
      best_price: best?.price ?? null,
      winner_supplier_id: winnerPrice !== null ? winnerId : null,
      winner_price: winnerPrice,
      winner_total: winnerTotal,
      diff_pct: winnerPrice !== null && lastCost > 0 ? ((winnerPrice - lastCost) / lastCost) * 100 : null,
    };
  });

  const itemCount = rows.length;
  const supplierRows = [...perSupplier.values()].map((s) => ({
    ...s,
    quoted_total: round2(s.quoted_total),
    won_total: round2(s.won_total),
    complete: itemCount > 0 && s.quoted_count === itemCount,
    total_with_freight: round2(s.quoted_total + s.freight),
  }));

  const winnersFreight = supplierRows.filter((s) => s.won_count > 0).reduce((t, s) => t + s.freight, 0);
  const winnersTotal = round2(winnersItemsTotal + winnersFreight);

  const complete = supplierRows.filter((s) => s.complete);
  const bestSingle = complete.length
    ? complete.reduce((a, b) => (b.total_with_freight < a.total_with_freight ? b : a))
    : null;

  // Economia: último custo dos itens com vencedor x (itens vencedores + frete)
  const savings = lastCostWon > 0 ? round2(lastCostWon - winnersTotal) : null;

  return {
    rows,
    suppliers: supplierRows,
    totals: {
      items: itemCount,
      without_winner: withoutWinner,
      last_cost_total: round2(lastCostTotal),
      last_cost_won: round2(lastCostWon),
      winners_items_total: round2(winnersItemsTotal),
      winners_freight: round2(winnersFreight),
      winners_total: winnersTotal,
      winners_suppliers: supplierRows.filter((s) => s.won_count > 0).length,
      best_single_supplier_id: bestSingle?.supplier_id ?? null,
      best_single_total: bestSingle?.total_with_freight ?? null,
      savings,
      savings_pct: savings !== null && lastCostWon > 0 ? (savings / lastCostWon) * 100 : null,
    },
  };
}

/** Vencedor = menor preço de cada item (empate: o primeiro fornecedor da lista). */
export function winnersLowestPerItem(items = [], suppliers = []) {
  return items.map((item) => bestOf(item, suppliers)?.supplier_id ?? null);
}

/** Vencedor = o fornecedor escolhido em todos os itens que ele cotou. */
export function winnersSingleSupplier(items = [], supplierId) {
  return items.map((item) => (priceOf(item, supplierId) !== null ? Number(supplierId) : null));
}

export default {
  round2, toNumber, priceOf, freightOf, bestOf, computeComparison, winnersLowestPerItem, winnersSingleSupplier,
};
