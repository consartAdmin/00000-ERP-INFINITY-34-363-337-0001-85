// ╔══════════════════════════════════════════════════════════════════════╗
// ║ spedFiscal.render.js — Renderização da interface                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { els } from './spedFiscal.state.js';
import { escapeHtml, intFmt, money } from './spedFiscal.utils.js';

export function setStatus(message, type = 'info') {
  if (!els.statusBox) return;

  const normalizedType = ['error', 'warning'].includes(type) ? type : 'info';
  els.statusBox.className = `sf-status sf-status--${normalizedType}`;
  els.statusBox.textContent = message;
  els.statusBox.title = message;
}

function displayCnpj(value) {
  const d = String(value || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return String(value || '-');
}

function pill(label, value, variant = '') {
  return `<div class="summary-pill ${variant}">${escapeHtml(label)} <b>${escapeHtml(value)}</b></div>`;
}

export function renderPreview(data = {}) {
  if (!els.summaryBox) return;

  const totals = data.totals || {};
  const company = data.company || {};
  const period = data.period || {};
  const layout = data.layout || {};
  const balance = Number(totals.icmsBalance || 0);
  const pad = (v) => String(v ?? '-').padStart(2, '0');

  els.summaryBox.classList.remove('empty');
  els.summaryBox.innerHTML = `
    <div class="sf-pills">
      ${pill('Empresa', company.razao_social || '-', 'summary-pill--info')}
      ${pill('CNPJ', displayCnpj(company.cnpj))}
      ${pill('UF', company.uf || '-')}
      ${pill('Período', `${pad(period.month)}/${period.year || '-'}`)}
      ${pill('Leiaute', [layout.code, layout.layoutVersion].filter(Boolean).join(' · ') || '-')}
      ${pill('Guia Prático', layout.guiaPratico || '-')}
    </div>
    <div class="sf-pills">
      ${pill('Participantes', intFmt(totals.participants))}
      ${pill('Produtos', intFmt(totals.products))}
      ${pill('Documentos', intFmt(totals.documents))}
      ${pill('Inventário', intFmt(totals.inventoryItems))}
      ${pill('Entradas', `${intFmt(totals.inboundDocuments)} · ${money(totals.inboundAmount)}`, 'summary-pill--success')}
      ${pill('Saídas', `${intFmt(totals.outboundDocuments)} · ${money(totals.outboundAmount)}`, 'summary-pill--warning')}
      ${pill('ICMS débito', money(totals.icmsDebit), 'summary-pill--warning')}
      ${pill('ICMS crédito', money(totals.icmsCredit), 'summary-pill--success')}
      ${pill('Saldo ICMS', money(balance), balance < 0 ? 'summary-pill--danger' : 'summary-pill--success')}
      ${pill('Erros', intFmt(totals.errors), Number(totals.errors || 0) > 0 ? 'summary-pill--danger' : 'summary-pill--success')}
      ${pill('Alertas', intFmt(totals.warnings), Number(totals.warnings || 0) > 0 ? 'summary-pill--warning' : '')}
    </div>
  `;
}

export function renderIssues(validation = {}) {
  if (!els.issuesTableBody) return;

  const issues = Array.isArray(validation.issues) ? validation.issues : [];

  if (!issues.length) {
    els.issuesTableBody.innerHTML = `
      <tr>
        <td colspan="5" class="sf-empty-row">Nenhuma inconsistência encontrada.</td>
      </tr>
    `;
    return;
  }

  els.issuesTableBody.innerHTML = issues.map(issue => {
    const type = String(issue.type || issue.tipo || '').toLowerCase();
    const typeClass = ['erro', 'error'].includes(type) ? 'error' : 'warning';
    const typeLabel = typeClass === 'error' ? 'ERRO' : 'ALERTA';

    return `
      <tr>
        <td><span class="sf-pill ${typeClass}">${typeLabel}</span></td>
        <td>${escapeHtml(issue.bloco || '-')}</td>
        <td>${escapeHtml(issue.registro || '-')}</td>
        <td class="sf-left" title="${escapeHtml(issue.chave_ref || issue.referencia || '')}">${escapeHtml(issue.chave_ref || issue.referencia || '-')}</td>
        <td class="sf-left" title="${escapeHtml(issue.mensagem || issue.message || '')}">${escapeHtml(issue.mensagem || issue.message || '-')}</td>
      </tr>
    `;
  }).join('');
}
