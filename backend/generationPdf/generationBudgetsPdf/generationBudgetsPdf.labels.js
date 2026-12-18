// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationBudgetsPdf.labels.js — Títulos do PDF do orçamento          ║
// ║ Orçamento finalizado como VENDA DIRETA vira comprovante sem valor     ║
// ║ fiscal (mesmo layout, outros títulos).                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

export const DIRECT_SALE_STATUS = 'VENDA_DIRETA';

export function isDirectSaleBudget(budget = {}) {
    return String(budget?.status ?? '').trim().toUpperCase() === DIRECT_SALE_STATUS;
}

export function budgetPdfLabels(budget = {}) {
    if (isDirectSaleBudget(budget)) {
        return {
            directSale: true,
            title: 'VENDA DIRETA Nº',
            shortTitle: 'Venda Direta',
            section: 'DADOS DA VENDA',
            total: 'TOTAL DA VENDA',
            notice: budget?.direct_sale_preview
                ? 'PRÉVIA — VENDA NÃO FINALIZADA · DOCUMENTO SEM VALOR FISCAL'
                : 'DOCUMENTO SEM VALOR FISCAL — NÃO É NOTA FISCAL',
        };
    }

    return {
        directSale: false,
        title: 'ORÇAMENTO Nº',
        shortTitle: 'Orçamento',
        section: 'DADOS DO ORÇAMENTO',
        total: 'TOTAL DO ORÇAMENTO',
        notice: '',
    };
}
