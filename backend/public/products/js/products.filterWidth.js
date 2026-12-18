// public/products/js/products.filterWidth.js
// Ajusta a largura dos filtros (selects) da Lista de Produtos ao texto
// da opção selecionada, para o texto não ficar cortado ("TODOS STA…").
// Recalcula quando as opções carregam (API) e quando o usuário troca a opção.

const SELECT_IDS = [
  'filterStatus',
  'filterManufacturer',
  'filterSupplier',
  'filterGroup',
  'filterSubgroup',
  'filterFamily',
];

const MIN_W = 110;   // px
const MAX_W = 220;   // px
const ARROW = 22;    // espaço da seta + folga

const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d');

function textWidth(select, text) {
  const cs = getComputedStyle(select);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const t = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  return ctx.measureText(t).width + spacing * t.length;
}

function fit(select) {
  const wrap = select.closest('.fields');
  if (!wrap) return;
  const opt = select.options[select.selectedIndex];
  const text = (opt ? opt.text : '').trim();
  const cs = getComputedStyle(select);
  const extra = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
    .reduce((sum, k) => sum + (parseFloat(cs[k]) || 0), 0) + ARROW;
  const w = Math.ceil(Math.min(MAX_W, Math.max(MIN_W, textWidth(select, text) + extra)));
  wrap.style.setProperty('--fields-width', `${w}px`);
}

function fitAll() {
  SELECT_IDS.forEach((id) => {
    const s = document.getElementById(id);
    if (s) fit(s);
  });
}

export function bindFilterWidths() {
  SELECT_IDS.forEach((id) => {
    const select = document.getElementById(id);
    if (!select || select.dataset.autoWidth) return;
    select.dataset.autoWidth = '1';
    select.addEventListener('change', () => fit(select));
    new MutationObserver(() => fit(select)).observe(select, { childList: true });
    fit(select);
  });
  // "Limpar" volta os selects ao padrão sem disparar change.
  const clear = document.getElementById('btnClearFilters');
  if (clear) clear.addEventListener('click', () => setTimeout(fitAll, 0));
  // Fonte web pode carregar depois: recalcula.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(fitAll);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindFilterWidths);
} else {
  bindFilterWidths();
}
