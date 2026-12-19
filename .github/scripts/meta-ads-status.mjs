// Lista (só leitura) campanhas, conjuntos e anúncios da conta Meta com o
// status de entrega, e os formulários instantâneos das Páginas.
// Uso: META_ACCESS_TOKEN=... META_AD_ACCOUNT_ID=act_... node meta-ads-status.mjs
const token = process.env.META_ACCESS_TOKEN;
const account = process.env.META_AD_ACCOUNT_ID;
const v = process.env.META_GRAPH_VERSION || 'v23.0';
if (!token || !account) { console.error('Faltam META_ACCESS_TOKEN / META_AD_ACCOUNT_ID'); process.exit(1); }

async function all(path, params, tk = token) {
  let url = `https://graph.facebook.com/${v}/${path}?${new URLSearchParams({ limit: '200', ...params, access_token: tk })}`;
  const out = [];
  while (url) {
    const r = await fetch(url);
    const j = await r.json();
    if (j.error) throw new Error(`${path}: ${j.error.message}`);
    out.push(...(j.data || []));
    url = j.paging?.next || null;
  }
  return out;
}
const money = (c) => (c ? `R$ ${(Number(c) / 100).toFixed(2)}/dia` : '');

const acc = await (await fetch(`https://graph.facebook.com/${v}/${account}?fields=name,account_status,disable_reason,balance,amount_spent,currency&access_token=${token}`)).json();
console.log('CONTA', JSON.stringify(acc));

const camps = await all(`${account}/campaigns`, { fields: 'id,name,objective,status,effective_status,daily_budget,lifetime_budget' });
const sets = await all(`${account}/adsets`, { fields: 'id,name,campaign_id,status,effective_status,daily_budget,destination_type,optimization_goal,promoted_object' });
const ads = await all(`${account}/ads`, { fields: 'id,name,adset_id,status,effective_status,creative{id,call_to_action_type}' });
const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
const until = new Date().toISOString().slice(0, 10);
let ins = [];
try {
  ins = await all(`${account}/insights`, { level: 'adset', fields: 'adset_id,spend,impressions,actions', time_range: JSON.stringify({ since, until }) });
} catch (e) { console.log('insights:', e.message); }
const insBy = Object.fromEntries(ins.map((i) => [i.adset_id, i]));

for (const c of camps) {
  console.log(`\n■ CAMPANHA "${c.name}" [${c.effective_status}] objetivo=${c.objective} ${money(c.daily_budget)} id=${c.id}`);
  for (const s of sets.filter((x) => x.campaign_id === c.id)) {
    const i = insBy[s.id];
    const res = i ? ` | 7 dias: gasto R$${i.spend} impr ${i.impressions} ${(i.actions || []).filter((a) => /lead|messaging_conversation_started_7d|link_click/.test(a.action_type)).map((a) => `${a.action_type}=${a.value}`).join(' ')}` : '';
    console.log(`  ▸ conjunto "${s.name}" [${s.effective_status}] destino=${s.destination_type || '-'} otim=${s.optimization_goal} ${money(s.daily_budget)} id=${s.id}${res}`);
    for (const a of ads.filter((x) => x.adset_id === s.id)) {
      console.log(`     • anúncio "${a.name}" [${a.effective_status}] cta=${a.creative?.call_to_action_type || '-'} id=${a.id}`);
    }
  }
}

try {
  const pages = await all('me/accounts', { fields: 'id,name,access_token' });
  for (const p of pages) {
    console.log(`\nPÁGINA "${p.name}" id=${p.id}`);
    const forms = await all(`${p.id}/leadgen_forms`, { fields: 'id,name,status,locale,privacy_policy_url,leads_count,created_time,questions' }, p.access_token || token);
    for (const f of forms) {
      console.log(`  ▸ formulário "${f.name}" [${f.status}] leads=${f.leads_count} criado=${f.created_time} privacidade=${f.privacy_policy_url || '-'} id=${f.id}`);
      console.log(`     perguntas: ${(f.questions || []).map((q) => `${q.type}:${q.key}`).join(', ')}`);
    }
  }
} catch (e) { console.log('formulários:', e.message); }
