// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesCommissionsFromInvoicesRecalc.repository.js                   ║
// ║ recalcSalesCommissionsFromInvoices — aplica a origem da comissão   ║
// ║                                                                    ║
// ║ Origem (Parâmetros globais do orçamento → commission_source):      ║
// ║   • PRICE_COMMISSIONS  Cadastro de Comissões (tabela × vendedor,   ║
// ║                        vigência) — padrão, regra antiga           ║
// ║   • SELLER             Tipo + Comissão do cadastro do vendedor     ║
// ║   • PRICE_THEN_SELLER  Cadastro de Comissões; sem regra, vendedor  ║
// ║ PERCENT = total do item × % / 100 · FIXED = quantidade × valor.    ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TB_SCI, TB_PC, TB_SELLERS } from './salesCommissionsFromInvoices.constants.js';
import { ensureSalesCommissionsSourceColumns } from './salesCommissionsFromInvoicesGenerate.repository.js';
import { getBudgetSettings } from '../budgetSettings/budgetSettings.index.js';

const COMMISSION_SOURCES = ['PRICE_COMMISSIONS', 'SELLER', 'PRICE_THEN_SELLER'];

async function resolveCommissionSource() {
    try {
        const settings = await getBudgetSettings(pool);
        const v = String(settings?.commission_source || '').trim().toUpperCase();
        return COMMISSION_SOURCES.includes(v) ? v : 'PRICE_COMMISSIONS';
    } catch (err) {
        console.error('[SCI] origem da comissão (budgetSettings):', err.message);
        return 'PRICE_COMMISSIONS';
    }
}

export async function recalcSalesCommissionsFromInvoices({
    onlyMissing = true,
} = {}) {
    await ensureSalesCommissionsSourceColumns();

    const source = await resolveCommissionSource();

    const whereMissing = onlyMissing
        ? `
            AND (
                sci.commission_id IS NULL
                OR sci.percent_value IS NULL
                OR sci.fixed_value IS NULL
                OR COALESCE(sci.item_commission, 0) = 0
            )
        `
        : '';

    const sql = `
        WITH base AS (
            SELECT
                sci.sales_commission_invoice_id,
                sci.item_total,
                sci.quantity,

                pc.commission_id   AS pc_commission_id,
                pc.commission_type AS pc_commission_type,
                pc.percent_value   AS pc_percent_value,
                pc.fixed_value     AS pc_fixed_value,

                UPPER(COALESCE(s.commission_type, 'PERCENT')) AS s_commission_type,
                COALESCE(s.commission_value, 0)               AS s_commission_value,
                (s.id IS NOT NULL)                            AS has_seller

            FROM ${TB_SCI} sci

            LEFT JOIN LATERAL (
                SELECT
                    pc2.commission_id,
                    pc2.commission_type,
                    pc2.percent_value,
                    pc2.fixed_value
                FROM ${TB_PC} pc2
                WHERE $1::text <> 'SELLER'
                  AND pc2.active = true
                  AND pc2.price_id = sci.price_id
                  AND pc2.seller_id = sci.seller_id
                  AND pc2.valid_from <= sci.issue_date
                  AND (
                        pc2.valid_to IS NULL
                        OR pc2.valid_to >= sci.issue_date
                  )
                ORDER BY
                    pc2.valid_from DESC,
                    pc2.commission_id DESC
                LIMIT 1
            ) pc ON true

            LEFT JOIN ${TB_SELLERS} s
                ON s.id = sci.seller_id

            WHERE sci.seller_id IS NOT NULL
              AND sci.issue_date IS NOT NULL
              ${whereMissing}
        ),

        pick_rule AS (
            SELECT
                b.*,
                CASE
                    WHEN b.pc_commission_id IS NOT NULL THEN 'PRICE_COMMISSIONS'
                    WHEN b.has_seller AND $1::text = 'SELLER' THEN 'SELLER'
                    WHEN b.has_seller AND $1::text = 'PRICE_THEN_SELLER'
                         AND b.s_commission_value > 0 THEN 'SELLER'
                    ELSE NULL
                END AS origin
            FROM base b
        ),

        calc AS (
            SELECT
                pr.sales_commission_invoice_id,
                pr.origin,

                CASE WHEN pr.origin = 'PRICE_COMMISSIONS' THEN pr.pc_commission_id END AS commission_id,

                CASE
                    WHEN pr.origin = 'PRICE_COMMISSIONS' THEN pr.pc_commission_type
                    WHEN pr.origin = 'SELLER' THEN
                        CASE WHEN pr.s_commission_type = 'FIXED' THEN 'FIXED' ELSE 'PERCENT' END
                END AS commission_type,

                CASE
                    WHEN pr.origin = 'PRICE_COMMISSIONS' THEN pr.pc_percent_value
                    WHEN pr.origin = 'SELLER' AND pr.s_commission_type <> 'FIXED' THEN pr.s_commission_value
                    WHEN pr.origin = 'SELLER' THEN 0
                END AS percent_value,

                CASE
                    WHEN pr.origin = 'PRICE_COMMISSIONS' THEN pr.pc_fixed_value
                    WHEN pr.origin = 'SELLER' AND pr.s_commission_type = 'FIXED' THEN pr.s_commission_value
                    WHEN pr.origin = 'SELLER' THEN 0
                END AS fixed_value,

                pr.item_total,
                pr.quantity
            FROM pick_rule pr
        )

        UPDATE ${TB_SCI} sci
           SET commission_id     = c.commission_id,
               commission_type   = COALESCE(c.commission_type, sci.commission_type),
               percent_value     = COALESCE(c.percent_value, 0),
               fixed_value       = COALESCE(c.fixed_value, 0),
               commission_source = c.origin,
               item_commission   = CASE
                    WHEN c.commission_type = 'PERCENT'
                        THEN ROUND((COALESCE(c.item_total, 0) * COALESCE(c.percent_value, 0) / 100.0)::numeric, 4)
                    WHEN c.commission_type = 'FIXED'
                        THEN ROUND((COALESCE(c.quantity, 0) * COALESCE(c.fixed_value, 0))::numeric, 4)
                    ELSE 0
               END,
               updated_at        = NOW()
          FROM calc c
         WHERE c.sales_commission_invoice_id = sci.sales_commission_invoice_id
           AND (
                 c.origin IS NOT NULL
                 -- Sem regra: só zera no "Recalcular tudo" (onlyMissing = false)
                 OR $2::boolean = false
           )
    `;

    const res = await pool.query(sql, [source, !!onlyMissing]);

    return {
        ok: true,
        source,
        updated: res.rowCount || 0,
    };
}
