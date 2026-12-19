// ╔══════════════════════════════════════════════════════════════════════╗
// ║ suppliers.tabs.js — abas do modal de fornecedor                      ║
// ║ Dados Gerais | Fiscal | Classificações | Financeiro | Anexos         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { openCashDocumentTypesModal } from '/public/cashDocumentTypes/cashDocumentTypesModal.js';
import { SUPPLIERS_API } from './suppliers.config.js';
import { suppliersState as state } from './suppliers.state.js';
import { escapeHtml, qs, showToast } from './suppliers.utils.js';
import { actionIconsHtml } from '/public/includes/js/actionIcons.js';

const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const loaded = new Set(); // abas com lista já carregada para o fornecedor atual

/* ── Troca de aba ─────────────────────────────────────────────── */
export function showSupplierTab(name = 'dados') {
  qsa('[data-supplier-tab]').forEach((btn) => {
    const on = btn.dataset.supplierTab === name;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  qsa('.supplier-tab-panel').forEach((panel) => {
    const on = panel.id === `supplier-tab-${name}`;
    panel.classList.toggle('is-active', on);
    panel.hidden = !on;
  });
  loadTabLists(name);
}

/** Chamado ao abrir o modal (novo ou edição). */
export function resetSupplierTabs() {
  loaded.clear();
  const empty = state.currentSupplierId ? 'Carregando...' : 'Salve o fornecedor para ver esta lista.';
  setEmpty('#supplierInboundTbody', 7, empty);
  setEmpty('#supplierProductsTbody', 6, empty);
  setEmpty('#supplierPayablesTbody', 6, empty);
  showSupplierTab('dados');
}

/** Mostra a aba do primeiro campo inválido (para o foco funcionar). */
export function revealFieldTab(field) {
  const panel = field?.closest?.('.supplier-tab-panel');
  if (panel) showSupplierTab(panel.id.replace('supplier-tab-', ''));
}

/* ── Tipo de documento padrão ─────────────────────────────────── */
export async function loadSupplierDocumentTypes(selectedId = null) {
  const select = qs('#document_type_id'); if (!select) return;
  const current = selectedId != null ? String(selectedId) : select.value;
  try {
    const res = await fetch('/api/cash-document-types?activeOnly=true', { credentials: 'same-origin' });
    const json = await res.json().catch(() => ({}));
    const data = json?.data ?? json;
    const rows = Array.isArray(data) ? data : (data?.rows || data?.items || []);
    select.replaceChildren(new Option('Selecione...', ''));
    rows.filter((r) => r.is_active !== false).forEach((r) => select.add(new Option(r.name || '', String(r.id))));
    if (current && ![...select.options].some((o) => o.value === current)) {
      select.add(new Option(`#${current}`, current)); // tipo inativado continua visível
    }
    select.value = current || '';
  } catch (err) {
    console.error('[suppliers] tipos de documento:', err);
  }
}

/* ── Tipos de fornecedor (checkbox) e status ──────────────────── */
export function fillSupplierExtras(data = {}) {
  const types = new Set((Array.isArray(data.supplier_types) ? data.supplier_types
    : String(data.supplier_types || '').split(',')).map((t) => String(t).trim().toUpperCase()));
  qsa('input[name="supplier_types"]').forEach((cb) => { cb.checked = types.has(cb.value); });
  const active = qs('#is_active'); if (active) active.value = data.is_active === false ? 'false' : 'true';
  loadSupplierDocumentTypes(data.document_type_id ?? '');
}

export function collectSupplierExtras(form) {
  return {
    supplier_types: qsa('input[name="supplier_types"]:checked', form).map((cb) => cb.value),
    is_active: qs('#is_active', form)?.value !== 'false',
    document_type_id: Number(qs('#document_type_id', form)?.value) || null,
  };
}

/** Segmentos já usados (sugestões do campo Segmento). */
export function rememberSegments(rows = []) {
  const list = qs('#supplierSegmentOptions'); if (!list) return;
  const have = new Set(qsa('option', list).map((o) => o.value));
  rows.map((r) => String(r.segment || '').trim()).filter((s) => s && !have.has(s))
    .forEach((s) => { have.add(s); list.append(new Option(s, s)); });
}

/* ── Listas das abas ──────────────────────────────────────────── */
const money = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const date = (v) => {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
};
const key = (v) => String(v || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
const INBOUND_STATUS = { POSTED: 'LANÇADA', DRAFT: 'RASCUNHO', PENDING: 'PENDENTE', CANCELED: 'CANCELADA', CANCELLED: 'CANCELADA' };
const PAYABLE_STATUS = { PENDING: 'EM ABERTO', PARTIAL: 'PARCIAL', OVERDUE: 'VENCIDO' };

function setEmpty(sel, cols, text) {
  const body = qs(sel); if (body) body.innerHTML = `<tr><td colspan="${cols}" class="text-center text-muted">${escapeHtml(text)}</td></tr>`;
}

async function fetchList(path) {
  const res = await fetch(`${SUPPLIERS_API}/${state.currentSupplierId}/${path}`, { credentials: 'same-origin' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) throw new Error(json.error || 'Erro ao carregar a lista.');
  return Array.isArray(json.data) ? json.data : [];
}

const TAB_LISTS = {
  fiscal: {
    tbody: '#supplierInboundTbody', path: 'inbound-invoices', empty: 'Nenhuma nota de entrada com o CNPJ deste fornecedor.',
    row: (r) => `<tr><td>${escapeHtml(r.invoice_number)}</td><td>${escapeHtml(r.series)}</td><td>${date(r.issue_date)}</td>
      <td class="supplier-modal__key">${escapeHtml(key(r.access_key))}</td>
      <td>${escapeHtml(INBOUND_STATUS[r.status] || r.status || '')}</td><td class="text-right">${money(r.total_amount)}</td>
      <td>${r.nfe_inbox_id ? actionIconsHtml([
        { action: 'xml', title: 'Baixar XML', attrs: { 'data-nfe-download': 'xml', 'data-id': r.nfe_inbox_id, 'data-key': r.access_key || '' } },
        { action: 'document', title: 'Baixar DANFE (PDF)', attrs: { 'data-nfe-download': 'pdf', 'data-id': r.nfe_inbox_id, 'data-key': r.access_key || '' } },
      ]) : '<span class="text-muted" title="Nota sem registro na Gestão DF-e">—</span>'}</td></tr>`,
    cols: 7,
  },
  classificacoes: {
    tbody: '#supplierProductsTbody', path: 'products', empty: 'Nenhum produto vinculado a este fornecedor.',
    row: (r) => `<tr><td>${escapeHtml(r.product_code)}</td><td>${escapeHtml(r.product_description)}</td>
      <td>${escapeHtml(r.supplier_product_code)}</td><td class="text-right">${money(r.last_unit_cost)}</td>
      <td>${date(r.last_purchase_date)}</td><td class="text-center">${r.is_primary ? '✓' : ''}</td></tr>`,
  },
  financeiro: {
    tbody: '#supplierPayablesTbody', path: 'open-payables', empty: 'Nenhuma conta a pagar em aberto.',
    row: (r) => `<tr><td>${escapeHtml(r.document_number || r.invoice_number || r.description || `#${r.id}`)}</td>
      <td>${escapeHtml(r.document_type_name)}</td><td>${date(r.due_date)}</td>
      <td class="text-right">${money(r.total_value)}</td><td class="text-right">${money(r.balance)}</td>
      <td>${escapeHtml(PAYABLE_STATUS[r.status] || r.status || '')}</td></tr>`,
  },
};

async function loadTabLists(name) {
  const cfg = TAB_LISTS[name];
  if (!cfg || !state.currentSupplierId || loaded.has(name)) return;
  loaded.add(name);
  const supplierId = state.currentSupplierId;
  const cols = cfg.cols || 6;
  setEmpty(cfg.tbody, cols, 'Carregando...');
  try {
    const rows = await fetchList(cfg.path);
    if (supplierId !== state.currentSupplierId) return;
    const body = qs(cfg.tbody);
    if (!rows.length) setEmpty(cfg.tbody, cols, cfg.empty);
    else if (body) body.innerHTML = rows.map(cfg.row).join('');
  } catch (err) {
    loaded.delete(name);
    setEmpty(cfg.tbody, cols, err.message || 'Erro ao carregar a lista.');
  }
}

/* ── Download XML / DANFE (rotas da Gestão DF-e) ──────────────── */
async function downloadNfeFile(btn) {
  const { nfeDownload: kind, id, key: accessKey } = btn.dataset;
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch(`/api/nfe-inbox/${encodeURIComponent(id)}/${kind}`, { credentials: 'same-origin' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || (res.status === 404 ? 'Arquivo ainda não disponível para esta nota.' : `Erro HTTP ${res.status}.`));
    }
    const blob = kind === 'xml'
      ? new Blob([await res.text()], { type: 'application/xml' })
      : await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = kind === 'xml' ? `${accessKey || id}-nfe.xml` : `DANFE-${accessKey || id}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    await showToast(err.message || 'Não foi possível baixar o arquivo.', 'warning');
  } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}

/* ── Eventos ──────────────────────────────────────────────────── */
export function bindSupplierTabs() {
  qs('#supplierInboundTbody')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-nfe-download]');
    if (btn) downloadNfeFile(btn);
  });
  qsa('[data-supplier-tab]').forEach((btn) => btn.addEventListener('click', () => showSupplierTab(btn.dataset.supplierTab)));
  qs('#btnDocumentTypes')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    const current = qs('#document_type_id')?.value || null;
    openCashDocumentTypesModal({
      onChange: () => loadSupplierDocumentTypes(current),
      onClose: () => loadSupplierDocumentTypes(current),
    });
  });
  // campo inválido em outra aba: abre a aba antes do aviso do navegador
  qs('#supplierForm')?.addEventListener('invalid', (ev) => revealFieldTab(ev.target), true);
  qs('#ibge_city_code')?.addEventListener('input', (ev) => { ev.currentTarget.value = ev.currentTarget.value.replace(/\D/g, '').slice(0, 7); });
}
