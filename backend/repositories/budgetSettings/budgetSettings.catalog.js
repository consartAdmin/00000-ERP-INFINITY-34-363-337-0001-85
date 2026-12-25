// ╔══════════════════════════════════════════════════════════════════════╗
// ║ catalog_schema.budgetSettings.js — Catálogo da tabela budgetSettings ║
// ║ CONSART ERP | PostgreSQL | ESM                                       ║
// ╚══════════════════════════════════════════════════════════════════════╝
//
import { BUDGET_PDF_MODELS } from '../../generationPdf/generationBudgetsPdf/generationBudgetsPdf.templates.js';

// Fonte única da estrutura de public."budgetSettings" (tabela singleton:
// sempre existe no máximo uma linha, com setting_id = 1).

export const TABLE = Object.freeze({
    schema: 'public',
    name: 'budgetSettings',
    qualifiedName: 'public."budgetSettings"',
});

export const SETTINGS_ID = 1;

export const OUT_OF_STOCK_MODES = Object.freeze(['BLOCK', 'PASSWORD', 'ALLOW']);

// Formato do PDF de separação do orçamento: A4 (paisagem) ou bobina 80 mm.
export const SEPARATION_PDF_FORMATS = Object.freeze(['A4', 'BOBINA_80']);
export const BUDGET_PDF_ORIENTATIONS = Object.freeze(['portrait', 'landscape']);
// Tabela de preços do cliente no orçamento: só o vínculo (travado), vínculo editável ou manual.
export const PRICE_TABLE_MODES = Object.freeze(['LINK_ONLY', 'LINK_EDITABLE', 'MANUAL']);
// Origem da comissão dos vendedores (Comissões por NF-e): Cadastro de Comissões,
// cadastro do vendedor ou Cadastro de Comissões com o vendedor como reserva.
export const COMMISSION_SOURCES = Object.freeze(['PRICE_COMMISSIONS', 'SELLER', 'PRICE_THEN_SELLER']);

export const MAX_DISCOUNT_PERCENT_RANGE = Object.freeze({ min: 0, max: 100 });

export const UPDATED_BY_MAX_LENGTH = 100;

export const COLUMNS = Object.freeze({
    setting_id: Object.freeze({
        type: 'smallint',
        nullable: false,
        default: SETTINGS_ID,
        primaryKey: true,
    }),
    allow_out_of_stock: Object.freeze({
        type: 'boolean',
        nullable: false,
        default: false,
    }),
    require_stock_lot: Object.freeze({
        type: 'boolean',
        nullable: false,
        default: false,
    }),
    allow_manual_unit_price: Object.freeze({
        type: 'boolean',
        nullable: false,
        default: true,
    }),
    max_discount_percent: Object.freeze({
        type: 'numeric',
        precision: 5,
        scale: 2,
        nullable: false,
        default: 100,
        min: MAX_DISCOUNT_PERCENT_RANGE.min,
        max: MAX_DISCOUNT_PERCENT_RANGE.max,
    }),
    updated_at: Object.freeze({
        type: 'timestamp with time zone',
        nullable: false,
        default: 'now()',
        defaultIsExpression: true,
    }),
    updated_by: Object.freeze({
        type: 'character varying',
        maxLength: UPDATED_BY_MAX_LENGTH,
        nullable: true,
        default: null,
    }),
    out_of_stock_mode: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'BLOCK',
        enum: OUT_OF_STOCK_MODES,
    }),
    separation_pdf_format: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'A4',
        enum: SEPARATION_PDF_FORMATS,
    }),
    // Padrões aplicados ao abrir um NOVO orçamento (NULL = regra antiga).
    default_operation_type_id: Object.freeze({
        type: 'integer',
        nullable: true,
        default: null,
    }),
    default_payment_method_id: Object.freeze({
        type: 'integer',
        nullable: true,
        default: null,
    }),
    default_bank_account_id: Object.freeze({
        type: 'integer',
        nullable: true,
        default: null,
    }),
    // Parâmetros de impressão do PDF de separação, por formato (A4 / BOBINA_80).
    separation_print_settings: Object.freeze({
        type: 'jsonb',
        nullable: false,
        default: '{}',
    }),
    // Ticket da Venda Direta: formato (A4 / BOBINA_80) e parâmetros de impressão.
    direct_sale_ticket_format: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'BOBINA_80',
    }),
    direct_sale_print_settings: Object.freeze({
        type: 'jsonb',
        nullable: false,
        default: '{}',
    }),
    // Orientação da folha A4 do PDF principal do orçamento (portrait/landscape).
    budget_pdf_orientation: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'portrait',
        enum: BUDGET_PDF_ORIENTATIONS,
    }),
    // Modelo do PDF do orçamento. Com ou sem imagens vem de Funcionalidades (BUDGET_PDF_TEMPLATE).
    budget_pdf_model: Object.freeze({
        type: 'character varying',
        maxLength: 30,
        nullable: false,
        default: 'STANDARD',
        enum: BUDGET_PDF_MODELS,
    }),
    // Como a tabela de preços do cliente entra no orçamento.
    price_table_mode: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'LINK_ONLY',
        enum: PRICE_TABLE_MODES,
    }),
    // Origem da comissão dos vendedores (Comissões por NF-e).
    commission_source: Object.freeze({
        type: 'character varying',
        maxLength: 20,
        nullable: false,
        default: 'PRICE_COMMISSIONS',
        enum: COMMISSION_SOURCES,
    }),
    // Financeiro por operação: plano de contas, tipo de documento e banco dos
    // títulos do Contas a Receber (Venda Direta, NF-e padrão e por operação).
    receivable_by_operation: Object.freeze({
        type: 'jsonb',
        nullable: false,
        default: '{}',
    }),
});

// Ordem física das colunas na tabela.
export const COLUMN_NAMES = Object.freeze(Object.keys(COLUMNS));

// Valores padrão para as colunas de dados (sem expressões SQL como now()).
export const DEFAULTS = Object.freeze({
    setting_id: SETTINGS_ID,
    allow_out_of_stock: false,
    require_stock_lot: false,
    allow_manual_unit_price: true,
    max_discount_percent: 100,
    updated_by: null,
    out_of_stock_mode: 'BLOCK',
    separation_pdf_format: 'A4',
    default_operation_type_id: null,
    default_payment_method_id: null,
    default_bank_account_id: null,
    separation_print_settings: {},
    direct_sale_ticket_format: 'BOBINA_80',
    direct_sale_print_settings: {},
    budget_pdf_orientation: 'portrait',
    budget_pdf_model: 'STANDARD',
    price_table_mode: 'LINK_ONLY',
    commission_source: 'PRICE_COMMISSIONS',
    receivable_by_operation: {},
});

export const CONSTRAINTS = Object.freeze({
    primaryKey: Object.freeze({
        name: 'budgetSettings_pkey',
        columns: Object.freeze(['setting_id']),
        method: 'btree',
    }),
    checks: Object.freeze([
        Object.freeze({
            name: 'budgetSettings_max_discount_percent_check',
            column: 'max_discount_percent',
            expression: 'max_discount_percent >= 0::numeric AND max_discount_percent <= 100::numeric',
        }),
        Object.freeze({
            name: 'budgetSettings_setting_id_check',
            column: 'setting_id',
            expression: 'setting_id = 1',
        }),
        Object.freeze({
            name: 'budget_settings_out_of_stock_mode_check',
            column: 'out_of_stock_mode',
            expression: "out_of_stock_mode::text = ANY (ARRAY['BLOCK', 'PASSWORD', 'ALLOW']::text[])",
        }),
    ]),
});

export const DDL = `
CREATE TABLE IF NOT EXISTS public."budgetSettings" (
  setting_id              smallint                 NOT NULL DEFAULT 1,
  allow_out_of_stock      boolean                  NOT NULL DEFAULT false,
  require_stock_lot       boolean                  NOT NULL DEFAULT false,
  allow_manual_unit_price boolean                  NOT NULL DEFAULT true,
  max_discount_percent    numeric(5,2)             NOT NULL DEFAULT 100,
  updated_at              timestamp with time zone NOT NULL DEFAULT now(),
  updated_by              character varying(100),
  out_of_stock_mode       character varying(20)    NOT NULL DEFAULT 'BLOCK'::character varying,
  separation_pdf_format   character varying(20)    NOT NULL DEFAULT 'A4'::character varying,
  default_operation_type_id integer,
  default_payment_method_id integer,
  default_bank_account_id   integer,
  separation_print_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  direct_sale_ticket_format character varying(20) NOT NULL DEFAULT 'BOBINA_80'::character varying,
  direct_sale_print_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  budget_pdf_orientation character varying(20) NOT NULL DEFAULT 'portrait'::character varying,
  budget_pdf_model character varying(30) NOT NULL DEFAULT 'STANDARD'::character varying,
  price_table_mode character varying(20) NOT NULL DEFAULT 'LINK_ONLY'::character varying,
  commission_source character varying(20) NOT NULL DEFAULT 'PRICE_COMMISSIONS'::character varying,
  receivable_by_operation jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT "budgetSettings_pkey" PRIMARY KEY (setting_id),
  CONSTRAINT "budgetSettings_max_discount_percent_check"
    CHECK (max_discount_percent >= 0::numeric AND max_discount_percent <= 100::numeric),
  CONSTRAINT "budgetSettings_setting_id_check"
    CHECK (setting_id = 1),
  CONSTRAINT budget_settings_out_of_stock_mode_check
    CHECK (out_of_stock_mode::text = ANY (ARRAY['BLOCK'::character varying, 'PASSWORD'::character varying, 'ALLOW'::character varying]::text[]))
);
`.trim();

// Migrações idempotentes para bancos criados antes de cada coluna existir.
export const MIGRATIONS = Object.freeze([
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS separation_pdf_format character varying(20) NOT NULL DEFAULT 'A4'`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS default_operation_type_id integer`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS default_payment_method_id integer`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS default_bank_account_id integer`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS separation_print_settings jsonb NOT NULL DEFAULT '{}'::jsonb`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS direct_sale_ticket_format character varying(20) NOT NULL DEFAULT 'BOBINA_80'`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS direct_sale_print_settings jsonb NOT NULL DEFAULT '{}'::jsonb`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS budget_pdf_orientation character varying(20) NOT NULL DEFAULT 'portrait'`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS budget_pdf_model character varying(30) NOT NULL DEFAULT 'STANDARD'`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS price_table_mode character varying(20) NOT NULL DEFAULT 'LINK_ONLY'`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS receivable_by_operation jsonb NOT NULL DEFAULT '{}'::jsonb`,
    `ALTER TABLE public."budgetSettings"
       ADD COLUMN IF NOT EXISTS commission_source character varying(20) NOT NULL DEFAULT 'PRICE_COMMISSIONS'`,
]);

export default {
    TABLE,
    SETTINGS_ID,
    OUT_OF_STOCK_MODES,
    SEPARATION_PDF_FORMATS,
    BUDGET_PDF_ORIENTATIONS,
    PRICE_TABLE_MODES,
    COMMISSION_SOURCES,
    MAX_DISCOUNT_PERCENT_RANGE,
    UPDATED_BY_MAX_LENGTH,
    COLUMNS,
    COLUMN_NAMES,
    DEFAULTS,
    CONSTRAINTS,
    DDL,
    MIGRATIONS,
};
