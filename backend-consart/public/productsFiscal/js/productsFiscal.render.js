// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: productsFiscal.render.js                                      ║
// ║ MODULE: Products Fiscal — Render                                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { byId, $ } from './productsFiscal.utils.js';
import { state } from './productsFiscal.state.js';

const field = (label, value, className = '') =>
  `<div class="info-field ${className}"><span>${label}</span><strong>${value ?? '—'}</strong></div>`;

export function renderClassificationCard(classification) {
  const grid = $('#fc_grid');
  if (!grid) return;

  if (!classification) {
    grid.innerHTML = field('Classificação', '—');
    return;
  }

  grid.innerHTML = [
    field('ID', classification.fiscal_classification_id ?? classification.fiscal_class_id ?? classification.id, 'fld-id'),
    field('Nome / Descrição', classification.classification_name ?? classification.description ?? classification.ncm_description, 'fld-nome'),
    field('Perfil Fiscal (ID)', classification.fiscal_profile_id ?? classification.fiscal_profile?.id, 'fld-perfil'),
    field('NCM', classification.ncm ?? classification.ncm_code, 'fld-ncm'),
    field('Desc. NCM', classification.ncm_description, 'fld-descncm'),
    field('CEST', classification.cest ?? classification.cest_code, 'fld-cest'),
    field('Desc. CEST', classification.cest_description, 'fld-desccest'),
    field('CST IBS/CBS', classification.ibscbs_cst, 'fld-ibscbs-cst'),
    field('Classificação IBS/CBS', classification.ibscbs_classification, 'fld-ibscbs-class'),
    field('CST IS', classification.is_cst, 'fld-is-cst'),
    field('Classificação IS', classification.is_classification, 'fld-is-class'),
  ].join('');
}

export function renderProfileCard(profile) {
  const grid = $('#fp_grid');
  if (!grid) return;

  grid.classList.add('info-grid--profile');
  if (!profile) {
    grid.innerHTML = field('Perfil Fiscal', '—');
    return;
  }

  grid.innerHTML = [
    field('ID', profile.fiscal_profile_id ?? profile.id, 'fld-id'),
    field('Nome', profile.profile_name ?? profile.nome, 'fld-nome'),
    field('Descrição', profile.description ?? profile.descricao, 'fld-descricao'),
    field('ICMS CST', profile.icms_cst, 'fld-icmscst'),
    field('% ICMS', profile.icms_rate, 'fld-icms'),
    field('CFOP Entrada', profile.cfop_entry, 'fld-cfopent'),
    field('CFOP Saída', profile.cfop_exit, 'fld-cfopsaida'),
    field('Origem', profile.origin_code, 'fld-origem'),
    field('PIS CST', profile.pis_cst, 'fld-piscst'),
    field('% PIS', profile.pis_rate, 'fld-pispct'),
    field('COFINS CST', profile.cofins_cst, 'fld-cofcst'),
    field('% COFINS', profile.cofins_rate, 'fld-cofpct'),
    field('Cód. Benefício', profile.benefit_code, 'fld-codben'),
    field('Ativo?', profile.is_active === false ? 'Não' : 'Sim', 'fld-ativo'),
  ].join('');
}

const esc = (v) => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const small = (t) => (t ? `<div class="muted" style="font-size:.75rem;">${esc(t)}</div>` : '');
const fmtNcm = (v) => String(v || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3');
const fmtRate = (v) => `${String(Number(v) || 0).replace('.', ',')}%`;

export function renderProductsFiscalTable(rows) {
  const tableBody = byId('tableBody');
  if (!tableBody) return;
  state.rows = rows;
  if (!rows.length) {
    tableBody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Nenhum vínculo fiscal encontrado.</td></tr>';
    return;
  }
  tableBody.innerHTML = rows.map((row) => `
    <tr data-id="${esc(row.products_fiscal_id ?? row.id)}" style="white-space:nowrap;" title="Duplo clique para alterar o vínculo · botão direito para mais ações">
      <td class="td-left"><strong>${esc(row.product_code)}</strong>${small(row.product_description || row.product_name)}</td>
      <td class="td-left">${esc(row.classification_name || '—')}</td>
      <td>${esc(fmtNcm(row.ncm_code) || '—')}${small(row.cest_code ? `CEST ${row.cest_code}` : '')}</td>
      <td class="td-left">${esc(row.profile_name || '—')}</td>
      <td>${esc(row.icms_cst ?? '—')}${small(fmtRate(row.icms_rate))}</td>
      <td>${esc(row.version ?? '')}</td>
      <td>${row.updated_at ? esc(new Date(row.updated_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) : '—'}</td>
    </tr>`).join('');
}

export function renderPageInfo(offset, limit, total) {
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  const pageInfo = byId('pageInfo');
  if (pageInfo) pageInfo.textContent = `Página ${page} de ${pages}`;
  const tableInfo = byId('apTableInfo');
  if (tableInfo) {
    tableInfo.textContent = `${total.toLocaleString('pt-BR')} ${total === 1 ? 'registro' : 'registros'}`;
  }
  const previous = byId('prevPage');
  const next = byId('nextPage');
  if (previous) previous.disabled = page <= 1;
  if (next) next.disabled = page >= pages;
}
