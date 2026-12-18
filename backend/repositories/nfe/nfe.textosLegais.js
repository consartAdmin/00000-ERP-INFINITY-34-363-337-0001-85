// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfe.textosLegais.js — textos legais das Informações Complementares   ║
// ║ ✔ Simples Nacional/MEI: aviso da Resolução CGSN 140/2018, art. 59     ║
// ║ ✔ Crédito de ICMS (CSOSN 101/201) quando o item informa pCredSN       ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { isEmitenteSemIbsCbs } from './nfe.reformaTributaria.js';

export const TEXTO_SIMPLES_NACIONAL =
  'DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL. ' +
  'NÃO GERA DIREITO A CRÉDITO FISCAL DE IPI.';

const fmtMoney = (n) => Number(n || 0).toLocaleString('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const norm = (s) => String(s || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toUpperCase();

/**
 * Crédito de ICMS do Simples (LC 123/2006, art. 23): só para itens CSOSN
 * 101/201 que tragam alíquota e valor do crédito (pCredSN / vCredICMSSN).
 */
function textoCreditoSimples(itens = []) {
  let valor = 0;
  let aliquota = null;

  for (const item of Array.isArray(itens) ? itens : []) {
    const icms = item?.tributos?.icms || {};
    const code = String(icms.csosn ?? icms.cst ?? '');
    if (!['101', '201'].includes(code)) continue;
    const pCred = Number(icms.aliquotaCredito ?? icms.pCredSN ?? 0);
    const vCred = Number(icms.valorCredito ?? icms.vCredICMSSN ?? 0);
    if (!(pCred > 0) || !(vCred > 0)) continue;
    valor += vCred;
    aliquota = aliquota ?? pCred;
  }

  if (!(valor > 0)) return '';
  return `PERMITE O APROVEITAMENTO DO CRÉDITO DE ICMS NO VALOR DE R$ ${fmtMoney(valor)}, ` +
    `CORRESPONDENTE À ALÍQUOTA DE ${fmtMoney(aliquota)}%, NOS TERMOS DO ART. 23 DA LC 123/2006.`;
}

/**
 * Acrescenta os textos legais do Simples Nacional nas Informações
 * Complementares (no início), sem duplicar se já estiverem lá.
 * crt: CRT da empresa na NF-e API (1/4 = Simples/MEI); vazio = deduz pelos CSOSN.
 */
export function aplicarTextosLegaisSimples(nfe = {}, crt = '') {
  if (!nfe || !isEmitenteSemIbsCbs(crt, nfe.itens)) return nfe;

  const atual = String(nfe.informacoesComplementares || '').trim();
  const atualNorm = norm(atual);

  const novos = [TEXTO_SIMPLES_NACIONAL, textoCreditoSimples(nfe.itens)]
    .filter(Boolean)
    .filter((t) => !atualNorm.includes(norm(t).slice(0, 40)));

  if (!novos.length) return nfe;

  return {
    ...nfe,
    informacoesComplementares: [...novos, atual].filter(Boolean).join(' | '),
  };
}
