// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationBudgetsPdf.templates.js — Modelos do PDF do orçamento       ║
// ║ Fonte única dos códigos aceitos em Parâmetros globais > PDF.          ║
// ║ A tela usa os mesmos códigos em public/budgets/js/budgets.pdfModels.js║
// ╚══════════════════════════════════════════════════════════════════════╝

// Com ou sem imagens quem decide é a funcionalidade BUDGET_PDF_TEMPLATE
// (tela Funcionalidades). STANDARD = o PDF que já existia para cada caso.
export const STANDARD_MODEL = 'STANDARD';

export const MODEL_TEMPLATES = Object.freeze([
    'BLACK_BAR',
    'SIDE_COLUMN',
    'LARGE_PHOTOS',
    'PRODUCT_CARDS',
    'LANDSCAPE',
    'LEFT_TITLES',
    'PROPOSAL',
    'TOTAL_ON_TOP',
    'BLACK_TITLES',
    'APPROVAL_SLIP',
]);

export const BUDGET_PDF_MODELS = Object.freeze([STANDARD_MODEL, ...MODEL_TEMPLATES]);

// Modelos que só fazem sentido com imagens.
const NEEDS_IMAGES = Object.freeze(['LARGE_PHOTOS']);

// Modelo desenhado de fato; null = PDF padrão da funcionalidade.
export function applicableModel(model, withImages) {
    if (!MODEL_TEMPLATES.includes(model)) return null;
    return withImages || !NEEDS_IMAGES.includes(model) ? model : null;
}

// Modelo desenhado para uma única orientação ignora a opção retrato/paisagem.
export const FIXED_ORIENTATION = Object.freeze({
    LANDSCAPE: 'landscape',
});
