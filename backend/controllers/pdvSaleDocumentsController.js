// ╔══════════════════════════════════════════════════════════════════════╗
// ║ pdvSaleDocumentsController.js — Cupom (PDF) e XML de uma venda PDV    ║
// ║ GET /api/reports/pdv-sales/vendas/:id/cupom  → PDF 80 mm              ║
// ║ GET /api/reports/pdv-sales/vendas/:id/xml    → XML da NFC-e           ║
// ║                                                                      ║
// ║ Origem dos arquivos:                                                 ║
// ║  - NFC-e do Consart Starter: API Consart (/v1/nfce/:chave/pdf|xml)   ║
// ║  - NFC-e importadas do sistema anterior: XML em "pdvSalesImportedXml"║
// ║    e cupom 2ª via gerado aqui (chave, protocolo e QR do XML)         ║
// ║  - Venda sem valor fiscal: cupom gerado aqui; não há XML             ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';
import { request as apiRequest } from '../repositories/nfeApi/nfeApiClient.repository.js';
import { getIssuerForReceipt } from '../repositories/pdvStarter/pdvStarterNfce.repository.js';
import { generatePdvSaleCouponPdf } from '../generationPdf/generationPdvSaleCouponPdf.js';

const NON_FISCAL = 'SEM_VALOR_FISCAL';
const FISCAL_STATUSES = new Set(['AUTORIZADA', 'CANCELADA']);

function extractTag(xml, tag) {
  const m = String(xml || '').match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`));
  return m ? m[1].trim() : null;
}

function safeName(value) {
  return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function loadSale(id) {
  const saleId = Number(id);
  if (!Number.isInteger(saleId) || saleId <= 0) return null;
  const { rows } = await pool.query('SELECT * FROM public."pdvSales" WHERE sale_id = $1', [saleId]);
  return rows[0] || null;
}

async function loadItems(saleId) {
  const { rows } = await pool.query(
    'SELECT * FROM public."pdvSalesItems" WHERE sale_id = $1 ORDER BY item_number NULLS LAST, 1',
    [saleId],
  );
  return rows;
}

/** XML guardado pela importação das NFC-e do sistema anterior (tabela pode não existir). */
async function loadImportedXml(sale) {
  const { rows: t } = await pool.query(`SELECT to_regclass('public."pdvSalesImportedXml"') AS t`);
  if (!t[0]?.t) return null;
  const key = String(sale.nfce_key || '').replace(/\D/g, '');
  const { rows } = await pool.query(
    `SELECT xml FROM public."pdvSalesImportedXml"
      WHERE sale_id = $1 OR ($2 <> '' AND nfce_key = $2)
      ORDER BY (sale_id = $1) DESC LIMIT 1`,
    [sale.sale_id, key],
  );
  return rows[0]?.xml || null;
}

async function fetchApiXml(sale) {
  const key = String(sale.nfce_key || '').replace(/\D/g, '');
  if (key.length !== 44) return null;
  const res = await apiRequest('GET', `/v1/nfce/${key}/xml`, { responseType: 'text' });
  return res.status === 200 && res.data ? String(res.data) : null;
}

function isLegacy(sale) {
  return String(sale.pdv_origin || '').toUpperCase().startsWith('LEGADO');
}

function fileBase(sale) {
  return sale.nfce_number ? `NFCe-${safeName(sale.nfce_number)}` : `Venda-${sale.sale_id}`;
}

// ---------------------------------------------------------------------
// GET /vendas/:id/xml
// ---------------------------------------------------------------------
export async function getPdvSaleXml(req, res) {
  try {
    const sale = await loadSale(req.params.id);
    if (!sale) return res.status(404).json({ error: 'Venda não encontrada.' });

    if (String(sale.nfce_status || '').toUpperCase() === NON_FISCAL) {
      return res.status(409).json({ error: 'Venda sem valor fiscal: não existe XML (não foi emitida NFC-e).' });
    }
    if (!FISCAL_STATUSES.has(String(sale.nfce_status || '').toUpperCase())) {
      return res.status(409).json({ error: `NFC-e desta venda não está autorizada (situação: ${sale.nfce_status || 'sem NFC-e'}).` });
    }

    let xml = await loadImportedXml(sale);
    if (!xml && !isLegacy(sale)) xml = await fetchApiXml(sale);
    if (!xml) return res.status(404).json({ error: 'XML da NFC-e não encontrado.' });

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileBase(sale)}.xml"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(xml);
  } catch (err) {
    console.error('[pdvSaleDocuments] Erro ao baixar XML:', err);
    return res.status(500).json({ error: 'Erro ao baixar o XML da venda.', details: err.message });
  }
}

// ---------------------------------------------------------------------
// GET /vendas/:id/cupom
// ---------------------------------------------------------------------
export async function getPdvSaleCoupon(req, res) {
  try {
    const sale = await loadSale(req.params.id);
    if (!sale) return res.status(404).json({ error: 'Venda não encontrada.' });

    const status = String(sale.nfce_status || '').toUpperCase();
    const key = String(sale.nfce_key || '').replace(/\D/g, '');
    const inline = String(req.query.download || '') !== '1';
    const disposition = (name) => `${inline ? 'inline' : 'attachment'}; filename="${name}"`;

    // NFC-e emitida pelo Consart Starter: DANFE oficial da API.
    if (FISCAL_STATUSES.has(status) && key.length === 44 && !isLegacy(sale)) {
      try {
        const api = await apiRequest('GET', `/v1/nfce/${key}/pdf`, { responseType: 'arraybuffer' });
        if (api.status === 200 && api.data) {
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', disposition(`${fileBase(sale)}.pdf`));
          return res.send(Buffer.from(api.data));
        }
      } catch (error) {
        console.warn('[pdvSaleDocuments] DANFE da API indisponível, gerando 2ª via:', error.message);
      }
    }

    if (!FISCAL_STATUSES.has(status) && status !== NON_FISCAL) {
      return res.status(409).json({ error: `Venda sem NFC-e autorizada (situação: ${sale.nfce_status || 'sem NFC-e'}).` });
    }

    // Sem valor fiscal, NFC-e importada ou API fora: cupom gerado pelo ERP.
    let nfce = null;
    if (status !== NON_FISCAL) {
      const xml = (await loadImportedXml(sale)) || (!isLegacy(sale) ? await fetchApiXml(sale).catch(() => null) : null);
      if (xml) {
        nfce = { qrCode: extractTag(xml, 'qrCode'), urlChave: extractTag(xml, 'urlChave') };
        if (!sale.nfce_protocol) sale.nfce_protocol = extractTag(xml, 'nProt');
        if (!sale.nfce_series) sale.nfce_series = extractTag(xml, 'serie');
        if (!sale.nfce_authorized_at) sale.nfce_authorized_at = extractTag(xml, 'dhRecbto');
      }
    }

    const [items, issuer] = await Promise.all([
      loadItems(sale.sale_id),
      getIssuerForReceipt().catch(() => null),
    ]);
    const pdf = await generatePdvSaleCouponPdf({ sale, items, issuer, nfce });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', disposition(`${status === NON_FISCAL ? `Cupom-venda-${sale.sale_id}` : fileBase(sale)}.pdf`));
    return res.send(pdf);
  } catch (err) {
    console.error('[pdvSaleDocuments] Erro ao gerar cupom:', err);
    return res.status(500).json({ error: 'Erro ao gerar o cupom da venda.', details: err.message });
  }
}
