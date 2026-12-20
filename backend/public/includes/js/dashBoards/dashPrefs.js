// ╔══════════════════════════════════════════════════════════════════════╗
// ║ dashPrefs.js — ⚙ Personalizar dashboards da Home                    ║
// ║ CONSART ERP                                                        ║
// ║                                                                      ║
// ║ Visual (Escuro / Claro), quais slides aparecem, ordem, slide em que ║
// ║ a Home abre e troca automática. Salvo por usuário no banco          ║
// ║ (/api/user-table-preferences/home.dashboards), com cópia no         ║
// ║ navegador para a Home abrir já no visual certo.                     ║
// ║ Só lista os slides que o usuário tem acesso (Dash Boards).          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { bindModal } from '/public/includes/js/listPage.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const PREFS_URL = '/api/user-table-preferences/home.dashboards';
const CACHE_KEY = 'consart.home.dashboards.prefs';

export const DEFAULT_PREFS = Object.freeze({
    theme: 'clean',
    order: [],
    hidden: [],
    start: 'last',
    autoplay: 0,
});

const AUTOPLAY_OPTIONS = [
    [0, 'Desligado'],
    [15, 'A cada 15 segundos'],
    [30, 'A cada 30 segundos'],
    [60, 'A cada 1 minuto'],
];

function token() {
    return localStorage.getItem('token') || sessionStorage.getItem('token') || '';
}

function normalize(raw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    return {
        theme: p.theme === 'dark' ? 'dark' : 'clean',
        order: Array.isArray(p.order) ? p.order.map(String).slice(0, 20) : [],
        hidden: Array.isArray(p.hidden) ? p.hidden.map(String).slice(0, 20) : [],
        start: typeof p.start === 'string' && p.start ? p.start : 'last',
        autoplay: [0, 15, 30, 60].includes(Number(p.autoplay)) ? Number(p.autoplay) : 0,
    };
}

function cacheKey(userId) {
    return `${CACHE_KEY}.${userId || 0}`;
}

/** Leitura imediata (sem rede): usada para pintar a Home já no tema certo. */
export function readCachedPrefs(userId) {
    try {
        return normalize(JSON.parse(localStorage.getItem(cacheKey(userId)) || 'null'));
    } catch {
        return normalize(null);
    }
}

export async function loadPrefs(userId) {
    const cached = readCachedPrefs(userId);
    try {
        const response = await fetch(PREFS_URL, {
            cache: 'no-store',
            headers: { Accept: 'application/json', ...(token() ? { Authorization: `Bearer ${token()}` } : {}) },
        });
        if (!response.ok) return cached;
        const data = await response.json();
        const prefs = data?.prefs ? normalize(data.prefs) : normalize(null);
        localStorage.setItem(cacheKey(userId), JSON.stringify(prefs));
        return prefs;
    } catch (error) {
        console.warn('[dashPrefs] Preferências do servidor indisponíveis, usando as do navegador:', error);
        return cached;
    }
}

async function savePrefs(userId, prefs) {
    const isDefault = prefs.theme === DEFAULT_PREFS.theme && !prefs.order.length && !prefs.hidden.length &&
        prefs.start === 'last' && !prefs.autoplay;
    const response = await fetch(PREFS_URL, {
        method: isDefault ? 'DELETE' : 'PUT',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
        },
        body: isDefault ? undefined : JSON.stringify({ prefs }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    localStorage.setItem(cacheKey(userId), JSON.stringify(prefs));
}

/** Ordena as páginas pela ordem salva (novas páginas vão para o fim). */
export function orderPages(pages, prefs) {
    const rank = new Map(prefs.order.map((id, i) => [id, i]));
    return [...pages].sort((a, b) => (rank.get(a.id) ?? 99 + pages.indexOf(a)) - (rank.get(b.id) ?? 99 + pages.indexOf(b)));
}

function esc(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const PAGE_ICONS = {
    finance: '💰', analytics: '📈', taxes: '🧾', assessment: '⚖️', stock: '📦',
};

function modalHtml() {
    return `
  <div id="dashPrefsModal" class="modal dash-prefs">
    <div class="modal__backdrop"></div>
    <div class="modal__dialog">
      <div class="modal__panel modal__panel--md" role="dialog" aria-modal="true" aria-labelledby="dashPrefsTitle">
        <header class="modal__header modal-header-color-7">
          <div>
            <h3 id="dashPrefsTitle" class="modal__title">⚙ Personalizar dashboards</h3>
            <div class="muted" style="font-size:.8rem;">Visual, quais dashboards aparecem e em que ordem. Fica salvo só para o seu usuário.</div>
          </div>
          <button type="button" class="modal__close" data-dash-prefs-close aria-label="Fechar">&times;</button>
        </header>
        <div class="modal__body">
          <div class="dash-prefs__sec">Visual</div>
          <div class="dash-prefs__themes" role="radiogroup" aria-label="Visual dos dashboards">
            <label class="dash-prefs__theme">
              <input type="radio" name="dashPrefsTheme" value="dark" />
              <span class="dash-prefs__preview is-dark"><i style="--c:#60a5fa"></i><i style="--c:#fb7185"></i><i style="--c:#a78bfa"></i><i style="--c:#34d399"></i><i class="is-big" style="--c:#22d3ee"></i><i class="is-big" style="--c:#f472b6"></i></span>
              <span class="dash-prefs__theme-name"><b>Escuro</b> <small>neon, brilho e vidro</small></span>
            </label>
            <label class="dash-prefs__theme">
              <input type="radio" name="dashPrefsTheme" value="clean" />
              <span class="dash-prefs__preview is-clean"><i style="--c:#2563eb"></i><i style="--c:#f43f5e"></i><i style="--c:#8b5cf6"></i><i style="--c:#10b981"></i><i class="is-big" style="--c:#0ea5e9"></i><i class="is-big" style="--c:#ec4899"></i></span>
              <span class="dash-prefs__theme-name"><b>Claro</b> <small>cores limpas, fundo branco</small></span>
            </label>
          </div>

          <div class="dash-prefs__sec">Dashboards da Home <span>· arraste para mudar a ordem</span></div>
          <ul class="dash-prefs__list" data-dash-prefs-list></ul>

          <div class="dash-prefs__opts">
            <div class="fields fields-h-5 fields-w-full fields-font-3">
              <label for="dashPrefsStart">Abrir a Home no dashboard</label>
              <select id="dashPrefsStart" data-dash-prefs-start></select>
            </div>
            <div class="fields fields-h-5 fields-w-full fields-font-3">
              <label for="dashPrefsAutoplay">Trocar de dashboard sozinho</label>
              <select id="dashPrefsAutoplay" data-dash-prefs-autoplay>
                ${AUTOPLAY_OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <footer class="modal__footer modal-footer-color-2">
          <button type="button" class="btn btn-sm dash-prefs__reset" data-dash-prefs-reset>Voltar ao padrão</button>
          <span style="flex:1"></span>
          <button type="button" class="btn btn-cancel btn-sm" data-dash-prefs-close>Cancelar</button>
          <button type="button" class="btn btn-save btn-sm" data-dash-prefs-save>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-7h8v7"/></svg><span>Salvar</span>
          </button>
        </footer>
      </div>
    </div>
  </div>`;
}

/**
 * Abre a ⚙. pages = páginas que o usuário tem acesso ({ id, title, description }).
 * onSaved(prefs) é chamado depois de salvar.
 */
export function openPrefsModal({ userId, pages, prefs, onSaved }) {
    let modal = document.getElementById('dashPrefsModal');
    if (!modal) {
        document.body.insertAdjacentHTML('beforeend', modalHtml());
        modal = document.getElementById('dashPrefsModal');
        modal._ctl = bindModal(modal, { closeButtons: [...modal.querySelectorAll('[data-dash-prefs-close]')] });
    }
    const ctl = modal._ctl;
    let state = normalize(prefs);
    let ordered = orderPages(pages, state);

    const list = modal.querySelector('[data-dash-prefs-list]');
    const start = modal.querySelector('[data-dash-prefs-start]');
    const autoplay = modal.querySelector('[data-dash-prefs-autoplay]');

    const paint = () => {
        modal.querySelectorAll('input[name="dashPrefsTheme"]').forEach((input) => {
            input.checked = input.value === state.theme;
            input.closest('.dash-prefs__theme').classList.toggle('is-on', input.checked);
        });
        list.innerHTML = ordered.map((page) => {
            const on = !state.hidden.includes(page.id);
            return `
              <li class="dash-prefs__row${on ? '' : ' is-off'}" draggable="true" data-page="${esc(page.id)}">
                <span class="dash-prefs__drag" title="Arraste para mudar a ordem" aria-hidden="true">⠿</span>
                <span class="dash-prefs__icon" aria-hidden="true">${PAGE_ICONS[page.id] || '📊'}</span>
                <span class="dash-prefs__name"><b>${esc(page.title)}</b><small>${esc(page.description || '')}</small></span>
                <span class="dash-prefs__moves">
                  <button type="button" class="dash-prefs__move" data-move="-1" title="Subir" aria-label="Subir ${esc(page.title)}">▲</button>
                  <button type="button" class="dash-prefs__move" data-move="1" title="Descer" aria-label="Descer ${esc(page.title)}">▼</button>
                </span>
                <label class="dash-prefs__switch" title="${on ? 'Aparece na Home' : 'Oculto na Home'}">
                  <input type="checkbox" data-toggle ${on ? 'checked' : ''} aria-label="Mostrar ${esc(page.title)}" />
                  <span></span>
                </label>
              </li>`;
        }).join('');
        const visible = ordered.filter((p) => !state.hidden.includes(p.id));
        start.innerHTML = `<option value="last">Onde parei da última vez</option>${visible.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('')}`;
        start.value = visible.some((p) => p.id === state.start) ? state.start : 'last';
        autoplay.value = String(state.autoplay);
    };

    if (!modal.dataset.bound) {
        modal.dataset.bound = '1';
        modal.addEventListener('change', (event) => {
            const s = modal._state;
            if (event.target.name === 'dashPrefsTheme') s.state.theme = event.target.value;
            if (event.target.matches('[data-toggle]')) {
                const id = event.target.closest('[data-page]').dataset.page;
                s.state.hidden = event.target.checked ? s.state.hidden.filter((h) => h !== id) : [...s.state.hidden, id];
            }
            if (event.target === start) s.state.start = start.value;
            if (event.target === autoplay) s.state.autoplay = Number(autoplay.value);
            s.paint();
        });
        modal.addEventListener('click', (event) => {
            const s = modal._state;
            const move = event.target.closest('[data-move]');
            if (move) {
                const id = move.closest('[data-page]').dataset.page;
                const i = s.ordered.findIndex((p) => p.id === id);
                const j = i + Number(move.dataset.move);
                if (j >= 0 && j < s.ordered.length) {
                    const copy = [...s.ordered];
                    [copy[i], copy[j]] = [copy[j], copy[i]];
                    s.setOrdered(copy);
                }
                return;
            }
            if (event.target.closest('[data-dash-prefs-reset]')) {
                s.state = normalize(null);
                s.setOrdered(orderPages(s.pages, s.state), true);
                return;
            }
            if (event.target.closest('[data-dash-prefs-save]')) s.save(event.target.closest('[data-dash-prefs-save]'));
        });
        let dragId = null;
        list.addEventListener('dragstart', (event) => {
            dragId = event.target.closest('[data-page]')?.dataset.page || null;
            event.dataTransfer.effectAllowed = 'move';
        });
        list.addEventListener('dragover', (event) => {
            if (!dragId) return;
            event.preventDefault();
            const over = event.target.closest('[data-page]');
            list.querySelectorAll('.is-drop').forEach((el) => el.classList.remove('is-drop'));
            if (over && over.dataset.page !== dragId) over.classList.add('is-drop');
        });
        list.addEventListener('drop', (event) => {
            event.preventDefault();
            const s = modal._state;
            const over = event.target.closest('[data-page]');
            if (!dragId || !over || over.dataset.page === dragId) return;
            const copy = s.ordered.filter((p) => p.id !== dragId);
            const target = copy.findIndex((p) => p.id === over.dataset.page);
            copy.splice(target, 0, s.ordered.find((p) => p.id === dragId));
            dragId = null;
            s.setOrdered(copy);
        });
        list.addEventListener('dragend', () => {
            dragId = null;
            list.querySelectorAll('.is-drop').forEach((el) => el.classList.remove('is-drop'));
        });
    }

    modal._state = {
        get state() { return state; },
        set state(v) { state = v; },
        get ordered() { return ordered; },
        pages,
        paint,
        setOrdered(next, keepOrder = false) {
            ordered = next;
            if (!keepOrder) state.order = next.map((p) => p.id);
            paint();
        },
        async save(button) {
            const visible = ordered.filter((p) => !state.hidden.includes(p.id));
            if (!visible.length) {
                showCenterModal({ variant: 'warning', title: 'Dashboards', message: 'Deixe pelo menos um dashboard ligado.' });
                return;
            }
            button.disabled = true;
            try {
                // Guarda só os slides deste usuário; os ids de outros módulos ficam de fora.
                const final = { ...state, hidden: state.hidden.filter((h) => pages.some((p) => p.id === h)) };
                await savePrefs(userId, final);
                ctl.close();
                onSaved?.(final);
            } catch (error) {
                console.error('[dashPrefs] Falha ao salvar:', error);
                showCenterModal({ variant: 'error', title: 'Erro', message: 'Não foi possível salvar as preferências dos dashboards.' });
            } finally {
                button.disabled = false;
            }
        },
    };

    paint();
    ctl.open(modal.querySelector('[data-dash-prefs-save]'));
}
