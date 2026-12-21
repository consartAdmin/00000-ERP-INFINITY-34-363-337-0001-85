// ╔══════════════════════════════════════════════════════════════════════╗
// ║ documentNumberingRoutes.js — /api/document-numbering                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import c from '../controllers/documentNumberingController.js';

const router = Router();

router.get('/', requireAuth, c.list);
router.get('/formats', requireAuth, c.formats);
router.get('/:key', requireAuth, c.getOne);
router.post('/:key/check', requireAuth, c.check);
router.put('/:key', requireAuth, c.save);

export default router;
