// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: locationsBarCode.filters.js                                  ║
// ║ MODULE: Locations Barcode — Filters                                ║
// ║ CONSART ERP · Frontend · ESM                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { state } from './locationsBarCode.state.js';
import { $, normalize } from './locationsBarCode.utils.js';

// Local → Corredor → Prateleira → Bandeja: cada select mostra só os
// valores que existem dentro das escolhas dos selects anteriores.
const CASCADE = [
  { selector: '#filterLocal', field: 'local' },
  { selector: '#filterCorridor', field: 'corredor' },
  { selector: '#filterShelf', field: 'prateleira' },
  { selector: '#filterBin', field: 'bandeja' },
];

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

function fillSelect(select, values, current) {
  const keep = values.some((value) => value === current) ? current : '';
  select.replaceChildren(new Option('Todos', ''));
  values.forEach((value) => select.add(new Option(value, value)));
  select.value = keep;
  return keep;
}

export function populateFilterSelects() {
  let rows = state.cacheBarcodes;
  CASCADE.forEach(({ selector, field }) => {
    const select = $(selector);
    if (!select) return;
    const values = [...new Set(
      rows.map((row) => String(row[field] ?? '').trim()).filter(Boolean),
    )].sort(collator.compare);
    const chosen = fillSelect(select, values, select.value);
    if (chosen) rows = rows.filter((row) => String(row[field] ?? '').trim() === chosen);
  });
}

export function applyFilters() {
  const q = normalize($('#filterSearch')?.value);
  const chosen = CASCADE
    .map(({ selector, field }) => ({ field, value: $(selector)?.value || '' }))
    .filter(({ value }) => value);

  state.filteredBarcodes = state.cacheBarcodes.filter((row) => {
    const matchSelects = chosen.every(({ field, value }) =>
      String(row[field] ?? '').trim() === value);
    if (!matchSelects) return false;
    if (!q) return true;
    return [
      row.barcode, row.local, row.corredor, row.prateleira,
      row.bandeja, row.position, row.label,
    ].some((value) => normalize(value).includes(q));
  });

  state.currentPage = 1;
}

export function clearFilters() {
  ['#filterSearch', '#filterLocal', '#filterCorridor', '#filterShelf', '#filterBin']
    .forEach((selector) => {
      const element = $(selector);
      if (element) element.value = '';
    });
  state.filteredBarcodes = [...state.cacheBarcodes];
  state.currentPage = 1;
}
