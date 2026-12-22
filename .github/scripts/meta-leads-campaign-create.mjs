// Cria (uma vez) a campanha "Projecto 02 - Formulário" (objetivo Cadastros),
// TUDO PAUSADO: um conjunto para cada conjunto de WhatsApp ativo da
// "Projecto 01 - WhatsApp", com o mesmo público e orçamento, e um anúncio com
// o mesmo vídeo/imagem e texto, levando ao formulário instantâneo.
// Não ativa nada e não mexe na campanha de WhatsApp.
const token = process.env.META_ACCESS_TOKEN;
const account = process.env.META_AD_ACCOUNT_ID;
const v = process.env.META_GRAPH_VERSION || 'v23.0';
const PAGE_ID = '1270557472814945';
const FORM_ID = process.env.FORM_ID || '1566000212017304';
const SOURCE = 'Projecto 01 - WhatsApp';
const NAME = 'Projecto 02 - Formulário';

async function api(path, params = {}, method = 'GET') {
  const qs = new URLSearchParams({ ...params, access_token: token });
  const r = method === 'GET'
    ? await fetch(`https://graph.facebook.com/${v}/${path}?${qs}`)
    : await fetch(`https://graph.facebook.com/${v}/${path}`, { method, body: qs });
  const j = await r.json();
  if (j.error) throw new Error(`${method} ${path}: ${j.error.message} | ${j.error.error_user_title || ''} ${j.error.error_user_msg || ''}`);
  return j;
}
const list = async (path, params) => (await api(path, { limit: '200', ...params })).data || [];
const J = (o) => JSON.stringify(o);

const camps = await list(`${account}/campaigns`, { fields: 'id,name,effective_status' });
const source = camps.find((c) => c.name === SOURCE);
if (!source) throw new Error(`Campanha "${SOURCE}" não encontrada`);
let camp = camps.find((c) => c.name === NAME);
if (!camp) {
  camp = await api(`${account}/campaigns`, {
    name: NAME,
    objective: 'OUTCOME_LEADS',
    status: 'PAUSED',
    special_ad_categories: '[]',
    buying_type: 'AUCTION',
    is_adset_budget_sharing_enabled: 'false',
  }, 'POST');
  console.log('CAMPANHA criada', camp.id);
} else console.log('CAMPANHA já existe', camp.id);

const srcSets = await list(`${source.id}/adsets`, { fields: 'id,name,effective_status,daily_budget,targeting,bid_strategy' });
const newSets = await list(`${camp.id}/adsets`, { fields: 'id,name' });
let fails = 0;

for (const s of srcSets.filter((x) => x.effective_status === 'ACTIVE')) {
  const setName = s.name.replace(/^WhatsApp/i, 'Formulário');
  try {
    let set = newSets.find((x) => x.name === setName);
    if (!set) {
      set = await api(`${account}/adsets`, {
        name: setName,
        campaign_id: camp.id,
        status: 'PAUSED',
        daily_budget: s.daily_budget,
        billing_event: 'IMPRESSIONS',
        optimization_goal: 'LEAD_GENERATION',
        destination_type: 'ON_AD',
        bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        promoted_object: J({ page_id: PAGE_ID }),
        targeting: J(s.targeting),
      }, 'POST');
      console.log(`CONJUNTO criado "${setName}" ${set.id} (R$ ${(s.daily_budget / 100).toFixed(2)}/dia)`);
    } else console.log(`CONJUNTO já existe "${setName}" ${set.id}`);

    const existingAds = await list(`${set.id}/ads`, { fields: 'id,name' });
    const srcAds = await list(`${s.id}/ads`, { fields: 'id,name,effective_status,creative{id,name,object_story_spec,asset_feed_spec,degrees_of_freedom_spec}' });
    for (const a of srcAds.filter((x) => x.effective_status === 'ACTIVE')) {
      const adName = `${a.name} - Formulário`;
      if (existingAds.some((x) => x.name === adName)) { console.log(`  ANÚNCIO já existe "${adName}"`); continue; }
      const spec = structuredClone(a.creative?.object_story_spec || {});
      if (!spec.video_data && !spec.link_data) throw new Error(`criativo de "${a.name}" sem video_data/link_data: ${J(a.creative).slice(0, 300)}`);
      delete spec.instagram_actor_id;
      const cta = { type: 'SIGN_UP', value: { lead_gen_form_id: FORM_ID } };
      if (spec.video_data) {
        const vd = spec.video_data;
        delete vd.image_hash_url; delete vd.page_welcome_message;
        if (vd.image_url && vd.image_hash) delete vd.image_url;
        vd.call_to_action = cta;
      } else {
        const ld = spec.link_data;
        delete ld.page_welcome_message;
        ld.link = 'http://fb.me/';
        ld.call_to_action = cta;
      }
      const creative = await api(`${account}/adcreatives`, { name: `${adName} (criativo)`, object_story_spec: J(spec) }, 'POST');
      const ad = await api(`${account}/ads`, { name: adName, adset_id: set.id, status: 'PAUSED', creative: J({ creative_id: creative.id }) }, 'POST');
      console.log(`  ANÚNCIO criado "${adName}" ${ad.id}`);
    }
  } catch (e) {
    fails += 1;
    console.log(`ERRO em "${setName}": ${e.message}`);
  }
}

const check = await list(`${camp.id}/adsets`, { fields: 'name,effective_status,daily_budget,ads{name,effective_status}' });
console.log('RESUMO', J({ campanha: camp.id, conjuntos: check }));
if (fails) process.exit(1);
