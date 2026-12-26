// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashNfeReconciliationRoutes.js — /api/caixa/conciliacao-dfe (login) ║
// ║ Saídas do Caixa x NF-e recebidas (Gestão DF-e)                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  resultado,
  gruposPlano,
  candidatosNota,
  candidatosSaida,
  vincular,
  desvincular,
  ignorarNota,
  semNota,
} from '../controllers/cashNfeReconciliationController.js';

const router = Router();
router.use(requireAuth);

router.get('/', resultado);
router.get('/grupos-plano', gruposPlano);
router.get('/notas/:id/candidatos', candidatosNota);
router.post('/notas/:id/vincular', vincular);
router.post('/notas/:id/desvincular', desvincular);
router.post('/notas/:id/ignorar', ignorarNota);
router.get('/saidas/:id/candidatos', candidatosSaida);
router.post('/saidas/:id/sem-nota', semNota);

export default router;
