// ╔══════════════════════════════════════════════════════════════════╗
// ║ dashBoardRoutes.js — Rotas de KPIs / Dashboards da Home         ║
// ║ KPI: vendas, receber, pagar, inadimplências, NFC-e              ║
// ╚══════════════════════════════════════════════════════════════════╝

import express from 'express';
import pool from '../config/db.js';

const router = express.Router();

/* Utilitário: ano/mês atuais */
function hojeYM() {
  const now = new Date();
  return {
    ano: now.getFullYear(),
    mes: now.getMonth() + 1,
  };
}

function dataIsoValida(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
    ? text
    : '';
}

function periodoMesAtual() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return {
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function resolverPeriodo(req) {
  const defaults = periodoMesAtual();
  const startDate = dataIsoValida(req.query?.startDate) || defaults.startDate;
  const endDate = dataIsoValida(req.query?.endDate) || defaults.endDate;

  if (startDate > endDate) {
    const error = new Error('A data inicial não pode ser maior que a data final.');
    error.status = 400;
    throw error;
  }

  return { startDate, endDate };
}

// Período opcional: sem datas na URL a rota mantém o comportamento antigo (sem filtro).
function resolverPeriodoOpcional(req) {
  if (!req.query?.startDate && !req.query?.endDate) return null;
  return resolverPeriodo(req);
}

// Status de NF-e que NÃO entram na venda
const NFE_EXCLUIR = [
  'CANCELADO',
  'CANCELADA',
  'CANCELLED',
  'DENIED',
  'REJEITADO',
  'REJEITADA',
  'REJECTED',
];

/* ----------------------------------------------------------------------
 * TOTAL À RECEBER DO DIA
 * ------------------------------------------------------------------- */
router.get('/total-receber-dia', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT COALESCE(SUM(value - COALESCE(amount_paid, 0)), 0) AS valor
      FROM public."accountsReceivable"
      WHERE due_date = CURRENT_DATE
        AND status IN ('PENDING', 'OVERDUE', 'PARTIAL')
    `);
    return res.json({ ok: true, valor: rows[0]?.valor || 0 });
  } catch (err) {
    console.error('[DASHBOARD] total-receber-dia error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao calcular Total à Receber do dia' });
  }
});

/* ----------------------------------------------------------------------
 * TOTAL À PAGAR DO DIA
 * ------------------------------------------------------------------- */
router.get('/total-pagar-dia', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT COALESCE(SUM(total_value - COALESCE(amount_paid, 0)), 0) AS valor
      FROM public."accountsPayable"
      WHERE due_date = CURRENT_DATE
        AND status IN ('PENDING', 'OVERDUE', 'PARTIAL')
    `);
    return res.json({ ok: true, valor: rows[0]?.valor || 0 });
  } catch (err) {
    console.error('[DASHBOARD] total-pagar-dia error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao calcular Total à Pagar do dia' });
  }
});

/* TOTAL GERAL EM ABERTO — RECEBER */
router.get('/total-receber', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        COALESCE(SUM(GREATEST(value - COALESCE(amount_paid, 0), 0)), 0) AS valor,
        COUNT(*)::int AS quantidade
      FROM public."accountsReceivable"
      WHERE UPPER(COALESCE(status, '')) IN ('PENDING', 'OVERDUE', 'PARTIAL')
        AND GREATEST(value - COALESCE(amount_paid, 0), 0) > 0
    `);
    return res.json({
      ok: true,
      valor: Number(rows[0]?.valor || 0),
      quantidade: Number(rows[0]?.quantidade || 0),
    });
  } catch (err) {
    console.error('[DASHBOARD] total-receber error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao calcular Total à Receber' });
  }
});

/* TOTAL GERAL EM ABERTO — PAGAR */
router.get('/total-pagar', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        COALESCE(SUM(GREATEST(total_value - COALESCE(amount_paid, 0), 0)), 0) AS valor,
        COUNT(*)::int AS quantidade
      FROM public."accountsPayable"
      WHERE UPPER(COALESCE(status, '')) IN ('PENDING', 'OVERDUE', 'PARTIAL')
        AND GREATEST(total_value - COALESCE(amount_paid, 0), 0) > 0
    `);
    return res.json({
      ok: true,
      valor: Number(rows[0]?.valor || 0),
      quantidade: Number(rows[0]?.quantidade || 0),
    });
  } catch (err) {
    console.error('[DASHBOARD] total-pagar error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao calcular Total à Pagar' });
  }
});

/* ----------------------------------------------------------------------
 * FLUXO FINANCEIRO DIÁRIO — GRÁFICOS
 * ------------------------------------------------------------------- */
router.get('/fluxo-financeiro', async (req, res) => {
  try {
    const { startDate, endDate } = resolverPeriodo(req);

    const receivablesSql = `
      WITH days AS (
        SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS date
      ), expected AS (
        SELECT due_date::date AS date, COALESCE(SUM(value), 0)::numeric AS value
        FROM public."accountsReceivable"
        WHERE due_date BETWEEN $1::date AND $2::date
          AND UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'CANCELED')
        GROUP BY due_date::date
      ), settled AS (
        SELECT payment_date::date AS date, COALESCE(SUM(amount_paid), 0)::numeric AS value
        FROM public."accountsReceivable"
        WHERE payment_date BETWEEN $1::date AND $2::date
          AND COALESCE(amount_paid, 0) > 0
        GROUP BY payment_date::date
      )
      SELECT d.date, COALESCE(e.value, 0) AS expected, COALESCE(s.value, 0) AS settled
      FROM days d
      LEFT JOIN expected e ON e.date = d.date
      LEFT JOIN settled s ON s.date = d.date
      ORDER BY d.date
    `;

    const payablesSql = `
      WITH days AS (
        SELECT generate_series($1::date, $2::date, INTERVAL '1 day')::date AS date
      ), expected AS (
        SELECT due_date::date AS date, COALESCE(SUM(total_value), 0)::numeric AS value
        FROM public."accountsPayable"
        WHERE due_date BETWEEN $1::date AND $2::date
          AND UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'CANCELED')
        GROUP BY due_date::date
      ), settled AS (
        SELECT payment_date::date AS date, COALESCE(SUM(amount_paid), 0)::numeric AS value
        FROM public."accountsPayable"
        WHERE payment_date BETWEEN $1::date AND $2::date
          AND COALESCE(amount_paid, 0) > 0
        GROUP BY payment_date::date
      )
      SELECT d.date, COALESCE(e.value, 0) AS expected, COALESCE(s.value, 0) AS settled
      FROM days d
      LEFT JOIN expected e ON e.date = d.date
      LEFT JOIN settled s ON s.date = d.date
      ORDER BY d.date
    `;

    const [receivablesResult, payablesResult] = await Promise.all([
      pool.query(receivablesSql, [startDate, endDate]),
      pool.query(payablesSql, [startDate, endDate]),
    ]);

    const normalizeRows = (rows) => rows.map((row) => ({
      date: row.date,
      expected: Number(row.expected || 0),
      settled: Number(row.settled || 0),
    }));

    return res.json({
      ok: true,
      period: { startDate, endDate },
      receivables: normalizeRows(receivablesResult.rows),
      payables: normalizeRows(payablesResult.rows),
    });
  } catch (err) {
    console.error('[DASHBOARD] fluxo-financeiro error:', err);
    return res.status(Number(err?.status) || 500).json({
      ok: false,
      error: err?.message || 'Erro ao carregar fluxo financeiro',
    });
  }
});

/* ----------------------------------------------------------------------
 * 1) VENDAS DO DIA
 *    • Fonte oficial: public."invoicesIssued"
 *    • Soma total_amount das NF-e emitidas no dia
 *    • Exclui canceladas/rejeitadas/denegadas
 * ------------------------------------------------------------------- */
router.get('/vendas-dia', async (req, res) => {
  try {
    const sql = `
      SELECT
        COALESCE(SUM(ii.total_amount), 0) AS valor,
        COUNT(*)::int AS quantidade
      FROM public."invoicesIssued" ii
      WHERE ii.issued_date = CURRENT_DATE
        AND ii.cancelled_at IS NULL
        AND COALESCE(ii.nfe_status, '') <> ALL($1::text[])
    `;

    const { rows } = await pool.query(sql, [NFE_EXCLUIR]);
    const row = rows[0] || {};

    return res.json({
      ok: true,
      valor: row.valor || 0,
      quantidade: Number(row.quantidade || 0),
    });
  } catch (err) {
    console.error('[DASHBOARD] vendas-dia error:', err);
    res
      .status(500)
      .json({ ok: false, error: 'Erro ao calcular vendas do dia' });
  }
});

/* ----------------------------------------------------------------------
 * 2) VENDAS DO MÊS
 *    • Fonte oficial: public."invoicesIssued"
 *    • Soma total_amount das NF-e emitidas no mês
 *    • Exclui canceladas/rejeitadas/denegadas
 * ------------------------------------------------------------------- */
router.get('/vendas-mes', async (req, res) => {
  try {
    const { ano, mes } = hojeYM();

    const sql = `
      SELECT
        COALESCE(SUM(ii.total_amount), 0) AS valor,
        COUNT(*)::int AS quantidade
      FROM public."invoicesIssued" ii
      WHERE EXTRACT(YEAR FROM ii.issued_date) = $1
        AND EXTRACT(MONTH FROM ii.issued_date) = $2
        AND ii.cancelled_at IS NULL
        AND COALESCE(ii.nfe_status, '') <> ALL($3::text[])
    `;

    const { rows } = await pool.query(sql, [ano, mes, NFE_EXCLUIR]);
    const row = rows[0] || {};

    return res.json({
      ok: true,
      valor: row.valor || 0,
      quantidade: Number(row.quantidade || 0),
    });
  } catch (err) {
    console.error('[DASHBOARD] vendas-mes error:', err);
    res
      .status(500)
      .json({ ok: false, error: 'Erro ao calcular vendas do mês' });
  }
});

/* ----------------------------------------------------------------------
 * 3) TOTAL À RECEBER DO MÊS (BRUTO PENDENTE)
 * ------------------------------------------------------------------- */
router.get('/total-receber-mes', async (req, res) => {
  try {
    // startDate/endDate do cabeçalho da home; padrão = mês atual.
    const { startDate, endDate } = resolverPeriodo(req);

    const sql = `
      SELECT 
        COALESCE(
          SUM(
            CASE 
              WHEN status IN ('PENDING','OVERDUE')
                THEN value
              ELSE 0
            END
          ),
        0) AS valor
      FROM public."accountsReceivable"
      WHERE due_date BETWEEN $1::date AND $2::date
    `;

    const { rows } = await pool.query(sql, [startDate, endDate]);
    return res.json({ ok: true, valor: rows[0].valor, period: { startDate, endDate } });
  } catch (err) {
    console.error('[DASHBOARD] total-receber-mes error:', err);
    res.status(Number(err?.status) || 500).json({
      ok: false,
      error: 'Erro ao calcular Total à Receber do mês',
    });
  }
});

/* ----------------------------------------------------------------------
 * 4) TOTAL À PAGAR DO MÊS (Fornecedores)
 * ------------------------------------------------------------------- */
router.get('/total-pagar-mes', async (req, res) => {
  try {
    // startDate/endDate do cabeçalho da home; padrão = mês atual.
    const { startDate, endDate } = resolverPeriodo(req);

    const sql = `
      SELECT 
        COALESCE(
          SUM(
            CASE 
              WHEN status IN ('PENDING','OVERDUE') 
                THEN total_value - COALESCE(amount_paid, 0)
              ELSE 0
            END
          ),
        0) AS valor
      FROM public."accountsPayable"
      WHERE due_date BETWEEN $1::date AND $2::date
    `;

    const { rows } = await pool.query(sql, [startDate, endDate]);
    return res.json({ ok: true, valor: rows[0].valor, period: { startDate, endDate } });
  } catch (err) {
    console.error('[DASHBOARD] total-pagar-mes error:', err);
    res.status(Number(err?.status) || 500).json({
      ok: false,
      error: 'Erro ao calcular Total à Pagar do mês',
    });
  }
});

/* ----------------------------------------------------------------------
 * 5) TOTAL INADIMPLÊNCIAS (Clientes)
 * ------------------------------------------------------------------- */
router.get('/inadimplencia', async (req, res) => {
  try {
    const periodo = resolverPeriodoOpcional(req);
    const sql = `
      SELECT
        COALESCE(SUM(value), 0) AS total_aberto,
        COUNT(*)                AS titulos_abertos
      FROM public."accountsReceivable"
      WHERE status = 'OVERDUE'
        ${periodo ? 'AND due_date BETWEEN $1::date AND $2::date' : ''}
    `;

    const { rows } = await pool.query(sql, periodo ? [periodo.startDate, periodo.endDate] : []);
    const row = rows[0] || {};

    const totalAberto = Number(row.total_aberto) || 0;
    const titulosAbertos = Number(row.titulos_abertos) || 0;

    return res.json({
      ok: true,
      totalAberto,
      titulosAbertos,
    });
  } catch (err) {
    console.error('[DASHBOARD][INADIMPLENCIA]', err);
    return res.status(Number(err?.status) || 500).json({
      ok: false,
      message: 'Erro ao calcular Total Inadimplências',
      error: err.message,
    });
  }
});

/* ----------------------------------------------------------------------
 * 6) INADIMPLÊNCIA DESPESAS (Fornecedores)
 * ------------------------------------------------------------------- */
router.get('/inadimplencia-despesas', async (req, res) => {
  try {
    const periodo = resolverPeriodoOpcional(req);
    const sql = `
      SELECT
        COUNT(*) FILTER (WHERE status IN ('OVERDUE')) AS atrasados,
        COUNT(*) AS total
      FROM public."accountsPayable"
      ${periodo ? 'WHERE due_date BETWEEN $1::date AND $2::date' : ''}
    `;

    const { rows } = await pool.query(sql, periodo ? [periodo.startDate, periodo.endDate] : []);
    const atrasados = Number(rows[0].atrasados || 0);
    const total = Number(rows[0].total || 0);

    const perc = total > 0 ? (atrasados / total) * 100 : 0;

    return res.json({
      ok: true,
      percentual: perc,
      titulosEmAtraso: atrasados,
    });
  } catch (err) {
    console.error('[DASHBOARD] inadimplencia-despesas error:', err);
    res.status(Number(err?.status) || 500).json({
      ok: false,
      error: 'Erro ao calcular inadimplência de despesas',
    });
  }
});

/* ----------------------------------------------------------------------
 * 7) KPI NFC-e — Total do mês (somente AUTORIZADA)
 * ------------------------------------------------------------------- */
router.get('/nfce-mes', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `
      SELECT
        COALESCE(SUM(recebido - COALESCE(troco, 0)), 0) AS total,
        COUNT(*)::int AS quantidade
      FROM public."pdvSales"
      WHERE nfce_status = 'AUTORIZADA'
        AND created_at >= date_trunc('month', now())
        AND created_at <  (date_trunc('month', now()) + INTERVAL '1 month');
      `
    );

    const row = rows[0] || { total: 0, quantidade: 0 };
    res.json(row);
  } catch (err) {
    console.error('[dashboard] /nfce-mes erro:', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

/* ----------------------------------------------------------------------
 * 8) KPI NFC-e — Total do dia (somente AUTORIZADA)
 * ------------------------------------------------------------------- */
router.get('/nfce-dia', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `
      SELECT
        COALESCE(SUM(recebido - COALESCE(troco, 0)), 0) AS total,
        COUNT(*)::int AS quantidade
      FROM public."pdvSales"
      WHERE nfce_status = 'AUTORIZADA'
        AND DATE(created_at) = CURRENT_DATE;
      `
    );

    const row = rows[0] || { total: 0, quantidade: 0 };
    res.json(row);
  } catch (err) {
    console.error('[dashboard] /nfce-dia erro:', err);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

/* ----------------------------------------------------------------------
 * 9) VENDAS E-COMMERCE — DIA
 *    • Soma subtotal + frete dos pedidos com pagamento recebido
 * ------------------------------------------------------------------- */
router.get('/ecommerce-vendas-dia', async (req, res) => {
  try {
    const sql = `
      SELECT
        COALESCE(
          SUM(subtotal + COALESCE(shipping_value, 0)),
        0) AS valor
      FROM public."ecommerceOrders"
      WHERE created_at::date = CURRENT_DATE
        AND COALESCE(asaas_status, '') IN (
          'RECEIVED',
          'RECEIVED_IN_CASH',
          'CONFIRMED',
          'RECEIVED_PARTIAL'
        )
    `;

    const { rows } = await pool.query(sql);
    return res.json({ ok: true, valor: rows[0].valor });
  } catch (err) {
    console.error('[DASHBOARD] ecommerce-vendas-dia error:', err);
    res.status(500).json({
      ok: false,
      error: 'Erro ao calcular vendas E-commerce do dia',
    });
  }
});

/* ----------------------------------------------------------------------
 * 10) VENDAS E-COMMERCE — MÊS
 *    • Soma subtotal + frete com pagamento recebido
 * ------------------------------------------------------------------- */
router.get('/ecommerce-vendas-mes', async (req, res) => {
  try {
    const { ano, mes } = hojeYM();

    const sql = `
      SELECT
        COALESCE(
          SUM(subtotal + COALESCE(shipping_value, 0)),
        0) AS valor
      FROM public."ecommerceOrders"
      WHERE EXTRACT(YEAR  FROM created_at) = $1
        AND EXTRACT(MONTH FROM created_at) = $2
        AND COALESCE(asaas_status, '') IN (
          'RECEIVED',
          'RECEIVED_IN_CASH',
          'CONFIRMED',
          'RECEIVED_PARTIAL'
        )
    `;

    const { rows } = await pool.query(sql, [ano, mes]);
    return res.json({ ok: true, valor: rows[0].valor });
  } catch (err) {
    console.error('[DASHBOARD] ecommerce-vendas-mes error:', err);
    res.status(500).json({
      ok: false,
      error: 'Erro ao calcular vendas E-commerce do mês',
    });
  }
});

/* ----------------------------------------------------------------------
 * 11) BETTER DATE TO BUY ALERTS
 * ------------------------------------------------------------------- */
router.get('/better-date-to-buy-alerts', async (req, res) => {
  try {
    const sql = `
      SELECT
        b.better_date_to_buy_id,
        b.best_date_to_buy,
        b.alert_date,
        c.customer_id,
        c.trade_name,
        p.product_id,
        p.description
      FROM "betterDateToBuy" b
      JOIN customers c
        ON c.customer_id = b.customer_id
      JOIN products p
        ON p.product_id = b.product_id
      WHERE
        b.alert_date <= CURRENT_DATE
        AND b.alert_sent = false
        AND b.status = 'active'
      ORDER BY b.alert_date ASC
      LIMIT 10
    `;

    const { rows } = await pool.query(sql);

    return res.json({
      ok: true,
      total: rows.length,
      alerts: rows
    });

  } catch (err) {
    console.error(
      '[DASHBOARD] better-date-to-buy-alerts:',
      err
    );

    return res.status(500).json({
      ok: false,
      error: 'Erro ao carregar Better Date To Buy'
    });
  }
});

/* ----------------------------------------------------------------------
 * 12) ALERTA DE ESTOQUE ABAIXO DO MÍNIMO
 * ------------------------------------------------------------------- */
router.get('/stock-alerts', async (req, res) => {
  try {
    const sql = `
      SELECT
        ps.product_stock_id,
        p.product_id,
        p.product_code,
        p.description,

        COALESCE(ps.stock_qty, 0) AS current_qty,
        COALESCE(ps.stock_min, 0) AS stock_min,
        COALESCE(ps.stock_max, 0) AS stock_max,

        (
          COALESCE(ps.stock_min, 0)
          -
          COALESCE(ps.stock_qty, 0)
        ) AS replenish_needed

      FROM public."products" p
      JOIN public."productsStock" ps
        ON p.product_stock_id = ps.product_stock_id

      WHERE
        COALESCE(ps.stock_qty, 0)
          < COALESCE(ps.stock_min, 0)

      ORDER BY
        replenish_needed DESC,
        p.description ASC

      LIMIT 20;
    `;

    const { rows } = await pool.query(sql);

    return res.json({
      ok: true,
      count: rows.length,
      alerts: rows
    });

  } catch (err) {
    console.error(
      '[DASHBOARD] stock-alerts error:',
      err
    );

    return res.status(500).json({
      ok: false,
      error: 'Erro ao carregar alertas de estoque'
    });
  }
});

/* ----------------------------------------------------------------------
 * HOME — "O que precisa de atenção hoje"
 *   Contas que vencem hoje e títulos em atraso (saldo em aberto > 0).
 * ------------------------------------------------------------------- */
const OPEN_STATUS_SQL = `UPPER(COALESCE(status, '')) IN ('PENDING', 'OVERDUE', 'PARTIAL')`;

router.get('/hoje-resumo', async (_req, res) => {
  try {
    const receivableSql = `
      SELECT
        COALESCE(SUM(saldo) FILTER (WHERE due_date::date = CURRENT_DATE), 0) AS hoje_valor,
        COUNT(*) FILTER (WHERE due_date::date = CURRENT_DATE)::int           AS hoje_qtd,
        COALESCE(SUM(saldo) FILTER (WHERE due_date::date < CURRENT_DATE), 0)  AS vencidos_valor,
        COUNT(*) FILTER (WHERE due_date::date < CURRENT_DATE)::int            AS vencidos_qtd,
        COUNT(DISTINCT customer_id) FILTER (WHERE due_date::date < CURRENT_DATE)::int AS vencidos_clientes
      FROM (
        SELECT due_date, customer_id, GREATEST(value - COALESCE(amount_paid, 0), 0) AS saldo
        FROM public."accountsReceivable"
        WHERE ${OPEN_STATUS_SQL}
      ) t
      WHERE saldo > 0
    `;
    const payableSql = `
      SELECT
        COALESCE(SUM(saldo) FILTER (WHERE due_date::date = CURRENT_DATE), 0) AS hoje_valor,
        COUNT(*) FILTER (WHERE due_date::date = CURRENT_DATE)::int           AS hoje_qtd,
        COALESCE(SUM(saldo) FILTER (WHERE due_date::date < CURRENT_DATE), 0)  AS atrasados_valor,
        COUNT(*) FILTER (WHERE due_date::date < CURRENT_DATE)::int            AS atrasados_qtd
      FROM (
        SELECT due_date, GREATEST(total_value - COALESCE(amount_paid, 0), 0) AS saldo
        FROM public."accountsPayable"
        WHERE ${OPEN_STATUS_SQL}
      ) t
      WHERE saldo > 0
    `;

    const [rec, pay] = await Promise.all([pool.query(receivableSql), pool.query(payableSql)]);
    const r = rec.rows[0] || {};
    const p = pay.rows[0] || {};

    return res.json({
      ok: true,
      receber: {
        hojeValor: Number(r.hoje_valor || 0),
        hojeQtd: Number(r.hoje_qtd || 0),
        vencidosValor: Number(r.vencidos_valor || 0),
        vencidosQtd: Number(r.vencidos_qtd || 0),
        vencidosClientes: Number(r.vencidos_clientes || 0),
      },
      pagar: {
        hojeValor: Number(p.hoje_valor || 0),
        hojeQtd: Number(p.hoje_qtd || 0),
        atrasadosValor: Number(p.atrasados_valor || 0),
        atrasadosQtd: Number(p.atrasados_qtd || 0),
      },
    });
  } catch (err) {
    console.error('[DASHBOARD] hoje-resumo error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao carregar as pendências de hoje' });
  }
});

/* ----------------------------------------------------------------------
 * HOME — Próximos vencimentos (receber e pagar), de hoje até +N dias.
 *   ?dias=7&limit=8&tipos=receber,pagar
 * ------------------------------------------------------------------- */
router.get('/proximos-vencimentos', async (req, res) => {
  try {
    const dias = Math.min(Math.max(parseInt(req.query?.dias, 10) || 7, 0), 60);
    const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 8, 1), 50);
    const tipos = String(req.query?.tipos || 'receber,pagar').toLowerCase().split(',').map((t) => t.trim());
    const wantRec = tipos.includes('receber');
    const wantPay = tipos.includes('pagar');

    if (!wantRec && !wantPay) return res.json({ ok: true, dias, total: 0, items: [] });

    const parts = [];
    if (wantRec) {
      parts.push(`
        SELECT 'RECEBER' AS tipo, ar.due_date::date AS due_date,
               GREATEST(ar.value - COALESCE(ar.amount_paid, 0), 0) AS valor,
               COALESCE(NULLIF(TRIM(c.trade_name), ''), NULLIF(TRIM(ar.description), ''), 'Cliente') AS nome
        FROM public."accountsReceivable" ar
        LEFT JOIN public."customers" c ON c.customer_id = ar.customer_id
        WHERE UPPER(COALESCE(ar.status, '')) IN ('PENDING', 'OVERDUE', 'PARTIAL')
          AND ar.due_date::date BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
          AND GREATEST(ar.value - COALESCE(ar.amount_paid, 0), 0) > 0`);
    }
    if (wantPay) {
      parts.push(`
        SELECT 'PAGAR' AS tipo, ap.due_date::date AS due_date,
               GREATEST(ap.total_value - COALESCE(ap.amount_paid, 0), 0) AS valor,
               COALESCE(NULLIF(TRIM(s.name), ''), NULLIF(TRIM(ap.document_number), ''), 'Fornecedor') AS nome
        FROM public."accountsPayable" ap
        LEFT JOIN public.suppliers s ON s.supplier_id = ap.supplier_id
        WHERE UPPER(COALESCE(ap.status, '')) IN ('PENDING', 'OVERDUE', 'PARTIAL')
          AND ap.due_date::date BETWEEN CURRENT_DATE AND CURRENT_DATE + $1::int
          AND GREATEST(ap.total_value - COALESCE(ap.amount_paid, 0), 0) > 0`);
    }

    const sql = `
      SELECT tipo, to_char(due_date, 'YYYY-MM-DD') AS due_date, valor, nome,
             (due_date = CURRENT_DATE) AS hoje,
             COUNT(*) OVER()::int AS total
      FROM (${parts.join(' UNION ALL ')}) t
      ORDER BY due_date ASC, valor DESC
      LIMIT $2
    `;

    // Totais por dia (gráfico da Home): soma de TODOS os títulos, não só os do limite.
    const sqlByDay = `
      SELECT to_char(due_date, 'YYYY-MM-DD') AS due_date,
             SUM(CASE WHEN tipo = 'RECEBER' THEN valor ELSE 0 END) AS receber,
             SUM(CASE WHEN tipo = 'PAGAR' THEN valor ELSE 0 END) AS pagar,
             COUNT(*)::int AS titulos
      FROM (${parts.join(' UNION ALL ')}) t
      GROUP BY due_date
      ORDER BY due_date ASC
    `;

    const [{ rows }, { rows: dayRows }] = await Promise.all([
      pool.query(sql, [dias, limit]),
      pool.query(sqlByDay, [dias]),
    ]);
    return res.json({
      ok: true,
      dias,
      total: Number(rows[0]?.total || 0),
      porDia: dayRows.map((row) => ({
        dueDate: row.due_date,
        receber: Number(row.receber || 0),
        pagar: Number(row.pagar || 0),
        titulos: Number(row.titulos || 0),
      })),
      items: rows.map((row) => ({
        tipo: row.tipo,
        dueDate: row.due_date,
        hoje: row.hoje === true,
        valor: Number(row.valor || 0),
        nome: row.nome,
      })),
    });
  } catch (err) {
    console.error('[DASHBOARD] proximos-vencimentos error:', err);
    return res.status(500).json({ ok: false, error: 'Erro ao carregar os próximos vencimentos' });
  }
});

export default router;
