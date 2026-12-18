// ╔════════════════════════════════════════════════════════════════════╗
// ║ pdvSalesReportController.js — Relatório de Vendas PDV (Backend)   ║
// ║ CONSART ERP — Endpoint: GET /api/reports/pdv-sales                ║
// ║                                                                    ║
// ║ Usa: public."pdvSales" e public."pdvSalesItems"                   ║
// ║ Campos chave:                                                     ║
// ║   - Valor da venda:  recebido                                     ║
// ║   - Data base:       created_at                                   ║
// ║   - Cliente:         customer_name                                ║
// ║   - Cupom:           nfce_number                                  ║
// ╚════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';

import archiver from 'archiver';
import { getPdvSalesReportData } from '../repositories/pdvSalesReport/pdvSalesReport.index.js';

const TABLE_PDV_SALES = 'public."pdvSales"';
const TABLE_PDV_SALES_ITEMS = 'public."pdvSalesItems"';

// ---------------------------------------------------------------------
// Helpers de datas
// ---------------------------------------------------------------------

function getPlugNotasHeaders() {
  const environment = String(
    process.env.NFE_AMBIENTE || 'homologacao'
  ).toLowerCase();

  const apiKey = environment === 'producao'
    ? (process.env.PLUGNOTAS_API_KEY_REAL || process.env.PLUGNOTAS_API_KEY)
    : (process.env.PLUGNOTAS_API_KEY_HOMOLOG || process.env.PLUGNOTAS_API_KEY);

  if (!apiKey) {
    throw new Error('A chave da API PlugNotas não está configurada.');
  }

  return {
    Accept: 'application/xml,text/xml,application/octet-stream,*/*',
    'X-API-KEY': apiKey
  };
}

function parseDateOrNull(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function getDefaultDateRange() {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 30);
  return {
    startDateIso: start.toISOString(),
    endDateIso: end.toISOString()
  };
}

export async function downloadPdvSalesXmls(req, res) {
  const client = await pool.connect();

  try {
    const {
      startDate,
      endDate,
      month,
      year
    } = req.query || {};

    let startDateIso = parseDateOrNull(startDate);
    let endDateIso = parseDateOrNull(endDate);

    // Se informou mês, monta o intervalo completo do mês
    if ((!startDateIso || !endDateIso) && month) {
      const selectedYear =
        Number(year) || new Date().getFullYear();

      const selectedMonth = Number(month) - 1;

      const firstDay = new Date(
        Date.UTC(selectedYear, selectedMonth, 1, 0, 0, 0, 0)
      );

      const nextMonth = new Date(
        Date.UTC(selectedYear, selectedMonth + 1, 1, 0, 0, 0, 0)
      );

      startDateIso = firstDay.toISOString();
      endDateIso = new Date(
        nextMonth.getTime() - 1
      ).toISOString();
    }

    // Se nenhuma data foi informada, utiliza os últimos 30 dias
    if (!startDateIso || !endDateIso) {
      const range = getDefaultDateRange();

      startDateIso = range.startDateIso;
      endDateIso = range.endDateIso;
    }

    const sql = `
      SELECT
        s."sale_id",
        s."nfce_number",
        s."nfce_key",
        s."created_at",
        s."nfce_xml_url"
      FROM ${TABLE_PDV_SALES} s
      WHERE s."created_at" >= $1
        AND s."created_at" <= $2
        AND s."status" = 'FECHADA'
        AND s."nfce_status" = 'AUTORIZADA'
        AND s."nfce_xml_url" IS NOT NULL
        AND NULLIF(TRIM(s."nfce_xml_url"), '') IS NOT NULL
      ORDER BY s."created_at", s."sale_id";
    `;

    const result = await client.query(sql, [
      startDateIso,
      endDateIso
    ]);

    if (!result.rows.length) {
      return res.status(404).json({
        error: 'Nenhum XML encontrado para os filtros informados.'
      });
    }

    /*
     * Baixa os XMLs antes de iniciar a resposta ZIP.
     * Assim ainda podemos retornar um JSON de erro caso todos falhem.
     */
    const xmlFiles = [];
    const failedDownloads = [];

    for (const row of result.rows) {
      try {
        const xmlUrl = new URL(row.nfce_xml_url);

        if (!['http:', 'https:'].includes(xmlUrl.protocol)) {
          throw new Error('Protocolo da URL não permitido.');
        }

        const controller = new AbortController();

        const timeout = setTimeout(() => {
          controller.abort();
        }, 30000);

        let xmlResponse;

        try {
          xmlResponse = await fetch(xmlUrl, {
            method: 'GET',
            headers: getPlugNotasHeaders(),
            signal: controller.signal,
            redirect: 'follow'
          });
        } finally {
          clearTimeout(timeout);
        }

        if (!xmlResponse.ok) {
          throw new Error(
            `Servidor do XML retornou HTTP ${xmlResponse.status}.`
          );
        }

        const xmlBuffer = Buffer.from(
          await xmlResponse.arrayBuffer()
        );

        if (!xmlBuffer.length) {
          throw new Error('O XML retornado está vazio.');
        }

        const couponIdentifier = String(
          row.nfce_number ||
          row.nfce_key ||
          row.sale_id
        ).replace(/[^a-zA-Z0-9_-]/g, '_');

        xmlFiles.push({
          filename: `NFCe-${couponIdentifier}.xml`,
          content: xmlBuffer
        });
      } catch (error) {
        console.error(
          `[PDV XML] Falha na venda ${row.sale_id}:`,
          error.message
        );

        failedDownloads.push({
          saleId: row.sale_id,
          nfceNumber: row.nfce_number,
          error: error.message
        });
      }
    }

    if (!xmlFiles.length) {
      return res.status(502).json({
        error: 'Os XMLs foram encontrados, mas não puderam ser baixados.',
        details: failedDownloads
          .map((item) => {
            return `Venda ${item.saleId}: ${item.error}`;
          })
          .join(' | ')
      });
    }

    const fileDate = new Date()
      .toISOString()
      .slice(0, 10);

    const zipFilename = `xmls-pdv-${fileDate}.zip`;

    res.status(200);

    res.setHeader(
      'Content-Type',
      'application/zip'
    );

    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${zipFilename}"`
    );

    res.setHeader('Cache-Control', 'no-store');

    /*
     * Informa quantos downloads falharam sem impedir
     * o download dos XMLs que funcionaram.
     */
    res.setHeader(
      'X-XML-Success-Count',
      String(xmlFiles.length)
    );

    res.setHeader(
      'X-XML-Failed-Count',
      String(failedDownloads.length)
    );

    const archive = archiver('zip', {
      zlib: {
        level: 9
      }
    });

    archive.on('warning', (error) => {
      console.warn('[PDV XML] Aviso no ZIP:', error);
    });

    archive.on('error', (error) => {
      console.error('[PDV XML] Erro no ZIP:', error);
      res.destroy(error);
    });

    archive.pipe(res);

    for (const xmlFile of xmlFiles) {
      archive.append(xmlFile.content, {
        name: xmlFile.filename
      });
    }

    /*
     * Inclui um relatório dentro do ZIP quando algum
     * XML não pôde ser baixado.
     */
    if (failedDownloads.length) {
      const failureReport = failedDownloads
        .map((item) => {
          return [
            `Venda: ${item.saleId}`,
            `NFC-e: ${item.nfceNumber || 'Não informada'}`,
            `Erro: ${item.error}`,
            ''
          ].join('\n');
        })
        .join('\n');

      archive.append(failureReport, {
        name: '_xmls-nao-baixados.txt'
      });
    }

    await archive.finalize();
  } catch (error) {
    console.error(
      '[downloadPdvSalesXmls] Erro ao preparar XMLs:',
      error
    );

    if (!res.headersSent) {
      res.status(500).json({
        error: 'Erro ao preparar os XMLs.',
        details: error.message
      });
    } else {
      res.destroy(error);
    }
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------
// Controller principal — usa o mesmo repositório do PDF/Excel
// (filtro Tipo de venda: TODAS | NFCE | SEM_VALOR_FISCAL)
// ---------------------------------------------------------------------

export async function getPdvSalesReport(req, res) {
  try {
    const { startDate, endDate, month, year, saleType } = req.query || {};
    const data = await getPdvSalesReportData({ startDate, endDate, month, year, saleType });
    res.json(data);
  } catch (err) {
    console.error('[pdvSalesReportController] Erro ao montar relatório PDV:', err);
    res.status(500).json({
      error: 'Erro ao montar relatório de vendas PDV.',
      details: err.message
    });
  }
}
