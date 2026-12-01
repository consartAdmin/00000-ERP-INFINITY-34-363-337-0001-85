// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/whatsappWebhook.js — WhatsApp Cloud API → CRM    ║
// ║ Recebe o webhook "messages" do WhatsApp Business (Cloud API, também ║
// ║ no modo coexistência com o app) e cria um card no CRM na primeira   ║
// ║ mensagem de cada número, com o anúncio de origem (Click-to-WhatsApp).║
// ║                                                                      ║
// ║ Variáveis: WHATSAPP_VERIFY_TOKEN (texto combinado na configuração do ║
// ║ webhook) e WHATSAPP_APP_SECRET (chave secreta do app no Meta).       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import {
  dealFromMetaLeadByPhone, setContactDeal, touchContact,
} from '../../repositories/marketingAds/marketingWhatsappContacts.repository.js';
import {
  cardName, createCrmCard, firstStageId, phoneKey, resolveLeadSourceId,
} from './crmLeadHelpers.js';

export function whatsappConfig() {
  const verifyToken = String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  const appSecret = String(process.env.WHATSAPP_APP_SECRET || '').trim();
  return { verifyToken, appSecret, configured: Boolean(verifyToken && appSecret) };
}

/** Confere o X-Hub-Signature-256 (HMAC-SHA256 do corpo com a chave do app). */
export function validSignature(rawBody, header, appSecret) {
  if (!rawBody || !header || !appSecret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function messageText(msg) {
  switch (msg.type) {
    case 'text': return msg.text?.body || '';
    case 'button': return msg.button?.text || '';
    case 'interactive':
      return msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '[interativo]';
    case 'image': case 'video': case 'document':
      return msg[msg.type]?.caption || `[${msg.type}]`;
    default: return `[${msg.type || 'mensagem'}]`;
  }
}

const formatPhone = (waId) => (String(waId).startsWith('55') && String(waId).length >= 12
  ? `+55 (${String(waId).slice(2, 4)}) ${String(waId).slice(4)}`
  : `+${waId}`);

/** Extrai as mensagens recebidas do payload (ignora status e ecos do próprio app). */
export function extractIncoming(payload) {
  const out = [];
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;
      const v = change.value || {};
      const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name || null]));

      for (const msg of v.messages || []) {
        const ref = msg.referral || {};
        out.push({
          wa_id: String(msg.from),
          profile_name: names[msg.from] ? String(names[msg.from]).slice(0, 200) : null,
          phone_number_id: v.metadata?.phone_number_id || null,
          first_message: messageText(msg).slice(0, 2000),
          message_at: msg.timestamp ? new Date(Number(msg.timestamp) * 1000).toISOString() : new Date().toISOString(),
          ad_id: ref.source_type === 'ad' && ref.source_id ? String(ref.source_id) : null,
          ad_headline: ref.headline ? String(ref.headline).slice(0, 300) : null,
          ad_source_url: ref.source_url || null,
          ctwa_clid: ref.ctwa_clid || null,
        });
      }
    }
  }
  return out;
}

function dealNotes(c) {
  const when = c.message_at
    ? new Date(c.message_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
  return [
    `💬 Lead WhatsApp${c.ad_id ? ' (anúncio Meta)' : ''}${when ? ` em ${when}` : ''}`,
    `WhatsApp: ${formatPhone(c.wa_id)}`,
    c.profile_name ? `Nome no WhatsApp: ${c.profile_name}` : '',
    c.ad_headline ? `Anúncio: ${c.ad_headline}` : '',
    c.ad_source_url ? `Link do anúncio: ${c.ad_source_url}` : '',
    c.first_message ? `\nPrimeira mensagem:\n${c.first_message}` : '',
  ].filter(Boolean).join('\n').slice(0, 4000);
}

/** Processa o payload do webhook. Retorna { messages, created, linked, failed }. */
export async function handleWhatsappPayload(payload) {
  const incoming = extractIncoming(payload);
  let created = 0;
  let linked = 0;
  let failed = 0;
  let ctx = null;

  for (const c of incoming) {
    const { isNew } = await touchContact(c);
    if (!isNew) continue;

    // Mesmo telefone já virou card por um formulário do Meta: só vincula
    const existing = await dealFromMetaLeadByPhone(phoneKey(c.wa_id));
    if (existing) {
      await setContactDeal(c.wa_id, existing);
      linked += 1;
      continue;
    }

    ctx ??= {
      stageId: await firstStageId(),
      leadSourceId: await resolveLeadSourceId('WhatsApp', ['whatsapp%']),
    };
    if (!ctx.stageId) {
      await setContactDeal(c.wa_id, null, 'CRM sem etapa ativa');
      failed += 1;
      continue;
    }

    const res = await createCrmCard({
      stage_id: ctx.stageId,
      customer_name: cardName(c.profile_name, c.wa_id),
      contact: { name: c.profile_name, phone: c.wa_id },
      lead_source_id: ctx.leadSourceId,
      tag: c.ad_id ? 'Meta Ads' : 'WhatsApp',
      next_step: 'Responder no WhatsApp',
      last_activity_date: c.message_at,
      notes: dealNotes(c),
    });
    await setContactDeal(c.wa_id, res.ok ? res.id : null, res.ok ? null : res.error);
    if (res.ok) created += 1;
    else failed += 1;
  }

  return { messages: incoming.length, created, linked, failed };
}
