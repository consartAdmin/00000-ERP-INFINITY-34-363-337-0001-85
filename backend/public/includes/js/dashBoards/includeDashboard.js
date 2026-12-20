// ╔══════════════════════════════════════════════════════════════════════╗
// ║ includeDashboard.js — Dashboard orchestrator                       ║
// ║ CONSART ERP                                                        ║
// ╚══════════════════════════════════════════════════════════════════════╝


// ======================================================================
// DASHBOARD IMPORTS
// ======================================================================

import { salesAnalyticsDashboard }
  from './salesAnalytics.js?v=20261220-6';

import { salesTaxesDashboard }
  from './salesTaxes.js?v=20261220-6';
import { taxAssessmentDashboard }
  from './taxAssessment.js?v=20261220-6';
import { stockLotsExpiryDashboard }
  from './stockLotsExpiry.js?v=20261220-6';
import { stockReplenishmentDashboard }
  from './stockReplenishment.js?v=20261220-6';
import { financialOverviewDashboard, FINANCIAL_ACCESS_KEYS }
  from './financialOverview.js?v=20261220-6';
import { homeTodayPanel, watchGrid }
  from './homeToday.js?v=20261220-7';
import { setNeoTheme }
  from './neoCharts.js?v=20261220-6';
import { readCachedPrefs, loadPrefs, orderPages, openPrefsModal }
  from './dashPrefs.js?v=20261220-6';

// ======================================================================
// ACCESS / LAYOUT IMPORTS
// ======================================================================

import {
  getDashboardAccess,
  applyDashboardAccess,
} from './dashboardAccess.js?v=20261109-1';

// ======================================================================
// DASHBOARD REGISTRY
// ======================================================================

const DASHBOARDS = [

  // --------------------------------------------------------------------
  // FINANCEIRO (um card só, no mesmo layout dos outros slides).
  // Os cards antigos (dailyReceivables.js, receivablesChart.js...) ficam
  // no projeto, mas não entram mais no slide.
  // --------------------------------------------------------------------

  financialOverviewDashboard,


  // --------------------------------------------------------------------
  // ANALYTICS
  // --------------------------------------------------------------------

  salesAnalyticsDashboard,
  salesTaxesDashboard,
  taxAssessmentDashboard,


  // --------------------------------------------------------------------
  // STOCK
  // --------------------------------------------------------------------

  stockLotsExpiryDashboard,
  stockReplenishmentDashboard,
];

const DASHBOARD_PAGES = Object.freeze([
  {
    id: 'finance', // id novo: o CSS antigo do grid de cards (data-dashboard-page="financial") não se aplica mais
    title: 'Financeiro',
    description: 'Contas a pagar, contas a receber e inadimplência',
    keys: new Set([
      'financial-overview',
    ]),
  },
  {
    id: 'analytics',
    title: 'Vendas',
    description: 'Curvas ABC, lucro bruto e indicadores comerciais',
    keys: new Set([
      'sales-analytics',
    ]),
  },
  {
    id: 'taxes',
    title: 'Impostos',
    description: 'Impostos sobre as vendas: por tipo, por produto e evolução mensal',
    keys: new Set([
      'sales-taxes',
    ]),
  },
  {
    id: 'assessment',
    title: 'Apuração',
    description: 'Débito × crédito dos impostos, saldo a recolher e resultado estimado (IRPJ/CSLL)',
    keys: new Set([
      'tax-assessment',
    ]),
  },
  {
    id: 'stock',
    title: 'Estoque',
    description: 'Validade dos lotes e reposição (o que comprar)',
    keys: new Set([
      'stock-lots-expiry',
      'stock-replenishment',
    ]),
  },
]);

function getDashboardPageByKey(key) {
  return DASHBOARD_PAGES.find((page) => page.keys.has(key))?.id || 'analytics';
}

// Ícones do trilho (traço, cor do texto; o ativo fica azul).
const RAIL_ICONS = Object.freeze({
  finance: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M16 14.5h2"/><path d="M6 6l9-3 1.5 3"/></svg>',
  analytics: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
  taxes: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  assessment: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M7 21h10"/><path d="M4 7h16"/><path d="M6 7l-3 7a3 3 0 0 0 6 0z"/><path d="M18 7l-3 7a3 3 0 0 0 6 0z"/></svg>',
  stock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>',
});

function initDashboardPagination(root, userId, dashboards = [], prefs = readCachedPrefs(userId)) {
  const grid = root.querySelector('.dash-grid');
  if (!grid) return;

  root._dashboardPaginationAbort?.abort();
  const paginationAbort = new AbortController();
  const listenerOptions = { signal: paginationAbort.signal };
  root._dashboardPaginationAbort = paginationAbort;

  grid.querySelectorAll('.dash-card[data-dashboard-key]').forEach((card) => {
    card.dataset.dashboardPage = getDashboardPageByKey(card.dataset.dashboardKey);
  });

  // Só as páginas que têm cartão (acesso) e não foram ocultadas na ⚙, na ordem escolhida.
  const accessiblePages = root._accessiblePages || DASHBOARD_PAGES;
  const visibleIds = new Set([...grid.querySelectorAll('.dash-card[data-dashboard-page]')].map((card) => card.dataset.dashboardPage));
  let pages = orderPages(DASHBOARD_PAGES.filter((page) => visibleIds.has(page.id)), prefs);
  if (!pages.length) pages = [DASHBOARD_PAGES[0]];

  // Cartão "Clientes para contatar" (dashBoardAlerts.js) mora no cabeçalho do
  // carrossel; pegamos o nó antes de remover a navegação antiga para reaproveitá-lo.
  const betterDateCard = document.getElementById('alert-better-date');

  root.querySelector('.dashboard-pages-nav')?.remove();

  const navigation = document.createElement('nav');
  // Trilho de ícones à esquerda dos dashboards (sem linha de cabeçalho).
  navigation.className = 'dashboard-pages-nav is-rail';
  navigation.setAttribute('aria-label', 'Páginas do dashboard');
  navigation.innerHTML = `
    <button class="dashboard-page-arrow" type="button" data-dashboard-previous aria-label="Página anterior">‹</button>
    <div class="dashboard-page-heading" aria-live="polite">
      <strong data-dashboard-page-title></strong>
      <span data-dashboard-page-description></span>
    </div>
    <div class="dashboard-page-dots" role="tablist" aria-label="Selecionar página">
      ${pages.map((page, index) => `
        <button type="button" class="dashboard-page-dot" role="tab"
          data-dashboard-page-index="${index}" aria-label="${page.title}" title="${page.title}">${RAIL_ICONS[page.id] || ''}</button>
      `).join('')}
    </div>
    <span class="dashboard-page-counter" data-dashboard-page-counter></span>
    <button class="dashboard-page-arrow" type="button" data-dashboard-next aria-label="Próxima página">›</button>
    <button class="dashboard-page-gear" type="button" data-dashboard-prefs title="Personalizar dashboards" aria-label="Personalizar dashboards">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
    </button>
  `;
  let railLayout = root.querySelector('.dash-rail-layout');
  if (!railLayout) {
    railLayout = document.createElement('div');
    railLayout.className = 'dash-rail-layout';
    grid.parentNode.insertBefore(railLayout, grid);
    railLayout.append(grid);
  }
  railLayout.insertBefore(navigation, grid);

  navigation.querySelector('[data-dashboard-prefs]').addEventListener('click', () => {
    openPrefsModal({
      userId,
      pages: accessiblePages,
      prefs,
      onSaved: () => window.location.reload(),
    });
  }, listenerOptions);

  // Com o painel "O que precisa de atenção hoje", o cartão vira um dos cartões dele.
  const todaySection = root.querySelector('.home-today');
  if (betterDateCard && todaySection && homeTodayPanel.adoptBetterDateCard(todaySection)) {
    // cartão já está no painel de hoje
  }
  // Sem o painel de hoje o cartão fica onde está (o trilho não tem espaço para ele).

  const storageKey = `consart.dashboard.activePage.${userId}`;
  const storedPage = localStorage.getItem(`${storageKey}.id`);
  const startId = prefs.start && prefs.start !== 'last' ? prefs.start : storedPage;
  let activeIndex = Math.max(0, pages.findIndex((page) => page.id === startId));

  const showPage = (requestedIndex) => {
    activeIndex = (requestedIndex + pages.length) % pages.length;
    const activePage = pages[activeIndex];

    grid.querySelectorAll('.dash-card[data-dashboard-page]').forEach((card) => {
      card.hidden = card.dataset.dashboardPage !== activePage.id;
    });

    navigation.querySelector('[data-dashboard-page-title]').textContent = activePage.title;
    navigation.querySelector('[data-dashboard-page-description]').textContent = activePage.description;
    navigation.querySelector('[data-dashboard-page-counter]').textContent = `${activeIndex + 1} / ${pages.length}`;
    navigation.querySelectorAll('[data-dashboard-page-index]').forEach((dot, index) => {
      const selected = index === activeIndex;
      dot.classList.toggle('is-active', selected);
      dot.setAttribute('aria-selected', String(selected));
      dot.tabIndex = selected ? 0 : -1;
    });

    root.dataset.dashboardPage = activePage.id;
    localStorage.setItem(`${storageKey}.id`, activePage.id);
    window.dispatchEvent(new Event('resize'));
  };

  navigation.querySelector('[data-dashboard-previous]').addEventListener('click', () => showPage(activeIndex - 1), listenerOptions);
  navigation.querySelector('[data-dashboard-next]').addEventListener('click', () => showPage(activeIndex + 1), listenerOptions);
  navigation.querySelectorAll('[data-dashboard-page-index]').forEach((dot) => {
    dot.addEventListener('click', () => showPage(Number(dot.dataset.dashboardPageIndex)), listenerOptions);
  });

  root.addEventListener('keydown', (event) => {
    if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'ArrowLeft') showPage(activeIndex - 1);
    if (event.key === 'ArrowRight') showPage(activeIndex + 1);
  }, listenerOptions);

  let touchStartX = null;
  root.addEventListener('touchstart', (event) => {
    touchStartX = event.changedTouches[0]?.clientX ?? null;
  }, { passive: true, signal: paginationAbort.signal });
  root.addEventListener('touchend', (event) => {
    if (touchStartX === null) return;
    const distance = (event.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
    if (Math.abs(distance) >= 60) showPage(activeIndex + (distance < 0 ? 1 : -1));
    touchStartX = null;
  }, { passive: true, signal: paginationAbort.signal });

  // Troca automática (⚙): pausa com o mouse em cima ou com foco num campo do slide.
  clearInterval(root._dashboardAutoplay);
  if (prefs.autoplay > 0 && pages.length > 1) {
    let paused = false;
    root.addEventListener('mouseenter', () => { paused = true; }, listenerOptions);
    root.addEventListener('mouseleave', () => { paused = false; }, listenerOptions);
    root._dashboardAutoplay = setInterval(() => {
      if (paused || document.hidden || root.contains(document.activeElement)) return;
      if (document.querySelector('.modal.is-open')) return;
      showPage(activeIndex + 1);
    }, prefs.autoplay * 1000);
    paginationAbort.signal.addEventListener('abort', () => clearInterval(root._dashboardAutoplay));
  }

  showPage(activeIndex);
}


// ======================================================================
// LOGGED USER
// ======================================================================

function getLoggedUserId() {
  try {

    // ------------------------------------------------------------------
    // FIRST TRY LOCAL / SESSION STORAGE
    // ------------------------------------------------------------------

    const storedValue =
      localStorage.getItem('usuarioId') ||
      localStorage.getItem('userId') ||
      sessionStorage.getItem('usuarioId') ||
      sessionStorage.getItem('userId');


    if (storedValue) {

      const storedUserId =
        Number(
          storedValue
        );


      if (
        Number.isInteger(
          storedUserId
        ) &&
        storedUserId > 0
      ) {
        return storedUserId;
      }
    }


    // ------------------------------------------------------------------
    // FALLBACK: DECODE USER ID FROM JWT
    // ------------------------------------------------------------------

    const token =
      localStorage.getItem('token') ||
      sessionStorage.getItem('token') ||
      '';


    if (!token) {

      console.warn(
        '[includeDashboard] Authentication token not found.'
      );

      return null;
    }


    const tokenParts =
      token.split('.');


    if (
      tokenParts.length < 2
    ) {

      console.warn(
        '[includeDashboard] Invalid authentication token.'
      );

      return null;
    }


    const payloadBase64 =
      tokenParts[1]
        .replace(/-/g, '+')
        .replace(/_/g, '/');


    const normalizedBase64 =
      payloadBase64.padEnd(
        payloadBase64.length +
        (
          (
            4 -
            (
              payloadBase64.length %
              4
            )
          ) %
          4
        ),
        '='
      );


    const payload =
      JSON.parse(
        atob(
          normalizedBase64
        )
      );


    const rawUserId =
      payload.userId ??
      payload.usuarioId ??
      payload.user_id ??
      payload.usuario_id ??
      payload.id ??
      null;


    const userId =
      Number(
        rawUserId
      );


    if (
      !Number.isInteger(
        userId
      ) ||
      userId <= 0
    ) {

      console.warn(
        '[includeDashboard] User ID not found in authentication token.',
        payload
      );

      return null;
    }


    return userId;

  } catch (error) {

    console.error(
      '[includeDashboard] Failed to resolve logged user ID:',
      error
    );

    return null;
  }
}


// ======================================================================
// NORMALIZE DASHBOARD ACCESS
// ======================================================================

function normalizeAllowedDashboards(
  value
) {

  if (value instanceof Set) {
    return value;
  }


  if (Array.isArray(value)) {

    return new Set(
      value
        .map((item) => {

          if (
            typeof item === 'string'
          ) {
            return item;
          }


          if (
            item &&
            typeof item === 'object'
          ) {
            return (
              item.key ??
              item.dashboard_key ??
              item.dashboardKey ??
              item.name ??
              null
            );
          }


          return null;

        })
        .filter(Boolean)
    );
  }


  if (
    value &&
    typeof value === 'object'
  ) {

    // Example:
    // {
    //   daily-sales: true,
    //   sales-analytics: true
    // }

    return new Set(
      Object.entries(value)
        .filter(
          ([, enabled]) =>
            Boolean(enabled)
        )
        .map(
          ([key]) =>
            key
        )
    );
  }


  return new Set();
}


// ======================================================================
// RENDER DASHBOARDS
// ======================================================================

function renderDashboards(
  root,
  allowedDashboards,
  prefs = null
) {

  const grid =
    root.querySelector(
      '.dash-grid'
    );


  if (!grid) {

    console.warn(
      '[includeDashboard] .dash-grid not found.'
    );

    return [];
  }


  const inheritedAccess = {
    'receivables-chart': 'daily-receivables',
    'payables-chart': 'daily-payables',
    'total-receivables': 'daily-receivables',
    'total-payables': 'daily-payables',
  };

  // Financeiro: o card único aparece se o usuário tiver qualquer um dos
  // cards antigos; dentro dele, cada parte respeita a própria permissão.
  financialOverviewDashboard.allowed = allowedDashboards;
  if (FINANCIAL_ACCESS_KEYS.some((key) => allowedDashboards.has(key))) {
    allowedDashboards.add('financial-overview');
  }

  let authorizedDashboards =
    DASHBOARDS.filter((dashboard) => {
      const parentKey = inheritedAccess[dashboard.key];
      return allowedDashboards.has(dashboard.key) ||
        (parentKey && allowedDashboards.has(parentKey));
    });


  // Páginas que o usuário tem acesso (aparecem na ⚙) e as que ele deixou ligadas.
  const accessibleIds = new Set(authorizedDashboards.map((dashboard) => getDashboardPageByKey(dashboard.key)));
  root._accessiblePages = DASHBOARD_PAGES.filter((page) => accessibleIds.has(page.id));
  const hidden = new Set(prefs?.hidden || []);
  const shown = authorizedDashboards.filter((dashboard) => !hidden.has(getDashboardPageByKey(dashboard.key)));
  if (shown.length) authorizedDashboards = shown;

  grid.innerHTML =
    authorizedDashboards
      .map(
        (dashboard) =>
          dashboard.render()
      )
      .join('');


  return authorizedDashboards;
}


// ======================================================================
// LOAD ONLY AUTHORIZED DASHBOARDS
// ======================================================================

async function loadAuthorizedDashboards(
  root,
  authorizedDashboards
) {

  if (
    !Array.isArray(
      authorizedDashboards
    )
  ) {

    console.warn(
      '[includeDashboard] authorizedDashboards must be an array.',
      authorizedDashboards
    );

    return;
  }


  const tasks =
    authorizedDashboards.map(
      async (dashboard) => {

        try {

          if (
            typeof dashboard?.load !==
            'function'
          ) {

            console.warn(
              `[includeDashboard] Dashboard "${dashboard?.key}" has no load() function.`
            );

            return;
          }


          await dashboard.load(
            root
          );

        } catch (error) {

          console.error(
            `[includeDashboard] Failed to load dashboard "${dashboard?.key}":`,
            error
          );

        }
      }
    );


  await Promise.all(
    tasks
  );
}


// ======================================================================
// INIT
// ======================================================================

async function initIncludeDashboard() {

  const root =
    document.getElementById(
      'includeDashBoard'
    );


  if (!root) {

    console.warn(
      '[includeDashboard] #includeDashBoard not found.'
    );

    return;
  }


  // --------------------------------------------------------------------
  // PROTECT AGAINST DOUBLE INITIALIZATION
  // --------------------------------------------------------------------

  if (
    root.dataset.dashboardInitializing ===
    '1'
  ) {
    return;
  }


  root.dataset.dashboardInitializing =
    '1';


  /*
   * Keep everything invisible until:
   *
   * 1. User is identified
   * 2. Permissions are loaded
   * 3. Authorized cards are rendered
   * 4. Dashboard data is loaded
   * 5. Layout is initialized
   */

  root.hidden =
    true;


  try {

    // ------------------------------------------------------------------
    // LOGGED USER
    // ------------------------------------------------------------------

    const userId =
      getLoggedUserId();


    if (!userId) {

      console.warn(
        '[includeDashboard] Logged user ID not found.'
      );

      return;
    }


    console.log(
      '[includeDashboard] Logged user ID:',
      userId
    );


    // ------------------------------------------------------------------
    // GET DASHBOARD ACCESS
    // ------------------------------------------------------------------

    const dashboardAccessResponse =
      await getDashboardAccess(
        userId
      );


    /*
     * Protect includeDashboard.js even if dashboardAccess.js
     * returns Array/Object instead of Set.
     */

    const allowedDashboards =
      normalizeAllowedDashboards(
        dashboardAccessResponse
      );

    // Financial charts inherit the permission of their related summary.
    // This keeps existing dashboard-access records backward compatible.
    if (allowedDashboards.has('daily-receivables')) {
      allowedDashboards.add('receivables-chart');
    }

    if (allowedDashboards.has('daily-payables')) {
      allowedDashboards.add('payables-chart');
    }

    // Impostos/Apuração e Estoque herdam do sales-analytics só enquanto o
    // usuário não tiver permissão própria gravada (resolveDashboardAccess).


    console.log(
      '[includeDashboard] Raw dashboard access:',
      dashboardAccessResponse
    );


    console.log(
      '[includeDashboard] Allowed dashboards:',
      [...allowedDashboards]
    );


    // ------------------------------------------------------------------
    // RENDER ONLY AUTHORIZED DASHBOARDS
    // ------------------------------------------------------------------

    // Visual e slides escolhidos na ⚙ (cópia do navegador primeiro, depois o banco).
    const prefs = await loadPrefs(userId);
    setNeoTheme(prefs.theme);
    root.classList.toggle('neo-dark', prefs.theme === 'dark');
    root.classList.toggle('neo-clean', prefs.theme !== 'dark');
    root.classList.add('neo');

    const authorizedDashboards =
      renderDashboards(
        root,
        allowedDashboards,
        prefs
      );


    console.log(
      '[includeDashboard] Authorized dashboard modules:',
      authorizedDashboards.map(
        (dashboard) =>
          dashboard.key
      )
    );


    // ------------------------------------------------------------------
    // NO DASHBOARDS
    // ------------------------------------------------------------------

    if (
      !authorizedDashboards.length
    ) {

      console.log(
        '[includeDashboard] User has no dashboards enabled.'
      );


      root.hidden =
        true;


      root.dataset.dashboardInitialized =
        '1';


      return;
    }


    // ------------------------------------------------------------------
    // APPLY ACCESS
    // ------------------------------------------------------------------

    /*
     * Unauthorized dashboards were not rendered.
     *
     * Keep this call for compatibility with dashboardAccess.js
     * in case it also controls child elements/buttons.
     */

    if (
      typeof applyDashboardAccess ===
      'function'
    ) {

      applyDashboardAccess(
        root,
        allowedDashboards
      );
    }


    // ------------------------------------------------------------------
    // LOAD AUTHORIZED DASHBOARD DATA
    // ------------------------------------------------------------------

    /*
     * IMPORTANT:
     *
     * authorizedDashboards = Array of dashboard modules
     *
     * Example:
     *
     * [
     *   dailyReceivablesDashboard,
     *   receivablesChartDashboard,
     *   salesAnalyticsDashboard
     * ]
     *
     * Therefore loadAuthorizedDashboards() receives this ARRAY.
     */

    // Painel "O que precisa de atenção hoje" (acima do carrossel).
    homeTodayPanel.mount(root, allowedDashboards);

    await Promise.all([
      loadAuthorizedDashboards(
        root,
        authorizedDashboards
      ),
      homeTodayPanel.load(root).catch((error) => {
        console.error('[includeDashboard] Failed to load home today panel:', error);
      }),
    ]);

    initDashboardPagination(root, userId, authorizedDashboards, prefs);

    // Números grandes dos slides: colunas equilibradas pela largura (4 → 2+2).
    root.querySelectorAll('.fin2__kpis').forEach((grid) => watchGrid(grid, 210));

    // ------------------------------------------------------------------
    // SHOW DASHBOARD
    // ------------------------------------------------------------------

    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(resolve);
      });
    });

    root.classList.remove('dashboard-is-loading');
    root.classList.add('dashboard-is-ready');
    root.setAttribute('aria-busy', 'false');

    window.dispatchEvent(new Event('resize'));


    // ------------------------------------------------------------------
    // MARK AS INITIALIZED
    // ------------------------------------------------------------------

    root.dataset.dashboardInitialized =
      '1';


    console.log(
      '[includeDashboard] Dashboard initialization completed.'
    );

  } catch (error) {

    console.error(
      '[includeDashboard] Initialization failed:',
      error
    );


    root.hidden =
      true;

  } finally {

    delete root.dataset
      .dashboardInitializing;

  }
}


// ======================================================================
// MANUAL RELOAD
// ======================================================================

async function reloadIncludeDashboard() {

  const root =
    document.getElementById(
      'includeDashBoard'
    );


  if (!root) {
    return;
  }


  // --------------------------------------------------------------------
  // RESET STATE
  // --------------------------------------------------------------------

  delete root.dataset
    .dashboardInitialized;


  delete root.dataset
    .dashboardInitializing;


  // --------------------------------------------------------------------
  // CLEAR OLD DASHBOARD CONTENT BEFORE RELOAD
  // --------------------------------------------------------------------

  const grid =
    root.querySelector(
      '.dash-grid'
    );


  if (grid) {
    grid.innerHTML =
      '';
  }


  // --------------------------------------------------------------------
  // INITIALIZE AGAIN
  // --------------------------------------------------------------------

  await initIncludeDashboard();
}


// ======================================================================
// BOOT
// ======================================================================

if (
  document.readyState ===
  'loading'
) {

  document.addEventListener(
    'DOMContentLoaded',
    initIncludeDashboard,
    {
      once: true,
    }
  );

} else {

  initIncludeDashboard();

}


// ======================================================================
// GLOBAL HELPERS
// ======================================================================

window.initIncludeDashboard =
  initIncludeDashboard;


window.reloadIncludeDashboard =
  reloadIncludeDashboard;
