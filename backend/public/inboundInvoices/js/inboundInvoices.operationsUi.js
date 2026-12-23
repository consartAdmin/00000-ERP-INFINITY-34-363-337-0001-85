/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.operationsUi.js — Operações de entrada           ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║ • abas do modal Parâmetros (engrenagem da lista)                 ║
   ║ • tabela das operações: plano de contas, categoria, subcategoria,║
   ║   grupo e tipo de documento do Contas a Pagar                    ║
   ║ • campo Operação no cabeçalho da nota                            ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

import {
  OPERATION_PAYABLE_GROUPS,
  normalizeInboundOperations,
  normalizeOperationCode,
  operationFilledCount,
} from './inboundInvoices.operations.js';

const TRASH_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';

function rowsFrom(json) {
  if (Array.isArray(json)) return json;
  for (const key of ['rows', 'items', 'data']) {
    if (Array.isArray(json?.[key])) return json[key];
  }
  return [];
}

async function getJson(url) {
  const r = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error || j?.message || `Falha ao carregar ${url}`);
  return j;
}

function byName(a, b) {
  return String(a.label).localeCompare(String(b.label), 'pt-BR', { sensitivity: 'base' });
}

export function initOperationsUi({ core, state }) {
  const $ = (sel) => document.querySelector(sel);

  const modal = $('#costSettingsModal');
  const body = $('#inboundOpBody');
  const defaultSelect = $('#inboundOpDefault');
  const invoiceSelect = $('#operation_code');
  const btnAdd = $('#btnAddInboundOp');
  const hasDocColumn = !!modal?.querySelector('.inbound-op-col-doc');

  let lists = null;
  let newRowSeq = 0;

  // ---------------------------------------------------------------
  // Abas do modal
  // ---------------------------------------------------------------
  function showTab(name) {
    modal?.querySelectorAll('[data-settings-tab]').forEach((btn) => {
      const on = btn.dataset.settingsTab === name;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    modal?.querySelectorAll('[data-settings-panel]').forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.settingsPanel === name);
    });
  }

  modal?.querySelectorAll('[data-settings-tab]').forEach((btn) => {
    btn.addEventListener('click', () => showTab(btn.dataset.settingsTab));
  });

  // ---------------------------------------------------------------
  // Cadastros (plano de contas, categorias, subcategorias, tipos doc.)
  // ---------------------------------------------------------------
  async function loadLists() {
    const [charts, cats, subs, docs] = await Promise.all([
      getJson('/api/chart-of-accounts?limit=500&only_posting=true&allows_posting=true&is_active=true')
        .then(rowsFrom).catch(() => []),
      getJson('/api/caixa/categorias').then(rowsFrom).catch(() => []),
      getJson('/api/caixa/subcategorias').then(rowsFrom).catch(() => []),
      getJson('/api/cash-document-types?activeOnly=true').then(rowsFrom).catch(() => []),
    ]);

    const subsByCategory = new Map();
    for (const s of subs) {
      if (s?.id == null || s.is_active === false) continue;
      const key = String(s.categoria_id ?? s.category_id ?? '');
      if (!subsByCategory.has(key)) subsByCategory.set(key, []);
      subsByCategory.get(key).push({ value: s.id, label: s.nome || s.name || `#${s.id}` });
    }
    subsByCategory.forEach((arr) => arr.sort(byName));

    lists = {
      chart_account_id: charts
        .filter((r) => (r?.id ?? r?.chart_account_id) != null && r.is_active !== false)
        .map((r) => ({
          value: r.id ?? r.chart_account_id,
          label: [r.code, r.description || r.name].filter(Boolean).join(' — ') || `#${r.id}`,
        })),
      category_id: cats
        .filter((r) => r?.id != null && r.is_active !== false)
        .map((r) => ({ value: r.id, label: r.nome || r.name || `#${r.id}` }))
        .sort(byName),
      subsByCategory,
      document_type_id: docs
        .filter((r) => r?.id != null && r.is_active !== false)
        .map((r) => ({ value: r.id, label: r.name || r.nome || `#${r.id}` }))
        .sort(byName),
      payable_group: OPERATION_PAYABLE_GROUPS.map((g) => ({ value: g.key, label: g.label })),
    };
    return lists;
  }

  function fillSelect(select, options, selected, emptyLabel) {
    select.replaceChildren(new Option(emptyLabel, ''));
    let found = selected == null || selected === '';
    for (const opt of options || []) {
      if (String(opt.value) === String(selected)) found = true;
      select.add(new Option(opt.label, String(opt.value)));
    }
    // Mantém visível um valor salvo que saiu do cadastro.
    if (!found) select.add(new Option(`#${selected} (inativo)`, String(selected)));
    select.value = selected == null ? '' : String(selected);
  }

  function makeSelect(field, options, selected, emptyLabel = '(não preencher)') {
    const select = document.createElement('select');
    select.dataset.opField = field;
    fillSelect(select, options, selected, emptyLabel);
    return select;
  }

  // ---------------------------------------------------------------
  // Tabela das operações
  // ---------------------------------------------------------------
  function buildRow(op, { isNew = false } = {}) {
    const tr = document.createElement('tr');
    tr.dataset.opCode = op.code || '';
    if (isNew) tr.dataset.opNew = String(++newRowSeq);
    tr.classList.toggle('is-off', op.active === false);

    // Nome
    const tdName = document.createElement('td');
    const wrap = document.createElement('div');
    wrap.className = 'inbound-op-name';
    const name = document.createElement('input');
    name.type = 'text';
    name.maxLength = 80;
    name.dataset.opField = 'name';
    name.value = op.name || '';
    name.placeholder = 'Nome da operação';
    wrap.append(name);
    tdName.append(wrap);

    // Plano de contas
    const tdChart = document.createElement('td');
    tdChart.append(makeSelect('chart_account_id', lists.chart_account_id, op.chart_account_id));

    // Categoria + subcategoria (subcategoria depende da categoria)
    const tdCat = document.createElement('td');
    const catSelect = makeSelect('category_id', lists.category_id, op.category_id);
    tdCat.append(catSelect);
    const tdSub = document.createElement('td');
    const subSelect = makeSelect(
      'subcategory_id',
      lists.subsByCategory.get(String(op.category_id ?? '')) || [],
      op.subcategory_id,
      op.category_id ? '(não preencher)' : '(escolha a categoria)'
    );
    subSelect.disabled = !op.category_id;
    tdSub.append(subSelect);
    catSelect.addEventListener('change', () => {
      const cat = catSelect.value;
      fillSelect(subSelect, lists.subsByCategory.get(cat) || [], null, cat ? '(não preencher)' : '(escolha a categoria)');
      subSelect.disabled = !cat;
    });

    // Grupo (Contas a Pagar)
    const tdGroup = document.createElement('td');
    tdGroup.append(makeSelect('payable_group', lists.payable_group, op.payable_group, '(automático)'));

    // Tipo de documento (só onde o Contas a Pagar tem a coluna; a tabela traz o <th>)
    const tdDoc = hasDocColumn ? document.createElement('td') : null;
    tdDoc?.append(makeSelect('document_type_id', lists.document_type_id, op.document_type_id));

    // Ativa
    const tdActive = document.createElement('td');
    tdActive.className = 'text-center';
    const active = document.createElement('input');
    active.type = 'checkbox';
    active.dataset.opField = 'active';
    active.checked = op.active !== false;
    active.title = 'Desmarcada, a operação não aparece para escolher na nota';
    active.addEventListener('change', () => {
      tr.classList.toggle('is-off', !active.checked);
      refreshDefaultSelect();
    });
    tdActive.append(active);

    // Excluir (só operação nova, ainda não salva; as salvas são desativadas)
    const tdActions = document.createElement('td');
    if (isNew) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'action-icon action-icon--delete';
      del.title = 'Remover operação';
      del.setAttribute('aria-label', 'Remover operação');
      del.innerHTML = TRASH_SVG;
      del.addEventListener('click', () => {
        tr.remove();
        refreshDefaultSelect();
      });
      tdActions.append(del);
    }

    name.addEventListener('input', () => refreshDefaultSelect());

    tr.append(...[tdName, tdChart, tdCat, tdSub, tdGroup, tdDoc, tdActive, tdActions].filter(Boolean));
    return tr;
  }

  // Lê a tabela (códigos novos nascem do nome, sem repetir)
  function readOperations() {
    const used = new Set();
    const out = [];
    body?.querySelectorAll('tr').forEach((tr) => {
      const get = (field) => tr.querySelector(`[data-op-field="${field}"]`);
      const name = String(get('name')?.value || '').trim();
      if (!name) return;
      let code = tr.dataset.opCode || normalizeOperationCode(name);
      if (!code) return;
      if (!tr.dataset.opCode) {
        const base = code.slice(0, 27);
        let n = 2;
        while (used.has(code)) code = `${base}_${n++}`;
        tr.dataset.opCode = code;
      }
      if (used.has(code)) return;
      used.add(code);
      out.push({
        code,
        name,
        chart_account_id: get('chart_account_id')?.value || null,
        category_id: get('category_id')?.value || null,
        subcategory_id: get('subcategory_id')?.value || null,
        payable_group: get('payable_group')?.value || null,
        document_type_id: get('document_type_id')?.value || null,
        active: get('active')?.checked !== false,
      });
    });
    return normalizeInboundOperations(out);
  }

  function refreshDefaultSelect(selected = defaultSelect?.value) {
    if (!defaultSelect) return;
    const ops = [];
    body?.querySelectorAll('tr').forEach((tr) => {
      const name = String(tr.querySelector('[data-op-field="name"]')?.value || '').trim();
      const active = tr.querySelector('[data-op-field="active"]')?.checked !== false;
      const code = tr.dataset.opCode || normalizeOperationCode(name);
      if (name && code && active) ops.push({ value: code, label: name });
    });
    fillSelect(defaultSelect, ops, ops.some((o) => o.value === selected) ? selected : '', '(nenhuma)');
    body?.querySelectorAll('tr').forEach((tr) => {
      tr.classList.toggle('is-default', !!tr.dataset.opCode && tr.dataset.opCode === defaultSelect.value);
    });
  }

  async function renderSettings() {
    if (!body) return;
    body.replaceChildren();
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="${hasDocColumn ? 8 : 7}" class="text-center">Carregando cadastros…</td>`;
    body.append(tr);
    try {
      await loadLists(); // recarrega sempre: cadastros podem ter mudado
    } catch (err) {
      core.toast.error('Operações de entrada', err?.message || 'Não foi possível carregar os cadastros.');
    }
    if (!lists) return;
    body.replaceChildren();
    for (const op of state.costSettings?.operations || []) body.append(buildRow(op));
    refreshDefaultSelect(state.costSettings?.default_operation || '');
  }

  defaultSelect?.addEventListener('change', () => refreshDefaultSelect());

  btnAdd?.addEventListener('click', () => {
    if (!lists || !body) return;
    const tr = buildRow({ code: '', name: '', active: true }, { isNew: true });
    body.append(tr);
    tr.querySelector('[data-op-field="name"]')?.focus();
    tr.scrollIntoView({ block: 'nearest' });
  });

  // Valor que vai no Salvar da engrenagem
  function readSettings() {
    if (!lists || !body?.children.length) return {};
    const operations = readOperations();
    refreshDefaultSelect();
    return { operations, default_operation: defaultSelect?.value || '' };
  }

  // ---------------------------------------------------------------
  // Campo Operação no cabeçalho da nota
  // ---------------------------------------------------------------
  function refreshInvoiceSelect(selected = invoiceSelect?.value) {
    if (!invoiceSelect) return;
    const ops = state.costSettings?.operations || [];
    invoiceSelect.replaceChildren(new Option('(sem operação)', ''));
    let found = !selected;
    for (const op of ops) {
      if (op.active === false && op.code !== selected) continue;
      if (op.code === selected) found = true;
      const filled = operationFilledCount(op);
      const opt = new Option(op.active === false ? `${op.name} (inativa)` : op.name, op.code);
      opt.title = filled
        ? `${filled} campo(s) do Contas a Pagar preenchido(s) por esta operação`
        : 'Operação sem plano de contas/grupo configurado (engrenagem da lista)';
      invoiceSelect.add(opt);
    }
    if (!found) invoiceSelect.add(new Option(`${selected} (removida)`, selected));
    invoiceSelect.value = selected || '';
  }

  function setInvoiceOperation(code) {
    const c = normalizeOperationCode(code) || state.costSettings?.default_operation || '';
    refreshInvoiceSelect(c);
  }

  function getInvoiceOperation() {
    if (!invoiceSelect) return undefined;
    return invoiceSelect.value || null;
  }

  refreshInvoiceSelect(state.costSettings?.default_operation || '');

  state.actions.renderOperationsSettings = renderSettings;
  state.actions.readOperationsSettings = readSettings;
  state.actions.refreshOperationSelect = refreshInvoiceSelect;
  state.actions.setInvoiceOperation = setInvoiceOperation;
  state.actions.getInvoiceOperation = getInvoiceOperation;
  state.actions.showSettingsTab = showTab;
}
