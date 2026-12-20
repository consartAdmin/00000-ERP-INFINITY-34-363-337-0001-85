// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesAnalyticsByCategory.repository.js — loadSalesByCategory       ║
// ║ Todas as vendas: NF-e, NFC-e, Venda Direta e Cupom sem valor fiscal║
// ╚════════════════════════════════════════════════════════════════════╝

import { querySales } from './salesAnalytics.sources.js';
import { toNumber } from './salesAnalytics.utils.js';

export async function loadSalesByCategory(filters) {
    const rows = await querySales(filters, `
        SELECT category_name AS label, COALESCE(SUM(item_total), 0)::numeric AS value
        FROM sales_items_f
        GROUP BY category_name
        ORDER BY value DESC, label ASC
    `);
    return rows.map((row) => ({
        label: String(row.label || 'SEM CATEGORIA'),
        value: toNumber(row.value),
    }));
}
