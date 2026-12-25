'use strict';

// ╔════════════════════════════════════════════════════════════════════╗
// ║ mobilized.locations.js — Localização com saldo do item             ║
// ║  Cada linha = uma localização + o saldo (quantidade) que está nela.║
// ║  "Sem local" = quantidade do item − soma dos saldos.               ║
// ║  🔎 abre a busca no mapa de localizações (ProductsLocationsModal); ║
// ║  também dá para digitar um local livre (ex.: "Sala 2", "Obra X").  ║
// ║  Gravado junto com o item (payload.locations).                     ║
// ╚════════════════════════════════════════════════════════════════════╝

import { actionIconsHtml } from '/public/includes/js/actionIcons.js';
import { itemFields } from './mobilized.state.js';
import { escapeHtml, formatNumber, notify, toNumber } from './mobilized.utils.js';

const $ = (selector) => document.querySelector(selector);
const ui = {
  body: $('#itemLocationsBody'), total: $('#itemLocTotal'), free: $('#itemLocFree'), add: $('#btnItemAddLocation'),
};

let rows = []; // { location_bin_id, location_label, quantity }

const qtyText = (value) => formatNumber(value, 4);
const locatedTotal = () => rows.reduce((sum, row) => sum + toNumber(row.quantity), 0);

/** Texto curto para cards/tabela: "Depósito / C1 / G2: 3 · Sala 2: 1 · Sem local: 1" */
export function locationsSummary(item) {
  const list = Array.isArray(item?.locations) ? item.locations : [];
  if (!list.length) return '';
  const parts = list.map((row) => `${row.location_label}: ${qtyText(row.quantity)}`);
  const free = toNumber(item.quantity) - list.reduce((sum, row) => sum + toNumber(row.quantity), 0);
  if (free > 1e-9) parts.push(`Sem local: ${qtyText(free)}`);
  return parts.join(' · ');
}

function renderPills() {
  const qty = toNumber(itemFields.quantity?.value);
  const total = locatedTotal();
  const free = qty - total;
  if (ui.total) ui.total.textContent = `Em locais ${qtyText(total)}`;
  if (ui.free) {
    // summary-pill ignora [hidden]: esconde pelo style
    ui.free.style.display = Math.abs(free) < 1e-9 ? 'none' : '';
    ui.free.className = `summary-pill ${free < 0 ? 'summary-pill--danger' : 'summary-pill--warning'}`;
    ui.free.textContent = free < 0 ? `Passou ${qtyText(-free)} da quantidade` : `Sem local ${qtyText(free)}`;
  }
}

function render() {
  if (!ui.body) return;
  if (!rows.length) {
    ui.body.innerHTML = '<tr><td colspan="3" class="td-center">Nenhuma localização. Clique em “+ Adicionar localização”.</td></tr>';
    renderPills();
    return;
  }
  ui.body.innerHTML = rows.map((row, index) => `
    <tr data-index="${index}">
      <td>
        <div class="table-cell-inline">
          <div class="fields fields-h-6 fields-w-full fields-font-3"><input type="text" maxlength="200" data-field="location_label"
            value="${escapeHtml(row.location_label)}" placeholder="Clique na lupa ou digite o local (ex.: Sala 2)" /></div>
          ${actionIconsHtml([{ action: 'search', title: 'Buscar no mapa de localizações', attrs: { 'data-act': 'pick' } }])}
        </div>
      </td>
      <td><div class="fields fields-h-6 fields-w-full fields-font-3"><input type="number" step="0.0001" min="0" data-field="quantity"
        value="${escapeHtml(toNumber(row.quantity))}" /></div></td>
      <td>${actionIconsHtml([{ action: 'delete', title: 'Tirar esta localização', attrs: { 'data-act': 'remove' } }])}</td>
    </tr>`).join('');
  renderPills();
}

function pick(index) {
  if (!window.ProductsLocationsModal?.open) {
    notify('Busca de localizações indisponível. Digite o local.', 'warning');
    return;
  }
  window.ProductsLocationsModal.open({
    initialQuery: rows[index]?.location_label || '',
    autoSearch: true,
    onSelect: (loc) => {
      const label = String(loc?.label || [loc?.local, loc?.corredor, loc?.gondola, loc?.bandeja, loc?.position]
        .filter(Boolean).join(' / ')).trim();
      if (!label) return;
      const dup = rows.findIndex((row, i) => i !== index && row.location_label.toLowerCase() === label.toLowerCase());
      if (dup >= 0) { notify(`A localização ${label} já está na lista.`, 'warning'); return; }
      rows[index] = { ...rows[index], location_bin_id: Number(loc.id) || null, location_label: label };
      render();
      ui.body?.querySelector(`tr[data-index="${index}"] input[data-field="quantity"]`)?.select();
    },
  });
}

function addRow() {
  const free = Math.max(0, toNumber(itemFields.quantity?.value) - locatedTotal());
  rows.push({ location_bin_id: null, location_label: '', quantity: free || 1 });
  render();
  ui.body?.querySelector(`tr[data-index="${rows.length - 1}"] input[data-field="location_label"]`)?.focus();
  pick(rows.length - 1);
}

export function bindItemLocations() {
  ui.add?.addEventListener('click', addRow);
  itemFields.quantity?.addEventListener('input', renderPills);
  ui.body?.addEventListener('input', (event) => {
    const input = event.target.closest('input[data-field]');
    const tr = event.target.closest('tr[data-index]');
    if (!input || !tr) return;
    const row = rows[Number(tr.dataset.index)];
    if (!row) return;
    if (input.dataset.field === 'location_label') {
      row.location_label = input.value;
      row.location_bin_id = null; // digitado à mão: não é mais o do mapa
    } else {
      row.quantity = toNumber(input.value);
      renderPills();
    }
  });
  ui.body?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-act]');
    const tr = event.target.closest('tr[data-index]');
    if (!button || !tr) return;
    const index = Number(tr.dataset.index);
    if (button.dataset.act === 'pick') pick(index);
    if (button.dataset.act === 'remove') { rows.splice(index, 1); render(); }
  });
}

export function fillItemLocations(item = null) {
  rows = (Array.isArray(item?.locations) ? item.locations : []).map((row) => ({
    location_bin_id: Number(row.location_bin_id) || null,
    location_label: String(row.location_label || ''),
    quantity: toNumber(row.quantity),
  }));
  render();
}

export function collectItemLocations() {
  return rows
    .map((row) => ({
      location_bin_id: row.location_bin_id || null,
      location_label: String(row.location_label || '').trim(),
      quantity: toNumber(row.quantity),
    }))
    .filter((row) => row.location_label || row.quantity > 0);
}

/** Mensagem de erro ou null. */
export function validateItemLocations(locations = [], quantity = 0) {
  const seen = new Set();
  for (const row of locations) {
    if (!row.location_label) return 'Informe a localização (lupa ou digitando) ou tire a linha vazia.';
    if (!(row.quantity > 0)) return `Informe o saldo da localização ${row.location_label}.`;
    const key = row.location_label.toLowerCase();
    if (seen.has(key)) return `A localização ${row.location_label} está repetida.`;
    seen.add(key);
  }
  const total = locations.reduce((sum, row) => sum + row.quantity, 0);
  if (total - toNumber(quantity) > 1e-9) {
    return `A soma dos saldos nas localizações (${qtyText(total)}) passa da quantidade do item (${qtyText(quantity)}).`;
  }
  return null;
}
