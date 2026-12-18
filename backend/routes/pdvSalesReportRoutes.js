// ╔══════════════════════════════════════════════════════════════════════╗
// ║ pdvSalesReportRoutes.js — Rotas Relatório PDV (Backend ESM)         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import {
  getPdvSalesReport,
  downloadPdvSalesXmls
} from '../controllers/pdvSalesReportController.js';
import {
  getPdvSalesReportPdf,
  getPdvSalesReportCsv,
  getPdvSalesReportExcel,
} from '../controllers/pdvSalesReportPdfController.js';

import {
  getPdvSaleCoupon,
  getPdvSaleXml,
} from '../controllers/pdvSaleDocumentsController.js';

const router = Router();

// JSON (usado pelo dashboard)
router.get('/', getPdvSalesReport);

// PDF
router.get('/pdf', getPdvSalesReportPdf);

// CSV (antigo, mantido para links salvos)
router.get('/csv', getPdvSalesReportCsv);

// Excel (padrão novo)
router.get('/xlsx', getPdvSalesReportExcel);

// XML
router.get('/xml', downloadPdvSalesXmls);

// Cupom (PDF 80 mm / DANFE NFC-e) e XML de uma venda
router.get('/vendas/:id/cupom', getPdvSaleCoupon);
router.get('/vendas/:id/xml', getPdvSaleXml);

export default router;
