// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetPdfModels.data.js — Dados usados pelos modelos do PDF           ║
// ║ Formatação, totais, pagamentos, logo e fotos dos produtos.            ║
// ╚══════════════════════════════════════════════════════════════════════╝

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Storage } from '@google-cloud/storage';
import { downloadEnterpriseLogoByUrl } from '../../../uploadBuckets/uploadBucketsEnterprise.js';
import { lineGross } from '../../../services/shared/lineTotal.js';
import { budgetPdfLabels } from '../generationBudgetsPdf.labels.js';

const storage = new Storage();

const DOWNLOAD_TIMEOUT_MS = 8000;
const PARALLEL_PHOTOS = 6;
const PHOTO_PX = 260;

const FREIGHT_MODES = {
    0: 'Emitente (vendedor)',
    1: 'Destinatário (cliente)',
    2: 'Terceiros',
    3: 'Próprio (Emitente)',
    4: 'Próprio (Destinatário)',
    9: 'Sem frete',
};

// ----------------------------------------------------------------------
// Formatação
// ----------------------------------------------------------------------
export const text = (value) => String(value ?? '').trim();
export const upper = (value) => text(value).toUpperCase();
export const first = (...values) => values.map(text).find(Boolean) || '';
const digits = (value) => text(value).replace(/\D+/g, '');
const join = (values, separator) => values.map(text).filter(Boolean).join(separator);

const num = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};

export const money = (value) => num(value).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const quantity = (value) => num(value).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

function dateBR(value) {
    if (!value) return '';
    // Colunas DATE chegam do pg como Date; ISO vem como texto.
    const iso = value instanceof Date ? value.toISOString() : text(value);
    const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

function taxIdBR(value) {
    const d = digits(value);
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return text(value);
}

function zipBR(value) {
    const d = digits(value);
    return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : text(value);
}

function phoneBR(value) {
    const d = digits(value);
    if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
    if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
    return text(value);
}

function streetLine({ type, name, number, complement }) {
    const street = [upper(type), upper(name)].filter(Boolean);
    // "RUA" + "RUA X": o tipo já vem dentro do nome em parte dos cadastros.
    const base = street.length === 2 && street[1].startsWith(`${street[0]} `)
        ? street[1]
        : street.join(' ');
    return join([join([base, upper(number)], ', '), upper(complement)], ' - ');
}

// ----------------------------------------------------------------------
// Dados do orçamento
// ----------------------------------------------------------------------
function buildCompany(company) {
    return {
        name: upper(first(company.legalName, company.name)) || '—',
        documents: join([
            company.cnpj ? `CNPJ ${taxIdBR(company.cnpj)}` : '',
            company.stateRegistration ? `IE ${company.stateRegistration}` : '',
        ], '   '),
        address: join([
            streetLine({ name: company.streetName, number: company.streetNumber, complement: company.streetComplement }),
            upper(company.neighborhood),
        ], ' - '),
        city: join([
            join([upper(company.city), upper(company.state)], '/'),
            company.postalCode ? `CEP ${zipBR(company.postalCode)}` : '',
        ], '   '),
        contact: join([company.phone, company.email], '   '),
        footer: join([company.site, company.pdfFooter], '   ·   '),
        logoScale: Math.min(100, Math.max(40, num(company.logoPdfSize) || 100)) / 100,
    };
}

function buildCustomer(budget) {
    const street = streetLine({
        type: budget.street_type,
        name: budget.street_name,
        number: budget.street_number,
        complement: budget.address_complement,
    });
    const city = join([upper(budget.city), upper(budget.state)], ' / ');
    return {
        name: upper(budget.customer_name) || '—',
        taxId: taxIdBR(budget.customer_tax_id),
        stateRegistration: text(budget.customer_state_registration),
        street,
        neighborhood: upper(budget.neighborhood),
        city,
        zip: zipBR(budget.postal_code),
        streetAndNeighborhood: join([street, upper(budget.neighborhood)], ' - '),
        phone: phoneBR(budget.customer_phone),
        email: text(budget.customer_email),
    };
}

function buildSale(budget) {
    const mode = budget.shipping?.freight_mode ?? budget.freight_mode ?? 9;
    return {
        seller: upper(budget.seller_name),
        operation: upper(first(budget.nature_operation, budget.operation_name)),
        freight: FREIGHT_MODES[Number(mode)] || '',
        order: text(budget.customer_order_number),
    };
}

// null quando não há transportadora nem volumes: a seção não aparece.
function buildShipping(budget) {
    const s = budget.shipping || {};
    const weight = (value) => (num(value) ? `${quantity(value)} kg` : '');
    const shipping = {
        carrier: upper(s.carrier_name),
        plate: join([upper(s.vehicle_plate), upper(s.vehicle_state)], ' / '),
        volumes: num(s.volumes) ? join([quantity(s.volumes), upper(s.volume_species), upper(s.volume_brand)], ' ') : '',
        weight: join([weight(s.gross_weight), weight(s.net_weight)], ' / '),
    };
    return shipping.carrier || shipping.volumes || shipping.weight ? shipping : null;
}

function buildItems(rows) {
    return rows.map((item) => {
        const discount = num(item.discount_value);
        const unit = first(item.unit, item.unit_code);
        const extras = [
            text(item.manufacturer_ref) ? `Ref. ${text(item.manufacturer_ref)}` : '',
            text(item.grade) ? `Grade ${text(item.grade)}` : '',
            text(item.lot_code) ? `Lote ${text(item.lot_code)}` : '',
        ];
        const code = first(item.sku, item.product_code) || '—';
        const ncm = text(item.ncm);
        return {
            photo: first(item.image_url, item.image_path),
            code,
            ncm: ncm || '—',
            unit: unit || '—',
            desc: text(item.description) || '—',
            extra: join(extras, '   '),
            details: join([`Cód. ${code}`, ncm ? `NCM ${ncm}` : '', ...extras], '  |  '),
            qty: quantity(item.quantity),
            qtyUnit: join([quantity(item.quantity), unit], ' '),
            price: money(item.unit_price),
            discount: discount ? money(discount) : '—',
            total: money(Math.max(0, lineGross(item.quantity, item.unit_price) - discount)),
        };
    });
}

function buildTotals(budget, items) {
    const gross = items.reduce((sum, it) => sum + lineGross(it.quantity, it.unit_price), 0);
    const subtotal = budget.subtotal == null ? gross : num(budget.subtotal);
    const itemsDiscount = items.reduce((sum, it) => sum + num(it.discount_value), 0);
    const discount = budget.total_discount == null
        ? itemsDiscount + num(budget.global_discount_amount)
        : num(budget.total_discount);
    const freight = num(budget.freight_value);
    const total = budget.total_amount == null
        ? Math.max(0, subtotal - discount + freight)
        : num(budget.total_amount);
    return {
        total: `R$ ${money(total)}`,
        rows: [
            ['Quantidade total', quantity(items.reduce((sum, it) => sum + num(it.quantity), 0))],
            ['Produtos', `R$ ${money(subtotal)}`],
            ['Desconto', `R$ ${money(discount)}`],
            ['Frete', `R$ ${money(freight)}`],
        ],
    };
}

async function buildPayments(budget, paymentMethodResolver) {
    const payments = Array.isArray(budget.payments) ? budget.payments : [];
    const installments = Array.isArray(budget.payment_installments) ? budget.payment_installments : [];
    const methodOf = (row) => first(row?.payment_method_name, row?.payment_form_name, row?.method_name, row?.name);

    const installmentRows = installments.map((row, index) => ({
        title: `${row.installment_number ?? index + 1}ª parcela`,
        method: methodOf(row) || (payments.length === 1 ? methodOf(payments[0]) : ''),
        due: dateBR(row.due_date),
        amount: `R$ ${money(row.amount)}`,
    }));

    // Pagamento sem parcelas geradas (ex.: PIX à vista ao lado de um boleto
    // parcelado) também precisa aparecer.
    const withInstallments = new Set(installments.map((row) => String(row.budget_payment_id)));
    const paymentRows = payments
        .filter((row) => !installments.length
            || (row.budget_payment_id != null && !withInstallments.has(String(row.budget_payment_id))))
        .map((row) => ({
            title: 'Pagamento',
            method: methodOf(row) || 'Não informado',
            due: dateBR(row.manual_due_date || row.due_date),
            amount: `R$ ${money(row.amount)}`,
        }));

    const lines = [...paymentRows, ...installmentRows];
    if (lines.length) return lines;

    const methodId = budget.payment_method_id ?? budget.payment_form_id;
    const name = methodOf(budget)
        || (methodId && paymentMethodResolver ? text(await paymentMethodResolver(methodId)) : '');
    return name ? [{ title: 'Forma', method: name, due: '', amount: '' }] : [];
}

function paymentSummary(payments) {
    if (!payments.length) return '';
    if (payments.length === 1) return upper(payments[0].method);
    return `Pagamento em ${payments.length} parcelas`;
}

// ----------------------------------------------------------------------
// Imagens
// ----------------------------------------------------------------------
async function httpBuffer(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
}

// O bucket pode não ser público: lê com a conta do serviço e só então tenta a URL.
async function remoteBuffer(url) {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'storage.googleapis.com') {
        const [bucket, ...key] = pathname.slice(1).split('/').map(decodeURIComponent);
        try {
            const [buffer] = await storage.bucket(bucket).file(key.join('/')).download({ validation: false });
            return buffer;
        } catch {
            // segue para a URL pública
        }
    }
    return httpBuffer(url);
}

async function loadPhoto(url) {
    if (!/^https?:\/\//i.test(url)) return null;
    try {
        const source = await remoteBuffer(url);
        // O PDFKit não lê WebP; reduzir também mantém o arquivo leve.
        return source && await sharp(source)
            .rotate()
            .resize(PHOTO_PX, PHOTO_PX, { fit: 'inside', withoutEnlargement: true })
            .flatten({ background: '#ffffff' })
            .jpeg({ quality: 82 })
            .toBuffer();
    } catch (err) {
        console.warn('[BUDGET PDF] foto do produto indisponível:', err?.message || err);
        return null;
    }
}

async function loadPhotos(items) {
    const urls = [...new Set(items.map((item) => item.photo).filter(Boolean))];
    const photos = new Map();
    const worker = async () => {
        while (urls.length) {
            const url = urls.shift();
            photos.set(url, await loadPhoto(url));
        }
    };
    await Promise.all(Array.from({ length: PARALLEL_PHOTOS }, worker));
    return photos;
}

async function loadLogo(company) {
    const source = first(company.logoUrl, company.logoPath);
    if (!source) return null;
    try {
        let buffer = null;
        if (/^https?:\/\//i.test(source)) {
            buffer = await downloadEnterpriseLogoByUrl(source, { silent: true }) || await httpBuffer(source);
        } else {
            const local = path.resolve(process.cwd(), source.replace(/^[/\\]+/, ''));
            buffer = fs.existsSync(local) ? fs.readFileSync(local) : null;
        }
        // Tira a sobra branca/transparente em volta para a logo preencher o espaço.
        return buffer && await sharp(buffer)
            .trim()
            .resize(700, 700, { fit: 'inside', withoutEnlargement: true })
            .png()
            .toBuffer();
    } catch (err) {
        console.warn('[BUDGET PDF] logo da empresa indisponível:', err?.message || err);
        return null;
    }
}

export async function buildBudgetPdfData(budget, { company = {}, paymentMethodResolver = null, withImages = true } = {}) {
    const rows = Array.isArray(budget.items) ? budget.items : [];
    const items = buildItems(rows);
    const [logo, photos, payments] = await Promise.all([
        loadLogo(company),
        loadPhotos(withImages ? items : []),
        buildPayments(budget, paymentMethodResolver),
    ]);

    return {
        labels: budgetPdfLabels(budget),
        number: first(budget.number, budget.budget_number, budget.budget_id, budget.id) || '—',
        issueDate: dateBR(budget.issue_date || budget.created_at || new Date()),
        company: buildCompany(company),
        customer: buildCustomer(budget),
        sale: buildSale(budget),
        shipping: buildShipping(budget),
        items,
        totals: buildTotals(budget, rows),
        payments,
        paymentSummary: paymentSummary(payments),
        notes: text(budget.notes),
        logo,
        withImages,
        photos,
    };
}
