// ╔══════════════════════════════════════════════════════════════════════╗
// ║ whatsappCloudClient.js — WhatsApp Business Cloud API (Meta)          ║
// ║ CONSART ERP | ESM                                                    ║
// ║ - uploadMedia: sobe um arquivo (PDF) e devolve o media id            ║
// ║ - sendTemplate: mensagem com modelo aprovado (fora da janela de 24h) ║
// ║ - sendDocument: documento livre (só dentro da janela de 24h)         ║
// ║ Configuração (.env):                                                 ║
// ║   WHATSAPP_TOKEN            token do usuário do sistema (permanente) ║
// ║   WHATSAPP_PHONE_NUMBER_ID  "Phone Number ID" do número que envia    ║
// ║   WHATSAPP_API_VERSION      opcional, padrão v25.0                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

const DEFAULT_API_VERSION = 'v25.0';
const GRAPH_BASE = 'https://graph.facebook.com';

export class WhatsAppApiError extends Error {
  constructor(message, { status = null, code = null, details = null } = {}) {
    super(message);
    this.name = 'WhatsAppApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getWhatsAppConfig(env = process.env) {
  const token = String(env.WHATSAPP_TOKEN || '').trim();
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const apiVersion = String(env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION).trim();

  return {
    token,
    phoneNumberId,
    apiVersion,
    configured: !!(token && phoneNumberId),
  };
}

/**
 * Normaliza telefone para o formato da API (só dígitos, com DDI).
 * Números brasileiros sem DDI (10 ou 11 dígitos) ganham 55;
 * com "+" ou "00" na frente o DDI informado é mantido.
 * Devolve null quando não dá para montar um número válido.
 */
export function normalizePhone(value, defaultCountry = '55') {
  const raw = String(value ?? '').trim();
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  // "+1 555..." ou "001 555...": já vem com DDI, não mexe
  const hasCountry = raw.startsWith('+') || digits.startsWith('00');
  digits = digits.replace(/^00/, '');

  if (!hasCountry) {
    // DDD com zero à esquerda: (031) 99999-9999
    if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
    if (digits.length === 10 || digits.length === 11) {
      digits = `${defaultCountry}${digits}`;
    }
  }

  const min = hasCountry ? 8 : 12;
  if (digits.length < min || digits.length > 15) return null;
  return digits;
}

function messagesUrl(config) {
  return `${GRAPH_BASE}/${config.apiVersion}/${config.phoneNumberId}/messages`;
}

function mediaUrl(config) {
  return `${GRAPH_BASE}/${config.apiVersion}/${config.phoneNumberId}/media`;
}

function assertConfigured(config) {
  if (!config.configured) {
    throw new WhatsAppApiError(
      'WhatsApp não configurado. Defina WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID no .env do serviço.',
      { code: 'NOT_CONFIGURED' },
    );
  }
}

export async function parseGraphResponse(response) {
  const raw = await response.text().catch(() => '');
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }

  if (!response.ok || data?.error) {
    const err = data?.error || {};
    const detail = err.error_data?.details || err.error_user_msg || '';
    const meta = [
      err.code != null ? `code ${err.code}` : '',
      err.error_subcode != null ? `subcode ${err.error_subcode}` : '',
      err.type || '',
      `HTTP ${response.status}`,
      err.fbtrace_id ? `fbtrace ${err.fbtrace_id}` : '',
    ].filter(Boolean).join(', ');
    throw new WhatsAppApiError(
      [err.message || `Erro ${response.status} na API do WhatsApp`, detail].filter(Boolean).join(' — ') + ` [${meta}]`,
      { status: response.status, code: err.code ?? null, details: data },
    );
  }

  return data;
}

/** Resumo do token sem expor o valor (para conferir qual token o servidor usa). */
export function tokenFingerprint(token) {
  const t = String(token || '');
  if (!t) return null;
  return { length: t.length, starts_with: t.slice(0, 18), ends_with: t.slice(-4) };
}

/** Lê o número de telefone na Graph API: confirma token + permissão no número. */
export async function checkPhoneNumber({ config = getWhatsAppConfig(), fetchImpl = fetch } = {}) {
  assertConfigured(config);
  const url = `${GRAPH_BASE}/${config.apiVersion}/${config.phoneNumberId}`
    + '?fields=display_phone_number,verified_name,quality_rating';
  const response = await fetchImpl(url, { headers: { Authorization: `Bearer ${config.token}` } });
  return parseGraphResponse(response);
}

export async function uploadMedia(
  { buffer, filename, mimeType = 'application/pdf' },
  { config = getWhatsAppConfig(), fetchImpl = fetch } = {},
) {
  assertConfigured(config);

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([buffer], { type: mimeType }), filename);

  const response = await fetchImpl(mediaUrl(config), {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}` },
    body: form,
  });

  const data = await parseGraphResponse(response);
  if (!data?.id) {
    throw new WhatsAppApiError('A API do WhatsApp não devolveu o id do arquivo enviado.', { details: data });
  }
  return data.id;
}

async function postMessage(payload, { config, fetchImpl }) {
  assertConfigured(config);

  const response = await fetchImpl(messagesUrl(config), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await parseGraphResponse(response);
  return {
    messageId: data?.messages?.[0]?.id || null,
    waId: data?.contacts?.[0]?.wa_id || null,
    raw: data,
  };
}

/**
 * Monta o payload de um modelo com cabeçalho de documento e variáveis no corpo.
 * bodyParams: lista de textos, na ordem {{1}}, {{2}}, ...
 */
export function buildDocumentTemplatePayload({ to, templateName, language, mediaId, filename, bodyParams = [] }) {
  const components = [];

  if (mediaId) {
    components.push({
      type: 'header',
      parameters: [{ type: 'document', document: { id: mediaId, filename } }],
    });
  }

  if (bodyParams.length) {
    components.push({
      type: 'body',
      parameters: bodyParams.map((text) => ({ type: 'text', text: String(text ?? '') })),
    });
  }

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: language },
      ...(components.length ? { components } : {}),
    },
  };
}

export function sendTemplate(params, { config = getWhatsAppConfig(), fetchImpl = fetch } = {}) {
  return postMessage(buildDocumentTemplatePayload(params), { config, fetchImpl });
}

export function sendDocument(
  { to, mediaId, filename, caption },
  { config = getWhatsAppConfig(), fetchImpl = fetch } = {},
) {
  return postMessage(
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'document',
      document: { id: mediaId, filename, ...(caption ? { caption } : {}) },
    },
    { config, fetchImpl },
  );
}

export default {
  getWhatsAppConfig,
  tokenFingerprint,
  checkPhoneNumber,
  normalizePhone,
  uploadMedia,
  sendTemplate,
  sendDocument,
  buildDocumentTemplatePayload,
  WhatsAppApiError,
};
