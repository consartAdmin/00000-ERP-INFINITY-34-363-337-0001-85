// ╔══════════════════════════════════════════════════════════════════════╗
// ║ cashReconciliationRoutes.js — /api/caixa/conciliacao (com login)    ║
// ║ Conciliação do extrato bancário (OFX, Excel/CSV, PDF) com o Caixa   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  lerExtrato,
  importarExtrato,
  listarImportacoes,
  excluirImportacao,
  resultadoImportacao,
  vincularLinha,
  desvincularLinha,
  ignorarLinha,
  candidatosLinha,
  lancarLinhas,
  marcarConferido,
  listarSemNome,
  preencherSemNome,
} from '../controllers/cashReconciliationController.js';

const router = Router();
router.use(requireAuth);

router.post('/ler', lerExtrato);
router.post('/importar', importarExtrato);
router.get('/importacoes', listarImportacoes);
router.get('/importacoes/:id', resultadoImportacao);
router.delete('/importacoes/:id', excluirImportacao);

router.post('/lancar', lancarLinhas);
router.get('/linhas/:id/candidatos', candidatosLinha);
router.post('/linhas/:id/vincular', vincularLinha);
router.post('/linhas/:id/desvincular', desvincularLinha);
router.post('/linhas/:id/ignorar', ignorarLinha);

router.post('/caixa/:id/conferido', marcarConferido);

router.get('/sem-nome', listarSemNome);
router.post('/sem-nome/preencher', preencherSemNome);

export default router;
