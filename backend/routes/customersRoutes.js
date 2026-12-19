// ╔════════════════════════════════════════════════════════════════════╗
/* ║ customersRoutes.js — Rotas Express (ESM)                          ║ */
// ╚════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import controller from '../controllers/customersController.js';
import { runWithCustomersTable } from '../repositories/customers/customers.table.js';
import { getErpCompany } from '../utils/erpCompany.js';
import importController from '../controllers/customersImportController.js';

const router = Router();

// Telas da Consart ERP (header X-ERP-Company: CONSART ou ?company=CONSART)
// usam a tabela public."customersConsart"; o resto continua na customers.
router.use((req, _res, next) => runWithCustomersTable(getErpCompany(req), next));

// Dev/ops helper
router.post('/ensure', controller.ensureTable);

// 🔎 Busca leve (autocomplete/lookup)
router.get('/search', controller.search);

// ⚙ Configurações de Clientes (obrigatórios + campos do PDF/Excel)
router.get('/settings', controller.getSettings);
router.put('/settings', controller.saveSettings);

// ✅ RELATÓRIOS (PRECISAM VIR ANTES DO "/:id")
router.get('/report/pdf', controller.reportPdf);
router.get('/report/excel', controller.reportExcel);

// 📥 Importar clientes do Excel (implantação) — appFeature CUSTOMERS_EXCEL_IMPORT
router.get('/import/status', importController.status);
router.get('/import/template', importController.template);
router.get('/import/example', importController.example);
router.post('/import/preview', importController.handleUpload, importController.preview);
router.post('/import', importController.handleUpload, importController.runImport);

// Listagem completa para grids
router.get('/', controller.list);

// This must appear before router.get('/:id', ...)
router.post('/sync-asaas', controller.syncAsaas);

// CRUD
router.get('/:id', controller.getById);
router.post('/', controller.create);
router.put('/:id', controller.updateById);
router.delete('/:id', controller.removeById);

export default router;
