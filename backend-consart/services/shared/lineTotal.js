// ╔══════════════════════════════════════════════════════════════════════╗
// ║ lineTotal.js — valor de cada linha (quantidade × preço) em centavos  ║
// ║ Mesma conta da api-consart-fiscal (utils/format.js round): a NF-e e a ║
// ║ NFC-e arredondam item por item, então os totais do orçamento e do PDV ║
// ║ também somam linhas já arredondadas. Com quantidade fracionada (KG)   ║
// ║ somar sem arredondar dá diferença de centavos contra a nota.          ║
// ╚══════════════════════════════════════════════════════════════════════╝

export function roundCents(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function lineGross(quantity, unitPrice) {
  return roundCents((Number(quantity) || 0) * (Number(unitPrice) || 0));
}
