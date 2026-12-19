// ╔══════════════════════════════════════════════════════════════════════╗
// ║ services/marketing/whatsappLeadAlert.js — aviso "Novo Lead"          ║
// ║ Quando alguém preenche um formulário (landing do site ou formulário  ║
// ║ do Meta), o ERP manda um aviso no WhatsApp da Consart com nome,      ║
// ║ telefone e empresa do lead, pela WhatsApp Cloud API (modelo aprovado ║
// ║ pela Meta). O número que ENVIA precisa ser outro número da Cloud API ║
// ║ (ex.: o número de teste do app), pois ninguém manda para si mesmo.   ║
// ║                                                                      ║
// ║ Variáveis de ambiente:                                               ║
// ║   WHATSAPP_PHONE_NUMBER_ID   ID do número que envia (sem ele, nada)  ║
// ║   WHATSAPP_ACCESS_TOKEN      opcional; padrão = META_ACCESS_TOKEN    ║
// ║                              (precisa de whatsapp_business_messaging)║
// ║   WHATSAPP_LEAD_ALERT_TO     quem recebe, separados por vírgula      ║
// ║                              (padrão: WhatsApp da Consart)           ║
// ║   WHATSAPP_LEAD_TEMPLATE     padrão consart_novo_lead                ║
// ║   WHATSAPP_LEAD_TEMPLATE_LANG  padrão pt_BR                          ║
// ║   WHATSAPP_LEAD_ALERT        "off" desliga o aviso                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

const DEFAULT_VERSION = 'v23.0';
export const DEFAULT_TEMPLATE = 'consart_novo_lead';
// WhatsApp da Consart: +55 31 8923-0220
const DEFAULT_TO = '553189230220';

/** Número no formato da Cloud API (só dígitos, com DDI). Brasil sem DDI ganha 55. */
export function toWaNumber(phone) {
  const raw = String(phone || '').trim();
  const d = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (raw.startsWith('+')) return d.length >= 8 && d.length <= 15 ? d : '';
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d.length >= 11 && d.length <= 15 ? d : '';
}

export function alertConfig() {
  const env = (k) => String(process.env[k] || '').trim();
  const phoneNumberId = env('WHATSAPP_PHONE_NUMBER_ID');
  const token = env('WHATSAPP_ACCESS_TOKEN') || env('META_ACCESS_TOKEN');
  const to = (env('WHATSAPP_LEAD_ALERT_TO') || DEFAULT_TO).split(/[,;\s]+/).map(toWaNumber).filter(Boolean);
  return {
    phoneNumberId,
    token,
    to: [...new Set(to)],
    template: env('WHATSAPP_LEAD_TEMPLATE') || DEFAULT_TEMPLATE,
    lang: env('WHATSAPP_LEAD_TEMPLATE_LANG') || 'pt_BR',
    version: env('META_GRAPH_VERSION') || DEFAULT_VERSION,
    enabled: Boolean(phoneNumberId && token && to.length) && !/^(off|false|0|nao|não)$/i.test(env('WHATSAPP_LEAD_ALERT')),
  };
}

// Parâmetro de modelo não pode ser vazio nem ter quebra de linha/tab
const param = (v, max = 120) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return { type: 'text', text: s || '-' };
};

async function postMessage(cfg, payload) {
  const res = await fetch(`https://graph.facebook.com/${cfg.version}/${cfg.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(json.error?.error_user_msg || json.error?.message || `HTTP ${res.status}`);
  }
  return json.messages?.[0]?.id || null;
}

const sendTemplate = (cfg, to, params) => postMessage(cfg, {
  to,
  type: 'template',
  template: { name: cfg.template, language: { code: cfg.lang }, components: [{ type: 'body', parameters: params }] },
});

// Texto livre: a Meta só entrega se quem recebe mandou mensagem para o número
// que envia nas últimas 24h. Serve de reserva enquanto o modelo não é aprovado.
const sendText = (cfg, to, params) => postMessage(cfg, {
  to,
  type: 'text',
  text: {
    body: `Novo Lead! Formulário preenchido pelo ${params[0].text}.\n\nNome: ${params[1].text}\nWhatsApp: ${params[2].text}\nEmpresa: ${params[3].text}\n\nO card já está no CRM.`,
  },
});

/**
 * Manda o aviso "Novo Lead". Nunca lança erro: devolve { ok, sent, errors }
 * ou { ok:false, skipped } para quem chamou só registrar no log.
 * origem: ex. "site (Projeção de Impostos)" ou "Meta Ads".
 */
export async function sendNewLeadAlert({ name, phone, company, origem } = {}) {
  const cfg = alertConfig();
  if (!cfg.enabled) return { ok: false, skipped: 'desligado ou sem WHATSAPP_PHONE_NUMBER_ID' };

  // {{1}} origem, {{2}} nome, {{3}} WhatsApp do lead, {{4}} empresa
  const params = [param(origem, 80), param(name), param(phone, 40), param(company)];
  let sent = 0;
  const errors = [];
  for (const to of cfg.to) {
    try {
      await sendTemplate(cfg, to, params);
      sent += 1;
    } catch (err) {
      try {
        await sendText(cfg, to, params);
        sent += 1;
        console.warn('[whatsappLeadAlert] modelo falhou, enviado como texto:', err.message);
      } catch (err2) {
        errors.push(`…${to.slice(-4)}: ${err.message} | texto: ${err2.message}`);
      }
    }
  }
  if (errors.length) console.error('[whatsappLeadAlert] falhou', JSON.stringify(errors));
  if (sent) console.log('[whatsappLeadAlert] enviado', JSON.stringify({ origem, sent }));
  return { ok: sent > 0, sent, errors };
}
