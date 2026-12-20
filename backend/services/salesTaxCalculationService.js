// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: salesTaxCalculationService.js                                  ║
// ║ MODULE: SALES TAX CALCULATION                                        ║
// ║ CONSART ERP                                                          ║
// ║ SERVICE / FISCAL ENGINE                                              ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import pool from '../config/db.js';


/* ======================================================================
   TABLES
   ====================================================================== */

const TABLE_ORDERS = 'orders';
const ALIAS_ORDERS = 'o';

const TABLE_ORDER_ITEMS = 'ordersItems';
const ALIAS_ORDER_ITEMS = 'oi';

const TABLE_PRODUCTS = 'products';
const ALIAS_PRODUCTS = 'p';

const TABLE_PRODUCTS_FISCAL = 'productsFiscalV2';
const ALIAS_PRODUCTS_FISCAL = 'pf';

const TABLE_FISCAL_CLASSIFICATION = 'fiscalClassificationV2';
const ALIAS_FISCAL_CLASSIFICATION = 'fc';

const TABLE_FISCAL_PROFILE = 'fiscalProfileV2';
const ALIAS_FISCAL_PROFILE = 'fp';

const TABLE_TAX_CALC = 'salesTaxCalculations';
const ALIAS_TAX_CALC = 'stc';

const TABLE_TAX_CALC_ITEMS = 'salesTaxCalculationItems';
const ALIAS_TAX_CALC_ITEMS = 'stci';

const TABLE_TAX_RECON = 'salesTaxReconciliation';
const ALIAS_TAX_RECON = 'str';


/* ======================================================================
   HELPERS
   ====================================================================== */

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((toNumber(value) + Number.EPSILON) * factor) / factor;
}

function pct(value) {
  return toNumber(value, 0) / 100;
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

function firstNumber(...values) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function getFederalIbptPercent(row) {
  const origem = Number(row.origem_mercadoria);
  const isImported = Number.isFinite(origem) && origem !== 0;

  if (isImported) {
    return firstNumber(row.ibpt_importado, row.ibpt_nacional, 0);
  }

  return firstNumber(row.ibpt_nacional, row.ibpt_importado, 0);
}

function computeAllocatedFreight(orderFreight, itemNetValue, totalNetItems) {
  if (orderFreight <= 0 || itemNetValue <= 0 || totalNetItems <= 0) return 0;
  return round((itemNetValue / totalNetItems) * orderFreight, 2);
}

function computeTaxRates(row) {
  return {
    icmsRate: firstNumber(
      row.aliquota_icms,
      row.icms_rate,
      row.fp_icms_rate,
      0
    ),
    pisRate: firstNumber(
      row.pis_aliquota,
      row.pis_rate,
      row.fp_pis_rate,
      0
    ),
    cofinsRate: firstNumber(
      row.cofins_aliquota,
      row.cofins_rate,
      row.fp_cofins_rate,
      0
    ),
    ipiRate: firstNumber(
      row.ipi_aliquota,
      0
    ),
    fcpRate: firstNumber(
      row.aliquota_fcp,
      0
    ),
    reducaoBc: firstNumber(
      row.reducao_bc,
      0
    )
  };
}

function computeGrossAndNet(row) {
  const quantity = toNumber(row.quantity, 0);
  const unitPrice = toNumber(row.unit_price, 0);
  const discountValue = toNumber(row.discount_value, 0);

  const grossValue = round(quantity * unitPrice, 2);
  const netValue = round(grossValue - discountValue, 2);

  return {
    quantity,
    unitPrice,
    discountValue,
    grossValue,
    netValue
  };
}

function computeItemCalculation(row, orderFreight, totalNetItems) {
  const {
    quantity,
    unitPrice,
    discountValue,
    grossValue,
    netValue
  } = computeGrossAndNet(row);

  const freightAllocated = computeAllocatedFreight(orderFreight, netValue, totalNetItems);

  const {
    icmsRate,
    pisRate,
    cofinsRate,
    ipiRate,
    fcpRate,
    reducaoBc
  } = computeTaxRates(row);

  const icmsBase = round(netValue * (1 - pct(reducaoBc)), 2);
  const icmsValue = round(icmsBase * pct(icmsRate), 2);

  const pisBase = round(netValue, 2);
  const pisValue = round(pisBase * pct(pisRate), 2);

  const cofinsBase = round(netValue, 2);
  const cofinsValue = round(cofinsBase * pct(cofinsRate), 2);

  const ipiBase = round(netValue, 2);
  const ipiValue = round(ipiBase * pct(ipiRate), 2);

  const fcpValue = round(netValue * pct(fcpRate), 2);

  const federalIbpt = getFederalIbptPercent(row);
  const stateIbpt = firstNumber(row.ibpt_estadual, 0);
  const municipalIbpt = firstNumber(row.ibpt_municipal, 0);
  const estimatedTaxPercent = federalIbpt + stateIbpt + municipalIbpt;
  const estimatedTaxBurden = round(netValue * pct(estimatedTaxPercent), 2);

  const costPriceAtSale = firstNumber(row.cost_price_at_sale, row.product_cost_price, 0);
  const costTotal = round(quantity * costPriceAtSale, 2);

  const grossProfitValue = round(
    netValue - costTotal - icmsValue - pisValue - cofinsValue - ipiValue - fcpValue,
    2
  );

  const grossMarginPercent = netValue > 0
    ? round((grossProfitValue / netValue) * 100, 4)
    : 0;

  return {
    quantity,
    unitPrice,
    discountValue,
    grossValue,
    netValue,
    freightAllocated,
    costPriceAtSale,
    costTotal,
    icmsRate,
    icmsBase,
    icmsValue,
    pisRate,
    pisBase,
    pisValue,
    cofinsRate,
    cofinsBase,
    cofinsValue,
    ipiRate,
    ipiBase,
    ipiValue,
    fcpRate,
    fcpValue,
    estimatedTaxBurden,
    grossProfitValue,
    grossMarginPercent
  };
}


/* ======================================================================
   FETCH SOURCE DATA
   ====================================================================== */

export async function fetchOrderFiscalData(orderId, client = pool) {
  /*
   * Itens atuais ficam em "ordersItems" (product_code / unit_code, sem custo
   * gravado) e o cadastro fiscal em productsFiscalV2 → fiscalClassificationV2
   * → fiscalProfileV2. Os aliases mantêm os nomes que o cálculo já usa
   * (sku, unit, cost_price_at_sale, icms_rate, ...).
   * Número e frete do pedido via to_jsonb/ordersShipping para não quebrar
   * se a coluna não existir no banco.
   */
  const sql = `
    SELECT
      ${ALIAS_ORDERS}.order_id,
      COALESCE(NULLIF(to_jsonb(${ALIAS_ORDERS})->>'number', ''), ${ALIAS_ORDERS}.order_id::text) AS number,
      ${ALIAS_ORDERS}.issue_date,
      ${ALIAS_ORDERS}.customer_id,
      ${ALIAS_ORDERS}.customer_name,
      ${ALIAS_ORDERS}.price_id,
      COALESCE(
        NULLIF(to_jsonb(${ALIAS_ORDERS})->>'freight_value', '')::numeric,
        (SELECT SUM(COALESCE(os.freight_value, 0))
           FROM "ordersShipping" os
          WHERE os.order_id = ${ALIAS_ORDERS}.order_id),
        0
      ) AS freight_value,

      ${ALIAS_ORDER_ITEMS}.order_item_id,
      ${ALIAS_ORDER_ITEMS}.product_code AS sku,
      ${ALIAS_ORDER_ITEMS}.description,
      ${ALIAS_ORDER_ITEMS}.quantity,
      ${ALIAS_ORDER_ITEMS}.unit_code AS unit,
      ${ALIAS_ORDER_ITEMS}.unit_price,
      ${ALIAS_ORDER_ITEMS}.discount_value,
      (${ALIAS_PRODUCTS}.cost_price * COALESCE(NULLIF(${ALIAS_ORDER_ITEMS}.conversion_factor, 0), 1)) AS cost_price_at_sale,
      ${ALIAS_ORDER_ITEMS}.price_id AS order_item_price_id,

      ${ALIAS_PRODUCTS}.product_id,
      ${ALIAS_PRODUCTS}.product_code,
      ${ALIAS_PRODUCTS}.description AS product_description,
      ${ALIAS_PRODUCTS}.cost_price AS product_cost_price,

      ${ALIAS_PRODUCTS_FISCAL}.products_fiscal_id AS pf_products_fiscal_id,
      ${ALIAS_PRODUCTS_FISCAL}.fiscal_classification_id,
      ${ALIAS_FISCAL_CLASSIFICATION}.fiscal_profile_id,

      ${ALIAS_FISCAL_CLASSIFICATION}.classification_name,
      ${ALIAS_FISCAL_CLASSIFICATION}.description AS fc_description,
      ${ALIAS_FISCAL_CLASSIFICATION}.ncm_code,
      ${ALIAS_FISCAL_CLASSIFICATION}.ncm_description,
      ${ALIAS_FISCAL_CLASSIFICATION}.cest_code,
      ${ALIAS_FISCAL_CLASSIFICATION}.cest_description,

      ${ALIAS_FISCAL_PROFILE}.profile_name,
      ${ALIAS_FISCAL_PROFILE}.description AS fp_description,
      ${ALIAS_FISCAL_PROFILE}.cfop_exit,
      ${ALIAS_FISCAL_PROFILE}.origin_code,
      ${ALIAS_FISCAL_PROFILE}.origin_code AS origem_mercadoria,
      ${ALIAS_FISCAL_PROFILE}.icms_cst,
      ${ALIAS_FISCAL_PROFILE}.icms_rate,
      (100 - COALESCE(${ALIAS_FISCAL_PROFILE}.icms_base_pct, 100)) AS reducao_bc,
      ${ALIAS_FISCAL_PROFILE}.pis_cst,
      ${ALIAS_FISCAL_PROFILE}.pis_rate,
      ${ALIAS_FISCAL_PROFILE}.cofins_cst,
      ${ALIAS_FISCAL_PROFILE}.cofins_rate,
      ${ALIAS_FISCAL_PROFILE}.ipi_rate AS ipi_aliquota,
      ${ALIAS_FISCAL_PROFILE}.benefit_code AS fp_benefit_code

    FROM "${TABLE_ORDERS}" ${ALIAS_ORDERS}

    JOIN "${TABLE_ORDER_ITEMS}" ${ALIAS_ORDER_ITEMS}
      ON ${ALIAS_ORDER_ITEMS}.order_id = ${ALIAS_ORDERS}.order_id

    LEFT JOIN "${TABLE_PRODUCTS}" ${ALIAS_PRODUCTS}
      ON TRIM(${ALIAS_PRODUCTS}.product_code) = TRIM(${ALIAS_ORDER_ITEMS}.product_code)

    LEFT JOIN LATERAL (
      SELECT x.products_fiscal_id, x.fiscal_classification_id
        FROM "${TABLE_PRODUCTS_FISCAL}" x
       WHERE TRIM(x.product_code::text) = TRIM(${ALIAS_ORDER_ITEMS}.product_code::text)
         AND x.is_current = true
         AND x.is_active = true
       ORDER BY x.products_fiscal_id DESC
       LIMIT 1
    ) ${ALIAS_PRODUCTS_FISCAL} ON true

    LEFT JOIN "${TABLE_FISCAL_CLASSIFICATION}" ${ALIAS_FISCAL_CLASSIFICATION}
      ON ${ALIAS_FISCAL_CLASSIFICATION}.fiscal_classification_id = ${ALIAS_PRODUCTS_FISCAL}.fiscal_classification_id

    LEFT JOIN "${TABLE_FISCAL_PROFILE}" ${ALIAS_FISCAL_PROFILE}
      ON ${ALIAS_FISCAL_PROFILE}.fiscal_profile_id = ${ALIAS_FISCAL_CLASSIFICATION}.fiscal_profile_id

    WHERE ${ALIAS_ORDERS}.order_id = $1
    ORDER BY ${ALIAS_ORDER_ITEMS}.order_item_id ASC
  `;

  const { rows } = await client.query(sql, [orderId]);
  return rows;
}


/* ======================================================================
   CLEAN PREVIOUS CALCULATION
   ====================================================================== */

export async function deletePreviousCalculationByOrder(orderId, client = pool) {
  const findSql = `
    SELECT ${ALIAS_TAX_CALC}.sales_tax_calc_id
    FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
    WHERE ${ALIAS_TAX_CALC}.order_id = $1
    ORDER BY ${ALIAS_TAX_CALC}.sales_tax_calc_id DESC
  `;

  const previous = await client.query(findSql, [orderId]);

  if (!previous.rows.length) {
    return [];
  }

  const ids = previous.rows.map(row => row.sales_tax_calc_id);

  await client.query(
    `DELETE FROM "${TABLE_TAX_CALC}" WHERE order_id = $1`,
    [orderId]
  );

  await client.query(
    `DELETE FROM "${TABLE_TAX_RECON}" WHERE order_id = $1`,
    [orderId]
  );

  return ids;
}


/* ======================================================================
   INSERT HEADER
   ====================================================================== */

export async function insertSalesTaxCalculation(header, client = pool) {
  const sql = `
    INSERT INTO "${TABLE_TAX_CALC}" (
      reference_type,
      reference_id,
      order_id,
      order_number,
      issue_date,
      customer_id,
      customer_name,
      price_id,
      regime_type,
      gross_total,
      discount_total,
      net_total,
      freight_total,
      icms_total,
      pis_total,
      cofins_total,
      ipi_total,
      fcp_total,
      tax_burden_total,
      cost_total,
      gross_profit_total,
      margin_percent,
      status,
      notes
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,
      $10,$11,$12,$13,$14,$15,$16,$17,$18,
      $19,$20,$21,$22,$23,$24
    )
    RETURNING sales_tax_calc_id
  `;

  const params = [
    'ORDER',
    header.order_id,
    header.order_id,
    header.order_number,
    header.issue_date,
    header.customer_id,
    header.customer_name,
    header.price_id,
    'LUCRO_REAL',
    header.gross_total,
    header.discount_total,
    header.net_total,
    header.freight_total,
    header.icms_total,
    header.pis_total,
    header.cofins_total,
    header.ipi_total,
    header.fcp_total,
    header.tax_burden_total,
    header.cost_total,
    header.gross_profit_total,
    header.margin_percent,
    'CALCULATED',
    header.notes || null
  ];

  const { rows } = await client.query(sql, params);
  return rows[0];
}


/* ======================================================================
   INSERT ITEM
   ====================================================================== */

export async function insertSalesTaxCalculationItem(item, client = pool) {
  const sql = `
    INSERT INTO "${TABLE_TAX_CALC_ITEMS}" (
      sales_tax_calc_id,
      order_id,
      order_item_id,
      sku,
      description,
      quantity,
      unit,
      unit_price,
      gross_value,
      discount_value,
      net_value,
      freight_allocated,
      cost_price_at_sale,
      cost_total,
      products_fiscal_id,
      fiscal_profile_id,
      fiscal_classification_id,
      ncm_code,
      cest_code,
      cfop_exit,
      origin_code,
      icms_cst,
      icms_rate,
      icms_base,
      icms_value,
      pis_cst,
      pis_rate,
      pis_base,
      pis_value,
      cofins_cst,
      cofins_rate,
      cofins_base,
      cofins_value,
      ipi_cst,
      ipi_rate,
      ipi_base,
      ipi_value,
      fcp_rate,
      fcp_value,
      ibpt_nacional,
      ibpt_importado,
      ibpt_estadual,
      ibpt_municipal,
      estimated_tax_burden,
      gross_profit_value,
      gross_margin_percent
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
      $20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,
      $37,$38,$39,$40,$41,$42,$43,$44,$45,$46
    )
    RETURNING sales_tax_calc_item_id
  `;

  const params = [
    item.sales_tax_calc_id,
    item.order_id,
    item.order_item_id,
    item.sku,
    item.description,
    item.quantity,
    item.unit,
    item.unit_price,
    item.gross_value,
    item.discount_value,
    item.net_value,
    item.freight_allocated,
    item.cost_price_at_sale,
    item.cost_total,
    item.products_fiscal_id,
    item.fiscal_profile_id,
    item.fiscal_classification_id,
    item.ncm_code,
    item.cest_code,
    item.cfop_exit,
    item.origin_code,
    item.icms_cst,
    item.icms_rate,
    item.icms_base,
    item.icms_value,
    item.pis_cst,
    item.pis_rate,
    item.pis_base,
    item.pis_value,
    item.cofins_cst,
    item.cofins_rate,
    item.cofins_base,
    item.cofins_value,
    item.ipi_cst,
    item.ipi_rate,
    item.ipi_base,
    item.ipi_value,
    item.fcp_rate,
    item.fcp_value,
    item.ibpt_nacional,
    item.ibpt_importado,
    item.ibpt_estadual,
    item.ibpt_municipal,
    item.estimated_tax_burden,
    item.gross_profit_value,
    item.gross_margin_percent
  ];

  const { rows } = await client.query(sql, params);
  return rows[0];
}


/* ======================================================================
   INSERT RECONCILIATION
   ====================================================================== */

export async function insertSalesTaxReconciliation(data, client = pool) {
  const sql = `
    INSERT INTO "${TABLE_TAX_RECON}" (
      reference_type,
      reference_id,
      order_id,
      order_item_id,
      sku,
      divergence_type,
      expected_value,
      actual_value,
      difference_value,
      details,
      status
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    RETURNING reconciliation_id
  `;

  const params = [
    'ORDER',
    data.reference_id,
    data.order_id,
    data.order_item_id || null,
    data.sku || null,
    data.divergence_type,
    data.expected_value ?? null,
    data.actual_value ?? null,
    data.difference_value ?? null,
    data.details || null,
    data.status || 'OPEN'
  ];

  const { rows } = await client.query(sql, params);
  return rows[0];
}


/* ======================================================================
   BUILD RECONCILIATION ALERTS
   ====================================================================== */

function buildItemReconciliationAlerts(row, calc) {
  const alerts = [];

  if (!row.product_id) {
    alerts.push({
      divergence_type: 'PRODUCT_NOT_FOUND',
      details: `SKU ${row.sku} was not found in products table.`
    });
  }

  if (!row.products_fiscal_id && !row.pf_products_fiscal_id) {
    alerts.push({
      divergence_type: 'MISSING_PRODUCT_FISCAL',
      details: `SKU ${row.sku} has no productsFiscal linked.`
    });
  }

  if (!firstNonEmptyString(row.ncm_code, row.fc_ncm_code)) {
    alerts.push({
      divergence_type: 'MISSING_NCM',
      details: `SKU ${row.sku} has no NCM defined.`
    });
  }

  if (!firstNonEmptyString(row.cest_code, row.fc_cest_code)) {
    alerts.push({
      divergence_type: 'MISSING_CEST',
      details: `SKU ${row.sku} has no CEST defined.`
    });
  }

  if (!firstNonEmptyString(row.icms_cst, row.fp_icms_cst)) {
    alerts.push({
      divergence_type: 'MISSING_ICMS_CST',
      details: `SKU ${row.sku} has no ICMS CST defined.`
    });
  }

  if (!firstNonEmptyString(row.pis_cst, row.fp_pis_cst)) {
    alerts.push({
      divergence_type: 'MISSING_PIS_CST',
      details: `SKU ${row.sku} has no PIS CST defined.`
    });
  }

  if (!firstNonEmptyString(row.cofins_cst, row.fp_cofins_cst)) {
    alerts.push({
      divergence_type: 'MISSING_COFINS_CST',
      details: `SKU ${row.sku} has no COFINS CST defined.`
    });
  }

  if (calc.costPriceAtSale <= 0) {
    alerts.push({
      divergence_type: 'MISSING_COST',
      expected_value: null,
      actual_value: calc.costPriceAtSale,
      difference_value: null,
      details: `SKU ${row.sku} has zero or null cost at sale.`
    });
  }

  return alerts;
}


/* ======================================================================
   MAIN CALCULATION
   ====================================================================== */

export async function calculateOrderSalesTaxes(orderId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const rows = await fetchOrderFiscalData(orderId, client);

    if (!rows.length) {
      throw new Error(`Order ${orderId} not found.`);
    }

    await deletePreviousCalculationByOrder(orderId, client);

    const orderFreight = toNumber(rows[0].freight_value, 0);

    let totalNetItems = 0;

    for (const row of rows) {
      const { netValue } = computeGrossAndNet(row);
      totalNetItems += netValue;
    }

    totalNetItems = round(totalNetItems, 2);

    const items = [];
    const reconciliations = [];

    let grossTotal = 0;
    let discountTotal = 0;
    let netTotal = 0;
    let icmsTotal = 0;
    let pisTotal = 0;
    let cofinsTotal = 0;
    let ipiTotal = 0;
    let fcpTotal = 0;
    let taxBurdenTotal = 0;
    let costTotal = 0;
    let grossProfitTotal = 0;

    for (const row of rows) {
      const calc = computeItemCalculation(row, orderFreight, totalNetItems);

      grossTotal += calc.grossValue;
      discountTotal += calc.discountValue;
      netTotal += calc.netValue;

      icmsTotal += calc.icmsValue;
      pisTotal += calc.pisValue;
      cofinsTotal += calc.cofinsValue;
      ipiTotal += calc.ipiValue;
      fcpTotal += calc.fcpValue;

      /* ================================================================
         CARGA TRIBUTÁRIA = SOMA DOS TRIBUTOS DIRETOS DO ITEM
      ================================================================ */
      const totalDirectTaxes =
        calc.icmsValue +
        calc.pisValue +
        calc.cofinsValue +
        calc.ipiValue +
        calc.fcpValue;

      taxBurdenTotal += totalDirectTaxes;

      costTotal += calc.costTotal;
      grossProfitTotal += calc.grossProfitValue;

      items.push({
        order_id: row.order_id,
        order_item_id: row.order_item_id,
        sku: row.sku,
        description: firstNonEmptyString(row.description, row.product_description),
        quantity: calc.quantity,
        unit: row.unit,
        unit_price: calc.unitPrice,
        gross_value: calc.grossValue,
        discount_value: calc.discountValue,
        net_value: calc.netValue,
        freight_allocated: calc.freightAllocated,
        cost_price_at_sale: calc.costPriceAtSale,
        cost_total: calc.costTotal,

        products_fiscal_id: row.pf_products_fiscal_id || row.products_fiscal_id || null,
        fiscal_profile_id: row.fiscal_profile_id || null,
        fiscal_classification_id: row.fiscal_classification_id || null,

        ncm_code: firstNonEmptyString(row.ncm_code, row.fc_ncm_code),
        cest_code: firstNonEmptyString(row.cest_code, row.fc_cest_code),
        cfop_exit: firstNonEmptyString(row.cfop_exit, row.fp_cfop_exit),
        origin_code: firstNonEmptyString(row.origin_code, row.fp_origin_code),

        icms_cst: firstNonEmptyString(row.icms_cst, row.fp_icms_cst),
        icms_rate: calc.icmsRate,
        icms_base: calc.icmsBase,
        icms_value: calc.icmsValue,

        pis_cst: firstNonEmptyString(row.pis_cst, row.fp_pis_cst),
        pis_rate: calc.pisRate,
        pis_base: calc.pisBase,
        pis_value: calc.pisValue,

        cofins_cst: firstNonEmptyString(row.cofins_cst, row.fp_cofins_cst),
        cofins_rate: calc.cofinsRate,
        cofins_base: calc.cofinsBase,
        cofins_value: calc.cofinsValue,

        ipi_cst: firstNonEmptyString(row.ipi_cst),
        ipi_rate: calc.ipiRate,
        ipi_base: calc.ipiBase,
        ipi_value: calc.ipiValue,

        fcp_rate: calc.fcpRate,
        fcp_value: calc.fcpValue,

        ibpt_nacional: row.ibpt_nacional,
        ibpt_importado: row.ibpt_importado,
        ibpt_estadual: row.ibpt_estadual,
        ibpt_municipal: row.ibpt_municipal,

        estimated_tax_burden: calc.estimatedTaxBurden,
        gross_profit_value: calc.grossProfitValue,
        gross_margin_percent: calc.grossMarginPercent
      });

      const itemAlerts = buildItemReconciliationAlerts(row, calc);

      for (const alert of itemAlerts) {
        reconciliations.push({
          reference_id: row.order_id,
          order_id: row.order_id,
          order_item_id: row.order_item_id,
          sku: row.sku,
          divergence_type: alert.divergence_type,
          expected_value: alert.expected_value ?? null,
          actual_value: alert.actual_value ?? null,
          difference_value: alert.difference_value ?? null,
          details: alert.details,
          status: 'OPEN'
        });
      }
    }

    grossTotal = round(grossTotal, 2);
    discountTotal = round(discountTotal, 2);
    netTotal = round(netTotal, 2);
    icmsTotal = round(icmsTotal, 2);
    pisTotal = round(pisTotal, 2);
    cofinsTotal = round(cofinsTotal, 2);
    ipiTotal = round(ipiTotal, 2);
    fcpTotal = round(fcpTotal, 2);
    taxBurdenTotal = round(taxBurdenTotal, 2);
    costTotal = round(costTotal, 2);
    grossProfitTotal = round(grossProfitTotal, 2);

    const marginPercent = netTotal > 0
      ? round((grossProfitTotal / netTotal) * 100, 4)
      : 0;

    const header = rows[0];

    const insertedHeader = await insertSalesTaxCalculation({
      order_id: header.order_id,
      order_number: header.number,
      issue_date: header.issue_date,
      customer_id: header.customer_id,
      customer_name: header.customer_name,
      price_id: header.price_id || null,
      gross_total: grossTotal,
      discount_total: discountTotal,
      net_total: netTotal,
      freight_total: orderFreight,
      icms_total: icmsTotal,
      pis_total: pisTotal,
      cofins_total: cofinsTotal,
      ipi_total: ipiTotal,
      fcp_total: fcpTotal,
      tax_burden_total: taxBurdenTotal,
      cost_total: costTotal,
      gross_profit_total: grossProfitTotal,
      margin_percent: marginPercent,
      notes: null
    }, client);

    const salesTaxCalcId = insertedHeader.sales_tax_calc_id;

    for (const item of items) {
      await insertSalesTaxCalculationItem({
        ...item,
        sales_tax_calc_id: salesTaxCalcId
      }, client);
    }

    for (const rec of reconciliations) {
      await insertSalesTaxReconciliation(rec, client);
    }

    await client.query('COMMIT');

    return {
      success: true,
      sales_tax_calc_id: salesTaxCalcId,
      header: {
        order_id: header.order_id,
        order_number: header.number,
        issue_date: header.issue_date,
        customer_id: header.customer_id,
        customer_name: header.customer_name,
        gross_total: grossTotal,
        discount_total: discountTotal,
        net_total: netTotal,
        freight_total: orderFreight,
        icms_total: icmsTotal,
        pis_total: pisTotal,
        cofins_total: cofinsTotal,
        ipi_total: ipiTotal,
        fcp_total: fcpTotal,
        tax_burden_total: taxBurdenTotal,
        cost_total: costTotal,
        gross_profit_total: grossProfitTotal,
        margin_percent: marginPercent
      },
      items_count: items.length,
      reconciliation_count: reconciliations.length
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


/* ======================================================================
   LIST CALCULATIONS
   ====================================================================== */

export async function listSalesTaxCalculations(filters = {}, client = pool) {
  const TABLE_TAX_CALC = 'salesTaxCalculations';
  const ALIAS_TAX_CALC = 'stc';

  const where = [];
  const params = [];
  let idx = 1;

  if (filters.date_from) {
    where.push(`${ALIAS_TAX_CALC}.issue_date >= $${idx++}`);
    params.push(filters.date_from);
  }

  if (filters.date_to) {
    where.push(`${ALIAS_TAX_CALC}.issue_date <= $${idx++}`);
    params.push(filters.date_to);
  }

  const safeLimit = Math.max(1, Math.min(Number(filters.limit) || 100, 500));
  params.push(safeLimit);

  const sql = `
    SELECT
      ${ALIAS_TAX_CALC}.sales_tax_calc_id,
      ${ALIAS_TAX_CALC}.order_id,
      ${ALIAS_TAX_CALC}.order_number,
      ${ALIAS_TAX_CALC}.issue_date,
      ${ALIAS_TAX_CALC}.customer_id,
      ${ALIAS_TAX_CALC}.customer_name,
      ${ALIAS_TAX_CALC}.gross_total,
      ${ALIAS_TAX_CALC}.discount_total,
      ${ALIAS_TAX_CALC}.net_total,
      ${ALIAS_TAX_CALC}.icms_total,
      ${ALIAS_TAX_CALC}.pis_total,
      ${ALIAS_TAX_CALC}.cofins_total,
      ${ALIAS_TAX_CALC}.ipi_total,
      ${ALIAS_TAX_CALC}.fcp_total,
      ${ALIAS_TAX_CALC}.tax_burden_total,
      ${ALIAS_TAX_CALC}.cost_total,
      ${ALIAS_TAX_CALC}.gross_profit_total,
      ${ALIAS_TAX_CALC}.margin_percent,
      ${ALIAS_TAX_CALC}.status,
      ${ALIAS_TAX_CALC}.created_at
    FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY ${ALIAS_TAX_CALC}.issue_date DESC, ${ALIAS_TAX_CALC}.created_at DESC
    LIMIT $${idx}
  `;

  const { rows } = await client.query(sql, params);
  return rows;
}


/* ======================================================================
   GET CALCULATION BY ID
   ====================================================================== */

export async function getSalesTaxCalculationById(id, client = pool) {
  await ensureDocumentSchema();
  const headerSql = `
    SELECT *
    FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
    WHERE ${ALIAS_TAX_CALC}.sales_tax_calc_id = $1
  `;

  const itemsSql = `
    SELECT *
    FROM "${TABLE_TAX_CALC_ITEMS}" ${ALIAS_TAX_CALC_ITEMS}
    WHERE ${ALIAS_TAX_CALC_ITEMS}.sales_tax_calc_id = $1
    ORDER BY ${ALIAS_TAX_CALC_ITEMS}.sales_tax_calc_item_id ASC
  `;

  const reconSql = `
    SELECT *
    FROM "${TABLE_TAX_RECON}" ${ALIAS_TAX_RECON}
    WHERE ${ALIAS_TAX_RECON}.sales_tax_calc_id = $1
       OR (${ALIAS_TAX_RECON}.sales_tax_calc_id IS NULL AND ${ALIAS_TAX_RECON}.reference_id = (
         SELECT ${ALIAS_TAX_CALC}.order_id
         FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
         WHERE ${ALIAS_TAX_CALC}.sales_tax_calc_id = $1
           AND ${ALIAS_TAX_CALC}.source_type IS NULL
       ))
    ORDER BY ${ALIAS_TAX_RECON}.reconciliation_id ASC
  `;

  const headerResult = await client.query(headerSql, [id]);

  if (!headerResult.rows.length) {
    return null;
  }

  const itemsResult = await client.query(itemsSql, [id]);
  const reconResult = await client.query(reconSql, [id]);

  return {
    header: headerResult.rows[0],
    items: itemsResult.rows,
    reconciliation: reconResult.rows
  };
}


/* ======================================================================
   LIST RECONCILIATION
   ====================================================================== */

export async function listSalesTaxReconciliation(filters = {}, client = pool) {
  const where = [];
  const params = [];
  let idx = 1;

  if (filters.order_id) {
    where.push(`${ALIAS_TAX_RECON}.order_id = $${idx++}`);
    params.push(filters.order_id);
  }

  if (filters.status) {
    where.push(`${ALIAS_TAX_RECON}.status = $${idx++}`);
    params.push(filters.status);
  }

  if (filters.divergence_type) {
    where.push(`${ALIAS_TAX_RECON}.divergence_type = $${idx++}`);
    params.push(filters.divergence_type);
  }

  const sql = `
    SELECT
      ${ALIAS_TAX_RECON}.reconciliation_id,
      ${ALIAS_TAX_RECON}.reference_type,
      ${ALIAS_TAX_RECON}.reference_id,
      ${ALIAS_TAX_RECON}.order_id,
      ${ALIAS_TAX_RECON}.order_item_id,
      ${ALIAS_TAX_RECON}.sku,
      ${ALIAS_TAX_RECON}.divergence_type,
      ${ALIAS_TAX_RECON}.expected_value,
      ${ALIAS_TAX_RECON}.actual_value,
      ${ALIAS_TAX_RECON}.difference_value,
      ${ALIAS_TAX_RECON}.details,
      ${ALIAS_TAX_RECON}.status,
      ${ALIAS_TAX_RECON}.created_at,
      ${ALIAS_TAX_RECON}.resolved_at
    FROM "${TABLE_TAX_RECON}" ${ALIAS_TAX_RECON}
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY ${ALIAS_TAX_RECON}.created_at DESC, ${ALIAS_TAX_RECON}.reconciliation_id DESC
  `;

  const { rows } = await client.query(sql, params);
  return rows;
}


/* ======================================================================
   RESOLVE RECONCILIATION
   ====================================================================== */

export async function resolveSalesTaxReconciliation(reconciliationId, client = pool) {
  const sql = `
    UPDATE "${TABLE_TAX_RECON}"
    SET
      status = 'RESOLVED',
      resolved_at = now()
    WHERE reconciliation_id = $1
    RETURNING *
  `;

  const { rows } = await client.query(sql, [reconciliationId]);
  return rows[0] || null;
}

/* ======================================================================
   LIST ORDER IDS BY PERIOD
   ====================================================================== */

export async function listOrderIdsByPeriod(dateFrom, dateTo, client = pool) {
  const TABLE_ORDERS = 'orders';
  const ALIAS_ORDERS = 'o';

  const sql = `
    SELECT
      ${ALIAS_ORDERS}.order_id
    FROM "${TABLE_ORDERS}" ${ALIAS_ORDERS}
    WHERE ${ALIAS_ORDERS}.issue_date BETWEEN $1 AND $2
    ORDER BY ${ALIAS_ORDERS}.issue_date ASC, ${ALIAS_ORDERS}.order_id ASC
  `;

  const { rows } = await client.query(sql, [dateFrom, dateTo]);
  return rows.map(row => row.order_id);
}

/* ======================================================================
   CALCULATE SALES TAXES BY PERIOD
   ====================================================================== */

export async function calculateSalesTaxesByPeriod(dateFrom, dateTo) {
  // Desde 2026-12-20 o período é calculado pelos documentos fiscais
  // (NF-e emitidas + NFC-e do PDV), não mais pelos pedidos.
  return calculateSalesTaxesByDocuments(dateFrom, dateTo);
}

/* ======================================================================
   PERIOD SUMMARY
   ====================================================================== */

export async function getSalesTaxPeriodSummary(dateFrom, dateTo, client = pool) {
  await ensureDocumentSchema();
  const TABLE_TAX_CALC = 'salesTaxCalculations';
  const ALIAS_TAX_CALC = 'stc';

  const TABLE_TAX_CALC_ITEMS = 'salesTaxCalculationItems';
  const ALIAS_TAX_CALC_ITEMS = 'stci';

  const TABLE_TAX_RECON = 'salesTaxReconciliation';
  const ALIAS_TAX_RECON = 'str';

  const summarySql = `
    SELECT
      COUNT(${ALIAS_TAX_CALC}.sales_tax_calc_id)                      AS calculations_count,
      COALESCE(SUM(${ALIAS_TAX_CALC}.gross_total), 0)                AS gross_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.discount_total), 0)             AS discount_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.net_total), 0)                  AS net_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.freight_total), 0)              AS freight_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.icms_total), 0)                 AS icms_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.pis_total), 0)                  AS pis_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.cofins_total), 0)               AS cofins_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.ipi_total), 0)                  AS ipi_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.fcp_total), 0)                  AS fcp_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.tax_burden_total), 0)           AS tax_burden_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.cost_total), 0)                 AS cost_total,
      COALESCE(SUM(${ALIAS_TAX_CALC}.gross_profit_total), 0)         AS gross_profit_total,
      CASE
        WHEN COALESCE(SUM(${ALIAS_TAX_CALC}.net_total), 0) > 0
          THEN ROUND(
            (COALESCE(SUM(${ALIAS_TAX_CALC}.gross_profit_total), 0)
            / COALESCE(SUM(${ALIAS_TAX_CALC}.net_total), 0)) * 100
          , 4)
        ELSE 0
      END AS margin_percent
    FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
    WHERE ${ALIAS_TAX_CALC}.issue_date BETWEEN $1 AND $2
  `;

  const calculationsSql = `
    SELECT
      ${ALIAS_TAX_CALC}.sales_tax_calc_id,
      ${ALIAS_TAX_CALC}.order_id,
      COALESCE(${ALIAS_TAX_CALC}.document_label, ${ALIAS_TAX_CALC}.order_number::text) AS order_number,
      ${ALIAS_TAX_CALC}.source_type,
      ${ALIAS_TAX_CALC}.source_id,
      ${ALIAS_TAX_CALC}.document_label,
      ${ALIAS_TAX_CALC}.document_key,
      ${ALIAS_TAX_CALC}.issue_date,
      ${ALIAS_TAX_CALC}.customer_name,
      ${ALIAS_TAX_CALC}.net_total,
      ${ALIAS_TAX_CALC}.tax_burden_total,
      ${ALIAS_TAX_CALC}.gross_profit_total,
      ${ALIAS_TAX_CALC}.margin_percent,
      ${ALIAS_TAX_CALC}.created_at
    FROM "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
    WHERE ${ALIAS_TAX_CALC}.issue_date BETWEEN $1 AND $2
    ORDER BY ${ALIAS_TAX_CALC}.issue_date DESC, ${ALIAS_TAX_CALC}.sales_tax_calc_id DESC
  `;

  const itemsSql = `
    SELECT
      ${ALIAS_TAX_CALC_ITEMS}.*
    FROM "${TABLE_TAX_CALC_ITEMS}" ${ALIAS_TAX_CALC_ITEMS}
    JOIN "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
      ON ${ALIAS_TAX_CALC}.sales_tax_calc_id = ${ALIAS_TAX_CALC_ITEMS}.sales_tax_calc_id
    WHERE ${ALIAS_TAX_CALC}.issue_date BETWEEN $1 AND $2
    ORDER BY ${ALIAS_TAX_CALC}.issue_date DESC, ${ALIAS_TAX_CALC_ITEMS}.sales_tax_calc_item_id ASC
  `;

  const reconciliationSql = `
    SELECT
      ${ALIAS_TAX_RECON}.*
    FROM "${TABLE_TAX_RECON}" ${ALIAS_TAX_RECON}
    JOIN "${TABLE_TAX_CALC}" ${ALIAS_TAX_CALC}
      ON ${ALIAS_TAX_CALC}.sales_tax_calc_id = ${ALIAS_TAX_RECON}.sales_tax_calc_id
      OR (${ALIAS_TAX_RECON}.sales_tax_calc_id IS NULL AND ${ALIAS_TAX_CALC}.source_type IS NULL
          AND ${ALIAS_TAX_CALC}.order_id = ${ALIAS_TAX_RECON}.order_id)
    WHERE ${ALIAS_TAX_CALC}.issue_date BETWEEN $1 AND $2
    ORDER BY ${ALIAS_TAX_RECON}.created_at DESC, ${ALIAS_TAX_RECON}.reconciliation_id DESC
  `;

  const [summaryResult, calculationsResult, itemsResult, reconciliationResult] =
    await Promise.all([
      client.query(summarySql, [dateFrom, dateTo]),
      client.query(calculationsSql, [dateFrom, dateTo]),
      client.query(itemsSql, [dateFrom, dateTo]),
      client.query(reconciliationSql, [dateFrom, dateTo])
    ]);

  return {
    date_from: dateFrom,
    date_to: dateTo,
    summary: summaryResult.rows[0] || {},
    calculations: calculationsResult.rows || [],
    items: itemsResult.rows || [],
    reconciliation: reconciliationResult.rows || []
  };
}


/* ======================================================================
   CÁLCULO PELOS DOCUMENTOS FISCAIS (NF-e emitidas + NFC-e do PDV)
   ----------------------------------------------------------------------
   - NF-e: notas de invoicesIssued autorizadas, de produção e não
     canceladas. Impostos = snapshot gravado na emissão (itens da
     tentativa autorizada em ordersNfeAttemptItems / budgetsNfeAttemptItems),
     o mesmo critério do slide Impostos da Home.
   - NFC-e: vendas do PDV (pdvSales) com NFC-e AUTORIZADA, de produção e
     não canceladas. A venda não guarda os impostos, então usamos o
     cadastro fiscal V2 (productsFiscalV2 → fiscalClassificationV2 →
     fiscalProfileV2), o mesmo que a emissão da NFC-e usa.
   "Calcular período" refaz o período inteiro: apaga os cálculos com data
   no período (inclusive os antigos, feitos por pedido) e grava de novo.
   ====================================================================== */

const NFE_STATUS_EXCLUDED = ['CANCELADO', 'CANCELADA', 'CANCELLED', 'DENIED', 'DENEGADA', 'DENEGADO', 'REJEITADO', 'REJEITADA', 'REJECTED'];
const ICMS_NO_OWN_TAX = new Set(['101', '102', '103', '201', '202', '203', '300', '400', '500']);
const ICMS_NO_OWN_TAX_SUFFIX = new Set(['30', '40', '41', '50', '60']);
const PIS_COFINS_NO_TAX = new Set(['04', '05', '06', '07', '08', '09']);

let documentSchemaReady = null;

async function ensureDocumentSchema() {
  if (!documentSchemaReady) {
    documentSchemaReady = (async () => {
      const statements = [
        `ALTER TABLE "${TABLE_TAX_CALC}" ADD COLUMN IF NOT EXISTS source_type VARCHAR(10)`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ADD COLUMN IF NOT EXISTS source_id BIGINT`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ADD COLUMN IF NOT EXISTS document_label TEXT`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ADD COLUMN IF NOT EXISTS document_key TEXT`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ALTER COLUMN order_id DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ALTER COLUMN order_number DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_CALC}" ALTER COLUMN customer_id DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_CALC_ITEMS}" ALTER COLUMN order_id DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_CALC_ITEMS}" ALTER COLUMN order_item_id DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_RECON}" ADD COLUMN IF NOT EXISTS sales_tax_calc_id BIGINT`,
        `ALTER TABLE "${TABLE_TAX_RECON}" ALTER COLUMN order_id DROP NOT NULL`,
        `ALTER TABLE "${TABLE_TAX_RECON}" ALTER COLUMN order_item_id DROP NOT NULL`,
        `CREATE INDEX IF NOT EXISTS idx_sales_tax_calc_source ON "${TABLE_TAX_CALC}" (source_type, source_id)`,
        `CREATE INDEX IF NOT EXISTS idx_sales_tax_recon_calc ON "${TABLE_TAX_RECON}" (sales_tax_calc_id)`,
      ];
      for (const sql of statements) {
        try {
          await pool.query(sql);
        } catch (err) {
          console.warn('[salesTaxCalculation] schema:', err.message);
        }
      }
    })().catch((err) => {
      documentSchemaReady = null;
      throw err;
    });
  }
  return documentSchemaReady;
}

async function tableColumns(tableNames, client = pool) {
  const { rows } = await client.query(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tableNames]
  );
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.table_name)) map.set(r.table_name, new Set());
    map.get(r.table_name).add(r.column_name);
  }
  return map;
}

const NFE_ATTEMPT_SOURCES = [
  { key: 'order', attempts: 'ordersNfeAttempts', items: 'ordersNfeAttemptItems' },
  { key: 'budget', attempts: 'budgetsNfeAttempts', items: 'budgetsNfeAttemptItems' },
];

/* Itens das NF-e do período, já com os impostos da nota */
async function fetchNfeDocumentRows(dateFrom, dateTo, client = pool) {
  const columns = await tableColumns(
    ['invoicesIssued', ...NFE_ATTEMPT_SOURCES.flatMap((s) => [s.attempts, s.items])],
    client
  );
  const inv = columns.get('invoicesIssued');
  if (!inv) return { rows: [], invoices: [] };
  const invCol = (c, fb = 'NULL') => (inv.has(c) ? `ii.${c}` : fb);

  const sources = NFE_ATTEMPT_SOURCES
    .filter((s) => columns.get(s.attempts)?.has('invoice_id') && columns.get(s.items)?.has('attempt_id'))
    .map((s) => ({ ...s, ac: columns.get(s.attempts), ic: columns.get(s.items) }));

  const validInvoicesSql = `
    SELECT
      ii.invoice_id,
      NULLIF(TRIM(${invCol('nfe_key')}::text), '') AS nfe_key,
      ${invCol('nfe_number')}::text AS nfe_number,
      ${invCol('issued_date')}::date AS issue_date,
      ${invCol('customer_name')}::text AS customer_name,
      ${invCol('order_id')} AS order_id,
      ${invCol('budget_id')} AS budget_id,
      COALESCE(${invCol('total_amount', '0')}, 0)::numeric AS total_amount
    FROM public."invoicesIssued" ii
    WHERE ${invCol('issued_date')} IS NOT NULL
      AND ${invCol('issued_date')}::date BETWEEN $1::date AND $2::date
      AND ${invCol('cancelled_at')} IS NULL
      AND UPPER(COALESCE(${invCol('nfe_status')}::text, '')) <> ALL($3::text[])
      -- NF-e de homologação (teste, sem valor fiscal) não é venda
      AND COALESCE(${invCol('nfe_environment')}::text, '') !~* '(homolog|sandbox)'
      AND COALESCE(${invCol('nfe_environment')}::text, '') <> '2'
  `;

  const params = [dateFrom, dateTo, NFE_STATUS_EXCLUDED];
  const invoices = (await client.query(validInvoicesSql, params)).rows;
  if (!invoices.length || !sources.length) return { rows: [], invoices };

  const col = (alias, set, c, fb = 'NULL') => (set.has(c) ? `${alias}.${c}` : fb);
  const num = (alias, set, c) => `COALESCE(${col(alias, set, c)}, 0)::numeric`;

  const attemptsSql = sources.map((s) => `
    SELECT '${s.key}'::text AS source, a.attempt_id, a.invoice_id,
           NULLIF(TRIM(${col('a', s.ac, 'access_key')}::text), '') AS access_key,
           ${col('a', s.ac, 'authorized_at')}::timestamptz AS authorized_at
      FROM public."${s.attempts}" a`).join('\n UNION ALL \n');

  const itemsSql = sources.map((s) => {
    const c = (name, fb) => col('i', s.ic, name, fb);
    const n = (name) => num('i', s.ic, name);
    const net = `COALESCE(${c('net_total')}, ${c('gross_total')}, 0)::numeric`;
    return `
    SELECT
      ca.invoice_id,
      ${c('item_number')}::int AS item_number,
      ${c('product_code')}::text AS product_code,
      ${c('description')}::text AS description,
      ${n('quantity')} AS quantity,
      ${c('commercial_unit')}::text AS unit,
      ${n('unit_price')} AS unit_price,
      COALESCE(${c('gross_total')}, ${net})::numeric AS gross_value,
      ${n('discount_amount')} AS discount_value,
      ${net} AS net_value,
      ${n('freight_amount')} AS freight_amount,
      ${c('products_fiscal_id')} AS products_fiscal_id,
      ${c('fiscal_profile_id')} AS fiscal_profile_id,
      ${c('fiscal_classification_id')} AS fiscal_classification_id,
      ${c('ncm_code')}::text AS ncm_code,
      ${c('cest_code')}::text AS cest_code,
      COALESCE(${c('cfop_used')}::text, ${c('cfop_exit')}::text) AS cfop_exit,
      ${c('origin_code')}::text AS origin_code,
      ${c('icms_cst')}::text AS icms_cst,
      ${n('icms_rate')} AS icms_rate,
      ${n('icms_base')} AS icms_base_nf,
      ${n('icms_base_reduction_pct')} AS reducao_bc,
      ${c('icms_value')}::numeric AS icms_value_nf,
      ${n('fcp_rate')} AS fcp_rate,
      ${c('fcp_value')}::numeric AS fcp_value_nf,
      ${c('pis_cst')}::text AS pis_cst,
      ${n('pis_rate')} AS pis_rate,
      ${n('pis_base')} AS pis_base_nf,
      ${c('pis_value')}::numeric AS pis_value_nf,
      ${c('cofins_cst')}::text AS cofins_cst,
      ${n('cofins_rate')} AS cofins_rate,
      ${n('cofins_base')} AS cofins_base_nf,
      ${c('cofins_value')}::numeric AS cofins_value_nf,
      ${n('ipi_rate')} AS ipi_rate,
      ${c('ipi_value')}::numeric AS ipi_value_nf
    FROM chosen_attempts ca
    JOIN public."${s.items}" i ON i.attempt_id = ca.attempt_id
    WHERE ca.source = '${s.key}'`;
  }).join('\n UNION ALL \n');

  const sql = `
    WITH valid_invoices AS (${validInvoicesSql}),
    attempts AS (${attemptsSql}),
    chosen_attempts AS (
      SELECT DISTINCT ON (vi.invoice_id) vi.invoice_id, at.source, at.attempt_id
        FROM valid_invoices vi
        JOIN attempts at
          ON at.invoice_id = vi.invoice_id
          OR (at.access_key IS NOT NULL AND at.access_key = vi.nfe_key)
       ORDER BY vi.invoice_id, (at.authorized_at IS NULL),
                COALESCE(at.invoice_id = vi.invoice_id, FALSE) DESC, at.attempt_id DESC
    ),
    nf_items AS (${itemsSql})
    SELECT
      'NFE'::text AS source_type,
      vi.invoice_id AS source_id,
      vi.nfe_key AS document_key,
      vi.nfe_number AS document_number,
      vi.issue_date, vi.customer_name, vi.order_id, vi.budget_id,
      it.*,
      p.product_id,
      p.cost_price AS product_cost_price
    FROM valid_invoices vi
    JOIN nf_items it ON it.invoice_id = vi.invoice_id
    LEFT JOIN "${TABLE_PRODUCTS}" p ON TRIM(p.product_code) = TRIM(it.product_code)
    ORDER BY vi.invoice_id, it.item_number NULLS LAST
  `;

  const { rows } = await client.query(sql, params);
  return { rows, invoices };
}

/* Itens das NFC-e autorizadas do PDV, com o cadastro fiscal V2 */
async function fetchNfceDocumentRows(dateFrom, dateTo, client = pool) {
  const exists = await client.query(
    `SELECT to_regclass('public."pdvSales"') IS NOT NULL AS s, to_regclass('public."pdvSalesItems"') IS NOT NULL AS i`
  );
  if (!exists.rows[0]?.s || !exists.rows[0]?.i) return { rows: [], sales: [] };

  const j = (alias, c) => `(to_jsonb(${alias})->>'${c}')`;
  const saleDate = `COALESCE(NULLIF(${j('s', 'sold_at')}, ''), ${j('s', 'created_at')})::timestamp::date`;

  const salesSql = `
    SELECT s.sale_id
      FROM public."pdvSales" s
     WHERE UPPER(COALESCE(${j('s', 'nfce_status')}, '')) = 'AUTORIZADA'
       AND UPPER(COALESCE(${j('s', 'status')}, '')) NOT IN ('CANCELADA', 'CANCELADO')
       AND NULLIF(${j('s', 'canceled_at')}, '') IS NULL
       AND COALESCE(${j('s', 'nfce_environment')}, '') !~* '(homolog|sandbox)'
       AND COALESCE(${j('s', 'nfce_environment')}, '') <> '2'
       AND ${saleDate} BETWEEN $1::date AND $2::date
  `;

  const sql = `
    WITH sales AS (${salesSql})
    SELECT
      'NFCE'::text AS source_type,
      s.sale_id AS source_id,
      NULLIF(${j('s', 'nfce_key')}, '') AS document_key,
      NULLIF(${j('s', 'nfce_number')}, '') AS document_number,
      NULLIF(${j('s', 'nfce_series')}, '') AS document_series,
      ${saleDate} AS issue_date,
      NULLIF(${j('s', 'customer_name')}, '') AS customer_name,
      NULL::bigint AS order_id,
      COALESCE(NULLIF(${j('s', 'freight')}, '')::numeric, 0) AS doc_freight,

      ${j('i', 'item_number')}::int AS item_number,
      ${j('i', 'product_code')} AS product_code,
      ${j('i', 'description')} AS description,
      COALESCE(NULLIF(${j('i', 'quantity')}, '')::numeric, 0) AS quantity,
      ${j('i', 'unit')} AS unit,
      COALESCE(NULLIF(${j('i', 'unit_factor')}, '')::numeric, 1) AS unit_factor,
      COALESCE(NULLIF(${j('i', 'unit_price')}, '')::numeric, 0) AS unit_price,
      COALESCE(NULLIF(${j('i', 'discount')}, '')::numeric, 0) AS discount_value,
      NULLIF(${j('i', 'total')}, '')::numeric AS item_total,

      p.product_id,
      p.cost_price AS product_cost_price,

      pf.products_fiscal_id,
      pf.fiscal_classification_id,
      fc.fiscal_profile_id,
      fc.ncm_code,
      fc.cest_code,
      fp.cfop_exit,
      fp.origin_code,
      fp.icms_cst,
      COALESCE(fp.icms_rate, 0) AS icms_rate,
      (100 - COALESCE(fp.icms_base_pct, 100)) AS reducao_bc,
      fp.pis_cst,
      COALESCE(fp.pis_rate, 0) AS pis_rate,
      fp.cofins_cst,
      COALESCE(fp.cofins_rate, 0) AS cofins_rate,
      COALESCE(fp.ipi_rate, 0) AS ipi_rate
    FROM sales x
    JOIN public."pdvSales" s ON s.sale_id = x.sale_id
    JOIN public."pdvSalesItems" i ON i.sale_id = s.sale_id
    LEFT JOIN "${TABLE_PRODUCTS}" p ON TRIM(p.product_code) = TRIM(${j('i', 'product_code')})
    LEFT JOIN LATERAL (
      SELECT v.products_fiscal_id, v.fiscal_classification_id
        FROM "productsFiscalV2" v
       WHERE TRIM(v.product_code::text) = TRIM(${j('i', 'product_code')})
         AND v.is_current = true AND v.is_active = true
       ORDER BY v.products_fiscal_id DESC
       LIMIT 1
    ) pf ON true
    LEFT JOIN "fiscalClassificationV2" fc ON fc.fiscal_classification_id = pf.fiscal_classification_id
    LEFT JOIN "fiscalProfileV2" fp ON fp.fiscal_profile_id = fc.fiscal_profile_id
    ORDER BY s.sale_id, ${j('i', 'item_number')}::int NULLS LAST, ${j('i', 'item_id')}::bigint
  `;

  const sales = (await client.query(salesSql, [dateFrom, dateTo])).rows;
  if (!sales.length) return { rows: [], sales };
  const { rows } = await client.query(sql, [dateFrom, dateTo]);
  return { rows, sales };
}

function icmsHasOwnTax(cst) {
  const c = String(cst ?? '').trim();
  if (!c) return true;
  if (ICMS_NO_OWN_TAX.has(c)) return false;
  return !(c.length <= 3 && ICMS_NO_OWN_TAX_SUFFIX.has(c.slice(-2)));
}

function pisCofinsTaxed(cst) {
  const c = String(cst ?? '').trim();
  return !(c && PIS_COFINS_NO_TAX.has(c.slice(-2)));
}

/* Cálculo de um item de documento: NF-e usa os valores da nota; NFC-e calcula pelas alíquotas */
function computeDocumentItem(row) {
  const isNfe = row.source_type === 'NFE';
  const quantity = toNumber(row.quantity, 0);
  const unitPrice = toNumber(row.unit_price, 0);
  const discountValue = round(toNumber(row.discount_value, 0), 2);

  let grossValue;
  let netValue;
  if (isNfe) {
    netValue = round(toNumber(row.net_value, 0), 2);
    grossValue = round(toNumber(row.gross_value, netValue + discountValue), 2);
  } else {
    grossValue = round(quantity * unitPrice, 2);
    netValue = row.item_total != null ? round(toNumber(row.item_total, 0), 2) : round(grossValue - discountValue, 2);
  }

  const icmsRate = toNumber(row.icms_rate, 0);
  const reducaoBc = toNumber(row.reducao_bc, 0);
  const pisRate = toNumber(row.pis_rate, 0);
  const cofinsRate = toNumber(row.cofins_rate, 0);
  const ipiRate = toNumber(row.ipi_rate, 0);
  const fcpRate = toNumber(row.fcp_rate, 0);

  const ownIcms = icmsHasOwnTax(row.icms_cst);
  const calcIcmsBase = ownIcms ? round(netValue * (1 - pct(reducaoBc)), 2) : 0;
  const icmsBase = isNfe && toNumber(row.icms_base_nf, 0) > 0 ? round(row.icms_base_nf, 2) : calcIcmsBase;
  const pisBase = isNfe && toNumber(row.pis_base_nf, 0) > 0 ? round(row.pis_base_nf, 2) : netValue;
  const cofinsBase = isNfe && toNumber(row.cofins_base_nf, 0) > 0 ? round(row.cofins_base_nf, 2) : netValue;

  const stored = (v) => (v != null && toNumber(v, 0) !== 0 ? round(v, 2) : null);

  const icmsValue = (isNfe ? stored(row.icms_value_nf) : null) ?? (ownIcms ? round(icmsBase * pct(icmsRate), 2) : 0);
  const fcpValue = (isNfe ? stored(row.fcp_value_nf) : null) ?? (ownIcms ? round(icmsBase * pct(fcpRate), 2) : 0);
  const pisValue = (isNfe ? stored(row.pis_value_nf) : null) ?? (pisCofinsTaxed(row.pis_cst) ? round(pisBase * pct(pisRate), 2) : 0);
  const cofinsValue = (isNfe ? stored(row.cofins_value_nf) : null) ?? (pisCofinsTaxed(row.cofins_cst) ? round(cofinsBase * pct(cofinsRate), 2) : 0);
  const ipiValue = (isNfe ? stored(row.ipi_value_nf) : null) ?? round(netValue * pct(ipiRate), 2);

  const factor = isNfe ? 1 : (toNumber(row.unit_factor, 1) || 1);
  const costPriceAtSale = round(toNumber(row.product_cost_price, 0) * factor, 4);
  const costTotal = round(quantity * costPriceAtSale, 2);

  const taxes = icmsValue + pisValue + cofinsValue + ipiValue + fcpValue;
  const grossProfitValue = round(netValue - costTotal - taxes, 2);
  const grossMarginPercent = netValue > 0 ? round((grossProfitValue / netValue) * 100, 4) : 0;

  return {
    quantity, unitPrice, discountValue, grossValue, netValue,
    freightAllocated: round(toNumber(row.freight_amount, 0), 2),
    costPriceAtSale, costTotal,
    icmsRate, icmsBase, icmsValue,
    pisRate, pisBase, pisValue,
    cofinsRate, cofinsBase, cofinsValue,
    ipiRate, ipiBase: netValue, ipiValue,
    fcpRate, fcpValue,
    estimatedTaxBurden: round(taxes, 2),
    grossProfitValue, grossMarginPercent
  };
}

function documentAlerts(row, calc) {
  const sku = row.product_code || '-';
  const alerts = [];
  if (!row.product_id) {
    alerts.push({ divergence_type: 'PRODUCT_NOT_FOUND', details: `Produto ${sku} não encontrado no cadastro.` });
  }
  if (row.source_type === 'NFCE' && !row.products_fiscal_id) {
    alerts.push({ divergence_type: 'MISSING_PRODUCT_FISCAL', details: `Produto ${sku} sem cadastro fiscal (productsFiscalV2): impostos da NFC-e zerados.` });
  }
  if (!firstNonEmptyString(row.ncm_code)) {
    alerts.push({ divergence_type: 'MISSING_NCM', details: `Produto ${sku} sem NCM.` });
  }
  if (calc.costPriceAtSale <= 0) {
    alerts.push({
      divergence_type: 'MISSING_COST',
      actual_value: calc.costPriceAtSale,
      details: `Produto ${sku} sem custo: lucro e margem ficam altos.`
    });
  }
  return alerts;
}

function documentLabel(first) {
  const kind = first.source_type === 'NFE' ? 'NF-e' : 'NFC-e';
  const number = first.document_number ? String(first.document_number).replace(/^0+(?=\d)/, '') : `#${first.source_id}`;
  return `${kind} ${number}`;
}

async function deleteCalculationsInPeriod(dateFrom, dateTo, client) {
  const { rows } = await client.query(
    `SELECT sales_tax_calc_id, order_id, source_type
       FROM "${TABLE_TAX_CALC}"
      WHERE issue_date BETWEEN $1 AND $2`,
    [dateFrom, dateTo]
  );
  if (!rows.length) return 0;

  const ids = rows.map((r) => r.sales_tax_calc_id);
  const legacyOrderIds = rows.filter((r) => !r.source_type && r.order_id != null).map((r) => r.order_id);

  await client.query(`DELETE FROM "${TABLE_TAX_CALC_ITEMS}" WHERE sales_tax_calc_id = ANY($1)`, [ids]);
  await client.query(`DELETE FROM "${TABLE_TAX_RECON}" WHERE sales_tax_calc_id = ANY($1)`, [ids]);
  if (legacyOrderIds.length) {
    await client.query(
      `DELETE FROM "${TABLE_TAX_RECON}" WHERE sales_tax_calc_id IS NULL AND order_id = ANY($1)`,
      [legacyOrderIds]
    );
  }
  await client.query(`DELETE FROM "${TABLE_TAX_CALC}" WHERE sales_tax_calc_id = ANY($1)`, [ids]);
  return ids.length;
}

async function saveDocumentCalculation(docRows, client) {
  const first = docRows[0];
  const label = documentLabel(first);

  const totals = {
    gross: 0, discount: 0, net: 0, icms: 0, pis: 0, cofins: 0, ipi: 0, fcp: 0, burden: 0, cost: 0, profit: 0, freight: 0
  };
  const calcs = docRows.map((row) => {
    const calc = computeDocumentItem(row);
    totals.gross += calc.grossValue;
    totals.discount += calc.discountValue;
    totals.net += calc.netValue;
    totals.icms += calc.icmsValue;
    totals.pis += calc.pisValue;
    totals.cofins += calc.cofinsValue;
    totals.ipi += calc.ipiValue;
    totals.fcp += calc.fcpValue;
    totals.burden += calc.estimatedTaxBurden;
    totals.cost += calc.costTotal;
    totals.profit += calc.grossProfitValue;
    totals.freight += calc.freightAllocated;
    return { row, calc };
  });
  Object.keys(totals).forEach((k) => { totals[k] = round(totals[k], 2); });
  const freightTotal = first.source_type === 'NFCE' ? round(toNumber(first.doc_freight, 0), 2) : totals.freight;
  const marginPercent = totals.net > 0 ? round((totals.profit / totals.net) * 100, 4) : 0;

  const documentNumber = Number(String(first.document_number ?? '').replace(/\D/g, ''));

  const { rows: headerRows } = await client.query(
    `INSERT INTO "${TABLE_TAX_CALC}" (
       reference_type, reference_id, order_id, order_number, issue_date, customer_id, customer_name, price_id,
       regime_type, gross_total, discount_total, net_total, freight_total,
       icms_total, pis_total, cofins_total, ipi_total, fcp_total, tax_burden_total,
       cost_total, gross_profit_total, margin_percent, status, notes,
       source_type, source_id, document_label, document_key
     ) VALUES (
       $1,$2,$3,$4,$5,NULL,$6,NULL,
       'LUCRO_REAL',$7,$8,$9,$10,
       $11,$12,$13,$14,$15,$16,
       $17,$18,$19,'CALCULATED',$20,
       $21,$22,$23,$24
     )
     RETURNING sales_tax_calc_id`,
    [
      first.source_type, first.source_id, first.order_id ?? null,
      Number.isFinite(documentNumber) && documentNumber > 0 ? documentNumber : null,
      first.issue_date, first.customer_name || (first.source_type === 'NFCE' ? 'Consumidor final' : null),
      totals.gross, totals.discount, totals.net, freightTotal,
      totals.icms, totals.pis, totals.cofins, totals.ipi, totals.fcp, totals.burden,
      totals.cost, totals.profit, marginPercent,
      first.source_type === 'NFE' ? 'Impostos da NF-e emitida' : 'Impostos pelo cadastro fiscal V2 (NFC-e do PDV)',
      first.source_type, first.source_id, label, first.document_key || null
    ]
  );
  const calcId = headerRows[0].sales_tax_calc_id;

  for (const { row, calc } of calcs) {
    await insertSalesTaxCalculationItem({
      sales_tax_calc_id: calcId,
      order_id: first.order_id ?? null,
      order_item_id: null,
      sku: row.product_code,
      description: firstNonEmptyString(row.description) || row.product_code,
      quantity: calc.quantity,
      unit: row.unit || null,
      unit_price: calc.unitPrice,
      gross_value: calc.grossValue,
      discount_value: calc.discountValue,
      net_value: calc.netValue,
      freight_allocated: calc.freightAllocated,
      cost_price_at_sale: calc.costPriceAtSale,
      cost_total: calc.costTotal,
      products_fiscal_id: row.products_fiscal_id || null,
      fiscal_profile_id: row.fiscal_profile_id || null,
      fiscal_classification_id: row.fiscal_classification_id || null,
      ncm_code: firstNonEmptyString(row.ncm_code),
      cest_code: firstNonEmptyString(row.cest_code),
      cfop_exit: firstNonEmptyString(row.cfop_exit),
      origin_code: firstNonEmptyString(row.origin_code),
      icms_cst: firstNonEmptyString(row.icms_cst),
      icms_rate: calc.icmsRate,
      icms_base: calc.icmsBase,
      icms_value: calc.icmsValue,
      pis_cst: firstNonEmptyString(row.pis_cst),
      pis_rate: calc.pisRate,
      pis_base: calc.pisBase,
      pis_value: calc.pisValue,
      cofins_cst: firstNonEmptyString(row.cofins_cst),
      cofins_rate: calc.cofinsRate,
      cofins_base: calc.cofinsBase,
      cofins_value: calc.cofinsValue,
      ipi_cst: null,
      ipi_rate: calc.ipiRate,
      ipi_base: calc.ipiBase,
      ipi_value: calc.ipiValue,
      fcp_rate: calc.fcpRate,
      fcp_value: calc.fcpValue,
      ibpt_nacional: null,
      ibpt_importado: null,
      ibpt_estadual: null,
      ibpt_municipal: null,
      estimated_tax_burden: calc.estimatedTaxBurden,
      gross_profit_value: calc.grossProfitValue,
      gross_margin_percent: calc.grossMarginPercent
    }, client);

    for (const alert of documentAlerts(row, calc)) {
      await client.query(
        `INSERT INTO "${TABLE_TAX_RECON}" (
           reference_type, reference_id, order_id, order_item_id, sku, divergence_type,
           expected_value, actual_value, difference_value, details, status, sales_tax_calc_id
         ) VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,'OPEN',$10)`,
        [
          first.source_type, first.source_id, first.order_id ?? null, row.product_code || null,
          alert.divergence_type, alert.expected_value ?? null, alert.actual_value ?? null,
          alert.difference_value ?? null, `${label}: ${alert.details}`, calcId
        ]
      );
    }
  }

  return calcId;
}

export async function calculateSalesTaxesByDocuments(dateFrom, dateTo) {
  await ensureDocumentSchema();

  const [nfe, nfce] = await Promise.all([
    fetchNfeDocumentRows(dateFrom, dateTo),
    fetchNfceDocumentRows(dateFrom, dateTo),
  ]);

  const groups = new Map();
  for (const row of [...nfe.rows, ...nfce.rows]) {
    const key = `${row.source_type}:${row.source_id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const skipped = [];
  // NF-e válidas sem itens gravados na emissão (ex.: notas importadas do sistema antigo)
  for (const inv of nfe.invoices) {
    if (!groups.has(`NFE:${inv.invoice_id}`)) {
      skipped.push({
        source_type: 'NFE',
        source_id: inv.invoice_id,
        document: `NF-e ${inv.nfe_number ?? `#${inv.invoice_id}`}`,
        error: 'nota sem os itens da emissão gravados no ERP'
      });
    }
  }

  const client = await pool.connect();
  const calculationIds = [];
  let removed = 0;
  try {
    await client.query('BEGIN');
    removed = await deleteCalculationsInPeriod(dateFrom, dateTo, client);

    for (const [key, docRows] of groups) {
      await client.query('SAVEPOINT doc');
      try {
        calculationIds.push(await saveDocumentCalculation(docRows, client));
        await client.query('RELEASE SAVEPOINT doc');
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT doc');
        console.warn(`[salesTaxCalculation] ${key} pulado:`, err.message);
        skipped.push({
          source_type: docRows[0].source_type,
          source_id: docRows[0].source_id,
          document: documentLabel(docRows[0]),
          error: err.message
        });
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const nfeCount = nfe.invoices.length;
  const nfceCount = nfce.sales.length;

  return {
    date_from: dateFrom,
    date_to: dateTo,
    documents_found: nfeCount + nfceCount,
    nfe_found: nfeCount,
    nfce_found: nfceCount,
    orders_found: nfeCount + nfceCount,
    calculated_count: calculationIds.length,
    calculation_ids: calculationIds,
    removed_previous: removed,
    skipped_count: skipped.length,
    skipped
  };
}
