// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingLandingRoutes.js — /api/marketing/landing (PÚBLICA)        ║
// ║ Recebe o formulário das landing pages (public/lp/). Sem JWT.        ║
// ║ Registrar no server.js ANTES de /api/marketing (que exige JWT).     ║
// ╚═════════════════════════════════════════════════════════════════════╝

import express from 'express';
import controller from '../controllers/marketingLandingController.js';

const router = express.Router();

router.post('/lead', controller.submitLead);

export default router;
