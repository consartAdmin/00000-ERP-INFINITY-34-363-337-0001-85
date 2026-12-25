// ╔══════════════════════════════════════════════════════════════════════╗
// ║ implantacaoScripts.js — Consart ERP > Scripts do banco              ║
// ║ Monta o .sql do banco de um cliente novo a partir de um banco do    ║
// ║ ERP Infinity (escolhido em "Banco de origem"):                      ║
// ║ menu (árvore com caixinhas), Funcionalidades (opção por cliente),   ║
// ║ cadastros padrão, estoque dos produtos e trava dos jobs de boot.    ║
// ║ API: /api/implantacao-scripts (source, generate, history, models)   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { showCenterModal } from '/public/includes/js/centerAlertModal.js';
import { getAuthToken } from '/public/includes/js/apiFetch.js';

const API = '/api/implantacao-scripts';
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const pill = (txt, tone) => `<span class="summary-pill summary-pill--${tone}">${esc(txt)}</span>`;
const fmtDate = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

function authHeaders() {
  const token = getAuthToken() || '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function api(path, opts = {}) {
  const headers = { ...authHeaders(), ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store', ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
const showError = (e) => showCenterModal({ variant: 'error', title: 'Erro', message: e?.message || String(e) });
const warn = (message) => showCenterModal({ variant: 'warning', title: 'Atenção', message });

const PARTS = [
  { key: 'menu', title: 'Menu (Criação de Módulos)' },
  { key: 'features', title: 'Funcionalidades (appFeatures)' },
  { key: 'tables', title: 'Cadastros padrão' },
  { key: 'stock', title: 'Estoque dos produtos' },
  { key: 'jobs', title: 'Trava dos jobs de boot' },
];

const st = {
  loaded: false,
  source: { menu: [], features: [], tables: [], jobs: [] },
  models: [],
  view: 'menu',
  search: '',
  parts: { menu: true, features: true, tables: true, stock: true, jobs: true },
  menuIds: new Set(),
  features: new Map(), // code -> { on, option }
  tables: new Set(),
  last: null, // último script gerado
  sourceDb: '',
  sourceDbs: [],
};

/* ───────────────────────── Seleção / modelos ───────────────────────── */

function children() {
  const map = new Map();
  for (const m of st.source.menu) {
    const k = m.parent_id ?? 0;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  return map;
}

function applyComplete() {
  st.parts = { menu: true, features: true, tables: true, stock: true, jobs: true };
  st.menuIds = new Set(st.source.menu.filter((m) => m.is_active).map((m) => m.id));
  st.features = new Map(st.source.features.map((f) => [f.feature_code, { on: true, option: f.current_option }]));
  st.tables = new Set(st.source.tables.filter((t) => t.on).map((t) => t.key));
  $('scGrantUsers').checked = true;
  $('scResetMenu').checked = false;
}

function currentSelection() {
  const menu = st.source.menu.filter((m) => st.menuIds.has(m.id)).map((m) => m.id);
  return {
    menu: { enabled: st.parts.menu, ids: menu, grantAllUsers: $('scGrantUsers').checked, resetMenu: $('scResetMenu').checked },
    features: {
      enabled: st.parts.features,
      items: [...st.features.entries()].filter(([, v]) => v.on).map(([code, v]) => ({ code, option: v.option ?? null })),
    },
    tables: st.parts.tables ? [...st.tables] : [],
    stock: st.parts.stock,
    lockJobs: st.parts.jobs,
  };
}

function applySelection(sel = {}) {
  applyComplete();
  st.parts.menu = sel.menu?.enabled !== false;
  st.parts.features = sel.features?.enabled !== false;
  st.parts.tables = Array.isArray(sel.tables) && sel.tables.length > 0;
  st.parts.stock = sel.stock === true;
  st.parts.jobs = sel.lockJobs !== false;
  if (Array.isArray(sel.menu?.ids)) {
    const known = new Set(st.source.menu.map((m) => m.id));
    st.menuIds = new Set(sel.menu.ids.map(Number).filter((id) => known.has(id)));
  }
  $('scGrantUsers').checked = sel.menu?.grantAllUsers !== false;
  $('scResetMenu').checked = sel.menu?.resetMenu === true;
  if (Array.isArray(sel.features?.items)) {
    const chosen = new Map(sel.features.items.map((i) => [String(i.code).toUpperCase(), i]));
    st.features = new Map(st.source.features.map((f) => {
      const c = chosen.get(f.feature_code);
      return [f.feature_code, c ? { on: true, option: c.option ?? f.current_option } : { on: false, option: f.current_option }];
    }));
  }
  if (Array.isArray(sel.tables)) {
    const known = new Set(st.source.tables.map((t) => t.key));
    st.tables = new Set(sel.tables.filter((k) => known.has(k)));
  }
}

function renderModels(selectedId = '') {
  $('scModel').innerHTML = '<option value="">Completo (tudo deste banco)</option>'
    + st.models.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  $('scModel').value = String(selectedId || '');
  show($('scBtnDelModel'), !(!selectedId));
  $('scModelName').value = st.models.find((m) => String(m.id) === String(selectedId))?.name || '';
}

/* ───────────────────────── Render ───────────────────────── */

function counts() {
  const activeMenu = st.source.menu.length;
  return {
    menu: `${st.menuIds.size} de ${activeMenu} itens marcados`,
    features: `${[...st.features.values()].filter((v) => v.on).length} de ${st.source.features.length} funcionalidades`,
    tables: `${st.tables.size} de ${st.source.tables.length} tabelas`,
    stock: 'registro de estoque (saldo 0) para todo produto sem estoque',
    jobs: `${st.source.jobs.length} jobs de menu marcados como rodados`,
  };
}

function renderParts() {
  const c = counts();
  $('scParts').innerHTML = PARTS.map((p) => `
    <div style="display:flex;gap:8px;align-items:flex-start;padding:6px;border-radius:8px;cursor:pointer;${st.view === p.key ? 'background:#eef5ff' : ''}" data-sc-view="${p.key}">
      <input type="checkbox" data-sc-part="${p.key}" ${st.parts[p.key] ? 'checked' : ''} style="margin-top:3px" />
      <div><b style="font-size:.85rem">${esc(p.title)}</b><div class="muted" style="font-size:.72rem">${esc(c[p.key])}</div></div>
    </div>`).join('');
}

function menuNodeHtml(node, kids, depth) {
  const list = kids.get(node.id) || [];
  const q = st.search;
  const match = (n) => !q || String(n.name || '').toLowerCase().includes(q)
    || (kids.get(n.id) || []).some(match);
  if (!match(node)) return '';
  const checked = st.menuIds.has(node.id);
  const tag = node.feature ? ` <span class="summary-pill summary-pill--info" style="font-size:.62rem;padding:0 5px">${esc(node.feature)}</span>` : '';
  const off = node.is_active ? '' : ' <span class="muted" style="font-size:.7rem">(inativo)</span>';
  const style = `padding:2px 0 2px ${depth * 16}px;${depth === 0 ? 'font-weight:700;' : ''}${node.is_active ? '' : 'color:#94a3b8;'}`;
  return `<div style="${style}"><label style="display:inline-flex;gap:6px;align-items:center;cursor:pointer">
      <input type="checkbox" data-sc-menu="${node.id}" ${checked ? 'checked' : ''} /> ${esc(node.name)}${tag}${off}</label></div>`
    + list.map((k) => menuNodeHtml(k, kids, depth + 1)).join('');
}

function renderMenu() {
  const kids = children();
  const roots = kids.get(0) || [];
  const marked = st.menuIds.size;
  const out = st.source.menu.length - marked;
  return `
    <div class="btn-inline btn-gap-2" style="align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <h4 class="section__title" style="margin:0">Menu do cliente</h4>
      ${pill(`${marked} marcados`, 'success')} ${pill(`${out} fora`, 'warning')}
      <span class="muted">Marcar um item marca o grupo pai; marcar o grupo marca tudo dentro. A etiqueta azul é a Funcionalidade que controla o item.</span>
      <span class="fields fields-h-5 fields-w-12 fields-font-3" style="margin-left:auto"><input id="scMenuSearch" placeholder="Buscar no menu" value="${esc(st.search)}" /></span>
      <button type="button" class="btn btn-toolbar btn-sm" data-sc-menu-all="1">Marcar ativos</button>
      <button type="button" class="btn btn-toolbar btn-sm" data-sc-menu-all="0">Desmarcar tudo</button>
    </div>
    <div style="columns:3 300px;column-gap:22px;font-size:.83rem">
      ${roots.map((r) => `<div style="break-inside:avoid;margin-bottom:10px">${menuNodeHtml(r, kids, 0)}</div>`).join('') || '<span class="muted">Menu vazio neste banco.</span>'}
    </div>`;
}

function optName(f, code) {
  return f.options.find((o) => o.option_code === code)?.option_name || code || '—';
}

function renderFeatures() {
  const rows = st.source.features.map((f) => {
    const v = st.features.get(f.feature_code) || { on: false, option: f.current_option };
    const opts = f.options.filter((o) => o.is_active || o.option_code === v.option);
    const select = opts.length
      ? `<select data-sc-feat-opt="${esc(f.feature_code)}" style="height:26px;font-size:.8rem;max-width:220px">${opts.map((o) => `<option value="${esc(o.option_code)}" ${o.option_code === v.option ? 'selected' : ''}>${esc(o.option_name || o.option_code)}</option>`).join('')}</select>`
      : '<span class="muted">valor da origem</span>';
    const same = !opts.length || v.option === f.current_option;
    return `<tr>
      <td><input type="checkbox" data-sc-feat="${esc(f.feature_code)}" ${v.on ? 'checked' : ''} /></td>
      <td class="th-left" style="text-align:left;white-space:normal"><b>${esc(f.feature_code)}</b>${f.is_active ? '' : ' <span class="muted">(inativa)</span>'}<span class="muted" style="display:block;font-size:.74rem">${esc(f.feature_name || '')}</span></td>
      <td class="th-left muted" style="text-align:left;white-space:normal">${esc(f.options.map((o) => o.option_name || o.option_code).join(' · ') || f.value_type)}</td>
      <td>${select}</td>
      <td>${f.has_global || f.current_option ? `${pill(optName(f, f.current_option), same ? 'info' : 'warning')}` : '<span class="muted">—</span>'}</td>
    </tr>`;
  }).join('');
  const on = [...st.features.values()].filter((v) => v.on).length;
  return `
    <div class="btn-inline btn-gap-2" style="align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <h4 class="section__title" style="margin:0">Funcionalidades do cliente</h4>${pill(`${on} no script`, 'success')}
      <span class="muted">Vai a funcionalidade com todas as opções; a escolhida aqui vira a atribuição GLOBAL do banco novo.</span>
    </div>
    <div class="table-scroll" style="max-height:62vh">
      <table class="table table-zebra table-zebra-hover table-sticky-head" style="width:100%;font-size:.82rem">
        <thead><tr><th style="width:34px">✔</th><th class="th-left" style="text-align:left">Funcionalidade</th><th class="th-left" style="text-align:left">Opções</th><th style="width:230px">Para este cliente</th><th style="width:150px">Neste banco</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="text-center text-muted">Nenhuma funcionalidade neste banco.</td></tr>'}</tbody>
      </table>
    </div>`;
}

function renderTables() {
  const rows = st.source.tables.map((t) => `<tr>
      <td><input type="checkbox" data-sc-table="${esc(t.key)}" ${st.tables.has(t.key) ? 'checked' : ''} /></td>
      <td class="th-left" style="text-align:left"><b>${esc(t.title)}</b></td>
      <td class="th-left muted" style="text-align:left">${esc(t.key)}</td>
      <td>${Number(t.count || 0).toLocaleString('pt-BR')}</td>
    </tr>`).join('');
  return `
    <div class="btn-inline btn-gap-2" style="align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <h4 class="section__title" style="margin:0">Cadastros padrão</h4>${pill(`${st.tables.size} tabelas`, 'success')}
      <span class="muted">Copia os registros com o mesmo id; o que já existir no banco novo fica como está. Só configuração, nunca clientes, produtos ou vendas.</span>
    </div>
    <div class="table-scroll" style="max-height:62vh">
      <table class="table table-zebra table-zebra-hover table-sticky-head" style="width:100%;font-size:.82rem">
        <thead><tr><th style="width:34px">✔</th><th class="th-left" style="text-align:left">Cadastro</th><th class="th-left" style="text-align:left">Tabela</th><th style="width:120px">Registros</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" class="text-center text-muted">Nenhum cadastro padrão encontrado.</td></tr>'}</tbody>
      </table>
    </div>`;
}

function renderStock() {
  return `
    <h4 class="section__title" style="margin:0 0 6px">Estoque dos produtos</h4>
    <p class="muted" style="margin:0 0 8px">Cria o registro de estoque (productsStock) com saldo 0 para <b>todo produto do banco novo</b> que ainda não tem, e recria o registro que o produto aponta e não existe. Saldo que já existe não é alterado.</p>
    <p class="muted" style="margin:0">Vale para os produtos que já estão no banco onde o script roda. Se os produtos forem importados depois, gere e rode o script de novo só com esta parte marcada.</p>`;
}

function renderJobs() {
  return `
    <h4 class="section__title" style="margin:0 0 6px">Trava dos jobs de boot</h4>
    <p class="muted" style="margin:0 0 8px">Na primeira subida o sistema roda jobs que criam itens no menu. Como o menu já vai pronto no script, estes jobs ficam marcados como rodados (tabela oneTimeJobs) para não criar itens repetidos.</p>
    <div class="btn-inline btn-gap-2" style="flex-wrap:wrap">${st.source.jobs.map((j) => pill(j, 'info')).join(' ') || '<span class="muted">Nenhum job de menu neste banco.</span>'}</div>`;
}

function render() {
  renderParts();
  const v = st.view;
  $('scView').innerHTML = v === 'features' ? renderFeatures() : v === 'tables' ? renderTables()
    : v === 'stock' ? renderStock() : v === 'jobs' ? renderJobs() : renderMenu();
  if (v === 'menu') {
    const inp = $('scMenuSearch');
    if (inp && st.search) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  }
}

/* ───────────────────────── Menu: marcar ───────────────────────── */

function toggleMenu(id, on) {
  const byId = new Map(st.source.menu.map((m) => [m.id, m]));
  const kids = children();
  const walk = (nid) => {
    if (on) st.menuIds.add(nid); else st.menuIds.delete(nid);
    for (const k of kids.get(nid) || []) {
      if (!on || k.is_active) walk(k.id);
    }
  };
  walk(id);
  if (on) {
    let cur = byId.get(id);
    while (cur && cur.parent_id != null) {
      st.menuIds.add(cur.parent_id);
      cur = byId.get(cur.parent_id);
    }
  }
}

/* ───────────────────────── Modal ───────────────────────── */

const openModal = () => $('scModal').classList.add('is-open');
const closeModal = () => $('scModal').classList.remove('is-open');

function summaryPills(s = {}) {
  const out = [];
  if (s.menu) out.push(pill(`Menu ${s.menu}`, 'success'));
  if (s.features) out.push(pill(`Funcionalidades ${s.features}`, 'success'));
  if (s.tables) {
    const n = Object.keys(s.tables).length;
    const regs = Object.values(s.tables).reduce((a, b) => a + Number(b || 0), 0);
    out.push(pill(`Cadastros ${n} (${regs.toLocaleString('pt-BR')} reg.)`, 'success'));
  }
  if (s.stock) out.push(pill('Estoque dos produtos', 'success'));
  if (s.jobs) out.push(pill(`Jobs travados ${s.jobs}`, 'info'));
  return out.join(' ');
}

function showScript(out) {
  st.last = out;
  $('scModalTitle').textContent = `Script de implantação · ${$('scClient').value.trim()}`;
  $('scModalSub').textContent = `${out.filename} · ${out.lines.toLocaleString('pt-BR')} linhas · rodar no banco novo (pgAdmin ou psql)`;
  const preview = out.sql.split('\n').slice(0, 400).join('\n');
  $('scModalBody').innerHTML = `
    <pre style="background:#0f172a;color:#e2e8f0;font-size:.74rem;line-height:1.45;border-radius:8px;padding:10px 12px;max-height:52vh;overflow:auto;margin:0;white-space:pre">${esc(preview)}${out.lines > 400 ? '\n\n-- … (prévia das primeiras 400 linhas; baixe o arquivo para ver tudo)' : ''}</pre>
    <div class="btn-inline btn-gap-2" style="flex-wrap:wrap;margin-top:10px">${summaryPills(out.summary)}</div>`;
  show($('scBtnCopy'), !(false));
  show($('scBtnDownload'), !(false));
  openModal();
}

function download() {
  if (!st.last) return;
  const blob = new Blob([st.last.sql], { type: 'application/sql;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = st.last.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function showHistory() {
  try {
    const { rows } = await api('/history?limit=100');
    st.history = rows;
    $('scModalTitle').textContent = 'Scripts gerados';
    $('scModalSub').textContent = 'Clique em Repetir para carregar a mesma seleção na tela.';
    const body = rows.map((r) => `<tr>
        <td>${esc(fmtDate(r.created_at))}</td>
        <td class="th-left" style="text-align:left"><b>${esc(r.client_name)}</b></td>
        <td>${esc(r.model_name || 'Completo')}<span class="muted" style="display:block;font-size:.72rem">${esc(r.source_db || '')}</span></td>
        <td class="th-left" style="text-align:left">${summaryPills(r.summary)}</td>
        <td>${esc(r.created_by_name || '—')}</td>
        <td><button type="button" class="btn btn-toolbar btn-sm" data-sc-repeat="${r.id}">Repetir</button></td>
      </tr>`).join('');
    $('scModalBody').innerHTML = `<div class="table-scroll" style="max-height:60vh"><table class="table table-zebra table-zebra-hover table-sticky-head" style="width:100%;font-size:.8rem">
      <thead><tr><th>Data</th><th class="th-left" style="text-align:left">Cliente</th><th>Modelo</th><th class="th-left" style="text-align:left">Conteúdo</th><th>Usuário</th><th></th></tr></thead>
      <tbody>${body || '<tr><td colspan="6" class="text-center text-muted">Nenhum script gerado ainda.</td></tr>'}</tbody></table></div>`;
    show($('scBtnCopy'), !(true));
    show($('scBtnDownload'), !(true));
    openModal();
  } catch (e) { showError(e); }
}

/* ───────────────────────── Ações ───────────────────────── */

async function generate() {
  const clientName = $('scClient').value.trim();
  if (!clientName) { warn('Informe o nome do cliente.'); $('scClient').focus(); return; }
  const selection = currentSelection();
  if (!selection.menu.enabled && !selection.features.enabled && !selection.tables.length && !selection.stock && !selection.lockJobs) {
    warn('Marque pelo menos uma parte para o script.');
    return;
  }
  const btn = $('scBtnGenerate');
  btn.disabled = true;
  try {
    const modelName = st.models.find((m) => String(m.id) === $('scModel').value)?.name || 'Completo';
    const out = await api('/generate', { method: 'POST', body: JSON.stringify({ clientName, modelName, sourceDb: st.sourceDb, selection }) });
    showScript(out);
  } catch (e) { showError(e); } finally { btn.disabled = false; }
}

async function saveModel() {
  const n = $('scModelName').value.trim();
  if (!n) { warn('Informe o nome do modelo.'); $('scModelName').focus(); return; }
  try {
    const { id } = await api('/models', { method: 'POST', body: JSON.stringify({ name: n, selection: currentSelection() }) });
    st.models = (await api('/models')).rows;
    renderModels(id);
    showCenterModal({ variant: 'success', title: 'Modelo salvo', message: `Modelo "${n}" salvo. O mesmo nome substitui o modelo.` });
  } catch (e) { showError(e); }
}

async function deleteModel() {
  const m = st.models.find((x) => String(x.id) === $('scModel').value);
  if (!m) return;
  const ok = await showCenterModal({
    variant: 'warning',
    title: 'Excluir modelo',
    message: `Excluir o modelo "${m.name}"? Os scripts já gerados continuam no histórico.`,
    buttons: [
      { label: 'Cancelar', variant: 'cancel', action: () => false },
      { label: 'Excluir', variant: 'danger', action: () => true },
    ],
  });
  if (ok !== true) return;
  try {
    await api(`/models/${m.id}`, { method: 'DELETE' });
    st.models = (await api('/models')).rows;
    renderModels('');
    applyComplete();
    render();
  } catch (e) { showError(e); }
}

async function load(sourceDb = st.sourceDb) {
  $('scView').innerHTML = 'Carregando…';
  try {
    const qs = sourceDb ? `?source_db=${encodeURIComponent(sourceDb)}` : '';
    const [src, mods] = await Promise.all([api(`/source${qs}`), st.loaded ? { rows: st.models } : api('/models')]);
    st.source = { menu: src.menu || [], features: src.features || [], tables: src.tables || [], jobs: src.jobs || [] };
    st.sourceDb = src.source_db || '';
    st.sourceDbs = src.source_dbs || [];
    $('scSourceDb').innerHTML = st.sourceDbs.map((d) => `<option value="${esc(d)}" ${d === st.sourceDb ? 'selected' : ''}>${esc(d)}</option>`).join('');
    st.models = mods.rows || [];
    const keep = st.loaded ? currentSelection() : null;
    st.loaded = true;
    if (keep) applySelection(keep); else { applyComplete(); renderModels(''); }
    render();
  } catch (e) {
    $('scView').innerHTML = `<span class="muted">Não foi possível ler o banco de origem: ${esc(e.message)}</span>`;
  }
}

/* ───────────────────────── Eventos ───────────────────────── */

document.addEventListener('click', (ev) => {
  const t = ev.target;
  if (t.closest('[data-sc-close]')) { closeModal(); return; }
  const rep = t.closest('[data-sc-repeat]');
  if (rep) {
    const r = (st.history || []).find((x) => String(x.id) === rep.dataset.scRepeat);
    if (r) {
      applySelection(r.selection || {});
      $('scClient').value = r.client_name || '';
      renderModels('');
      closeModal();
      render();
    }
    return;
  }
  const all = t.closest('[data-sc-menu-all]');
  if (all) {
    st.menuIds = all.dataset.scMenuAll === '1'
      ? new Set(st.source.menu.filter((m) => m.is_active).map((m) => m.id)) : new Set();
    render();
    return;
  }
  if (t.matches('input[type=checkbox]')) return; // tratado no change
  const view = t.closest('[data-sc-view]');
  if (view) { st.view = view.dataset.scView; render(); }
});

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset.scPart) {
    st.parts[t.dataset.scPart] = t.checked;
    st.view = t.dataset.scPart;
    render();
  } else if (t.dataset.scMenu) {
    toggleMenu(Number(t.dataset.scMenu), t.checked);
    render();
  } else if (t.dataset.scFeat) {
    const cur = st.features.get(t.dataset.scFeat) || {};
    st.features.set(t.dataset.scFeat, { ...cur, on: t.checked });
    renderParts();
  } else if (t.dataset.scFeatOpt) {
    const cur = st.features.get(t.dataset.scFeatOpt) || {};
    st.features.set(t.dataset.scFeatOpt, { ...cur, on: true, option: t.value });
    render();
  } else if (t.dataset.scTable) {
    if (t.checked) st.tables.add(t.dataset.scTable); else st.tables.delete(t.dataset.scTable);
    renderParts();
  } else if (t.id === 'scSourceDb') {
    load(t.value);
  } else if (t.id === 'scModel') {
    const m = st.models.find((x) => String(x.id) === t.value);
    if (m) applySelection(m.selection || {}); else applyComplete();
    show($('scBtnDelModel'), !(!m));
    $('scModelName').value = m?.name || '';
    render();
  }
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'scMenuSearch') {
    st.search = ev.target.value.trim().toLowerCase();
    render();
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && $('scModal').classList.contains('is-open')) closeModal();
});

$('scBtnGenerate').addEventListener('click', generate);
$('scBtnHistory').addEventListener('click', showHistory);
$('scBtnSaveModel').addEventListener('click', saveModel);
$('scBtnDelModel').addEventListener('click', deleteModel);
$('scBtnDownload').addEventListener('click', download);
$('scBtnCopy').addEventListener('click', async () => {
  if (!st.last) return;
  try {
    await navigator.clipboard.writeText(st.last.sql);
    showCenterModal({ variant: 'success', title: 'Copiado', message: 'Script copiado para a área de transferência.' });
  } catch (e) { showError(e); }
});

const qp = new URLSearchParams(location.search);
if (qp.get('cliente')) $('scClient').value = qp.get('cliente');
load();
