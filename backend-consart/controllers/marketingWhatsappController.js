// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingWhatsappController.js — webhook WhatsApp Cloud API (Meta)  ║
// ║ GET  = verificação do webhook (hub.challenge)                       ║
// ║ POST = mensagens recebidas → card no CRM (assinatura obrigatória)   ║
// ╚═════════════════════════════════════════════════════════════════════╝

import {
  handleWhatsappPayload, validSignature, whatsappConfig,
} from '../services/marketing/whatsappWebhook.js';

export function verify(req, res) {
  const { verifyToken } = whatsappConfig();
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (verifyToken && mode === 'subscribe' && token === verifyToken) {
    return res.status(200).type('text/plain').send(String(challenge ?? ''));
  }
  return res.sendStatus(403);
}

export async function receive(req, res) {
  const { appSecret } = whatsappConfig();
  if (!validSignature(req.rawBody, req.get('x-hub-signature-256'), appSecret)) {
    console.warn('[whatsappWebhook] assinatura inválida ou WHATSAPP_APP_SECRET ausente');
    return res.sendStatus(401);
  }

  try {
    const result = await handleWhatsappPayload(req.body);
    if (result.messages) console.log('[whatsappWebhook]', JSON.stringify(result));
    return res.sendStatus(200);
  } catch (err) {
    // 500 faz o Meta reenviar o evento depois
    console.error('[whatsappWebhook] erro ao processar:', err);
    return res.sendStatus(500);
  }
}

export default { verify, receive };
