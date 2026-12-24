// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalProfile.render.js                                       ║
// ║ MODULE: Fiscal Profile — Linha da lista (padrão Consart)            ║
// ║ Busca/ordenação/paginação: listPage.js (fiscalProfile.init.js).     ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { dash, escHtml as esc, statusPill } from '/public/includes/js/listPage.js';

const rate = (value) => (value != null && value !== '' ? `${String(value).replace('.', ',')}%` : '');
const small = (text) => (text ? `<div class="muted" style="font-size:.75rem;">${esc(text)}</div>` : '');

export function renderProfileRow(p) {
  return `
    <tr data-id="${esc(p.fiscal_profile_id)}" style="white-space:nowrap;" title="Duplo clique para editar · botão direito para mais ações">
      <td>${esc(p.fiscal_profile_id)}</td>
      <td class="td-left"><strong>${esc(p.profile_name || '')}</strong>${small(p.description)}</td>
      <td>${p.icms_cst ? esc(p.icms_cst) : dash}${small(rate(p.icms_rate))}</td>
      <td>PIS ${esc(p.pis_cst || '–')} · COFINS ${esc(p.cofins_cst || '–')}${small([rate(p.pis_rate), rate(p.cofins_rate)].filter(Boolean).join(' · '))}</td>
      <td>${esc(p.cfop_entry || '–')} / ${esc(p.cfop_exit || '–')}</td>
      <td>${esc(p.origin_code ?? '–')}</td>
      <td>${statusPill(p.is_active !== false)}</td>
    </tr>`;
}
