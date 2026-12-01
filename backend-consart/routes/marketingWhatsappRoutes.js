// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingWhatsappRoutes.js — /api/marketing/whatsapp (PÚBLICA)      ║
// ║ O Meta chama sem JWT; a segurança é o verify token (GET) e a        ║
// ║ assinatura X-Hub-Signature-256 com a chave do app (POST).           ║
// ║ Registrar no server.js ANTES de /api/marketing (que exige JWT).     ║
// ╚═════════════════════════════════════════════════════════════════════╝

import express from 'express';
import controller from '../controllers/marketingWhatsappController.js';

const router = express.Router();

router.get('/webhook', controller.verify);
router.post('/webhook', controller.receive);

export default router;
