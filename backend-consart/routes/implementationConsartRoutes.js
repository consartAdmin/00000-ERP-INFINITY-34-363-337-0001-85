// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implementationConsartRoutes.js — /api/implementation-consart (JWT)   ║
// ║ Implantação de Clientes: implantações, checklist, documentos,        ║
// ║ demandas dos clientes.                                               ║
// ╚══════════════════════════════════════════════════════════════════════╝

import express from 'express';
import multer from 'multer';
import controller from '../controllers/implementationConsartController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { IMPLEMENTATION_MAX_BYTES } from '../uploadBuckets/uploadBucketsImplementation.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: IMPLEMENTATION_MAX_BYTES, files: 10 } });

// multer com erro tratado (limite de tamanho etc.) em JSON
const withUpload = (mw) => (req, res, next) => mw(req, res, (err) => {
  if (!err) return next();
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Arquivo maior que 20 MB.' : (err.message || 'Falha no envio do arquivo.');
  return res.status(400).json({ ok: false, error: message });
});

router.use(requireAuth);

router.get('/catalog', controller.catalog);
router.get('/users', controller.users);
router.get('/contracts', controller.contracts);

// Demandas (antes de /:id)
router.get('/demands', controller.listDemands);
router.post('/demands', controller.createDemand);
router.get('/demands/:id', controller.getDemand);
router.put('/demands/:id', controller.updateDemand);
router.delete('/demands/:id', controller.removeDemand);
router.post('/demands/:id/docs', withUpload(upload.array('files', 10)), controller.createDemandDoc);

// Checklist
router.put('/items/:itemId', controller.updateItem);
router.delete('/items/:itemId', controller.removeItem);
router.get('/items/:itemId/docs', controller.itemDocs);
router.post('/items/:itemId/docs', withUpload(upload.single('file')), controller.createItemDoc);

// Documentos
router.get('/docs/:docId/download', controller.downloadDoc);
router.post('/docs/:docId/file', withUpload(upload.single('file')), controller.attachDocFile);
router.delete('/docs/:docId', controller.removeDoc);

// Implantações
router.get('/', controller.listProjects);
router.post('/', controller.createProject);
router.get('/:id', controller.getProject);
router.get('/:id/pdf', controller.projectPdf);
router.put('/:id', controller.updateProject);
router.delete('/:id', controller.removeProject);
router.post('/:id/items', controller.addItem);
router.put('/:id/areas', controller.saveArea);

export default router;
