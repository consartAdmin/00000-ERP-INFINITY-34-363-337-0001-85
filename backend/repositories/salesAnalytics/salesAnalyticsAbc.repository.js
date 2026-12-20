// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesAnalyticsAbc.repository.js — Curva ABC                        ║
// ║ loadAbcProducts / loadAbcCustomers                                 ║
// ║ Todas as vendas: NF-e, NFC-e, Venda Direta e Cupom sem valor fiscal║
// ╚════════════════════════════════════════════════════════════════════╝

import { querySales } from './salesAnalytics.sources.js';
import { toNumber } from './salesAnalytics.utils.js';

const RANK_SQL = (source) => `
    , ranked AS (
        SELECT
            label,
            value,
            COALESCE(value / NULLIF(SUM(value) OVER (), 0) * 100, 0) AS percentage,
            COALESCE(
                SUM(value) OVER (
                    ORDER BY value DESC, label ASC
                    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                ) / NULLIF(SUM(value) OVER (), 0) * 100,
                0
            ) AS accumulated
        FROM ${source}
        WHERE value > 0
    )
    SELECT
        label,
        value,
        percentage,
        accumulated,
        CASE
            WHEN accumulated <= 80 THEN 'A'
            WHEN accumulated <= 95 THEN 'B'
            ELSE 'C'
        END AS class
    FROM ranked
    ORDER BY value DESC, label ASC
`;

function mapRows(rows, fallback) {
    return rows.map((row) => ({
        label: String(row.label || fallback),
        value: toNumber(row.value),
        percentage: toNumber(row.percentage),
        accumulated: toNumber(row.accumulated),
        class: String(row.class || '').toUpperCase(),
    }));
}

// ======================================================================
// CURVA ABC — PRODUCTS
// ======================================================================

export async function loadAbcProducts(filters) {
    const rows = await querySales(filters, `
        , product_sales AS (
            SELECT
                CONCAT_WS(
                    ' - ',
                    NULLIF(TRIM(manufacturer_ref), ''),
                    COALESCE(
                        NULLIF(TRIM(description), ''),
                        NULLIF(TRIM(product_code), ''),
                        'SEM PRODUTO'
                    )
                ) AS label,
                COALESCE(SUM(item_total), 0)::numeric AS value
            FROM sales_items_f
            GROUP BY product_code, description, manufacturer_ref
        )
        ${RANK_SQL('product_sales')}
    `);
    return mapRows(rows, 'SEM PRODUTO');
}

// ======================================================================
// CURVA ABC — CUSTOMERS
// ======================================================================

export async function loadAbcCustomers(filters) {
    const rows = await querySales(filters, `
        , customer_sales AS (
            SELECT
                customer_key,
                MIN(customer_label) AS label,
                COALESCE(SUM(value), 0)::numeric AS value
            FROM doc_values
            GROUP BY customer_key
        )
        ${RANK_SQL('customer_sales')}
    `);
    return mapRows(rows, 'SEM CLIENTE');
}
