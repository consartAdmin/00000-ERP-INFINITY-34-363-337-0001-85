// ╔══════════════════════════════════════════════════════════════════════╗
// ║ boletoCode.js — Linha digitável x código de barras de boletos        ║
// ║                                                                      ║
// ║ Aceita 44 dígitos (código de barras lido pela câmera/leitor),        ║
// ║ 47 (linha digitável de boleto bancário) ou 48 (linha de convênio /   ║
// ║ concessionária, começa com 8). toBarcode44() deixa tudo no mesmo     ║
// ║ formato para comparar o título do Contas a Pagar com o boleto pago   ║
// ║ no Asaas, que pode vir em qualquer um dos três.                      ║
// ╚══════════════════════════════════════════════════════════════════════╝

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D+/g, '');
}

function mod10(digits) {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]) * weight;
    if (n > 9) n = Math.floor(n / 10) + (n % 10);
    sum += n;
    weight = weight === 2 ? 1 : 2;
  }
  return (10 - (sum % 10)) % 10;
}

function mod11Convenio(digits) {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    sum += Number(digits[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return rest === 0 || rest === 1 ? 0 : 11 - rest;
}

/** Converte linha digitável (47/48) ou código de barras (44) para os 44 dígitos do código de barras. */
export function toBarcode44(value) {
  const d = onlyDigits(value);
  if (d.length === 44) return d;
  if (d.length === 47) {
    return d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  }
  if (d.length === 48) {
    return d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
  }
  return null;
}

/** Código de barras (44) → linha digitável (47 ou 48 dígitos, sem pontuação). */
export function barcodeToDigitableLine(value) {
  const b = toBarcode44(value);
  if (!b) return null;

  if (b[0] === '8') {
    const useMod10 = b[2] === '6' || b[2] === '7';
    const dv = useMod10 ? mod10 : mod11Convenio;
    let out = '';
    for (let i = 0; i < 4; i += 1) {
      const block = b.slice(i * 11, i * 11 + 11);
      out += block + dv(block);
    }
    return out;
  }

  const f1 = b.slice(0, 4) + b.slice(19, 24);
  const f2 = b.slice(24, 34);
  const f3 = b.slice(34, 44);
  return f1 + mod10(f1) + f2 + mod10(f2) + f3 + mod10(f3) + b[4] + b.slice(5, 19);
}

/** Linha digitável com a pontuação usual, só para mostrar na tela. */
export function formatDigitableLine(value) {
  const line = barcodeToDigitableLine(value);
  if (!line) return onlyDigits(value);
  if (line.length === 48) return line.match(/.{12}/g).join(' ');
  return `${line.slice(0, 5)}.${line.slice(5, 10)} ${line.slice(10, 15)}.${line.slice(15, 21)} `
    + `${line.slice(21, 26)}.${line.slice(26, 32)} ${line[32]} ${line.slice(33)}`;
}

/** Valor (R$) gravado no código de barras; 0 quando o boleto não traz valor. */
export function barcodeValue(value) {
  const b = toBarcode44(value);
  if (!b) return null;
  const cents = b[0] === '8' ? b.slice(4, 15) : b.slice(9, 19);
  return Number(cents) / 100;
}

export function isValidBoletoCode(value) {
  const d = onlyDigits(value);
  return d.length === 44 || d.length === 47 || d.length === 48;
}

export default {
  onlyDigits,
  toBarcode44,
  barcodeToDigitableLine,
  formatDigitableLine,
  barcodeValue,
  isValidBoletoCode,
};
