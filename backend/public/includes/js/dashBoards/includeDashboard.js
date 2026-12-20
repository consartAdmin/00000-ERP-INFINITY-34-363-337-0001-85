// ╔══════════════════════════════════════════════════════════════════════╗
// ║ includeDashboard.js — Dashboard orchestrator                       ║
// ║ CONSART ERP                                                        ║
// ╚══════════════════════════════════════════════════════════════════════╝


// ======================================================================
// DASHBOARD IMPORTS
// ======================================================================

import { salesAnalyticsDashboard }
  from './salesAnalytics.js?v=20261108-1';

import { salesTaxesDashboard }
  from './salesTaxes.js?v=20261220-3';
import { taxAssessmentDashboard }
  from './taxAssessment.js?v=20261220-3';
import { stockLotsExpiryDashboard }
  from './stockLotsExpiry.js?v=20261220-3';
import { stockReplenishmentDashboard }
  from './stockReplenishment.js?v=20261220-3';
import { financialOverviewDashboard, FINANCIAL_ACCESS_KEYS }
  from './financialOverview.js?v=20261220-3';
import { homeTodayPanel, watchGrid }
  from './homeToday.js?v=20261220-3';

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

function initDashboardPagination(root, userId, dashboards = []) {
  const grid = root.querySelector('.dash-grid');
  if (!grid) return;

  root._dashboardPaginationAbort?.abort();
  const paginationAbort = new AbortController();
  const listenerOptions = { signal: paginationAbort.signal };
  root._dashboardPaginationAbort = paginationAbort;

  grid.querySelectorAll('.dash-card[data-dashboard-key]').forEach((card) => {
    card.dataset.dashboardPage = getDashboardPageByKey(card.dataset.dashboardKey);
  });

  // Cartão "Clientes para contatar" (dashBoardAlerts.js) mora no cabeçalho do
  // carrossel; pegamos o nó antes de remover a navegação antiga para reaproveitá-lo.
  const betterDateCard = document.getElementById('alert-better-date');

  root.querySelector('.dashboard-pages-nav')?.remove();

  const navigation = document.createElement('nav');
  navigation.className = 'dashboard-pages-nav';
  navigation.setAttribute('aria-label', 'Páginas do dashboard');
  navigation.innerHTML = `
    <button class="dashboard-page-arrow" type="button" data-dashboard-previous aria-label="Página anterior">‹</button>
    <div class="dashboard-page-heading" aria-live="polite">
      <strong data-dashboard-page-title></strong>
      <span data-dashboard-page-description></span>
    </div>
    <div class="dashboard-page-dots" role="tablist" aria-label="Selecionar página">
      ${DASHBOARD_PAGES.map((page, index) => `
        <button type="button" class="dashboard-page-dot" role="tab"
          data-dashboard-page-index="${index}" aria-label="${page.title}"></button>
      `).join('')}
    </div>
    <span class="dashboard-page-counter" data-dashboard-page-counter></span>
    <button class="dashboard-page-arrow" type="button" data-dashboard-next aria-label="Próxima página">›</button>
  `;
  root.insertBefore(navigation, grid);

  // Com o painel "O que precisa de atenção hoje", o cartão vira um dos cartões dele.
  const todaySection = root.querySelector('.home-today');
  if (betterDateCard && todaySection && homeTodayPanel.adoptBetterDateCard(todaySection)) {
    // cartão já está no painel de hoje
  } else if (betterDateCard) {
    const alertsRow = betterDateCard.closest('.dashboard-alerts-row');
    betterDateCard.classList.add('is-compact');
    navigation.classList.add('has-alert');
    navigation.insertBefore(betterDateCard, navigation.querySelector('.dashboard-page-dots'));
    if (alertsRow && !alertsRow.querySelector('.dashboard-alert-card')) alertsRow.hidden = true;
  }

  const storageKey = `consart.dashboard.activePage.${userId}`;
  let activeIndex = Number(localStorage.getItem(storageKey));
  if (!Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= DASHBOARD_PAGES.length) {
    activeIndex = 0;
  }

  const showPage = (requestedIndex) => {
    activeIndex = (requestedIndex + DASHBOARD_PAGES.length) % DASHBOARD_PAGES.length;
    const activePage = DASHBOARD_PAGES[activeIndex];

    grid.querySelectorAll('.dash-card[data-dashboard-page]').forEach((card) => {
      card.hidden = card.dataset.dashboardPage !== activePage.id;
    });

    navigation.querySelector('[data-dashboard-page-title]').textContent = activePage.title;
    navigation.querySelector('[data-dashboard-page-description]').textContent = activePage.description;
    navigation.querySelector('[data-dashboard-page-counter]').textContent = `${activeIndex + 1} / ${DASHBOARD_PAGES.length}`;
    navigation.querySelectorAll('[data-dashboard-page-index]').forEach((dot, index) => {
      const selected = index === activeIndex;
      dot.classList.toggle('is-active', selected);
      dot.setAttribute('aria-selected', String(selected));
      dot.tabIndex = selected ? 0 : -1;
    });

    root.dataset.dashboardPage = activePage.id;
    localStorage.setItem(storageKey, String(activeIndex));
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
  allowedDashboards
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

  const authorizedDashboards =
    DASHBOARDS.filter((dashboard) => {
      const parentKey = inheritedAccess[dashboard.key];
      return allowedDashboards.has(dashboard.key) ||
        (parentKey && allowedDashboards.has(parentKey));
    });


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

    const authorizedDashboards =
      renderDashboards(
        root,
        allowedDashboards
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

    initDashboardPagination(root, userId, authorizedDashboards);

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
