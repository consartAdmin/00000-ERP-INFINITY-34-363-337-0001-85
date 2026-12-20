// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesAnalytics.sources.js — Todas as vendas numa forma só          ║
// ║                                                                    ║
// ║ Tipos de venda (sale_kind):                                        ║
// ║  NFE          NF-e emitida (invoicesIssued), sem cancelada/         ║
// ║               rejeitada/homologação; itens do pedido ou orçamento  ║
// ║  VENDA_DIRETA orçamento finalizado como Venda Direta (sem NF-e)    ║
// ║  NFCE         venda do PDV (pdvSales FECHADA) com NFC-e AUTORIZADA ║
// ║               fora de homologação                                  ║
// ║  CUPOM        venda do PDV com "Cupom sem valor fiscal"            ║
// ║                                                                    ║
// ║ salesCtes({ withPdv }) devolve os CTEs (sem o WITH):               ║
// ║  sales_docs    doc_key, sale_kind, doc_date, total, customer_key,  ║
// ║                customer_label, customer_state                      ║
// ║  sales_items_f itens já filtrados pela categoria: doc_key,         ║
// ║                doc_date, product_code, description, quantity,      ║
// ║                item_total, manufacturer_ref, category_name         ║
// ║  doc_values    sales_docs + value (total do documento, ou só dos   ║
// ║                itens da categoria filtrada)                        ║
// ║ Parâmetros fixos: $1 status excluídos, $2 UF, $3 categoria,        ║
// ║                   $4 data inicial, $5 data final.                  ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import {
  TB_INVOICES,
  TB_ORDERS,
  TB_ORDER_ITEMS,
  TB_BUDGETS,
  TB_BUDGET_ITEMS,
  TB_PRODUCTS,
  TB_PRODUCT_GROUPS,
  TB_CUSTOMERS,
  TB_PDV_SALES,
  TB_PDV_SALES_ITEMS,
  NFE_EXCLUDED_STATUSES,
} from './salesAnalytics.constants.js';

export const SALE_KINDS = Object.freeze([
  { kind: 'NFE', label: 'NF-e' },
  { kind: 'NFCE', label: 'NFC-e' },
  { kind: 'VENDA_DIRETA', label: 'Venda Direta' },
  { kind: 'CUPOM', label: 'Cupom sem valor fiscal' },
]);

let pdvAvailable = null;

// O PDV (pdvSales/pdvSalesItems) só existe nas bases que usam o Consart Starter.
export async function hasPdvSales() {
  if (pdvAvailable !== null) return pdvAvailable;
  try {
    const { rows } = await pool.query(`
      SELECT
        to_regclass('public."pdvSales"') IS NOT NULL
        AND to_regclass('public."pdvSalesItems"') IS NOT NULL
        AND (
          SELECT COUNT(*) FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'pdvSales'
             AND column_name IN ('nfce_status', 'nfce_environment', 'status', 'total', 'sold_at', 'customer_doc')
        ) = 6 AS ok
    `);
    pdvAvailable = rows[0]?.ok === true;
  } catch {
    pdvAvailable = false;
  }
  return pdvAvailable;
}

const DIRECT_SALE_AT = `COALESCE(to_jsonb(b) ->> 'direct_sale_at', to_jsonb(b) ->> 'updated_at')`;

function pdvDocsSql() {
  return `
      UNION ALL

      SELECT
        'PDV:' || s.sale_id::text AS doc_key,
        CASE WHEN s.nfce_status = 'SEM_VALOR_FISCAL' THEN 'CUPOM' ELSE 'NFCE' END AS sale_kind,
        COALESCE(s.sold_at, s.created_at)::date AS doc_date,
        COALESCE(
          s.total,
          (SELECT SUM(COALESCE(x.total, 0)) FROM ${TB_PDV_SALES_ITEMS} x WHERE x.sale_id = s.sale_id),
          0
        )::numeric AS total,
        NULL::bigint AS order_id,
        NULL::bigint AS budget_id,
        s.sale_id::text AS pdv_sale_id,
        COALESCE(
          pc.customer_id::text,
          NULLIF(regexp_replace(COALESCE(s.customer_doc, ''), '[^0-9]', '', 'g'), ''),
          'CONSUMIDOR-FINAL'
        ) AS customer_key,
        COALESCE(
          NULLIF(TRIM(s.customer_name), ''),
          NULLIF(TRIM(pc.legal_name), ''),
          NULLIF(TRIM(pc.trade_name), ''),
          'CONSUMIDOR FINAL'
        ) AS customer_label,
        UPPER(COALESCE(pc.state, '')) AS customer_state
      FROM ${TB_PDV_SALES} s
      LEFT JOIN LATERAL (
        SELECT c.customer_id, c.legal_name, c.trade_name, c.state
          FROM ${TB_CUSTOMERS} c
         WHERE length(regexp_replace(COALESCE(s.customer_doc, ''), '[^0-9]', '', 'g')) >= 11
           AND regexp_replace(COALESCE(c.tax_id::text, ''), '[^0-9]', '', 'g')
             = regexp_replace(s.customer_doc, '[^0-9]', '', 'g')
         ORDER BY c.customer_id
         LIMIT 1
      ) pc ON TRUE
      WHERE s.status = 'FECHADA'
        AND s.nfce_status IN ('AUTORIZADA', 'SEM_VALOR_FISCAL')
        AND COALESCE(s.nfce_environment, '') !~* '(homolog|sandbox)'
        AND COALESCE(s.sold_at, s.created_at) >= $4::date
        AND COALESCE(s.sold_at, s.created_at) < ($5::date + INTERVAL '1 day')`;
}

function pdvItemsSql() {
  return `
      UNION ALL

      SELECT
        d.doc_key,
        d.doc_date,
        si.product_code::text,
        si.description::text,
        COALESCE(si.quantity, 0)::numeric,
        COALESCE(
          si.total,
          COALESCE(si.quantity, 0) * COALESCE(si.unit_price, 0) - COALESCE(si.discount, 0)
        )::numeric
      FROM sales_docs d
      JOIN ${TB_PDV_SALES_ITEMS} si ON si.sale_id::text = d.pdv_sale_id
      WHERE d.sale_kind IN ('NFCE', 'CUPOM')`;
}

export function salesCtes({ withPdv = false } = {}) {
  return `
    all_docs AS (
      SELECT
        'NFE:' || ii.invoice_id::text AS doc_key,
        'NFE' AS sale_kind,
        ii.issued_date::date AS doc_date,
        COALESCE(ii.total_amount, 0)::numeric AS total,
        ii.order_id::bigint AS order_id,
        ii.budget_id::bigint AS budget_id,
        NULL::text AS pdv_sale_id,
        COALESCE(
          COALESCE(o.customer_id, b.customer_id)::text,
          NULLIF(TRIM(ii.customer_tax_id), ''),
          'INVOICE-' || ii.invoice_id::text
        ) AS customer_key,
        COALESCE(
          NULLIF(TRIM(ii.customer_name), ''),
          NULLIF(TRIM(c.legal_name), ''),
          NULLIF(TRIM(c.trade_name), ''),
          'CLIENTE NÃO INFORMADO'
        ) AS customer_label,
        UPPER(COALESCE(c.state, '')) AS customer_state
      FROM ${TB_INVOICES} ii
      LEFT JOIN ${TB_ORDERS} o ON o.order_id = ii.order_id
      LEFT JOIN ${TB_BUDGETS} b ON b.budget_id = ii.budget_id
      LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = COALESCE(o.customer_id, b.customer_id)
      WHERE ii.issued_date IS NOT NULL
        AND ii.issued_date >= $4::date
        AND ii.issued_date < ($5::date + INTERVAL '1 day')
        AND ii.cancelled_at IS NULL
        -- NF-e de homologação (teste, sem valor fiscal) não é venda
        AND COALESCE(ii.nfe_environment, '') !~* '(homolog|sandbox)'
        AND UPPER(COALESCE(ii.nfe_status, '')) <> ALL($1::text[])

      UNION ALL

      -- Venda Direta: dia da finalização no horário de Brasília
      SELECT
        'VD:' || b.budget_id::text,
        'VENDA_DIRETA',
        ((${DIRECT_SALE_AT})::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date,
        COALESCE(b.total_amount, 0)::numeric,
        NULL::bigint,
        b.budget_id::bigint,
        NULL::text,
        COALESCE(b.customer_id::text, 'VD-' || b.budget_id::text),
        COALESCE(
          NULLIF(TRIM(to_jsonb(b) ->> 'customer_name'), ''),
          NULLIF(TRIM(c.legal_name), ''),
          NULLIF(TRIM(c.trade_name), ''),
          'CLIENTE NÃO INFORMADO'
        ),
        UPPER(COALESCE(c.state, ''))
      FROM ${TB_BUDGETS} b
      LEFT JOIN ${TB_CUSTOMERS} c ON c.customer_id = b.customer_id
      WHERE UPPER(TRIM(COALESCE(b.status::text, ''))) = 'VENDA_DIRETA'
        AND (${DIRECT_SALE_AT}) IS NOT NULL
        ${withPdv ? pdvDocsSql() : ''}
    ),

    sales_docs AS (
      SELECT *
      FROM all_docs
      WHERE doc_date >= $4::date
        AND doc_date <= $5::date
        AND ($2::text = '' OR customer_state = $2)
    ),

    sales_items AS (
      -- NF-e do pedido: itens do pedido
      SELECT
        d.doc_key,
        d.doc_date,
        oi.product_code::text AS product_code,
        oi.description::text AS description,
        COALESCE(oi.quantity, 0)::numeric AS quantity,
        (COALESCE(oi.quantity, 0) * COALESCE(oi.unit_price, 0) - COALESCE(oi.discount_value, 0))::numeric AS item_total
      FROM sales_docs d
      JOIN ${TB_ORDER_ITEMS} oi ON oi.order_id = d.order_id
      WHERE d.sale_kind = 'NFE'

      UNION ALL

      -- NF-e do orçamento e Venda Direta: itens do orçamento
      SELECT
        d.doc_key,
        d.doc_date,
        bi.product_code::text,
        bi.description::text,
        COALESCE(bi.quantity, 0)::numeric,
        (COALESCE(bi.quantity, 0) * COALESCE(bi.unit_price, 0) - COALESCE(bi.discount_value, 0))::numeric
      FROM sales_docs d
      JOIN ${TB_BUDGET_ITEMS} bi ON bi.budget_id = d.budget_id
      WHERE d.sale_kind = 'VENDA_DIRETA'
         OR (d.sale_kind = 'NFE' AND d.order_id IS NULL)
      ${withPdv ? pdvItemsSql() : ''}
    ),

    sales_items_f AS (
      SELECT
        si.*,
        p.manufacturer_ref,
        COALESCE(pg.name::text, 'SEM CATEGORIA') AS category_name
      FROM sales_items si
      LEFT JOIN ${TB_PRODUCTS} p ON p.product_code = si.product_code
      LEFT JOIN ${TB_PRODUCT_GROUPS} pg ON pg.product_group_id = p.product_group_id
      WHERE $3::text = ''
         OR LOWER(COALESCE(pg.name::text, '')) = LOWER($3)
    ),

    doc_values AS (
      SELECT
        d.*,
        CASE
          WHEN $3::text = '' THEN d.total
          ELSE COALESCE((SELECT SUM(f.item_total) FROM sales_items_f f WHERE f.doc_key = d.doc_key), 0)
        END::numeric AS value
      FROM sales_docs d
      WHERE $3::text = ''
         OR EXISTS (SELECT 1 FROM sales_items_f f WHERE f.doc_key = d.doc_key)
    )
  `;
}

/** Monta e roda uma consulta sobre os CTEs de vendas. */
export async function querySales(filters, selectSql) {
  const withPdv = await hasPdvSales();
  const sql = `WITH ${salesCtes({ withPdv })} ${selectSql}`;
  const { rows } = await pool.query(sql, [
    NFE_EXCLUDED_STATUSES,
    filters.state || '',
    filters.category || '',
    filters.startDate,
    filters.endDate,
  ]);
  return rows;
}
