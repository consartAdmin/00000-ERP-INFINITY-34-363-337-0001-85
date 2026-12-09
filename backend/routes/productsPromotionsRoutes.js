// ╔══════════════════════════════════════════════════════════════════════╗
// ║ productsPromotionsRoutes.js — Painel de Promoções                    ║
// ║ Base: /api/promotions  (ver controllers/productsPromotionsController)║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import ctrl from '../controllers/productsPromotionsController.js';

const router = Router();

router.get('/suggestions', ctrl.suggestions);
router.get('/performance', ctrl.performance);
router.get('/export', ctrl.exportReport);
router.get('/products-info', ctrl.productsInfo);
router.get('/groups', ctrl.groups);
router.get('/settings', ctrl.getSettings);
router.put('/settings', ctrl.saveSettings);
router.post('/end', ctrl.end);
router.put('/batch', ctrl.updateBatch);
router.put('/:id', ctrl.updateOne);
router.post('/', ctrl.create);
router.get('/', ctrl.list);

export default router;
