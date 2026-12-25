// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implantacaoScriptsRoutes.js — /api/implantacao-scripts              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import c from '../controllers/implantacaoScriptsController.js';

const router = Router();

router.get('/source', requireAuth, c.source);
router.get('/history', requireAuth, c.history);
router.get('/models', requireAuth, c.models);
router.post('/models', requireAuth, c.saveModel);
router.delete('/models/:id', requireAuth, c.deleteModel);
router.post('/generate', requireAuth, c.generate);

export default router;
