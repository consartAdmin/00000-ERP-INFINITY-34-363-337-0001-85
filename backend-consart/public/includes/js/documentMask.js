// ╔════════════════════════════════════════════════════════════════════╗
// ║ documentMask.js — máscara de CNPJ / CPF (componente global)        ║
// ║                                                                    ║
// ║   import { formatCpfCnpj, onlyDigits, attachCpfCnpjMask }          ║
// ║     from '/public/includes/js/documentMask.js';                    ║
// ║                                                                    ║
// ║   formatCpfCnpj('11065582000100') → '11.065.582/0001-00'           ║
// ║   formatCpfCnpj('12345678909')    → '123.456.789-09'               ║
// ║   attachCpfCnpjMask(input)  → formata enquanto digita/cola          ║
// ║                                                                    ║
// ║ No banco/API mande sempre onlyDigits(valor).                       ║
// ╚════════════════════════════════════════════════════════════════════╝

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

/** Formata CPF (11 dígitos) ou CNPJ (14). Parcial enquanto digita; outro tamanho volta como veio. */
export function formatCpfCnpj(value, { partial = false } = {}) {
  const raw = String(value ?? '').trim();
  const d = onlyDigits(raw).slice(0, 14);
  if (!d) return partial ? '' : raw;

  if (d.length === 11 && !partial) {
    return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  if (d.length === 14) {
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (!partial) return raw;

  // Digitando: até 11 dígitos segue o CPF, depois vira CNPJ.
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3/$4')
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, '$1.$2.$3/$4-$5');
}

/**
 * Exibição em listas: completa o zero à esquerda que o banco às vezes perde
 * (13 dígitos → CNPJ, 10 → CPF) e formata. Vazio → ''.
 */
export function displayCpfCnpj(value) {
  let d = onlyDigits(value);
  if (!d) return '';
  if (d.length === 13) d = d.padStart(14, '0');
  if (d.length === 10) d = d.padStart(11, '0');
  return formatCpfCnpj(d);
}

/** Liga a máscara num <input>. Retorna a função que desliga. */
export function attachCpfCnpjMask(input) {
  if (!input || input.dataset.cpfCnpjMask === '1') return () => {};
  input.dataset.cpfCnpjMask = '1';
  if (!input.getAttribute('inputmode')) input.setAttribute('inputmode', 'numeric');
  if (!input.getAttribute('maxlength')) input.setAttribute('maxlength', '18');

  const onInput = () => {
    if (input.readOnly || input.disabled) return;
    input.value = formatCpfCnpj(input.value, { partial: true });
  };
  const onBlur = () => {
    input.value = formatCpfCnpj(input.value);
  };

  input.addEventListener('input', onInput);
  input.addEventListener('blur', onBlur);
  input.value = formatCpfCnpj(input.value);

  return () => {
    input.removeEventListener('input', onInput);
    input.removeEventListener('blur', onBlur);
    delete input.dataset.cpfCnpjMask;
  };
}
