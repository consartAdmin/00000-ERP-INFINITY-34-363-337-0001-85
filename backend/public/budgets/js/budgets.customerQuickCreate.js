// ╔══════════════════════════════════════════════════════════════╗
// ║ budgets.customerQuickCreate.js — Novo cliente no orçamento   ║
// ║ Cadastro rápido sem sair do orçamento (CONSART ERP | ESM)    ║
// ║ POST /api/customers (mesmo cadastro de Clientes)             ║
// ║ PUT  /api/customer-price-tables/customers/:id/price-table    ║
// ║ CNPJ: /api/public-cnpj/:cnpj · CEP: ViaCEP · IBGE: ibge-loc. ║
// ╚══════════════════════════════════════════════════════════════╝

'use strict';

import { $, API_BASE, ROUTES } from './budgets.core.js';
import { authHeaders, fetchSafe, handleAuthFail, toast } from './budgets.infra.js';
import { isSinglePriceMode } from './budgets.priceMode.js';
import { Modal } from '/public/includes/js/modal.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const MODAL_ID = 'customerQuickModal';

const URLS = Object.freeze({
  create: `${API_BASE}/api/customers`,
  cnpj: (cnpj) => `${API_BASE}/api/public-cnpj/${encodeURIComponent(cnpj)}`,
  cep: (cep) => `https://viacep.com.br/ws/${encodeURIComponent(cep)}/json/`,
  ufs: `${API_BASE}/api/ibge-locations/ufs?status=true`,
  cities: (uf) => `${API_BASE}/api/ibge-locations/cities/${encodeURIComponent(uf)}?status=true`,
});

let bound = false;
let saving = false;
let onCreatedCallback = null;
let ufsLoaded = false;

/* ──────────────────────────────────────────────────────────────
  Helpers
────────────────────────────────────────────────────────────── */

const onlyDigits = (v) => String(v ?? '').replace(/\D+/g, '');
const val = (id) => String($(`#${id}`)?.value ?? '').trim();
const orNull = (v) => (v === '' || v == null ? null : v);
const setVal = (id, v) => { const el = $(`#${id}`); if (el) el.value = v ?? ''; };
const isPF = () => val('cqPersonType') === 'F';

const normalizeName = (v) => String(v ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

function formatCnpj(v) {
  return onlyDigits(v).slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3/$4')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, '$1.$2.$3/$4-$5');
}

function formatCpf(v) {
  return onlyDigits(v).slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
}

const formatPhone = (v) => onlyDigits(v).slice(0, 10)
  .replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
const formatMobile = (v) => onlyDigits(v).slice(0, 11)
  .replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
const formatCep = (v) => onlyDigits(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');

const STREET_TYPES = {
  R: 'RUA', RUA: 'RUA', AV: 'AVENIDA', AVE: 'AVENIDA', AVENIDA: 'AVENIDA',
  AL: 'ALAMEDA', ALAMEDA: 'ALAMEDA', TV: 'TRAVESSA', TRAV: 'TRAVESSA', TRAVESSA: 'TRAVESSA',
  ROD: 'RODOVIA', RODOVIA: 'RODOVIA', EST: 'ESTRADA', ESTRADA: 'ESTRADA',
  PC: 'PRAÇA', PCA: 'PRAÇA', PRACA: 'PRAÇA', PRAÇA: 'PRAÇA', LARGO: 'LARGO', VIA: 'VIA',
  VIELA: 'VIELA', BECO: 'BECO', PASSAGEM: 'PASSAGEM', QUADRA: 'QUADRA', SETOR: 'SETOR',
};

function splitStreet(value = '') {
  const street = String(value || '').trim();
  const parts = street.split(/\s+/);
  const first = String(parts[0] || '').toUpperCase().replace(/\./g, '');
  if (parts.length >= 2 && STREET_TYPES[first]) {
    return { type: STREET_TYPES[first], name: parts.slice(1).join(' ') };
  }
  return { type: '', name: street };
}

async function getJson(url, { auth = true, ...options } = {}) {
  const out = await fetchSafe(url, {
    method: 'GET',
    ...options,
    headers: auth ? authHeaders(options.headers || {}) : { Accept: 'application/json', ...(options.headers || {}) },
  });
  if (!out.ok && auth && handleAuthFail(out.status, out.text)) {
    const err = new Error('AUTH');
    err.auth = true;
    throw err;
  }
  return out;
}

const asArray = (j) => (Array.isArray(j) ? j : (j?.data ?? j?.rows ?? j?.items ?? []));

/* ──────────────────────────────────────────────────────────────
  Tipo de pessoa (PJ/PF)
────────────────────────────────────────────────────────────── */

function applyPersonType() {
  const pf = isPF();
  const taxLabel = $('#cqTaxLabel');
  const tradeLabel = $('#cqTradeLabel');
  const tax = $('#cqTaxId');

  if (taxLabel) taxLabel.textContent = pf ? 'CPF *' : 'CNPJ *';
  if (tradeLabel) tradeLabel.textContent = pf ? 'Nome completo *' : 'Nome fantasia *';
  if (tax) {
    tax.placeholder = pf ? '000.000.000-00' : '00.000.000/0000-00';
    tax.value = pf ? formatCpf(tax.value) : formatCnpj(tax.value);
  }

  for (const id of ['cqFieldLegal', 'cqFieldIe']) {
    const el = $(`#${id}`);
    if (el) el.hidden = pf;
  }
  const btnCnpj = $('#cqBtnCnpj');
  if (btnCnpj) btnCnpj.hidden = pf;
}

/* ──────────────────────────────────────────────────────────────
  UF / Cidade / IBGE
────────────────────────────────────────────────────────────── */

async function loadUfs() {
  if (ufsLoaded) return;
  const select = $('#cqState');
  if (!select) return;
  try {
    const out = await getJson(URLS.ufs);
    const rows = asArray(out.json);
    select.innerHTML = '<option value="">UF…</option>';
    for (const item of rows) {
      const uf = String(item?.uf ?? item?.state ?? '').trim().toUpperCase();
      if (!uf) continue;
      const opt = document.createElement('option');
      opt.value = uf;
      opt.textContent = uf;
      select.appendChild(opt);
    }
    ufsLoaded = rows.length > 0;
  } catch (error) {
    if (!error?.auth) console.warn('[budgets][cliente-rapido] UFs:', error);
  }
}

async function loadCities(uf, wantedCity = '', wantedIbge = '') {
  const select = $('#cqCity');
  setVal('cqIbge', '');
  if (!select) return;

  const state = String(uf || '').trim().toUpperCase();
  if (!state) {
    select.innerHTML = '<option value="">Selecione a UF</option>';
    return;
  }

  select.disabled = true;
  select.innerHTML = '<option value="">Carregando…</option>';
  try {
    const out = await getJson(URLS.cities(state));
    select.innerHTML = '<option value="">Selecione a cidade…</option>';
    for (const item of asArray(out.json)) {
      const city = String(item?.city ?? item?.name ?? '').trim();
      if (!city) continue;
      const opt = document.createElement('option');
      opt.value = city;
      opt.textContent = city;
      opt.dataset.ibgeCode = String(item?.ibge_code ?? item?.ibgeCode ?? '');
      select.appendChild(opt);
    }

    const code = onlyDigits(wantedIbge);
    const name = normalizeName(wantedCity);
    const match = [...select.options].find((o) =>
      (code && o.dataset.ibgeCode === code) || (name && normalizeName(o.value) === name));
    if (match) {
      select.value = match.value;
      setVal('cqIbge', match.dataset.ibgeCode || code);
    }
  } catch (error) {
    if (!error?.auth) console.warn('[budgets][cliente-rapido] cidades:', error);
    select.innerHTML = '<option value="">Erro ao carregar cidades</option>';
  } finally {
    select.disabled = false;
  }
}

async function selectLocation({ state, city, ibge }) {
  const uf = String(state || '').trim().toUpperCase();
  if (!uf) return;
  await loadUfs();
  const select = $('#cqState');
  if (select && ![...select.options].some((o) => o.value === uf)) {
    const opt = document.createElement('option');
    opt.value = uf;
    opt.textContent = uf;
    select.appendChild(opt);
  }
  if (select) select.value = uf;
  await loadCities(uf, city, ibge);
}

/* ──────────────────────────────────────────────────────────────
  CEP e CNPJ
────────────────────────────────────────────────────────────── */

async function onCepBlur() {
  const cep = onlyDigits(val('cqCep'));
  if (cep.length !== 8) return;
  try {
    const r = await fetch(URLS.cep(cep), { headers: { Accept: 'application/json' } });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || data.erro) {
      toast.warn('CEP', 'CEP não encontrado.');
      return;
    }
    const street = splitStreet(data.logradouro || '');
    if (street.type) setVal('cqStreetType', street.type);
    if (street.name) setVal('cqStreet', street.name);
    if (data.bairro) setVal('cqNeighborhood', data.bairro);
    await selectLocation({ state: data.uf, city: data.localidade, ibge: data.ibge });
  } catch (error) {
    console.warn('[budgets][cliente-rapido] CEP:', error);
    toast.warn('CEP', 'Não foi possível consultar o CEP.');
  }
}

async function onSearchCnpj() {
  const cnpj = onlyDigits(val('cqTaxId'));
  if (cnpj.length !== 14) {
    toast.warn('CNPJ', 'Informe os 14 dígitos do CNPJ.');
    $('#cqTaxId')?.focus();
    return;
  }

  const btn = $('#cqBtnCnpj');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }

  try {
    const out = await getJson(URLS.cnpj(cnpj));
    if (!out.ok) throw new Error(out.json?.message || `HTTP ${out.status}`);
    const data = out.json?.dados || out.json?.data || out.json || {};
    const est = data.estabelecimento || {};
    const city = est.cidade || {};
    const st = est.estado || {};

    const legal = data.razao_social || est.razao_social || '';
    const trade = est.nome_fantasia || data.nome_fantasia || legal;
    setVal('cqLegalName', legal);
    setVal('cqTradeName', trade);
    setVal('cqEmail', est.email || val('cqEmail'));
    if (est.ddd1 && est.telefone1) setVal('cqPhone', formatPhone(`${est.ddd1}${est.telefone1}`));

    const ie = Array.isArray(est.inscricoes_estaduais) ? est.inscricoes_estaduais : [];
    const ieMesmaUf = ie.find((i) => String(i?.estado?.sigla || '').toUpperCase() === String(st.sigla || '').toUpperCase() && i?.ativo !== false);
    if (ieMesmaUf || ie[0]) setVal('cqIe', (ieMesmaUf || ie[0]).inscricao_estadual || '');

    setVal('cqCep', formatCep(est.cep));
    const streetTypeApi = est.tipo_logradouro || '';
    if (streetTypeApi) {
      setVal('cqStreetType', STREET_TYPES[String(streetTypeApi).toUpperCase().replace(/\./g, '')] || streetTypeApi);
      setVal('cqStreet', est.logradouro || '');
    } else {
      const s = splitStreet(est.logradouro || '');
      setVal('cqStreetType', s.type);
      setVal('cqStreet', s.name);
    }
    setVal('cqNumber', est.numero ?? '');
    setVal('cqComplement', est.complemento || '');
    setVal('cqNeighborhood', est.bairro || '');
    await selectLocation({
      state: st.sigla,
      city: city.nome,
      ibge: city.ibge_id || city.ibge_code || city.id,
    });

  } catch (error) {
    if (error?.auth) return;
    console.warn('[budgets][cliente-rapido] CNPJ:', error);
    toast.error('CNPJ', 'Não foi possível consultar o CNPJ. Preencha os dados manualmente.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔎'; }
  }
}

/* ──────────────────────────────────────────────────────────────
  Tabela de preço
────────────────────────────────────────────────────────────── */

async function loadPriceTables() {
  const single = isSinglePriceMode();
  for (const id of ['cqPriceField', 'cqPriceTitle', 'cqPriceDivider']) {
    const el = $(`#${id}`);
    if (el) el.hidden = single;
  }
  if (single) return;

  const select = $('#cqPriceTable');
  if (!select) return;
  select.disabled = true;
  select.innerHTML = '<option value="">Carregando…</option>';

  try {
    const out = await getJson(ROUTES.customerPriceTablesList);
    const tables = asArray(out.json).filter((t) => t?.active !== false);
    select.innerHTML = '<option value="">Selecione a tabela…</option>';
    for (const t of tables) {
      const id = t.price_id ?? t.id;
      if (id == null) continue;
      const opt = document.createElement('option');
      opt.value = String(id);
      opt.textContent = t.name || t.description || `Tabela ${id}`;
      select.appendChild(opt);
    }
    // Padrão: "Tabela Padrão" (ou a única existente).
    const padrao = [...select.options].find((o) => o.value && normalizeName(o.textContent).includes('padrao'));
    if (padrao) select.value = padrao.value;
    else if (select.options.length === 2) select.selectedIndex = 1;
  } catch (error) {
    if (!error?.auth) console.warn('[budgets][cliente-rapido] tabelas:', error);
    select.innerHTML = '<option value="">Erro ao carregar tabelas</option>';
  } finally {
    select.disabled = false;
  }
}

/* ──────────────────────────────────────────────────────────────
  Payload / validação
────────────────────────────────────────────────────────────── */

function buildPayload() {
  const pf = isPF();
  let trade = val('cqTradeName');
  let legal = pf ? trade : val('cqLegalName');
  if (!trade) trade = legal;

  return {
    name: trade || legal,
    customer_type: pf ? 'F' : 'J',
    person_type: pf ? 'F' : 'J',
    trade_name: orNull(trade),
    legal_name: orNull(legal),
    tax_id: onlyDigits(val('cqTaxId')),
    is_active: true,
    email: orNull(val('cqEmail')),
    contact_name: orNull(val('cqContact')),
    phone_number: orNull(val('cqPhone')),
    mobile_number: orNull(val('cqMobile')),
    postal_code: orNull(onlyDigits(val('cqCep'))),
    street_type: orNull(val('cqStreetType')),
    street_name: orNull(val('cqStreet')),
    street_number: orNull(val('cqNumber')),
    address_complement: orNull(val('cqComplement')),
    neighborhood: orNull(val('cqNeighborhood')),
    city: orNull(val('cqCity')),
    state: orNull(val('cqState')),
    ibge_city_code: orNull(onlyDigits(val('cqIbge'))),
    state_registration: pf ? null : orNull(val('cqIe')),
  };
}

function validate(p) {
  if (p.person_type === 'F') {
    if (!p.trade_name) return ['cqTradeName', 'Informe o nome completo.'];
    if (p.tax_id.length !== 11) return ['cqTaxId', 'Informe um CPF com 11 dígitos.'];
  } else {
    if (p.tax_id.length !== 14) return ['cqTaxId', 'Informe um CNPJ com 14 dígitos.'];
    if (!val('cqTradeName')) return ['cqTradeName', 'Informe o nome fantasia.'];
    if (!val('cqLegalName')) return ['cqLegalName', 'Informe a razão social.'];
  }
  if (!isSinglePriceMode() && !val('cqPriceTable')) {
    return ['cqPriceTable', 'Escolha a tabela de preço do cliente.'];
  }
  return null;
}

/* ──────────────────────────────────────────────────────────────
  Salvar
────────────────────────────────────────────────────────────── */

async function assignPriceTable(customerId) {
  if (isSinglePriceMode()) return true;
  const priceId = Number(val('cqPriceTable'));
  if (!Number.isSafeInteger(priceId) || priceId <= 0) return true;
  const out = await getJson(ROUTES.customerPriceTable(customerId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ priceId }),
  });
  return out.ok;
}

async function useExistingCustomer(customerId, message) {
  const button = await showCenterModal({
    variant: 'warning',
    title: 'Cliente já cadastrado',
    message: `${message}. Deseja usar este cliente no orçamento?`,
    buttons: [
      { label: 'Cancelar', variant: 'cancel' },
      { label: 'Usar este cliente', variant: 'confirm' },
    ],
  });
  if (String(button?.variant || '').toLowerCase() !== 'confirm') return;

  const out = await getJson(ROUTES.customerById(customerId));
  const c = out.json?.data ?? out.json;
  if (!out.ok || !c) {
    toast.error('Cliente', 'Não foi possível carregar o cliente existente.');
    return;
  }
  Modal.close(MODAL_ID);
  await onCreatedCallback?.(c);
}

async function onSubmit(event) {
  event?.preventDefault();
  if (saving) return;

  const payload = buildPayload();
  const problem = validate(payload);
  if (problem) {
    toast.warn('Novo cliente', problem[1]);
    $(`#${problem[0]}`)?.focus();
    return;
  }

  const btn = $('#cqSave');
  const label = btn?.querySelector('span');
  saving = true;
  if (btn) btn.disabled = true;
  if (label) label.textContent = 'Salvando…';

  try {
    const out = await getJson(URLS.create, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (out.status === 409 && out.json?.customer_id) {
      await useExistingCustomer(out.json.customer_id, out.json.message || 'Este CNPJ/CPF já está cadastrado.');
      return;
    }
    if (!out.ok) {
      throw new Error(out.json?.message || out.json?.error || `HTTP ${out.status}`);
    }

    const created = out.json?.data ?? out.json ?? {};
    const customerId = created.customer_id ?? created.id;
    if (!customerId) throw new Error('O servidor não retornou o código do cliente.');

    const linked = await assignPriceTable(customerId).catch(() => false);

    Modal.close(MODAL_ID);
    toast.success('Novo cliente', `Cliente #${customerId} cadastrado e selecionado no orçamento.`);
    if (!linked) {
      toast.warn('Tabela de preço', 'Cliente salvo, mas a tabela de preço não foi vinculada. Use o "+" ao lado de Tabela de preço.');
    }

    await onCreatedCallback?.({ ...payload, ...created, customer_id: customerId });
  } catch (error) {
    if (error?.auth) return;
    console.error('[budgets][cliente-rapido] salvar:', error);
    toast.error('Novo cliente', `Não foi possível salvar o cliente. (${error.message})`);
  } finally {
    saving = false;
    if (btn) btn.disabled = false;
    if (label) label.textContent = 'Salvar e usar no orçamento';
  }
}

/* ──────────────────────────────────────────────────────────────
  Bind / abrir
────────────────────────────────────────────────────────────── */

function bindOnce() {
  if (bound) return;
  bound = true;
  Modal.setup();

  const tax = $('#cqTaxId');
  tax?.addEventListener('input', () => {
    tax.value = isPF() ? formatCpf(tax.value) : formatCnpj(tax.value);
  });
  tax?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !isPF()) { e.preventDefault(); onSearchCnpj(); }
  });
  $('#cqPhone')?.addEventListener('input', (e) => { e.target.value = formatPhone(e.target.value); });
  $('#cqMobile')?.addEventListener('input', (e) => { e.target.value = formatMobile(e.target.value); });
  $('#cqCep')?.addEventListener('input', (e) => { e.target.value = formatCep(e.target.value); });
  $('#cqCep')?.addEventListener('blur', onCepBlur);
  $('#cqPersonType')?.addEventListener('change', applyPersonType);
  $('#cqBtnCnpj')?.addEventListener('click', (e) => { e.preventDefault(); onSearchCnpj(); });
  $('#cqState')?.addEventListener('change', (e) => { loadCities(e.target.value); });
  $('#cqCity')?.addEventListener('change', (e) => {
    setVal('cqIbge', e.target.selectedOptions?.[0]?.dataset.ibgeCode || '');
  });
  $('#cqForm')?.addEventListener('submit', onSubmit);
}

function resetForm(term = '') {
  $('#cqForm')?.reset();
  setVal('cqIbge', '');
  const city = $('#cqCity');
  if (city) city.innerHTML = '<option value="">Selecione a UF</option>';

  // Aproveita o que foi digitado na busca: números → CNPJ/CPF, texto → nome.
  const t = String(term || '').trim();
  const digits = onlyDigits(t);
  if (t && digits.length >= 11 && digits.length === t.replace(/[\s./-]/g, '').length) {
    setVal('cqPersonType', digits.length === 11 ? 'F' : 'J');
    setVal('cqTaxId', digits);
  } else if (t) {
    setVal('cqTradeName', t);
  }
  applyPersonType();
}

export function openCustomerQuickCreate({ term = '', onCreated } = {}) {
  if (!$(`#${MODAL_ID}`)) return;
  bindOnce();
  onCreatedCallback = typeof onCreated === 'function' ? onCreated : null;
  resetForm(term);

  Modal.open(MODAL_ID, { focusSelector: '#cqTaxId' });

  void loadUfs();
  void loadPriceTables();
}
