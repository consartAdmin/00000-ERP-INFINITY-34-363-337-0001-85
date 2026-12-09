// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotions.sales.js — Linhas de venda por produto e dia      ║
// ║ Mesma regra da Curva ABC (salesAnalyticsAbc.repository.js):          ║
// ║   NF-e emitida (invoicesIssued) sem cancelada/rejeitada/homologação, ║
// ║   itens do pedido (ordersItems) ou do orçamento (budgetsItems).      ║
// ║ + PDV (pdvSales FECHADA + NFC-e AUTORIZADA, fora de homologação),    ║
// ║   só se as tabelas do PDV existirem no banco.                        ║
// ║                                                                      ║
// ║ salesLinesCte(fromParam) → SQL de um CTE "sales_lines" com           ║
// ║   product_code, sold_at (date), qty, revenue                         ║
// ║ fromParam: placeholder da data inicial (ex.: '$1').                  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { NFE_EXCLUDED_STATUSES } from '../salesAnalytics/salesAnalytics.constants.js';

const EXCLUDED = NFE_EXCLUDED_STATUSES.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ');

let pdvAvailable = null;

// O PDV (pdvSales/pdvSalesItems) só existe na base que usa o Consart Starter.
export async function hasPdvSales() {
  if (pdvAvailable !== null) return pdvAvailable;
  try {
    const { rows } = await pool.query(`
      SELECT
        to_regclass('public."pdvSales"') IS NOT NULL
        AND to_regclass('public."pdvSalesItems"') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'pdvSales' AND column_name = 'nfce_environment'
        ) AS ok
    `);
    pdvAvailable = rows[0]?.ok === true;
  } catch {
    pdvAvailable = false;
  }
  return pdvAvailable;
}

export function salesLinesCte(fromParam, { withPdv = false } = {}) {
  const pdv = withPdv
    ? `
      UNION ALL

      SELECT
        si.product_code,
        s.created_at::date AS sold_at,
        COALESCE(si.quantity, 0)::numeric * COALESCE(NULLIF(si.unit_factor, 0), 1)::numeric AS qty,
        COALESCE(si.total, COALESCE(si.quantity, 0) * COALESCE(si.unit_price, 0) - COALESCE(si.discount, 0))::numeric AS revenue
      FROM public."pdvSales" s
      JOIN public."pdvSalesItems" si ON si.sale_id = s.sale_id
      WHERE s.created_at >= ${fromParam}::date
        AND s.status = 'FECHADA'
        AND s.nfce_status = 'AUTORIZADA'
        AND COALESCE(s.nfce_environment, '') !~* '(homolog|sandbox)'`
    : '';

  return `
    valid_invoices AS (
      SELECT ii.order_id, ii.budget_id, ii.issued_date::date AS sold_at
      FROM public."invoicesIssued" ii
      WHERE ii.issued_date IS NOT NULL
        AND ii.issued_date >= ${fromParam}::date
        AND ii.cancelled_at IS NULL
        AND COALESCE(ii.nfe_environment, '') !~* '(homolog|sandbox)'
        AND UPPER(COALESCE(ii.nfe_status, '')) NOT IN (${EXCLUDED})
    ),

    sales_lines AS (
      SELECT
        oi.product_code,
        vi.sold_at,
        COALESCE(oi.quantity, 0)::numeric AS qty,
        (COALESCE(oi.quantity, 0) * COALESCE(oi.unit_price, 0) - COALESCE(oi.discount_value, 0))::numeric AS revenue
      FROM valid_invoices vi
      JOIN public."ordersItems" oi ON oi.order_id = vi.order_id
      WHERE vi.order_id IS NOT NULL

      UNION ALL

      SELECT
        bi.product_code,
        vi.sold_at,
        COALESCE(bi.quantity, 0)::numeric AS qty,
        (COALESCE(bi.quantity, 0) * COALESCE(bi.unit_price, 0) - COALESCE(bi.discount_value, 0))::numeric AS revenue
      FROM valid_invoices vi
      JOIN public."budgetsItems" bi ON bi.budget_id = vi.budget_id
      WHERE vi.order_id IS NULL AND vi.budget_id IS NOT NULL
      ${pdv}
    )`;
}

export default { salesLinesCte, hasPdvSales };
