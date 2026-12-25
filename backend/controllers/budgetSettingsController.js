// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetSettingsController.js — Parâmetros globais dos Orçamentos    ║
// ║ CONSART ERP | Express | ESM                                        ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import * as api from '../repositories/budgetSettings/budgetSettings.index.js';
import { defaultSeparationPrintSettings } from '../services/separationPrintSettings.js';
import { BUDGET_PDF_TEMPLATES, resolveBudgetPdfTemplate } from '../generationPdf/generationBudgetsPdf/generationBudgetsPdf.manager.js';
import { defaultDirectSalePrintSettings } from '../services/directSaleTicketSettings.js';

const VALID_MODES = new Set(['BLOCK', 'PASSWORD', 'ALLOW']);

function normalizeAccess(value) {
    return String(value ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase();
}

function getAuthenticatedUser(req) {
    return req?.user?.payload || req?.user || req?.auth || {};
}

function isAdministrator(req) {
    const user = getAuthenticatedUser(req);

    const roleCandidates = [
        req?.user?.access_level,
        req?.user?.role,
        user.access_level,
        user.accessLevel,
        user.role,
        user.profile_name,
        user.perfil_nome,
    ].map(normalizeAccess);

    const username = normalizeAccess(
        req?.user?.name ?? user.name ?? user.username,
    );

    return roleCandidates.some((role) => [
        'ADMIN',
        'ADMINISTRATOR',
        'ADMINISTRADOR',
        'SUPERADMIN',
    ].includes(role)) || username === 'ADMIN';
}

function booleanValue(value, field) {
    if (typeof value !== 'boolean') {
        const error = new Error(`${field} deve ser booleano.`);
        error.status = 400;
        error.code = 'INVALID_BOOLEAN_SETTING';
        throw error;
    }

    return value;
}

function modeValue(value) {
    const mode = String(value || '').trim().toUpperCase();

    if (!VALID_MODES.has(mode)) {
        const error = new Error(
            'out_of_stock_mode deve ser BLOCK, PASSWORD ou ALLOW.',
        );
        error.status = 400;
        error.code = 'INVALID_OUT_OF_STOCK_MODE';
        throw error;
    }

    return mode;
}

function updatedByValue(req) {
    const user = getAuthenticatedUser(req);

    return String(
        req?.user?.name ??
        user.name ??
        user.username ??
        req?.user?.user_id ??
        user.user_id ??
        user.id ??
        'admin'
    ).trim().slice(0, 150);
}

// Com ou sem imagens: definido na tela Funcionalidades.
async function pdfWithImages() {
    try {
        const { template } = await resolveBudgetPdfTemplate();
        return template === BUDGET_PDF_TEMPLATES.WITH_IMAGES;
    } catch (error) {
        console.error('[budgetSettings] funcionalidade do PDF:', error?.message || error);
        return false;
    }
}

export function createBudgetSettingsController(db) {
    if (!db?.query) {
        throw new TypeError('A conexão com o banco de dados não foi informada.');
    }

    return {
        async get(req, res, next) {
            try {
                const settings = await api.getBudgetSettings(db);

                return res.json({
                    ...settings,
                    separation_print_defaults: defaultSeparationPrintSettings(),
                    direct_sale_print_defaults: defaultDirectSalePrintSettings(),
                    budget_pdf_with_images: await pdfWithImages(),
                    can_manage: isAdministrator(req),
                });
            } catch (error) {
                return next(error);
            }
        },

        async update(req, res, next) {
            try {
                if (!isAdministrator(req)) {
                    return res.status(403).json({
                        ok: false,
                        error: 'Somente administradores podem alterar os parâmetros.',
                        code: 'BUDGET_SETTINGS_FORBIDDEN',
                    });
                }

                const maxDiscount = Number(req.body?.max_discount_percent);

                if (
                    !Number.isFinite(maxDiscount) ||
                    maxDiscount < 0 ||
                    maxDiscount > 100
                ) {
                    return res.status(400).json({
                        ok: false,
                        error: 'O desconto máximo deve estar entre 0% e 100%.',
                        code: 'INVALID_MAX_DISCOUNT_PERCENT',
                    });
                }

                const settings = await api.updateBudgetSettings(
                    db,
                    {
                        out_of_stock_mode: modeValue(req.body?.out_of_stock_mode),
                        require_stock_lot: booleanValue(
                            req.body?.require_stock_lot,
                            'require_stock_lot',
                        ),
                        allow_manual_unit_price: booleanValue(
                            req.body?.allow_manual_unit_price,
                            'allow_manual_unit_price',
                        ),
                        max_discount_percent: maxDiscount,
                        // Opcional: ausente mantém o formato atual.
                        separation_pdf_format: req.body?.separation_pdf_format,
                        // Padrões do novo orçamento (ausente mantém; null limpa).
                        default_operation_type_id: req.body?.default_operation_type_id,
                        default_payment_method_id: req.body?.default_payment_method_id,
                        default_bank_account_id: req.body?.default_bank_account_id,
                        // Parâmetros de impressão da separação (ausente mantém).
                        separation_print_settings: req.body?.separation_print_settings,
                        // Ticket da Venda Direta (ausente mantém).
                        direct_sale_ticket_format: req.body?.direct_sale_ticket_format,
                        direct_sale_print_settings: req.body?.direct_sale_print_settings,
                        // Orientação do PDF do orçamento (ausente mantém).
                        budget_pdf_orientation: req.body?.budget_pdf_orientation,
                        // Modelo do PDF do orçamento (ausente mantém).
                        budget_pdf_model: req.body?.budget_pdf_model,
                        // Tabela de preços do cliente (ausente mantém).
                        price_table_mode: req.body?.price_table_mode,
                        // Origem da comissão dos vendedores (ausente mantém).
                        commission_source: req.body?.commission_source,
                        // Financeiro por operação (ausente mantém).
                        receivable_by_operation: req.body?.receivable_by_operation,
                    },
                    updatedByValue(req),
                );

                return res.json({
                    ...settings,
                    budget_pdf_with_images: await pdfWithImages(),
                    can_manage: true,
                });
            } catch (error) {
                return next(error);
            }
        },
    };
}

export default createBudgetSettingsController;
