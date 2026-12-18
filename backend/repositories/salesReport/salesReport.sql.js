// ╔════════════════════════════════════════════════════════════════════╗
// ║ salesReport.sql.js — Fragmentos SQL (custo, FROM, itens, WHERE)    ║
// ╚════════════════════════════════════════════════════════════════════╝

import {
  TB_INVOICES,
  TB_ORDERS,
  TB_ORDER_ITEMS,
  TB_BUDGET_ITEMS,
  TB_BUDGETS,
  TB_SELLER_BY_BUDGETS,
  TB_NFE_STATUS_MAP,
  TB_CUSTOMERS,
  TB_IMPORTED_ITEMS,
  NFE_VALIDAS,
  NFE_EXCLUIR,
  SALE_KIND_FILTERS,
} from './salesReport.constants.js';

import {
  ensureImportedItemsTable,
  syncImportedItems,
} from '../invoicesIssued/importedItems.repository.js';

/*
 * Documentos de venda do relatório, numa forma só (alias "ii"):
 *  - NF-es de public."invoicesIssued" (sale_kind NFE, ou NFE_ANTIGA quando
 *    source_type = IMPORTED: notas do sistema anterior, sem pedido/orçamento;
 *    cliente ligado ao cadastro pelo CPF/CNPJ);
 *  - orçamentos finalizados como Venda Direta (sale_kind VENDA_DIRETA, sem
 *    NF-e): invoice_id = -budget_id para não colidir com as notas, data =
 *    dia da Venda Direta no horário de Brasília.
 * Colunas lidas por to_jsonb para tolerar bancos sem alguma coluna opcional.
 */
export const SALES_DOCS_SQL = `
  (
    SELECT
      inv.invoice_id::bigint AS invoice_id,
      inv.order_id::bigint AS order_id,
      inv.budget_id::bigint AS budget_id,
      inv.source_type::text AS source_type,
      CASE
        WHEN UPPER(COALESCE(inv.source_type::text, '')) = 'IMPORTED' THEN 'NFE_ANTIGA'
        ELSE 'NFE'
      END AS sale_kind,
      inv.nfe_number::bigint AS nfe_number,
      inv.nfe_key::text AS nfe_key,
      (to_jsonb(inv) ->> 'nfe_status') AS nfe_status,
      NULLIF(to_jsonb(inv) ->> 'nfe_status_id', '')::int AS nfe_status_id,
      (to_jsonb(inv) ->> 'nfe_protocol') AS nfe_protocol,
      (to_jsonb(inv) ->> 'nfe_environment') AS nfe_environment,
      (to_jsonb(inv) ->> 'issued_at') AS issued_at,
      (to_jsonb(inv) ->> 'issued_date') AS issued_date,
      (to_jsonb(inv) ->> 'cancelled_at') AS cancelled_at,
      inv.total_amount::numeric AS total_amount,
      (to_jsonb(inv) ->> 'customer_name') AS customer_name,
      (to_jsonb(inv) ->> 'customer_tax_id') AS customer_tax_id,
      CASE
        WHEN UPPER(COALESCE(inv.source_type::text, '')) = 'IMPORTED'
         AND length(regexp_replace(COALESCE(to_jsonb(inv) ->> 'customer_tax_id', ''), '[^0-9]', '', 'g')) >= 11
        THEN (
          SELECT MIN(c.customer_id)::bigint
          FROM ${TB_CUSTOMERS} c
          WHERE regexp_replace(COALESCE(c.tax_id::text, ''), '[^0-9]', '', 'g')
              = regexp_replace(to_jsonb(inv) ->> 'customer_tax_id', '[^0-9]', '', 'g')
        )
      END AS customer_id
    FROM ${TB_INVOICES} inv

    UNION ALL

    SELECT
      (-vd.budget_id)::bigint AS invoice_id,
      NULL::bigint AS order_id,
      vd.budget_id::bigint AS budget_id,
      'VENDA_DIRETA' AS source_type,
      'VENDA_DIRETA' AS sale_kind,
      NULL::bigint AS nfe_number,
      NULL::text AS nfe_key,
      'VENDA_DIRETA' AS nfe_status,
      NULL::int AS nfe_status_id,
      NULL::text AS nfe_protocol,
      'producao' AS nfe_environment,
      COALESCE(to_jsonb(vd) ->> 'direct_sale_at', to_jsonb(vd) ->> 'updated_at') AS issued_at,
      (
        COALESCE(to_jsonb(vd) ->> 'direct_sale_at', to_jsonb(vd) ->> 'updated_at')::timestamptz
        AT TIME ZONE 'America/Sao_Paulo'
      )::date::text AS issued_date,
      NULL::text AS cancelled_at,
      COALESCE(vd.total_amount, 0)::numeric AS total_amount,
      (to_jsonb(vd) ->> 'customer_name') AS customer_name,
      (to_jsonb(vd) ->> 'customer_tax_id') AS customer_tax_id,
      NULLIF(to_jsonb(vd) ->> 'customer_id', '')::bigint AS customer_id
    FROM ${TB_BUDGETS} vd
    WHERE UPPER(TRIM(COALESCE(vd.status::text, ''))) = 'VENDA_DIRETA'
  )
`;

/** Nome do cliente / id do cliente para qualquer tipo de venda. */
export const CUSTOMER_ID_SQL = 'COALESCE(o.customer_id, b.customer_id, ii.customer_id)';
export const CUSTOMER_NAME_SQL = `COALESCE(o.customer_name, b.customer_name, ii.customer_name, '')`;

/**
 * Antes de consultar: garante a tabela de itens das NF-es antigas e lê os
 * itens dos XMLs importados que ainda não foram lidos. Uma falha na leitura
 * não derruba o relatório (as notas aparecem, só sem os itens).
 */
export async function prepareSalesSources() {
  try {
    await syncImportedItems();
  } catch (err) {
    console.error('[salesReport][itens NF-e antigas]', err?.message || err);
    await ensureImportedItemsTable();
  }
}

export const UNIT_FACTOR_SQL = `
  COALESCE(NULLIF(oi.conversion_factor, 0), 1)
`;

export const NFE_STATUS_SQL = `
  UPPER(TRIM(COALESCE(
    nsm.code,
    to_jsonb(ii) ->> 'nfe_status',
    to_jsonb(ii) ->> 'nfe_status_code',
    to_jsonb(ii) ->> 'status',
    ''
  )))
`;

export const ISSUED_DATE_SQL = `
  COALESCE(
    NULLIF(to_jsonb(ii) ->> 'issued_date', '')::date,
    NULLIF(to_jsonb(ii) ->> 'issued_at', '')::timestamptz::date
  )
`;

export function normalizeCostMode(value) {
  return value === 'saleDay' ? 'saleDay' : 'current';
}

export function costUnitPerItemSql(costMode = 'current') {
  if (normalizeCostMode(costMode) === 'saleDay') {
    return `
      COALESCE(
        CASE
          WHEN COALESCE(to_jsonb(oi) ->> 'cost_price_at_sale', '')
            ~ '^-?[0-9]+([.][0-9]+)?$'
          THEN (to_jsonb(oi) ->> 'cost_price_at_sale')::numeric
          ELSE NULL
        END,
        p.cost_price * ${UNIT_FACTOR_SQL},
        0
      )
    `;
  }

  return `COALESCE(p.cost_price * ${UNIT_FACTOR_SQL}, 0)`;
}

export function baseFrom() {
  return `
    FROM ${SALES_DOCS_SQL} ii
    LEFT JOIN ${TB_ORDERS} o
      ON o.order_id = ii.order_id
    LEFT JOIN ${TB_BUDGETS} b
      ON b.budget_id = COALESCE(ii.budget_id, o.budget_id)
    LEFT JOIN ${TB_NFE_STATUS_MAP} nsm
      ON nsm.nfe_status_id = ii.nfe_status_id
  `;
}

export function invoiceItemsLateral(invoiceAlias = 'ii', joinType = 'JOIN') {
  return `
    ${joinType} LATERAL (
      SELECT
        oi_order.product_code,
        oi_order.description,
        oi_order.unit_code,
        oi_order.conversion_factor,
        oi_order.quantity,
        oi_order.unit_price,
        oi_order.discount_value,
        to_jsonb(oi_order) ->> 'cost_price_at_sale' AS cost_price_at_sale
      FROM ${TB_ORDER_ITEMS} oi_order
      WHERE oi_order.order_id = ${invoiceAlias}.order_id

      UNION ALL

      SELECT
        bi.product_code,
        bi.description,
        bi.unit_code,
        bi.conversion_factor,
        bi.quantity,
        bi.unit_price,
        bi.discount_value,
        to_jsonb(bi) ->> 'cost_price_at_sale' AS cost_price_at_sale
      FROM ${TB_BUDGET_ITEMS} bi
      WHERE bi.budget_id = ${invoiceAlias}.budget_id

      UNION ALL

      -- NF-e antiga: itens lidos do XML importado (custo = cadastro atual)
      SELECT
        COALESCE(imp.product_code, imp.xml_product_code),
        imp.description,
        imp.unit_code,
        1::numeric,
        imp.quantity,
        imp.unit_price,
        imp.discount_value,
        NULL::text
      FROM ${TB_IMPORTED_ITEMS} imp
      WHERE ${invoiceAlias}.sale_kind = 'NFE_ANTIGA'
        AND imp.invoice_id = ${invoiceAlias}.invoice_id
    ) oi ON TRUE
  `;
}

export function buildWhere(filters = {}) {
  const where = [
    // NF-e do sistema vem de pedido/orçamento; NF-e antiga (importada) não tem.
    `(ii.order_id IS NOT NULL OR ii.budget_id IS NOT NULL OR ii.sale_kind = 'NFE_ANTIGA')`,
    `${ISSUED_DATE_SQL} IS NOT NULL`,
    `NULLIF(to_jsonb(ii) ->> 'cancelled_at', '') IS NULL`,
    // NF-e de homologação (teste, sem valor fiscal) não é venda
    `COALESCE(to_jsonb(ii) ->> 'nfe_environment', '') !~* '(homolog|sandbox)'`,
  ];
  const params = [];

  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  const validParam = addParam(NFE_VALIDAS);
  const excludedParam = addParam(NFE_EXCLUIR);

  // Algumas versões da invoicesIssued guardam apenas nfe_status_id.
  // Nesses casos, uma chave/protocolo presente e ausência de cancelamento
  // identificam a NF-e fiscalmente emitida sem depender do texto do status.
  where.push(`(
    ii.sale_kind = 'VENDA_DIRETA'
    OR COALESCE(nsm.is_authorized, false) = true
    OR ${NFE_STATUS_SQL} = ANY(${validParam}::text[])
    OR (
      ${NFE_STATUS_SQL} = ''
      AND COALESCE(
        NULLIF(to_jsonb(ii) ->> 'nfe_key', ''),
        NULLIF(to_jsonb(ii) ->> 'access_key', ''),
        NULLIF(to_jsonb(ii) ->> 'nfe_protocol', ''),
        NULLIF(to_jsonb(ii) ->> 'protocol', '')
      ) IS NOT NULL
    )
  )`);
  where.push(`${NFE_STATUS_SQL} <> ALL(${excludedParam}::text[])`);

  if (filters.dateStart) {
    where.push(`${ISSUED_DATE_SQL} >= ${addParam(filters.dateStart)}::date`);
  }

  if (filters.dateEnd) {
    where.push(`${ISSUED_DATE_SQL} <= ${addParam(filters.dateEnd)}::date`);
  }

  if (filters.customerId) {
    where.push(`${CUSTOMER_ID_SQL} = ${addParam(filters.customerId)}::int`);
  }

  const kinds = SALE_KIND_FILTERS[filters.saleKind];
  if (kinds) {
    where.push(`ii.sale_kind = ANY(${addParam(kinds)}::text[])`);
  }

  if (filters.sellerId) {
    const sellerParam = addParam(filters.sellerId);
    where.push(`
      COALESCE(
        NULLIF(regexp_replace(b.seller_id::text, '[^0-9]', '', 'g'), '')::int,
        (
          SELECT NULLIF(
            regexp_replace(sb.seller_id::text, '[^0-9]', '', 'g'),
            '',
            'g'
          )::int
          FROM ${TB_SELLER_BY_BUDGETS} sb
          WHERE sb.budget_id = b.budget_id
            AND COALESCE(sb.active, true) = true
          ORDER BY sb.seller_id
          LIMIT 1
        )
      ) = ${sellerParam}::int
    `);
  }

  return {
    whereSql: `WHERE ${where.join('\n AND ')}`,
    params,
  };
}

export function buildProductWhere(filters = {}, params = []) {
  if (!filters.productId) {
    return { productWhereSql: '', params };
  }

  const value = `%${String(filters.productId).trim()}%`;
  params.push(value);
  const placeholder = `$${params.length}`;

  return {
    productWhereSql: `
      AND (
        oi.product_code::text ILIKE ${placeholder}
        OR COALESCE(oi.description, p.description, '') ILIKE ${placeholder}
      )
    `,
    params,
  };
}
