// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingAdsRoutes.js — /api/marketing (JWT)                        ║
// ║ :platform = meta-ads | google-ads | linkedin-ads                    ║
// ╚═════════════════════════════════════════════════════════════════════╝

import express from 'express';
import controller from '../controllers/marketingAdsController.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(requireAuth);

router.get('/options', controller.options);
router.get('/summary', controller.summary);
router.get('/integrations', controller.integrations);

// Antes das rotas /:platform para não cair no CRUD
router.post('/meta-ads/sync', controller.syncMeta);
router.get('/meta-ads/ads', controller.metaAds);

router.get('/:platform', controller.list);
router.get('/:platform/:id', controller.getById);
router.post('/:platform', controller.create);
router.put('/:platform/:id', controller.update);
router.delete('/:platform/:id', controller.remove);

export default router;
