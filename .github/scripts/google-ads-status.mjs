// Relatório só de leitura: métricas do Google Ads (pela sincronização do ERP,
// a mesma do botão "Sincronizar") e cards do CRM vindos das landing pages.
// Não altera anúncios nem cards. Telefones saem mascarados no log.
import crypto from 'node:crypto';

const env = Object.fromEntries(String(process.env.ENV_CONTENT || '').split(/\r?\n/)
  .map((l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)).filter(Boolean)
  .map((m) => [m[1], m[2].replace(/^['"]|['"]$/g, '')]));
const secret = env.JWT_SECRET || env.CONSART__JWT_SECRET;
if (!secret) { console.error('JWT_SECRET não encontrado no ENV_FILE_CONSART'); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const head = b64({ alg: 'HS256', typ: 'JWT' });
const body = b64({ user_id: 1, id: 1, sub: 1, name: 'relatorio-google-ads', access_level: 'admin', iat: now, exp: now + 300 });
const token = `${head}.${body}.${crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;

const BASE = 'https://erp.consart.com.br/consart/api';
const call = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  const t = await r.text();
  try { return { status: r.status, json: JSON.parse(t) }; } catch { return { status: r.status, text: t.slice(0, 500) }; }
};
const since = process.env.SINCE || '2026-12-08';
const until = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const arr = (j) => (Array.isArray(j) ? j : j?.data || j?.rows || j?.items || []);

const s = await call('/marketing/google-ads/sync', { method: 'POST', body: JSON.stringify({ date_from: since, date_to: until }) });
console.log('== Sync Google Ads', since, '->', until, 'HTTP', s.status, s.json ? JSON.stringify({ ...s.json, rows: undefined }).slice(0, 600) : s.text);
const list = await call(`/marketing/google-ads?date_from=${since}&date_to=${until}`);
const rows = arr(list.json);
console.log('== Por dia (data | campanha | impr | cliques | custo | leads | conversas) HTTP', list.status, 'linhas', rows.length);
if (!rows.length) console.log(JSON.stringify(list.json || list.text).slice(0, 800));
else console.log('chaves:', Object.keys(rows[0]).join(','));
rows.sort((a, b) => String(a.entry_date || a.date).localeCompare(String(b.entry_date || b.date)));
for (const r of rows) console.log([String(r.entry_date || r.date).slice(0, 10), r.campaign_name, r.impressions, r.clicks, r.spend ?? r.cost, r.leads, r.conversations].join(' | '));

const deals = await call('/crm/deals?limit=400');
const all = arr(deals.json);
console.log('== CRM HTTP', deals.status, 'cards lidos', all.length);
if (!all.length) console.log(JSON.stringify(deals.json || deals.text).slice(0, 500));
const mask = (v) => String(v || '').replace(/\d(?=\d{2})/g, '*');
const lp = all.filter((d) => /landing page|Lead da landing/i.test(d.notes || '') || /google ads|^site$/i.test(d.tag || ''))
  .filter((d) => String(d.created_at || d.createdAt || '') >= since);
console.log('== Cards de landing/Google Ads desde', since, ':', lp.length);
for (const d of lp) {
  const n = String(d.notes || '');
  console.log([String(d.created_at || d.createdAt || '').slice(0, 16), d.tag, mask(d.customer_name), (n.match(/landing page "([^"]+)"/) || [])[1] || '', /gclid/i.test(n) ? 'gclid' : '', (n.match(/Origem: ([^\n]+)/) || [])[1] || ''].join(' | '));
}
if (all.length && !lp.length) console.log('chaves do card:', Object.keys(all[0]).join(','));
