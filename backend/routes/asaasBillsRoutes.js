// ╔══════════════════════════════════════════════════════════════════════╗
// ║ asaasBillsRoutes.js — Pagamentos Asaas a conciliar + webhook         ║
// ║ Montado em app.use('/api', ...)                                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import {
  asaasBillWebhook,
  listAsaasBills,
  asaasBillsSummary,
  searchAsaasBillTitles,
  linkAsaasBill,
  ignoreAsaasBill,
  syncAsaasBills,
  getAsaasBillSettings,
  updateAsaasBillSettings,
  registerAsaasBillWebhook,
  prepareManualAsaasBillWebhook,
} from '../controllers/asaasBillsController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();

// Aviso do Asaas (eventos BILL_*), validado pelo header asaas-access-token
router.post('/webhooks/asaas/bills', asaasBillWebhook);

// Telas do ERP: só com login (o ⚙ mostra o token do aviso)
router.use('/asaas-bills', requireAuth);

router.get('/asaas-bills/summary', asaasBillsSummary);
router.get('/asaas-bills/titles', searchAsaasBillTitles);
router.get('/asaas-bills/settings', getAsaasBillSettings);
router.put('/asaas-bills/settings', updateAsaasBillSettings);
router.post('/asaas-bills/webhook/register', registerAsaasBillWebhook);
router.post('/asaas-bills/webhook/manual', prepareManualAsaasBillWebhook);
router.post('/asaas-bills/sync', syncAsaasBills);
router.get('/asaas-bills', listAsaasBills);
router.post('/asaas-bills/:id/link', linkAsaasBill);
router.post('/asaas-bills/:id/ignore', ignoreAsaasBill);

export default router;
