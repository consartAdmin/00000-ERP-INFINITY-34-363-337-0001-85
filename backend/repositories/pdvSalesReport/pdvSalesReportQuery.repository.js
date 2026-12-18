// ╔════════════════════════════════════════════════════════════════════╗
// ║ pdvSalesReportQuery.repository.js — getPdvSalesReportData          ║
// ║ Tabelas: public."pdvSales" / public."pdvSalesItems"                ║
// ║ Retorno: { filters, summary, detailByDay, detailByCustomer,        ║
// ║            detailBySale }                                          ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../../config/db.js';
import { TABLE_PDV_SALES, TABLE_PDV_SALES_ITEMS } from './pdvSalesReport.constants.js';
const TZ = 'America/Sao_Paulo';
const LOCAL_AT = `(s."created_at" AT TIME ZONE 'UTC' AT TIME ZONE '${TZ}')`;

/** Hoje (aaaa-mm-dd) em Brasília, deslocado de `offsetDays`. */
function brDay(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** Aceita aaaa-mm-dd (ou ISO com hora: usa o dia de Brasília). */
function toDay(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** Período: datas informadas → mês/ano → últimos 30 dias. Só uma data: até hoje (ou o próprio dia). */
export function resolveDayRange({ startDate, endDate, month, year } = {}) {
  let startDay = toDay(startDate);
  let endDay = toDay(endDate);
  if (!startDay && !endDay && month) {
    const y = Number(year) || Number(brDay().slice(0, 4));
    const m = Number(month);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    startDay = `${y}-${String(m).padStart(2, '0')}-01`;
    endDay = `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  }
  if (startDay && !endDay) endDay = startDay > brDay() ? startDay : brDay();
  if (!startDay && endDay) startDay = endDay;
  if (!startDay) {
    startDay = brDay(-30);
    endDay = brDay();
  }
  if (startDay > endDay) [startDay, endDay] = [endDay, startDay];
  return { startDay, endDay };
}


export const SALE_TYPE = Object.freeze({
  ALL: 'TODAS',
  NFCE: 'NFCE',
  SEM_VALOR_FISCAL: 'SEM_VALOR_FISCAL'
});

/** Aceita TODAS | NFCE | SEM_VALOR_FISCAL (default TODAS). */
export function normalizeSaleType(value) {
  const v = String(value || '').trim().toUpperCase();
  if (v === SALE_TYPE.NFCE || v === SALE_TYPE.SEM_VALOR_FISCAL) return v;
  return SALE_TYPE.ALL;
}

function saleTypeWhere(value) {
  const type = normalizeSaleType(value);
  if (type === SALE_TYPE.NFCE) return `s."nfce_status" = 'AUTORIZADA'`;
  if (type === SALE_TYPE.SEM_VALOR_FISCAL) return `s."nfce_status" = '${SALE_TYPE.SEM_VALOR_FISCAL}'`;
  return `s."nfce_status" IN ('AUTORIZADA', '${SALE_TYPE.SEM_VALOR_FISCAL}')`;
}

/**
 * Monta o relatório PDV a partir dos filtros
 * @param {Object} filters { startDate, endDate, month, year }
 */
export async function getPdvSalesReportData(filters = {}) {
  const client = await pool.connect();

  try {
    const {
      startDate,
      endDate,
      month,
      year,
      saleType
      // (reservado) customerId, productId...
    } = filters;

    // Período em DIAS de Brasília (aaaa-mm-dd), data final inclusiva.
    const { startDay, endDay } = resolveDayRange({ startDate, endDate, month, year });
    const startDateIso = startDay;
    const endDateIso = endDay;

    // -------------------------------------------------------------------
    // WHERE base: período + status (FECHADA) + nfce_status (AUTORIZADA)
    // -------------------------------------------------------------------
    const where = [];
    const params = [];
    let idx = 1;

    // created_at é gravado em hora UTC (timestamp sem fuso): compara pelo dia de Brasília
    where.push(`${LOCAL_AT} >= $${idx++}::date`);
    params.push(startDay);

    where.push(`${LOCAL_AT} < ($${idx++}::date + 1)`);
    params.push(endDay);

    where.push(`s."status" = 'FECHADA'`);
    // Tipo de venda: com NFC-e autorizada, sem valor fiscal (cupom do PDV) ou todas
    where.push(saleTypeWhere(saleType));

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const baseCte = `
      WITH sales_with_items AS (
        SELECT
          s."sale_id",
          s."created_at",
          ${LOCAL_AT} AS local_at,
          s."customer_name",
          -- Valor da venda: total do cupom (recebido inclui o troco)
          COALESCE(s."total", s."recebido" - COALESCE(s."troco", 0), s."recebido") AS recebido,
          s."nfce_number",
          s."nfce_status",
          s."nfce_key",
          s."pdv_origin",
          s."status",
          COALESCE(SUM(i."quantity"), 0) AS items_count
        FROM ${TABLE_PDV_SALES} s
        LEFT JOIN ${TABLE_PDV_SALES_ITEMS} i
          ON i."sale_id" = s."sale_id"
        ${whereSql}
        GROUP BY
          s."sale_id",
          s."created_at",
          s."customer_name",
          s."total",
          s."recebido",
          s."troco",
          s."nfce_number",
          s."nfce_status",
          s."nfce_key",
          s."pdv_origin",
          s."status"
      )
    `;

    // -------------------------------------------------------------------
    // 1) Summary (KPIs)
    // -------------------------------------------------------------------
    const summarySql = `
      ${baseCte}
      SELECT
        COALESCE(SUM(recebido), 0)        AS total_sold,
        COUNT(*)                          AS orders,
        COALESCE(SUM(items_count), 0)     AS items_sold,
        CASE
          WHEN COUNT(*) > 0
          THEN COALESCE(SUM(recebido), 0) / COUNT(*)
          ELSE 0
        END                               AS avg_ticket,
        0::numeric                        AS gross_profit -- por enquanto
      FROM sales_with_items;
    `;

    const summaryResult = await client.query(summarySql, params);
    const summaryRow = summaryResult.rows[0] || {};

    const summary = {
      totalSold: Number(summaryRow.total_sold || 0),
      orders: Number(summaryRow.orders || 0),
      itemsSold: Number(summaryRow.items_sold || 0),
      avgTicket: Number(summaryRow.avg_ticket || 0),
      grossProfit: Number(summaryRow.gross_profit || 0)
    };

    // -------------------------------------------------------------------
    // 2) Detalhamento por dia
    // -------------------------------------------------------------------
    const byDaySql = `
      ${baseCte}
      SELECT
        to_char(local_at::date, 'YYYY-MM-DD') AS date,
        COUNT(*)                            AS orders,
        COALESCE(SUM(items_count), 0)       AS items,
        COALESCE(SUM(recebido), 0)          AS total
      FROM sales_with_items
      GROUP BY local_at::date
      ORDER BY local_at::date;
    `;

    const byDayResult = await client.query(byDaySql, params);
    const detailByDay = byDayResult.rows.map((row) => ({
      // meio-dia de Brasília: mostra o mesmo dia em qualquer fuso (tela, PDF, Excel)
      date: new Date(`${row.date}T15:00:00Z`),
      orders: Number(row.orders || 0),
      items: Number(row.items || 0),
      total: Number(row.total || 0)
    }));

    // -------------------------------------------------------------------
    // 3) Detalhamento por cliente
    // -------------------------------------------------------------------
    const byCustomerSql = `
      ${baseCte}
      SELECT
        COALESCE(NULLIF(TRIM(customer_name), ''), 'CONSUMIDOR FINAL') AS customer,
        COUNT(*)                            AS orders,
        COALESCE(SUM(items_count), 0)       AS items,
        COALESCE(SUM(recebido), 0)          AS total
      FROM sales_with_items
      GROUP BY COALESCE(NULLIF(TRIM(customer_name), ''), 'CONSUMIDOR FINAL')
      ORDER BY total DESC;
    `;

    const byCustomerResult = await client.query(byCustomerSql, params);
    const detailByCustomer = byCustomerResult.rows.map((row) => ({
      customer: row.customer,
      orders: Number(row.orders || 0),
      items: Number(row.items || 0),
      total: Number(row.total || 0)
    }));

    // -------------------------------------------------------------------
    // 4) Detalhamento por cupom (uma linha por venda)
    // -------------------------------------------------------------------
    const bySaleSql = `
      ${baseCte}
      SELECT
        sale_id,
        created_at,
        COALESCE(NULLIF(TRIM(customer_name), ''), 'CONSUMIDOR FINAL') AS customer,
        items_count                                                  AS items,
        recebido                                                     AS total,
        nfce_number,
        nfce_status,
        nfce_key,
        pdv_origin
      FROM sales_with_items
      ORDER BY created_at, sale_id;
    `;

    const bySaleResult = await client.query(bySaleSql, params);
    const detailBySale = bySaleResult.rows.map((row) => ({
      id: Number(row.sale_id),
      date: row.created_at,
      customer: row.customer,
      items: Number(row.items || 0),
      total: Number(row.total || 0),
      couponNumber: row.nfce_number,
      saleType: row.nfce_status === SALE_TYPE.SEM_VALOR_FISCAL ? SALE_TYPE.SEM_VALOR_FISCAL : SALE_TYPE.NFCE,
      nfceKey: row.nfce_key || null,
      origin: row.pdv_origin || null,
      hasXml: row.nfce_status === 'AUTORIZADA' && Boolean(row.nfce_key)
    }));

    return {
      filters: {
        startDate: startDateIso,
        endDate: endDateIso,
        saleType: normalizeSaleType(saleType)
      },
      summary,
      detailByDay,
      detailByCustomer,
      detailBySale
    };
  } finally {
    client.release();
  }
}
