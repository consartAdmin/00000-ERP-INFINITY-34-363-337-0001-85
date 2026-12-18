// Cria (uma vez) o formulário instantâneo "Consart - Nome, CNPJ e Ramo" na
// Página do Meta. Não mexe em campanhas nem gasta nada. Se já existir um
// formulário com o mesmo nome, só mostra o id dele.
const token = process.env.META_ACCESS_TOKEN;
const v = process.env.META_GRAPH_VERSION || 'v23.0';
const PAGE_ID = process.env.META_PAGE_ID || '1270557472814945';
const OLD_FORM = '2278137536087529'; // "[ES] - Qualificação leads SEG/DESAF" (de onde vem a política de privacidade)
const NAME = 'Consart - Nome, CNPJ e Ramo (WhatsApp) - 12/2026';
const WA = 'https://wa.me/553189230220?text=' + encodeURIComponent('Olá! Acabei de preencher o formulário da Consart.');

const api = async (path, params = {}, method = 'GET', tk) => {
  const qs = new URLSearchParams({ ...params, access_token: tk });
  const r = method === 'GET'
    ? await fetch(`https://graph.facebook.com/${v}/${path}?${qs}`)
    : await fetch(`https://graph.facebook.com/${v}/${path}`, { method, body: qs });
  return r.json();
};

const pages = await api('me/accounts', { fields: 'id,name,access_token' }, 'GET', token);
const page = (pages.data || []).find((p) => p.id === PAGE_ID);
if (!page) { console.error('Página não encontrada', JSON.stringify(pages.error || pages.data?.map((p) => p.id))); process.exit(1); }
const ptk = page.access_token;

// Política de privacidade do formulário antigo
let privacy = process.env.PRIVACY_URL || '';
for (const f of ['privacy_policy_url', 'legal_content{privacy_policy{url,link_text}}', 'tracking_parameters', 'thank_you_page{website_url}']) {
  const r = await api(OLD_FORM, { fields: f }, 'GET', ptk);
  console.log(`form antigo ${f}:`, JSON.stringify(r).slice(0, 400));
  privacy ||= r.privacy_policy_url || r.legal_content?.privacy_policy?.url || '';
}
if (!privacy) {
  const lc = await api(OLD_FORM, { fields: 'legal_content' }, 'GET', ptk);
  const lcId = lc.legal_content?.id;
  for (const f of ['privacy_policy', 'privacy_policy{url,link_text}', 'privacy_policy_url']) {
    if (!lcId || privacy) break;
    const r = await api(lcId, { fields: f }, 'GET', ptk);
    console.log(`legal_content ${f}:`, JSON.stringify(r).slice(0, 400));
    privacy = r.privacy_policy?.url || r.privacy_policy_url || '';
  }
}
if (!privacy) { console.error('Sem URL de política de privacidade; defina PRIVACY_URL.'); process.exit(1); }

const existing = await api(`${PAGE_ID}/leadgen_forms`, { fields: 'id,name,status', limit: '200' }, 'GET', ptk);
const found = (existing.data || []).find((f) => f.name === NAME);
if (found) { console.log('JÁ EXISTE', JSON.stringify(found)); process.exit(0); }

const questions = [
  { type: 'FULL_NAME', key: 'nome_completo' },
  { type: 'CUSTOM', key: 'cnpj', label: 'CNPJ da empresa' },
  { type: 'CUSTOM', key: 'ramo_atividade', label: 'Ramo de atividade / modelo de negócio' },
  { type: 'PHONE', key: 'telefone' },
];
const body = {
  name: NAME,
  locale: 'PT_BR',
  is_optimized_for_quality: 'true',
  questions: JSON.stringify(questions),
  context_card: JSON.stringify({
    title: 'Fale com um consultor da Consart',
    style: 'PARAGRAPH_STYLE',
    content: ['Atendimento para empresas: informe o CNPJ e o ramo da sua empresa e continue a conversa no WhatsApp.'],
    button_text: 'Continuar',
  }),
  privacy_policy: JSON.stringify({ url: privacy, link_text: 'Política de privacidade' }),
  follow_up_action_url: WA,
  thank_you_page: JSON.stringify({
    title: 'Recebemos seus dados!',
    body: 'Toque no botão abaixo para falar agora com a Consart no WhatsApp.',
    button_type: 'VIEW_WEBSITE',
    button_text: 'Falar no WhatsApp',
    website_url: WA,
  }),
};
const res = await api(`${PAGE_ID}/leadgen_forms`, body, 'POST', ptk);
console.log('CRIAR', JSON.stringify(res));
if (res.error) process.exit(1);
const check = await api(res.id, { fields: 'id,name,status,locale,questions,thank_you_page' }, 'GET', ptk);
console.log('CRIADO', JSON.stringify(check));
