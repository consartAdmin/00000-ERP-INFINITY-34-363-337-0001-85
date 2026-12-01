// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingGoogleOauthRoutes.js — /api/marketing/google-ads/oauth     ║
// ║ PÚBLICA só o callback: o Google redireciona o navegador sem JWT.    ║
// ║ A segurança é o "state" de uso único criado pela tela (com JWT).    ║
// ║ Registrar no server.js ANTES de /api/marketing (que exige JWT).     ║
// ╚═════════════════════════════════════════════════════════════════════╝

import express from 'express';
import google from '../controllers/marketingGoogleAdsController.js';

const router = express.Router();

router.get('/callback', google.oauthCallback);

export default router;
