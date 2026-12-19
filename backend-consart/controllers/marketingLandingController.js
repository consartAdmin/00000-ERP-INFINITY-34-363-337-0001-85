// ╔═════════════════════════════════════════════════════════════════════╗
// ║ marketingLandingController.js — POST /api/marketing/landing/lead    ║
// ║ Rota PÚBLICA (a landing page não tem login). Proteções: honeypot,   ║
// ║ limite por IP e validação dos campos.                               ║
// ╚═════════════════════════════════════════════════════════════════════╝

import { createLandingLead, parseLandingLead } from '../services/marketing/landingLeads.js';
import { sendNewLeadAlert } from '../services/marketing/whatsappLeadAlert.js';

// Limite simples em memória: 5 envios por IP a cada 10 minutos
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map();

function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  }
  return list.length > MAX_PER_WINDOW;
}

export async function submitLead(req, res) {
  const ip = String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
  if (tooMany(ip)) return res.status(429).json({ ok: false, error: 'Muitos envios. Tente de novo em alguns minutos.' });

  const parsed = parseLandingLead(req.body || {});
  if (parsed.spam) return res.json({ ok: true }); // não avisa o robô
  if (parsed.error) return res.status(400).json({ ok: false, error: parsed.error });

  try {
    const result = await createLandingLead(parsed.lead);
    if (!result.ok) {
      console.error('[landingLead] card não criado:', result.error);
      return res.status(500).json({ ok: false, error: 'Não conseguimos registrar agora. Chame no WhatsApp.' });
    }
    console.log('[landingLead] card criado', JSON.stringify({ id: result.id, landing: parsed.lead.landing }));
    // Aviso "Novo Lead" no WhatsApp da Consart (não segura a resposta do formulário)
    const l = parsed.lead;
    sendNewLeadAlert({
      name: l.name, phone: l.phone, company: l.company,
      origem: `site${l.interest ? ` (${l.interest})` : ''}`,
    }).catch(() => {});
    return res.json({ ok: true });
  } catch (err) {
    console.error('[landingLead] erro:', err);
    return res.status(500).json({ ok: false, error: 'Não conseguimos registrar agora. Chame no WhatsApp.' });
  }
}

export default { submitLead };
