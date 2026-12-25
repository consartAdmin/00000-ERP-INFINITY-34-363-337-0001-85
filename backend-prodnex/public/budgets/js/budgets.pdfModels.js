// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.pdfModels.js — Modelo do PDF do orçamento (engrenagem)        ║
// ║ Com ou sem imagens vem da tela Funcionalidades; aqui só aparecem os   ║
// ║ modelos dessa configuração. Os códigos são os de                      ║
// ║ generationBudgetsPdf.templates.js (backend).                          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';
import { $, budgetSettings } from './budgets.core.js';

// fixed: o modelo só existe nessa orientação (o Padrão é deitado com imagens
// e em pé sem imagens). needsImages: some no PDF sem imagens.
const MODELS = Object.freeze([
  {
    code: 'STANDARD',
    name: 'Padrão',
    hint: 'Modelo padrão do sistema',
    fixed: () => (withImages() ? 'landscape' : 'portrait'),
  },
  { code: 'BLACK_BAR', name: 'Barra preta', hint: 'Número do orçamento em destaque' },
  { code: 'SIDE_COLUMN', name: 'Coluna lateral', hint: 'Empresa e cliente ao lado' },
  { code: 'LARGE_PHOTOS', name: 'Fotos grandes', hint: 'Menos produtos por folha', needsImages: true },
  { code: 'PRODUCT_CARDS', name: 'Produtos em cartões', hint: 'Um cartão para cada produto' },
  { code: 'LANDSCAPE', name: 'Folha deitada', hint: 'Empresa, cliente e número lado a lado', fixed: () => 'landscape' },
  { code: 'LEFT_TITLES', name: 'Títulos à esquerda', hint: 'Seções em uma coluna cinza' },
  { code: 'PROPOSAL', name: 'Proposta comercial', hint: 'Escrito como uma carta' },
  { code: 'TOTAL_ON_TOP', name: 'Total no topo', hint: 'Cliente e total juntos no início' },
  { code: 'BLACK_TITLES', name: 'Títulos em faixa preta', hint: 'Seções bem separadas' },
  { code: 'APPROVAL_SLIP', name: 'Canhoto de aprovação', hint: 'O cliente marca, assina e devolve' },
]);

// Escolha em andamento na janela; só vale depois de Aplicar.
const draft = { model: 'STANDARD', orientation: 'portrait' };

const withImages = () => budgetSettings.budget_pdf_with_images === true;
const availableModels = () => MODELS.filter((model) => withImages() || !model.needsImages);
const imageOf = (code) => `./img/pdf-models/${withImages() ? 'with-images' : 'without-images'}/${draft.orientation}/${code}.webp`;

const fixedOrientation = (code) => MODELS.find((model) => model.code === code)?.fixed?.();

export const selectedBudgetPdfModel = () => $('#settingBudgetPdfModel')?.value || undefined;

// Modelo de orientação única trava o campo retrato/paisagem.
function syncOrientation() {
  const orientation = $('#settingBudgetPdfOrientation');
  if (!orientation) return;
  const fixed = fixedOrientation(selectedBudgetPdfModel());
  if (fixed) orientation.value = fixed;
  orientation.disabled = !!fixed;
  orientation.title = fixed ? 'O modelo escolhido tem orientação própria.' : '';
}

function markDraft() {
  const cards = [...document.querySelectorAll('#pdfModelsGrid [data-model]')];
  cards.forEach((item) => {
    const selected = item.dataset.model === draft.model;
    item.classList.toggle('is-selected', selected);
    item.querySelector('.pdf-model-card__pick').setAttribute('aria-pressed', String(selected));
  });
  // Modelo só paisagem não aparece em Retrato: sem cartão marcado, nada a aplicar.
  const apply = $('#btnApplyPdfModel');
  if (apply) apply.disabled = !cards.some((item) => item.dataset.model === draft.model);
}

function showOrientation(orientation) {
  draft.orientation = orientation;
  document.querySelectorAll('#pdfModelsTabs [data-orientation]').forEach((tab) => {
    const active = tab.dataset.orientation === orientation;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  const grid = $('#pdfModelsGrid');
  grid.classList.toggle('is-landscape', orientation === 'landscape');
  grid.replaceChildren(...availableModels()
    .filter((model) => [undefined, orientation].includes(model.fixed?.()))
    .map(buildCard));
  markDraft();
}

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function buildCard({ code, name, hint }) {
  const card = element('div', 'pdf-model-card');
  card.dataset.model = code;

  const pick = element('button', 'pdf-model-card__pick');
  pick.type = 'button';
  const image = element('img');
  image.src = imageOf(code);
  image.alt = '';
  image.loading = 'lazy';
  pick.append(image, element('strong', '', name), element('small', '', hint));

  const zoom = element('a', 'pdf-model-card__zoom', 'Ampliar');
  zoom.href = imageOf(code);
  zoom.target = '_blank';
  zoom.rel = 'noopener';
  zoom.setAttribute('aria-label', `Ampliar o modelo ${name}`);

  card.append(pick, zoom);
  return card;
}

export function fillBudgetPdfModel() {
  const select = $('#settingBudgetPdfModel');
  if (!select) return;

  const models = availableModels();
  select.replaceChildren(...models.map((model) => new Option(model.name, model.code)));
  const saved = budgetSettings.budget_pdf_model;
  select.value = models.some((model) => model.code === saved) ? saved : 'STANDARD';
  syncOrientation();

  const label = withImages() ? 'com imagens' : 'sem imagens';
  const hint = $('#budgetPdfImagesHint');
  if (hint) hint.textContent = `PDF ${label}`;
  const tag = $('#pdfModelsTag');
  if (tag) tag.textContent = label;
}

export function initBudgetPdfModels() {
  const select = $('#settingBudgetPdfModel');
  const grid = $('#pdfModelsGrid');
  const orientation = $('#settingBudgetPdfOrientation');
  if (!select || !grid) return;

  select.addEventListener('change', syncOrientation);

  $('#btnBudgetPdfModels')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    draft.model = selectedBudgetPdfModel() || 'STANDARD';
    showOrientation(fixedOrientation(draft.model) || orientation?.value || 'portrait');
    Modal.open('pdfModelsModal');
  });

  grid.addEventListener('click', (ev) => {
    const card = ev.target.closest('.pdf-model-card__pick')?.closest('[data-model]');
    if (!card) return;
    draft.model = card.dataset.model;
    markDraft();
  });

  $('#pdfModelsTabs')?.addEventListener('click', (ev) => {
    const tab = ev.target.closest('[data-orientation]');
    if (tab) showOrientation(tab.dataset.orientation);
  });

  $('#btnApplyPdfModel')?.addEventListener('click', () => {
    select.value = draft.model;
    if (orientation) orientation.value = draft.orientation;
    syncOrientation();
    Modal.close('pdfModelsModal');
  });
}
