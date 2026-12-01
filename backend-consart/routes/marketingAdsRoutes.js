// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsRoutes.js — /api/marketing (JWT)                        ║
// ║ :platform = meta-ads | google-ads | linkedin-ads                    ║
// ╚═════════════════════════════════════════════════════════════════════╝

import express from 'express';
import controller from '../controllers/marketingAdsController.js';
import budget from '../controllers/marketingBudgetController.js';
import google from '../controllers/marketingGoogleAdsController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(requireAuth);

router.get('/options', controller.options);
router.get('/summary', controller.summary);
router.get('/integrations', controller.integrations);

// Antes das rotas /:platform para não cair no CRUD
router.post('/meta-ads/sync', controller.syncMeta);
router.get('/meta-ads/ads', controller.metaAds);

// Controle de gasto no Meta (orçamento, pausar/ativar, teto diário)
router.get('/meta-ads/budgets', budget.list);
router.put('/meta-ads/budgets/:id', budget.updateBudget);
router.post('/meta-ads/budgets/:id/status', budget.updateStatus);
router.put('/meta-ads/budget-settings', budget.saveSettings);
router.get('/meta-ads/budget-log', budget.changeLog);

// Google Ads: conexão da conta (OAuth) e sincronização
router.post('/google-ads/oauth/start', google.oauthStart);
router.delete('/google-ads/oauth', google.oauthDisconnect);
router.post('/google-ads/sync', google.sync);

router.get('/:platform', controller.list);
router.get('/:platform/:id', controller.getById);
router.post('/:platform', controller.create);
router.put('/:platform/:id', controller.update);
router.delete('/:platform/:id', controller.remove);

export default router;
