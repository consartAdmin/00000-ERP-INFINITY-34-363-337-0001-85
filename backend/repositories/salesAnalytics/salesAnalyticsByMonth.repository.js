// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesAnalyticsByMonth.repository.js — séries mensais               ║
// ║ loadSalesByMonth / loadQuantityByMonth                             ║
// ║ Todas as vendas: NF-e, NFC-e, Venda Direta e Cupom sem valor fiscal║
// ╚════════════════════════════════════════════════════════════════════╝

import { querySales } from './salesAnalytics.sources.js';
import { toNumber } from './salesAnalytics.utils.js';

const MONTHS_SQL = `
    , months AS (
        SELECT generate_series(1, 12)::int AS month_number
    )
`;

const MONTH_LABEL_SQL = `
    (ARRAY['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'])[m.month_number] AS month
`;

// Cria os 12 meses mesmo sem vendas.
export async function loadSalesByMonth(filters) {
    const rows = await querySales(filters, `
        ${MONTHS_SQL}
        , monthly AS (
            SELECT EXTRACT(MONTH FROM doc_date)::int AS month_number, COALESCE(SUM(value), 0)::numeric AS value
            FROM doc_values
            GROUP BY 1
        )
        SELECT m.month_number, ${MONTH_LABEL_SQL}, COALESCE(mo.value, 0)::numeric AS value
        FROM months m
        LEFT JOIN monthly mo ON mo.month_number = m.month_number
        ORDER BY m.month_number
    `);
    return rows.map((row) => ({
        month: String(row.month || ''),
        value: toNumber(row.value),
    }));
}

export async function loadQuantityByMonth(filters) {
    const rows = await querySales(filters, `
        ${MONTHS_SQL}
        , monthly AS (
            SELECT EXTRACT(MONTH FROM doc_date)::int AS month_number, COALESCE(SUM(quantity), 0)::numeric AS quantity
            FROM sales_items_f
            GROUP BY 1
        )
        SELECT m.month_number, ${MONTH_LABEL_SQL}, COALESCE(mo.quantity, 0)::numeric AS quantity
        FROM months m
        LEFT JOIN monthly mo ON mo.month_number = m.month_number
        ORDER BY m.month_number
    `);
    return rows.map((row) => ({
        month: String(row.month || ''),
        quantity: toNumber(row.quantity),
    }));
}
