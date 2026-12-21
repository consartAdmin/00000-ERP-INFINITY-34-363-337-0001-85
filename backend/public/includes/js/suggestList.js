// ╔══════════════════════════════════════════════════════════════════════╗
// ║ suggestList.js — lista de sugestões ao digitar (componente global)   ║
// ║ Orçamento (PRODUTO/CLIENTE) e Nota de Entrada (vincular produto).    ║
// ║ - fixed:true = lista no <body> com position:fixed (campo dentro de   ║
// ║   tabela com rolagem, onde o absolute seria cortado).                ║
// ║ - 2+ letras abre a lista; ↑/↓ navega, Enter/clique escolhe, Esc fecha║
// ║ - A lista fica dentro do .fields do campo (position:absolute), então ║
// ║   não depende de getBoundingClientRect nem do zoom da página.        ║
// ╚══════════════════════════════════════════════════════════════════════╝

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * @param {object} o
 * @param {HTMLInputElement} o.input
 * @param {string} o.id                      id da lista
 * @param {string} o.variant                 classe extra (colunas)
 * @param {string[]} o.head                  títulos das colunas
 * @param {(q:string)=>Promise<{rows:object[], total?:number, more?:boolean}>} o.fetchRows
 * @param {(row:object)=>string} o.renderRow  HTML das células
 * @param {(row:object)=>Promise<void>} o.onPick
 * @param {()=>void} [o.onOpenFullSearch]    Enter com campo vazio / "ver todos"
 * @param {()=>boolean} [o.isPicked]          true = campo já tem um item escolhido
 * @param {()=>void} [o.onTextChanged]        texto mudou depois de escolher
 * @param {()=>void} [o.onPickedEnter]        Enter com item já escolhido
 * @param {string} [o.emptyText]
 * @param {boolean} [o.fixed]               lista no <body> (fora de containers com overflow)
 */
export function initSuggestList(o) {
  const { input } = o;
  if (!input || input.dataset.suggestList === '1') return;
  input.dataset.suggestList = '1';

  const MIN_CHARS = o.minChars ?? 2;
  // zoom da página (html{zoom}): rect/innerWidth vêm em px reais
  const zoom = () => Number(window.CONSART_UI_ZOOM) || 1;

  const fixed = !!o.fixed;
  const host = input.closest('.fields') || input.parentElement;
  if (!fixed) host.classList.add('suggest-host');

  const box = document.createElement('div');
  box.className = `suggest-list ${fixed ? 'suggest-list--fixed' : ''} ${o.variant || ''}`;
  box.id = o.id;
  box.setAttribute('role', 'listbox');
  box.hidden = true;
  (fixed ? document.body : host).appendChild(box);

  // Lista fixa: posiciona embaixo do campo (ou em cima, se não couber).
  function place() {
    if (typeof o.width === 'function') {
      const w = o.width();
      if (w) box.style.width = `${w}px`;
    }
    if (!fixed) return;
    const z = zoom();
    const rr = input.getBoundingClientRect();
    const r = { left: rr.left / z, top: rr.top / z, bottom: rr.bottom / z };
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const w = Math.min(box.offsetWidth || 640, vw - 16);
    box.style.left = `${Math.max(8, Math.min(r.left, vw - w - 8))}px`;
    const below = vh - r.bottom - 8;
    const h = box.offsetHeight;
    if (h > below && r.top > below) {
      box.style.top = `${Math.max(8, r.top - h - 2)}px`;
    } else {
      box.style.top = `${r.bottom + 2}px`;
    }
  }

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', box.id);
  input.setAttribute('aria-expanded', 'false');

  let rows = [];
  let total = 0;
  let more = false;
  let active = -1;
  let seq = 0;
  let timer = null;
  let lastQuery = '';

  const isOpen = () => !box.hidden;

  function close() {
    if (fixed && !input.isConnected) box.remove();
    box.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    active = -1;
  }

  function open() {
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    place();
  }

  function setActive(i) {
    const items = box.querySelectorAll('.suggest-list__item');
    if (!items.length) return;
    active = (i + items.length) % items.length;
    items.forEach((el, idx) => el.classList.toggle('is-active', idx === active));
    items[active].scrollIntoView({ block: 'nearest' });
  }

  function render(state) {
    if (state === 'loading' && !rows.length) {
      box.innerHTML = '<div class="suggest-list__msg">Buscando…</div>';
      open();
      return;
    }
    const full = o.onOpenFullSearch
      ? '<button type="button" class="suggest-list__more">ver todos na busca 🔎</button>'
      : '';
    if (!rows.length) {
      box.innerHTML = `<div class="suggest-list__msg">${esc(o.emptyText || 'Nada encontrado para')} “${esc(lastQuery)}”.</div>${full}`;
      open();
      return;
    }

    const html = rows.map((r, idx) =>
      `<div class="suggest-list__item" role="option" data-idx="${idx}">${o.renderRow(r)}</div>`).join('');

    let footer = '';
    if (o.onOpenFullSearch) {
      const label = total > rows.length
        ? `Mostrando ${rows.length} de ${total} · ver todos na busca 🔎`
        : (more ? `Mostrando ${rows.length} · ver todos na busca 🔎` : 'Abrir busca completa 🔎');
      footer = `<button type="button" class="suggest-list__more">${label}</button>`;
    }

    const head = (o.head || []).length
      ? `<div class="suggest-list__head">${o.head.map((h) => `<span>${esc(h)}</span>`).join('')}</div>`
      : '';
    box.innerHTML = `${head}<div class="suggest-list__list">${html}</div>${footer}`;
    open();
    setActive(0);
  }

  async function load(q) {
    const my = ++seq;
    lastQuery = q;
    render('loading');
    let out = { rows: [] };
    try { out = await o.fetchRows(q); } catch { out = { rows: [] }; }
    if (my !== seq) return; // resposta antiga
    rows = Array.isArray(out?.rows) ? out.rows : [];
    total = Number(out?.total) || 0;
    more = !!out?.more;
    if (document.activeElement !== input && !box.matches(':hover')) return;
    render();
  }

  async function pick(idx) {
    const r = rows[idx];
    if (!r) return;
    close();
    seq++;
    await o.onPick?.(r);
  }

  input.addEventListener('input', () => {
    o.onTextChanged?.();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < MIN_CHARS) {
      seq++;
      rows = [];
      close();
      return;
    }
    timer = setTimeout(() => load(q), o.delay ?? 250);
  });

  input.addEventListener('focus', () => {
    const q = input.value.trim();
    if (q.length >= MIN_CHARS && !o.isPicked?.() && rows.length && q === lastQuery) render();
  });

  // openOnClick: clicar no campo (ou ↓ com a lista fechada) mostra as opções
  if (o.openOnClick) {
    input.addEventListener('mousedown', () => {
      if (input.disabled || input.readOnly) return;
      if (isOpen()) { close(); return; }
      load(input.value.trim());
    });
  }

  // capture: roda antes de qualquer outro Enter ligado ao campo
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen() && o.openOnClick) load(input.value.trim());
      else if (!isOpen() && rows.length) render();
      else setActive(active + 1);
      return;
    }
    if (e.key === 'ArrowUp') {
      if (!isOpen()) return;
      e.preventDefault();
      setActive(active - 1);
      return;
    }
    if (e.key === 'Escape') {
      // fecha só a lista (não o modal onde o campo está)
      if (isOpen()) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); close(); }
      return;
    }
    if (e.key === 'Tab') { close(); return; }
    if (e.key !== 'Enter') return;

    e.preventDefault();
    e.stopImmediatePropagation();
    clearTimeout(timer);

    const q = input.value.trim();
    if (isOpen() && rows.length && active >= 0) { pick(active); return; }
    if (o.isPicked?.()) { o.onPickedEnter?.(); return; }
    if (q.length >= MIN_CHARS) { load(q); return; }
    o.onOpenFullSearch?.();
  }, true);

  box.addEventListener('mousedown', (e) => e.preventDefault()); // não tira o foco do campo
  box.addEventListener('mousemove', (e) => {
    const item = e.target.closest('.suggest-list__item');
    if (item) {
      const idx = Number(item.dataset.idx);
      if (idx !== active) setActive(idx);
    }
  });
  box.addEventListener('click', (e) => {
    if (e.target.closest('.suggest-list__more')) {
      close();
      o.onOpenFullSearch?.();
      return;
    }
    const item = e.target.closest('.suggest-list__item');
    if (item) pick(Number(item.dataset.idx));
  });

  input.addEventListener('blur', () => setTimeout(close, 120));

  return { close, isOpen, reload: () => load(input.value.trim()) };

  if (fixed) {
    // rolou a tabela/modal ou mudou o tamanho da janela: a lista acompanha o campo
    const follow = () => { if (isOpen()) place(); };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
  }
}
