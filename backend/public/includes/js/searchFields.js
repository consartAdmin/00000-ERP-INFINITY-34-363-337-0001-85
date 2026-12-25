// ╔══════════════════════════════════════════════════════════════════════╗
// ║ searchFields.js — todo campo de busca igual ao PRODUTO do orçamento  ║
// ║ Carregado em todas as telas pelo core.js.                            ║
// ║                                                                      ║
// ║ 1) Campo + lupa (cliente, fornecedor, produto, vendedor,             ║
// ║    transportadora, plano de contas, classificação fiscal):           ║
// ║    digitar 2+ letras abre a lista; escolher guarda o registro        ║
// ║    (searchPreselect.js) e clica na lupa — o modal devolve o registro ║
// ║    na hora e a tela preenche os campos com o código de sempre.       ║
// ║    A lupa continua abrindo a busca completa.                         ║
// ║ 2) Listas suspensas (<select>) de cadastros (grupo, fabricante,      ║
// ║    unidade, categoria...): viram campo de digitar com a mesma lista. ║
// ║    O <select> continua no formulário (valor, change, required);      ║
// ║    só fica invisível.                                                ║
// ║                                                                      ║
// ║ Desligar num campo/área: atributo data-no-search.                    ║
// ║ Forçar num <select> curto: atributo data-search.                     ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { initSuggestList, esc } from '/public/includes/js/suggestList.js';
import { setSearchPreselect, clearSearchPreselect, hasSearchPreselect } from '/public/includes/js/searchPreselect.js';

const CSS_HREF = '/public/includes/css/suggestList.css';
const LIMIT = 20;

/* ───────────────────────── utilidades ───────────────────────── */

function ensureCss() {
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => (l.getAttribute('href') || '').includes('suggestList.css'))) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = CSS_HREF;
  document.head.appendChild(link);
}

function norm(v) {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function onlyDigits(v) {
  return String(v ?? '').replace(/\D+/g, '');
}

function fmtDoc(v) {
  const d = onlyDigits(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(v ?? '');
}

function fmtQty(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : '';
}

function authHeaders() {
  const h = { Accept: 'application/json' };
  try {
    const t = localStorage.getItem('auth_token') || localStorage.getItem('token') ||
      sessionStorage.getItem('auth_token') || sessionStorage.getItem('token');
    if (t) h.Authorization = `Bearer ${t}`;
  } catch { /* sem storage */ }
  return h;
}

function apiUrl(path) {
  const base = (typeof window.getApiBase === 'function' ? window.getApiBase() : '') || window.location.origin;
  return new URL(path, base);
}

async function getJson(path, params = {}) {
  const url = apiUrl(path);
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
  const res = await fetch(url.toString(), { headers: authHeaders(), credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/**
 * Produto com várias unidades (productsBarCode) vira uma linha por unidade.
 * Código de barras digitado de uma unidade: só a linha dessa unidade.
 */
function expandProductUnits(rows, q) {
  const typed = String(q || '').trim();
  const typedDigits = typed.replace(/\D+/g, '');
  const out = [];
  for (const row of rows) {
    const units = Array.isArray(row?.units) ? row.units : [];
    if (units.length < 2) {
      out.push(units.length && !row.unit ? { ...row, unit: units[0].unit } : row);
      continue;
    }
    const hit = units.find((u) => {
      const bc = String(u?.barcode || '').trim();
      return bc && (bc === typed || (typedDigits.length >= 8 && bc.replace(/\D+/g, '') === typedDigits));
    });
    for (const u of hit ? [hit] : units) out.push({ ...row, unit: u.unit, unit_factor: u.fator });
  }
  return out;
}

function rowsOf(json) {
  const payload = json && json.ok && json.data ? json.data : json;
  if (Array.isArray(payload)) return payload;
  for (const k of ['rows', 'items', 'data', 'result', 'customers', 'suppliers']) {
    if (Array.isArray(payload?.[k])) return payload[k];
  }
  return [];
}

function cityUf(r) {
  return [r.city ?? r.city_name ?? r.cidade, r.state ?? r.uf].filter(Boolean).join(' / ');
}

/* ───────────────────── entidades (campos com lupa) ───────────────────── */

const ENTITIES = {
  customer: {
    words: /client|customer/i,
    head: ['Cliente', 'CNPJ / CPF', 'Cidade'],
    variant: 'suggest-list--customer',
    empty: 'Nenhum cliente encontrado para',
    async fetch(q) {
      return rowsOf(await getJson('/api/customers/search', { q, limit: LIMIT, offset: 0 }));
    },
    render(c) {
      const legal = c.legal_name || c.company_name || c.trade_name || c.name || '';
      const trade = c.trade_name || c.fantasy_name || '';
      const showTrade = trade && norm(trade) !== norm(legal);
      return `<span class="suggest-list__main">${esc(legal)}${showTrade ? ` <small>· ${esc(trade)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(fmtDoc(c.tax_id ?? c.cnpj_cpf ?? c.cnpj ?? c.cpf))}</span>
        <span class="suggest-list__muted">${esc(cityUf(c))}</span>`;
    },
    label: (c) => c.legal_name || c.trade_name || c.name || '',
  },
  supplier: {
    words: /fornec|supplier/i,
    head: ['Fornecedor', 'CNPJ / CPF', 'Cidade'],
    variant: 'suggest-list--customer',
    empty: 'Nenhum fornecedor encontrado para',
    async fetch(q) {
      return rowsOf(await getJson('/api/suppliers', { q, limit: LIMIT, page: 1, sort: 'name', dir: 'asc' }));
    },
    render(s) {
      const name = s.name || s.legal_name || s.trade_name || '';
      const trade = s.trade_name || s.fantasy_name || '';
      const showTrade = trade && norm(trade) !== norm(name);
      return `<span class="suggest-list__main">${esc(name)}${showTrade ? ` <small>· ${esc(trade)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(fmtDoc(s.tax_id ?? s.cnpj ?? s.cpf))}</span>
        <span class="suggest-list__muted">${esc(cityUf(s))}</span>`;
    },
    label: (s) => s.name || s.legal_name || '',
  },
  product: {
    words: /produt|product|\bsku\b|mercadoria/i,
    head: ['SKU', 'Descrição', 'U.M', 'Estoque'],
    variant: 'suggest-list--product-link',
    empty: 'Nenhum produto encontrado para',
    async fetch(q) {
      const rows = rowsOf(await getJson('/api/products/search', { q, limit: LIMIT, sort: 'description', dir: 'asc', variants: 1 }));
      // uma linha por unidade (U.M), igual ao modal Buscar Produto
      return { rows: expandProductUnits(rows, q), more: rows.length >= LIMIT };
    },
    render(p) {
      const stock = Number(p.stock_qty ?? p.stock ?? 0) || 0;
      const cls = stock > 0 ? 'is-pos' : (stock < 0 ? 'is-neg' : 'is-zero');
      const ref = p.manufacturer_ref || '';
      return `<span class="suggest-list__muted">${esc(p.product_code ?? p.sku ?? '')}</span>
        <span class="suggest-list__main">${esc(p.description ?? '')}${ref ? ` <small>· Ref. ${esc(ref)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(p.unit || '')}</span>
        <span class="suggest-list__stock ${cls}">${fmtQty(stock)}</span>`;
    },
    label: (p) => p.description || '',
  },
  seller: {
    words: /vended|seller/i,
    head: ['Vendedor', 'Documento'],
    variant: 'suggest-list--two',
    empty: 'Nenhum vendedor encontrado para',
    async fetch(q) {
      return rowsOf(await getJson('/api/sellers/search', { q, limit: LIMIT, offset: 0 }));
    },
    render(s) {
      return `<span class="suggest-list__main">${esc(s.name ?? s.nome ?? s.full_name ?? '')}</span>
        <span class="suggest-list__muted">${esc(fmtDoc(s.cpf ?? s.cnpj ?? s.document ?? s.tax_id ?? ''))}</span>`;
    },
    label: (s) => s.name ?? s.nome ?? '',
  },
  transporter: {
    words: /transport|transp\b|carrier/i,
    head: ['Transportadora', 'CNPJ / CPF', 'Cidade'],
    variant: 'suggest-list--customer',
    empty: 'Nenhuma transportadora encontrada para',
    cache: null,
    async fetch(q) {
      if (!this.cache) this.cache = rowsOf(await getJson('/api/transporters'));
      const nq = norm(q);
      const dq = onlyDigits(q);
      return this.cache.filter((t) => {
        const text = norm([t.legal_name, t.razao_social, t.name, t.trade_name, t.nome_fantasia, t.city].join(' '));
        return text.includes(nq) || (dq.length >= 3 && onlyDigits(t.cnpj_cpf ?? t.cnpj ?? t.tax_id).includes(dq));
      }).slice(0, LIMIT);
    },
    render(t) {
      const name = t.legal_name ?? t.razao_social ?? t.name ?? '';
      const trade = t.trade_name ?? t.nome_fantasia ?? '';
      return `<span class="suggest-list__main">${esc(name)}${trade && norm(trade) !== norm(name) ? ` <small>· ${esc(trade)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(fmtDoc(t.cnpj_cpf ?? t.cnpj ?? t.tax_id ?? ''))}</span>
        <span class="suggest-list__muted">${esc(cityUf(t))}</span>`;
    },
    label: (t) => t.legal_name ?? t.name ?? '',
  },
  chartAccount: {
    words: /plano de contas|plano_contas|chart|conta cont[aá]bil|conta_contabil|contabil/i,
    head: ['Código', 'Conta'],
    variant: 'suggest-list--two-code',
    empty: 'Nenhuma conta encontrada para',
    async fetch(q) {
      return rowsOf(await getJson('/api/chart-of-accounts', {
        search: q, limit: LIMIT, only_posting: 'true', allows_posting: 'true', is_active: 'true',
      }));
    },
    render(a) {
      return `<span class="suggest-list__muted">${esc(a.code ?? a.account_code ?? '')}</span>
        <span class="suggest-list__main">${esc(a.name ?? a.account_name ?? a.description ?? '')}</span>`;
    },
    label: (a) => [a.code ?? a.account_code, a.name ?? a.account_name].filter(Boolean).join(' - '),
  },
  fiscalClassification: {
    words: /classifica[cç][aã]o fiscal|classificacao_fiscal|fiscal[-_ ]?class|\bncm\b/i,
    head: ['Classificação', 'NCM', 'CEST'],
    variant: 'suggest-list--customer',
    empty: 'Nenhuma classificação encontrada para',
    async fetch(q) {
      return rowsOf(await getJson('/api/v2/fiscal-classifications', { search: q, active: 'true', limit: LIMIT, offset: 0 }))
        .filter((r) => r?.fiscal_classification_id);
    },
    render(r) {
      return `<span class="suggest-list__main">${esc(r.classification_name ?? '')}${r.description ? ` <small>· ${esc(r.description)}</small>` : ''}</span>
        <span class="suggest-list__muted">${esc(r.ncm_code ?? '')}</span>
        <span class="suggest-list__muted">${esc(r.cest_code ?? '')}</span>`;
    },
    label: (r) => r.classification_name ?? '',
  },
};

// Ordem importa: "plano de contas do fornecedor" é plano de contas
const ENTITY_ORDER = ['chartAccount', 'fiscalClassification', 'transporter', 'seller', 'supplier', 'customer', 'product'];

// Janelas de busca: nada dentro delas recebe a lista
const SKIP_INSIDE = [
  '#productsSearchOverlay', '#suppliers-modal-layer-consart', '#cms-overlay', '#sellers-modal-layer-consart',
  '#chartAccountsModalSearch', '#fiscalClassificationSearchModal', '#transporters-modal-search',
  '[id*="ModalSearch"]', '[id*="modal-search"]', '[data-no-search]', '.suggest-list',
].join(',');

const MAGNIFIER = /🔎|🔍/u;
const SEARCH_WORDS = /pesquis|buscar|busca|procurar|localizar|selecionar|escolher/i;

function textInputs(el) {
  return [...el.querySelectorAll('input')].filter((i) => {
    const t = (i.getAttribute('type') || 'text').toLowerCase();
    return (t === 'text' || t === 'search') && !i.hidden && i.offsetParent !== null;
  });
}

function labelTextFor(input) {
  const own = input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  if (own) return own.textContent || '';
  const box = input.closest('.fields, .form-group, .field, label');
  const lab = box?.querySelector('label, span');
  return lab && !lab.contains(input) ? (lab.textContent || '') : '';
}

function isLookupButton(btn) {
  const txt = (btn.textContent || '').trim();
  const attrs = `${btn.title || ''} ${btn.getAttribute('aria-label') || ''}`;
  if (MAGNIFIER.test(txt) && txt.replace(MAGNIFIER, '').trim().length <= 12) return true;
  // botão de ícone (svg) com título de busca; texto curto tipo "Buscar"
  if (btn.querySelector('svg, img, i') && SEARCH_WORDS.test(attrs) && txt.length <= 24) return true;
  return false;
}

function findLookupInput(btn) {
  // 1) campo logo antes do botão (o próprio input ou um bloco com um só campo)
  let sib = btn.previousElementSibling;
  for (let i = 0; sib && i < 2; i += 1, sib = sib.previousElementSibling) {
    if (sib.tagName === 'INPUT') {
      const t = (sib.getAttribute('type') || 'text').toLowerCase();
      if (t === 'hidden') continue;
      return (t === 'text' || t === 'search') && sib.offsetParent !== null ? sib : null;
    }
    const list = textInputs(sib);
    if (list.length === 1) return list[0];
    if (list.length > 1) return null;
  }
  // 2) bloco do botão com um só campo
  let el = btn.parentElement;
  for (let depth = 0; el && depth < 2; depth += 1, el = el.parentElement) {
    const list = textInputs(el);
    if (list.length === 1) return list[0];
    if (list.length > 1) return null;
  }
  return null;
}

// localização/endereço/cidade têm buscas próprias
const NOT_ENTITY = /locali[zs]|location|endere|address|\bcep\b|cidade|\bcity\b|ibge/i;

function entityFor(btn, input) {
  // fala do botão/campo primeiro; o rótulo só desempata
  const strong = [
    btn.title, btn.getAttribute('aria-label'), btn.id, btn.dataset.action, btn.getAttribute('name'),
    input.id, input.name, input.dataset.field,
  ].filter(Boolean).join(' ');
  const weak = `${labelTextFor(input)} ${input.placeholder || ''}`;
  if (NOT_ENTITY.test(strong)) return null;
  for (const key of ENTITY_ORDER) if (ENTITIES[key].words.test(strong)) return { key, strongMatch: true };
  for (const key of ENTITY_ORDER) if (ENTITIES[key].words.test(weak)) return { key, strongMatch: false };
  return null;
}

let lookupSeq = 0;

function attachLookup(btn, input, entityKey) {
  const ent = ENTITIES[entityKey];
  const wasReadonly = input.readOnly;
  input.dataset.searchField = entityKey;

  if (wasReadonly) {
    input.readOnly = false;
    // o clique no campo abria a janela; agora o clique é para digitar
    const stop = (e) => { if (!input.readOnly) { e.stopImmediatePropagation(); e.stopPropagation(); } };
    input.addEventListener('click', stop, true);
    input.addEventListener('mousedown', stop, true);
    input.addEventListener('dblclick', stop, true);
  }
  if (!input.placeholder || /clique|selecione|pesquis/i.test(input.placeholder)) {
    input.placeholder = 'Digite para buscar…';
  }
  input.setAttribute('autocomplete', 'off');

  let labelBefore = input.value;
  let picking = false;
  input.addEventListener('focus', () => { if (!picking) labelBefore = input.value; });
  input.addEventListener('blur', () => {
    if (!wasReadonly) return;
    // texto digitado e nada escolhido: volta ao que estava (o código salvo não mudou)
    setTimeout(() => {
      if (picking || document.activeElement === input) return;
      if (input.value !== labelBefore) input.value = labelBefore;
    }, 200);
  });

  initSuggestList({
    input,
    id: `searchField${++lookupSeq}`,
    variant: ent.variant,
    head: ent.head,
    fixed: true,
    emptyText: ent.empty,
    async fetchRows(q) {
      const res = await ent.fetch(q);
      if (!Array.isArray(res)) return res;
      return { rows: res, more: res.length >= LIMIT };
    },
    renderRow: (r) => ent.render(r),
    async onPick(row) {
      picking = true;
      const row2 = entityKey === 'product' ? { ...row, __unit: row.unit || '' } : row;
      setSearchPreselect(entityKey, row2);
      input.value = ent.label(row) || input.value;
      try {
        btn.click();
      } finally {
        // a lupa não abriu a janela desta entidade: não deixa o registro pendurado
        setTimeout(() => {
          if (hasSearchPreselect(entityKey)) clearSearchPreselect(entityKey);
          labelBefore = input.value;
          picking = false;
        }, 1500);
        setTimeout(() => { labelBefore = input.value; }, 400);
      }
    },
    onOpenFullSearch: () => { if (!btn.disabled) btn.click(); },
  });
}

function scanLookups(root) {
  const buttons = root.querySelectorAll('button, a.btn, [role="button"]');
  buttons.forEach((btn) => {
    if (btn.dataset.searchFieldChecked) return;
    if (!isLookupButton(btn)) return;
    if (btn.closest(SKIP_INSIDE)) return;
    const input = findLookupInput(btn);
    if (!input) return; // talvez ainda não visível: tenta de novo depois
    btn.dataset.searchFieldChecked = '1';
    if (input.dataset.suggestList === '1' || input.dataset.searchField || input.closest(SKIP_INSIDE)) return;
    if (input.disabled) return;
    const ent = entityFor(btn, input);
    if (!ent) return;
    // campo livre (não travado) só com a palavra no rótulo: provavelmente é filtro de lista
    if (!input.readOnly && !ent.strongMatch) return;
    attachLookup(btn, input, ent.key);
  });
}

/* ───────────────────── listas suspensas (<select>) ───────────────────── */

// Cadastros que viram busca mesmo com poucas opções
const SELECT_IDS = new Set([
  // produto (editar / criar) e cadastro rápido da nota de entrada
  'product_group_id', 'product_subgroup_id', 'product_family_id', 'manufacturer_id', 'supplier_id',
  'unidadeSelect', 'unitPriceTable', 'qp_product_group_id', 'qp_product_subgroup_id', 'qp_manufacturer_id', 'qu_unit_id',
  // cliente / fornecedor
  'customer-seller-select', 'price_table_id', 'default_cash_category_id', 'default_cash_subcategory_id',
  'cash_category_id', 'cash_subcategory_id', 'document_type_id',
  // financeiro
  'apmCategoryId', 'apmSubcategoryId', 'apmDocumentTypeId', 'apmBankAccountId',
  'pay_categoria', 'pay_subcategoria', 'pay_conta_caixa', 'receive_categoria', 'receive_subcategoria', 'receive_conta_caixa',
  'arSubcategoryId', 'arBatchSubcategoryId', 'arLinkSubcategoryId',
  'categoriaDespesa', 'subcategoriaDespesa', 'contaCaixa', 'edit_categoria', 'edit_subcategoria', 'edit_contaCaixa',
  'filtroSubcategoria', 'category', 'cash_subcategory', 'batch_category', 'batch_subcategory', 'cashSubcategory',
  'bankAccountBankId',
  // orçamento / preços / vendedores
  'tabela', 'customerPriceTableSelect', 'vendedor', 'crm-vendedor', 'seller_id', 'price_id', 'bpp-price-table',
  'priceTableSelect', 'tabelaPrecoId', 'priceTableId', 'unidadeVenda',
  // filtros de produtos / grupos
  'filterSubgroup', 'fSubgroup', 'selSubgrupo', 'subgroupGroupSelect', 'familySubgroupSelect',
  'gsb-group-select', 'gsb-subgroup-select', 'gsb-family-select', 'grupo', 'subgrupo',
  // pessoas
  'driver_employee_id', 'pc-employee', 'employeeId', 'supplierFilter', 'ocInboundSel', 'selSingle',
]);

const MIN_OPTIONS = 15; // meses (12) e listas curtas ficam como estão
const enhancedSelects = new Set();

function realOptions(sel) {
  return [...sel.options].filter((o) => o.value !== '' && !o.disabled);
}

function shouldEnhanceSelect(sel) {
  if (sel.dataset.searchSelect || sel.multiple || sel.size > 1) return false;
  if (sel.closest(SKIP_INSIDE) || sel.closest('.select2-container, .choices, [data-no-search]')) return false;
  if (sel.dataset.compactSelect || sel.classList.contains('table-footer__page-size-select')) return false;
  if ('search' in sel.dataset) return true;
  if (sel.id && SELECT_IDS.has(sel.id)) return true;
  return realOptions(sel).length >= MIN_OPTIONS;
}

function selectedLabel(sel) {
  const o = sel.options[sel.selectedIndex];
  if (!o || o.value === '') return '';
  return (o.textContent || '').trim();
}

function emptyOptionText(sel) {
  const o = [...sel.options].find((x) => x.value === '');
  return o ? (o.textContent || '').trim() : '';
}

const SELECT_PROTO = HTMLSelectElement.prototype;
const VALUE_DESC = Object.getOwnPropertyDescriptor(SELECT_PROTO, 'value');
const INDEX_DESC = Object.getOwnPropertyDescriptor(SELECT_PROTO, 'selectedIndex');

let selectSeq = 0;

function enhanceSelect(sel) {
  sel.dataset.searchSelect = '1';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = `${sel.className || ''} search-select__input`.trim();
  if (sel.getAttribute('style')) input.setAttribute('style', sel.getAttribute('style'));
  input.autocomplete = 'off';
  input.spellcheck = false;
  const ph = emptyOptionText(sel);
  input.placeholder = ph && !/^[-—\s]*$/.test(ph) ? ph : 'Digite para buscar…';
  if (sel.title) input.title = sel.title;
  const lab = sel.id ? document.querySelector(`label[for="${CSS.escape(sel.id)}"]`) : null;
  if (lab) input.setAttribute('aria-label', (lab.textContent || '').trim());

  sel.insertAdjacentElement('beforebegin', input);
  sel.classList.add('search-select__native');
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');

  const sync = () => {
    if (!input.isConnected) return;
    const hidden = sel.hidden || sel.style.display === 'none';
    input.style.display = hidden ? 'none' : (sel.style.display && sel.style.display !== 'none' ? sel.style.display : '');
    input.disabled = sel.disabled;
    if (document.activeElement !== input) {
      const lbl = selectedLabel(sel);
      if (input.value !== lbl) input.value = lbl;
    }
  };

  // valor trocado por código (select.value = x) também atualiza o campo
  Object.defineProperty(sel, 'value', {
    configurable: true,
    get() { return VALUE_DESC.get.call(this); },
    set(v) { VALUE_DESC.set.call(this, v); input.value = selectedLabel(sel); sync(); },
  });
  Object.defineProperty(sel, 'selectedIndex', {
    configurable: true,
    get() { return INDEX_DESC.get.call(this); },
    set(v) { INDEX_DESC.set.call(this, v); input.value = selectedLabel(sel); sync(); },
  });

  sel.addEventListener('change', sync);
  sel.addEventListener('focus', () => input.focus());
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'selected'] });

  const choose = (value) => {
    if (VALUE_DESC.get.call(sel) === value) { input.value = selectedLabel(sel); sync(); return; }
    VALUE_DESC.set.call(sel, value);
    input.value = selectedLabel(sel);
    sync();
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const listWidth = () => {
    const z = Number(window.CONSART_UI_ZOOM) || 1;
    return Math.max(260, Math.round(input.getBoundingClientRect().width / z));
  };

  initSuggestList({
    input,
    id: `searchSelect${++selectSeq}`,
    variant: 'suggest-list--select',
    head: [],
    fixed: true,
    minChars: 0,
    delay: 0,
    openOnClick: true,
    width: listWidth,
    emptyText: 'Nada encontrado para',
    async fetchRows(q) {
      // texto ainda é o item escolhido: mostra tudo
      const nq = norm(q) === norm(selectedLabel(sel)) ? '' : norm(q);
      const rows = realOptions(sel)
        .map((o) => ({ value: o.value, text: (o.textContent || '').trim() }))
        .filter((o) => !nq || norm(o.text).includes(nq));
      // começa com... antes de contém
      if (nq) rows.sort((a, b) => Number(!norm(a.text).startsWith(nq)) - Number(!norm(b.text).startsWith(nq)));
      return { rows: rows.slice(0, 300) };
    },
    renderRow: (r) => `<span class="suggest-list__main">${esc(r.text)}</span>`,
    onPick: async (r) => { choose(r.value); },
  });

  input.addEventListener('focus', () => { try { input.select(); } catch { /* ok */ } });

  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement === input) return;
      const typed = input.value.trim();
      if (!typed) {
        if (VALUE_DESC.get.call(sel) !== '' && [...sel.options].some((o) => o.value === '')) choose('');
        else sync();
        return;
      }
      if (norm(typed) === norm(selectedLabel(sel))) { sync(); return; }
      // digitou o nome exato (ou só uma opção bate): escolhe
      const opts = realOptions(sel);
      const exact = opts.filter((o) => norm(o.textContent) === norm(typed));
      const partial = opts.filter((o) => norm(o.textContent).includes(norm(typed)));
      const one = exact.length === 1 ? exact[0] : (partial.length === 1 ? partial[0] : null);
      if (one) choose(one.value);
      else sync();
    }, 160);
  });

  enhancedSelects.add({ sel, input, sync });
  sync();
}

function scanSelects(root) {
  const list = root.tagName === 'SELECT' ? [root] : root.querySelectorAll('select');
  list.forEach((sel) => { if (shouldEnhanceSelect(sel)) enhanceSelect(sel); });
}

/* ───────────────────────── início ───────────────────────── */

let scheduled = false;
function scheduleScan() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    try { scanSelects(document.body); } catch (e) { console.warn('[searchFields] selects:', e); }
    try { scanLookups(document.body); } catch (e) { console.warn('[searchFields] lupas:', e); }
  }, 120);
}

function start() {
  if (window.__consartSearchFields) return;
  window.__consartSearchFields = true;
  ensureCss();
  scheduleScan();
  new MutationObserver(scheduleScan).observe(document.body, { childList: true, subtree: true });
  // abas/modais que ficam visíveis sem mudar o DOM
  document.addEventListener('click', scheduleScan, true);
  // jQuery .val() e option.selected = true não disparam nada: confere de tempos em tempos
  let tick = 0;
  setInterval(() => {
    // modal/aba aberto só por classe (sem mudar o DOM): procura lupas de novo
    tick += 1;
    if (tick % 3 === 0) { try { scanLookups(document.body); } catch { /* ok */ } }
    enhancedSelects.forEach((it) => {
      // o <select> foi trocado/removido pela tela: o campo de digitar sai junto
      if (!it.sel.isConnected) { it.input.remove(); enhancedSelects.delete(it); return; }
      it.sync();
    });
  }, 400);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
