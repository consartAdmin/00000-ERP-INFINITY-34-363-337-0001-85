// ╔══════════════════════════════════════════════════════════════════════╗
// ║ tableViewportHeight.js — altura das tabelas .table-max-height-viewport║
// ║ CONSART ERP (carregado pelo core.js)                                 ║
// ║                                                                      ║
// ║ A classe (table.css) limita o card a 100dvh - --table-viewport-offset.║
// ║ Aqui o offset é medido na página real: onde o card começa (menu,     ║
// ║ título/breadcrumb, filtros acima) + altura do rodapé fixo do usuário ║
// ║ + uma folga. Assim o card termina logo acima do rodapé em qualquer   ║
// ║ resolução (1440×900 a 2560×1600) e qualquer cabeçalho.               ║
// ╚══════════════════════════════════════════════════════════════════════╝

const SELECTOR = '.table-max-height-viewport';
const GAP = 16;

function bottomBarHeight() {
  const bar = document.getElementById('status-usuario-bar');
  if (!bar || bar.hidden) return 0;
  const st = window.getComputedStyle(bar);
  if (st.display === 'none' || st.position !== 'fixed') return 0;
  return bar.getBoundingClientRect().height;
}

let frame = 0;
function update() {
  frame = 0;
  const cards = document.querySelectorAll(SELECTOR);
  if (!cards.length) return;
  const bar = bottomBarHeight();
  cards.forEach((card) => {
    const top = card.getBoundingClientRect().top + window.scrollY;
    const offset = `${Math.max(0, Math.round(top + bar + GAP))}px`;
    if (card.style.getPropertyValue('--table-viewport-offset') !== offset) {
      card.style.setProperty('--table-viewport-offset', offset);
    }
  });
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(update);
}

function init() {
  schedule();
  window.addEventListener('resize', schedule);
  window.addEventListener('load', schedule);
  // menu, título (topGradientBar) e rodapé entram depois: remede quando a página muda de tamanho
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(document.body);
  [300, 1000, 2500].forEach((ms) => setTimeout(schedule, ms));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
