// ╔══════════════════════════════════════════════════════════════╗
// ║ deliveryLabels.init.js — Inicialização do módulo            ║
// ║ CONSART ERP | Frontend ESM                                  ║
// ╚══════════════════════════════════════════════════════════════╝

import { initializeDeliveryLabels } from './deliveryLabels.actions.js';
import { uiAlert } from '/public/includes/js/centerDialogs.js';

async function bootstrap() {
  try {
    await initializeDeliveryLabels();
  } catch (error) {
    console.error('[deliveryLabels] Falha ao inicializar:', error);
    uiAlert(`Erro ao inicializar etiquetas de entrega: ${error.message}`);
  }
}

void bootstrap();
