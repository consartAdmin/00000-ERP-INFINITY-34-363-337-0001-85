// ╔══════════════════════════════════════════════════════════════╗
// ║ deliveryLabels.init.js — Inicialização do módulo            ║
// ║ CONSART ERP | Frontend ESM                                  ║
// ╚══════════════════════════════════════════════════════════════╝

import { initializeDeliveryLabels } from './deliveryLabels.actions.js';
import { notify } from '/public/includes/js/listPage.js';

async function bootstrap() {
  try {
    await initializeDeliveryLabels();
  } catch (error) {
    console.error('[deliveryLabels] Falha ao inicializar:', error);
    void notify(`Erro ao inicializar etiquetas de entrega: ${error.message}`, 'error');
  }
}

void bootstrap();
