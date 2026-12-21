// ╔══════════════════════════════════════════════════════════════════════╗
// ║ excelImportRoutes.js — /api/excel-import (implantação)              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Router } from 'express';
import c from '../controllers/excelImportController.js';

const router = Router();

router.get('/status', c.status);
router.get('/batches', c.batches);
router.post('/batches/:id/undo', c.undoBatch);
router.get('/:type/template', c.template);
router.get('/:type/example', c.example);
router.post('/:type/preview', c.handleUpload, c.preview);
router.post('/:type', c.handleUpload, c.runImport);

export default router;
