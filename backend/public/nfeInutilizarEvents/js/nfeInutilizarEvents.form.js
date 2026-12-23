// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeInutilizarEvents.form.js — Leitura, máscaras e resumo do form    ║
// ║ MODULE: NF-e Inutilização de Numeração                              ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { DEFAULTS, RULES } from './nfeInutilizarEvents.config.js';
import { state } from './nfeInutilizarEvents.state.js';
import {
  formatCnpj,
  onlyDigits,
  toInt,
} from './nfeInutilizarEvents.utils.js';

/* =======================================================================
 * Payload de criação
 * ======================================================================= */
export function buildPayload(el) {
  return {
    companyCnpj: onlyDigits(el.companyCnpj?.value),
    model: String(el.model?.value || DEFAULTS.MODEL).trim(),
    serie: toInt(el.serie?.value, 0),
    numberStart: toInt(el.numberStart?.value, 0),
    numberEnd: toInt(el.numberEnd?.value, 0),
    year: toInt(el.year?.value, new Date().getFullYear()),
    justification: String(el.justification?.value || '').trim(),
  };
}

/* =======================================================================
 * Parâmetros dos filtros
 * ======================================================================= */
export function buildFilterParams(el) {
  const params = new URLSearchParams();

  const map = {
    status: el.filterStatus?.value,
    model: el.filterModel?.value,
    serie: el.filterSerie?.value,
    year: el.filterYear?.value,
    number: el.filterNumber?.value,
    protocol: el.filterProtocol?.value,
    companyCnpj: onlyDigits(el.filterCompanyCnpj?.value),
  };

  Object.entries(map).forEach(([key, value]) => {
    const text = String(value ?? '').trim();
    if (text) params.set(key, text);
  });

  return params;
}

/* =======================================================================
 * Máscaras
 * ======================================================================= */
export function applyCnpjMask(input) {
  if (!input) return;
  input.value = formatCnpj(input.value);
}

/* =======================================================================
 * Resumo da faixa e contador da justificativa
 * ======================================================================= */
export function updateSummary(el) {
  const start = toInt(el.numberStart?.value, 0);
  const end = toInt(el.numberEnd?.value, 0);

  const total = start > 0 && end >= start ? (end - start) + 1 : 0;

  if (el.summaryRange) {
    el.summaryRange.textContent = total > 0 ? `${start} até ${end}` : '—';
  }

  if (el.summaryTotal) {
    el.summaryTotal.textContent = String(total);
  }
}

export function updateJustificationCounter(el) {
  if (!el.justificationCounter || !el.justification) return;

  const total = (el.justification.value || '').length;
  el.justificationCounter.textContent = `${total} de ${RULES.MAX_JUSTIFICATION} caracteres (mínimo ${RULES.MIN_JUSTIFICATION})`;
}

/* =======================================================================
 * Defaults e limpeza
 * ======================================================================= */
export function applyDefaultYear(el) {
  if (el.year && !el.year.value) {
    el.year.value = String(new Date().getFullYear());
  }
}

/** Texto do certificado digital instalado na API Consart. */
function certificateText(certificate) {
  if (!certificate) return 'Certificado digital não encontrado';
  const date = certificate.validTo ? new Date(certificate.validTo).toLocaleDateString('pt-BR') : '';
  if (certificate.expired) return `Certificado digital VENCIDO em ${date}`;
  return `Certificado digital válido até ${date}`;
}

/** Último número emitido na série escolhida (só referência, não preenche a faixa). */
export function updateLastNumber(el) {
  if (!el.lastNumberInfo) return;
  const last = state.emitente?.models?.[el.model?.value]?.lastNumbers?.[String(toInt(el.serie?.value, -1))];
  el.lastNumberInfo.textContent = last ? `Último número emitido na série: ${last}` : '';
}

/** Série padrão do modelo na API; não troca a série que o usuário digitou. */
export function applySerie(el, { force = false } = {}) {
  const serie = state.emitente?.models?.[el.model?.value]?.serie;
  const untouched = !el.serie?.value || el.serie.value === el.serie.dataset.auto;

  if (el.serie && serie != null && (force || untouched)) {
    el.serie.value = String(serie);
    el.serie.dataset.auto = String(serie);
  }
  updateLastNumber(el);
}

/** CNPJ/razão social vêm do sistema; só libera a digitação se não der para obter o CNPJ. */
export function applyEmitente(el) {
  const { cnpj, name, environment, certificate, models } = state.emitente || {};

  if (el.companyCnpj) {
    el.companyCnpj.value = formatCnpj(cnpj);
    el.companyCnpj.readOnly = Boolean(cnpj);
    el.companyCnpj.placeholder = '00.000.000/0000-00';
  }
  if (el.companyName) el.companyName.value = name || '';
  if (el.companyEnvironment) {
    const ambiente = { producao: 'Produção', homologacao: 'Homologação (teste)' }[environment];
    // Sem "models" a API não respondeu: não dá para afirmar nada do certificado
    el.companyEnvironment.textContent = models ? `${certificateText(certificate)} • Ambiente: ${ambiente}` : '';
  }
  applySerie(el);
}

export function resetForm(el) {
  el.formInutilizacao?.reset();
  applyEmitente(el);

  applyDefaultYear(el);
  updateSummary(el);
  updateJustificationCounter(el);
}

export function resetFilters(el) {
  el.formFiltros?.reset();
}
