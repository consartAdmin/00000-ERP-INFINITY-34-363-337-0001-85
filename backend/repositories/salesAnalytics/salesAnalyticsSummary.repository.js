// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesAnalyticsSummary.repository.js — loadSummary                  ║
// ║ Receita, unidades, vendas, ticket médio, produto top e totais por  ║
// ║ tipo de venda (NF-e, NFC-e, Venda Direta, Cupom sem valor fiscal)  ║
// ╚════════════════════════════════════════════════════════════════════╝

import { querySales, SALE_KINDS } from './salesAnalytics.sources.js';
import { toNumber } from './salesAnalytics.utils.js';

export async function loadSummary(filters) {
    const [summaryRows, kindRows] = await Promise.all([
        querySales(filters, `
            , top_product AS (
                SELECT
                    COALESCE(NULLIF(TRIM(description), ''), product_code, '—') AS product_name,
                    SUM(item_total)::numeric AS revenue
                FROM sales_items_f
                GROUP BY product_code, description
                ORDER BY revenue DESC, product_name ASC
                LIMIT 1
            )
            SELECT
                (SELECT COALESCE(SUM(value), 0) FROM doc_values)::numeric AS total_revenue,
                (SELECT COALESCE(SUM(quantity), 0) FROM sales_items_f)::numeric AS total_units,
                (SELECT COUNT(*) FROM doc_values)::int AS total_orders,
                (SELECT COUNT(*) FROM doc_values WHERE sale_kind = 'NFE')::int AS total_nfe,
                (SELECT product_name FROM top_product) AS top_product
        `),
        querySales(filters, `
            SELECT sale_kind, COUNT(*)::int AS count, COALESCE(SUM(value), 0)::numeric AS value
            FROM doc_values
            GROUP BY sale_kind
        `),
    ]);

    const row = summaryRows[0] || {};
    const revenue = toNumber(row.total_revenue);
    const orders = Number(row.total_orders || 0);
    const byKindMap = new Map(kindRows.map((r) => [r.sale_kind, r]));

    return {
        totalRevenue: revenue,
        totalUnits: toNumber(row.total_units),
        // Todas as vendas do período (NF-e + NFC-e + Venda Direta + Cupom)
        totalSales: orders,
        totalInvoices: Number(row.total_nfe || 0),
        // Backward compatibility
        totalOrders: orders,
        averageTicket: orders > 0 ? revenue / orders : 0,
        topProduct: String(row.top_product || '—'),
        byKind: SALE_KINDS.map(({ kind, label }) => ({
            kind,
            label,
            count: Number(byKindMap.get(kind)?.count || 0),
            value: toNumber(byKindMap.get(kind)?.value),
        })),
    };
}
