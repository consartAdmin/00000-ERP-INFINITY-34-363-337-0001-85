// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetPdfModels.draw.js — Peças de desenho dos modelos do PDF         ║
// ║ `c` é o contexto da folha: { doc, x, width, newPage, ...dados }.      ║
// ║ Toda função que ocupa altura recebe `y` e devolve o próximo `y`.      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { text, upper } from './budgetPdfModels.data.js';

// Mesmas cores do DANFE (services/danfeConsartService.js).
export const COLOR = {
    text: '#000000',
    muted: '#555555',
    fill: '#EEEEEE',
    soft: '#BBBBBB',
    stripe: '#F4F4F4',
    notice: '#B91C1C',
    white: '#FFFFFF',
};
export const MARGIN = 28;
export const FOOTER_H = 26;
export const GAP = 10;
export const LINE = 0.4;
const RADIUS = 3;

const BOLD = 'Helvetica-Bold';
const ROW_H = 13;
const FIELD_PITCH = 22;
const FIELD_H = 18;
export const BIG_H = 26;
export const TOTALS_H = 4 * ROW_H;

export const pageBottom = (c) => c.doc.page.height - FOOTER_H - 8;
export const ensure = (c, y, height) => (y + height > pageBottom(c) ? c.newPage() : y);

// ----------------------------------------------------------------------
// Básico
// ----------------------------------------------------------------------
// Texto de uma linha: diminui a fonte até caber, depois corta com reticências.
export function fit(c, value, x, y, width, { bold = false, size = 7.5, min = 5, align = 'left', color = COLOR.text } = {}) {
    const { doc } = c;
    let current = size;
    doc.font(bold ? BOLD : 'Helvetica');
    while (current > min && doc.fontSize(current).widthOfString(value) > width) current -= 0.25;
    doc.fontSize(current).fillColor(color).text(value, x, y, { width, height: current * 1.3, align, ellipsis: true });
}

export function measure(c, value, width, { bold = false, size = 7.5, lineGap = 0 } = {}) {
    return c.doc.font(bold ? BOLD : 'Helvetica').fontSize(size).heightOfString(value, { width, lineGap });
}

export function paragraph(c, value, x, y, width, { bold = false, size = 7.5, color = COLOR.text, lineGap = 0, align = 'left' } = {}) {
    c.doc.font(bold ? BOLD : 'Helvetica').fontSize(size).fillColor(color).text(value, x, y, { width, lineGap, align });
}

export function rule(c, y, { x = c.x, width = c.width, weight = LINE, color = COLOR.text, dash = 0 } = {}) {
    const { doc } = c;
    doc.lineWidth(weight).strokeColor(color);
    if (dash) doc.dash(dash, { space: dash });
    doc.moveTo(x, y).lineTo(x + width, y).stroke();
    if (dash) doc.undash();
}

export function box(c, x, y, w, h, { fill = null, stroke = COLOR.text, radius = 0, weight = LINE } = {}) {
    const { doc } = c;
    const shape = () => (radius ? doc.roundedRect(x, y, w, h, radius) : doc.rect(x, y, w, h));
    if (fill) shape().fill(fill);
    if (stroke) {
        doc.lineWidth(weight).strokeColor(stroke);
        shape().stroke();
    }
}

// Cada imagem entra uma vez só no arquivo, mesmo repetida em várias folhas.
const openedImages = new WeakMap();

function image(c, buffer, x, y, w, h, align = 'center') {
    try {
        if (!openedImages.has(c.doc)) openedImages.set(c.doc, new Map());
        const opened = openedImages.get(c.doc);
        if (!opened.has(buffer)) opened.set(buffer, c.doc.openImage(buffer));
        c.doc.image(opened.get(buffer), x, y, { fit: [w, h], align, valign: 'center' });
        return true;
    } catch (err) {
        console.warn('[BUDGET PDF] imagem ignorada:', err?.message || err);
        return false;
    }
}

export function logo(c, x, y, w, h, align = 'left') {
    if (!c.logo) return false;
    const lw = w * c.company.logoScale;
    const lh = h * c.company.logoScale;
    return image(c, c.logo, align === 'center' ? x + (w - lw) / 2 : x, y + (h - lh) / 2, lw, lh, align);
}

export function photo(c, item, x, y, size) {
    const buffer = c.photos.get(item.photo);
    if (buffer && image(c, buffer, x, y, size, size)) return;
    box(c, x, y, size, size, { fill: COLOR.stripe, stroke: null, radius: 2 });
    fit(c, 'sem foto', x, y + size / 2 - 3, size, { size: 5.5, align: 'center', color: COLOR.muted });
}

// ----------------------------------------------------------------------
// Rótulo + valor
// ----------------------------------------------------------------------
// fields: [largura relativa, rótulo, valor, negrito?]
export function fieldRow(c, fields, x, y, width) {
    const sum = fields.reduce((acc, [w]) => acc + w, 0);
    let cx = x;
    fields.forEach(([share, label, value, bold]) => {
        const w = (share / sum) * width;
        fit(c, label, cx, y, w - 8, { size: 6, color: COLOR.muted });
        fit(c, text(value) || '—', cx, y + 8, w - 8, { bold, size: bold ? 9 : 8, min: 6 });
        cx += w;
    });
}

export const fieldsHeight = (rows) => (rows.length - 1) * FIELD_PITCH + FIELD_H;

export function fieldRows(c, rows, x, y, width) {
    rows.forEach((fields, index) => fieldRow(c, fields, x, y + index * FIELD_PITCH, width));
    return y + fieldsHeight(rows);
}

export const customerFull = ({ customer: k }) => [
    [[55, 'Nome / Razão social', k.name, true], [25, 'CNPJ / CPF', k.taxId], [20, 'Inscrição estadual', k.stateRegistration]],
    [[55, 'Endereço', k.street], [25, 'Bairro', k.neighborhood], [20, 'CEP', k.zip]],
    [[30, 'Cidade / UF', k.city], [25, 'Telefone', k.phone], [45, 'E-mail', k.email]],
];

export const customerShort = ({ customer: k }) => [
    [[60, 'Nome / Razão social', k.name, true], [40, 'CNPJ / CPF', k.taxId]],
    [[60, 'Endereço', k.streetAndNeighborhood], [40, 'Cidade / UF / CEP', [k.city, k.zip].filter(Boolean).join(' - ')]],
    [[60, 'E-mail', k.email], [40, 'Telefone', k.phone]],
];

// Folha deitada: menos altura e mais largura, tudo em duas linhas.
export const customerWide = ({ customer: k }) => [
    [[40, 'Nome / Razão social', k.name, true], [22, 'CNPJ / CPF', k.taxId], [19, 'Inscrição estadual', k.stateRegistration], [19, 'Telefone', k.phone]],
    [[40, 'Endereço', k.streetAndNeighborhood], [30, 'Cidade / UF / CEP', [k.city, k.zip].filter(Boolean).join(' - ')], [30, 'E-mail', k.email]],
];

export const saleWide = ({ sale }) => [
    [[50, 'Vendedor', sale.seller], [50, 'Pedido do cliente', sale.order]],
    [[50, 'Operação', sale.operation], [50, 'Frete por conta de', sale.freight]],
];

export const saleRow = ({ sale }) => [[
    [25, 'Vendedor', sale.seller],
    [30, 'Operação', sale.operation],
    [25, 'Frete por conta de', sale.freight],
    [20, 'Pedido do cliente', sale.order],
]];

export const saleStacked = ({ sale }) => [
    [[1, 'Vendedor', sale.seller], [1, 'Pedido do cliente', sale.order]],
    [[1, 'Operação', sale.operation]],
    [[1, 'Frete por conta de', sale.freight]],
];

export const shippingRow = ({ shipping: s }) => [[
    [40, 'Transportadora', s.carrier],
    [20, 'Placa / UF', s.plate],
    [15, 'Volumes', s.volumes],
    [25, 'Peso bruto / líquido', s.weight],
]];

export const shippingStacked = ({ shipping: s }) => [
    [[60, 'Transportadora', s.carrier], [40, 'Placa / UF', s.plate]],
    [[60, 'Volumes', s.volumes], [40, 'Peso bruto / líquido', s.weight]],
];

// ----------------------------------------------------------------------
// Cabeçalho
// ----------------------------------------------------------------------
export function companyBlock(c, x, y, width, { size = 10.5, small = 6.8, align = 'left' } = {}) {
    const { company } = c;
    paragraph(c, company.name, x, y, width, { bold: true, size, align });
    let cy = y + measure(c, company.name, width, { bold: true, size }) + 2;
    [company.documents, company.address, company.city, company.contact].filter(Boolean).forEach((line) => {
        fit(c, line, x, cy, width, { size: small, min: 5.5, color: COLOR.muted, align });
        cy += 10;
    });
    return cy;
}

export function notice(c, y) {
    if (!c.labels.notice) return y;
    fit(c, c.labels.notice, c.x, y, c.width, { bold: true, size: 8.5, align: 'center', color: COLOR.notice });
    return y + 16;
}

// Logo + empresa à esquerda e, se pedido, número e data à direita.
export function header(c, { number = true, date = true, top = 24 } = {}) {
    const numberW = number ? 118 : 0;
    const hasLogo = logo(c, c.x, top, 96, 58);
    const left = c.x + (hasLogo ? 108 : 0);
    const end = companyBlock(c, left, top + 3, c.x + c.width - numberW - left - (number ? 10 : 0));
    if (number) {
        const x = c.x + c.width - numberW;
        const align = 'right';
        fit(c, upper(c.labels.shortTitle), x, top + 9, numberW, { size: 8, align });
        fit(c, `Nº ${c.number}`, x, top + 19, numberW, { bold: true, size: 15, min: 8, align });
        if (date) fit(c, c.issueDate, x, top + 37, numberW, { size: 8, align });
    }
    return notice(c, Math.max(end, top + 58) + 10);
}

// ----------------------------------------------------------------------
// Seções. Cada "pele" desenha título e moldura e chama draw(x, y, w, moldura).
// ----------------------------------------------------------------------
function heading(c, title, x, y) {
    fit(c, title, x, y + 1, 200, { bold: true, size: 7.5 });
}

export const SKINS = {
    plain: {
        extra: 14,
        render(c, { title, height, draw }, x, y, w) {
            heading(c, title, x, y);
            draw(x, y + 14, w, null);
            return y + 14 + height;
        },
    },
    box: {
        extra: 26,
        render(c, { title, height, draw }, x, y, w) {
            heading(c, title, x + 2, y);
            const frame = { x, y: y + 12, w, h: height + 14, radius: RADIUS };
            draw(x + 10, frame.y + 7, w - 20, frame);
            box(c, x, frame.y, w, frame.h, { radius: RADIUS });
            return frame.y + frame.h;
        },
    },
    bar: {
        extra: 30,
        render(c, { title, side = '', height, draw }, x, y, w) {
            blackBar(c, title, side, x, y, w);
            const frame = { x, y: y + 16, w, h: height + 14, radius: 0 };
            draw(x + 8, frame.y + 7, w - 16, frame);
            box(c, x, frame.y, w, frame.h);
            return frame.y + frame.h;
        },
    },
    // Título numa coluna cinza à esquerda, conteúdo à direita.
    left: {
        extra: 16,
        render(c, { title, height, draw }, x, y, w) {
            leftLabel(c, title, y, y + height + 16);
            draw(x + LEFT_W + 10, y + 8, w - LEFT_W - 10, null);
            return y + height + 16;
        },
    },
};

export const LEFT_W = 74;

export function leftLabel(c, title, y0, y1) {
    box(c, c.x, y0, LEFT_W, y1 - y0, { fill: COLOR.fill, stroke: null });
    fit(c, title, c.x + 7, y0 + 9, LEFT_W - 12, { bold: true, size: 7 });
    rule(c, y0);
    rule(c, y1);
}

export function blackBar(c, title, side, x, y, w) {
    box(c, x, y, w, 16, { fill: COLOR.text, stroke: null });
    fit(c, title, x + 8, y + 5, w * 0.6, { bold: true, size: 7.5, color: COLOR.white });
    if (side) fit(c, side, x + w * 0.6, y + 5, w * 0.4 - 8, { size: 7.5, align: 'right', color: COLOR.white });
}

export function section(c, skin, spec, startY, gap = GAP) {
    const y = ensure(c, startY, spec.height + skin.extra);
    return skin.render(c, spec, c.x, y, c.width) + gap;
}

// Seções lado a lado; `share` é a largura relativa.
export function columns(c, skin, specs, startY, { gutter = GAP, gap = GAP } = {}) {
    const tallest = Math.max(...specs.map((s) => s.height));
    const y = ensure(c, startY, tallest + skin.extra);
    const sum = specs.reduce((acc, s) => acc + s.share, 0);
    const free = c.width - gutter * (specs.length - 1);
    let x = c.x;
    const ends = specs.map((spec) => {
        const w = (spec.share / sum) * free;
        const end = skin.render(c, spec, x, y, w);
        x += w + gutter;
        return end;
    });
    return Math.max(...ends) + gap;
}

export const fieldsSpec = (c, title, rows, share = 1) => ({
    title,
    share,
    height: fieldsHeight(rows),
    draw: (x, y, w) => fieldRows(c, rows, x, y, w),
});

// ----------------------------------------------------------------------
// Pagamento e totais
// ----------------------------------------------------------------------
const paymentColumns = (c) => (c.payments.length > 6 ? 2 : 1);
const paymentRows = (c) => Math.max(1, Math.ceil(c.payments.length / paymentColumns(c)));

export function payments(c, x, y, width) {
    const { payments: rows } = c;
    if (!rows.length) {
        fit(c, 'Não informado', x, y, width, { size: 8, color: COLOR.muted });
        return;
    }
    const perColumn = paymentRows(c);
    const wide = paymentColumns(c) === 1;
    const colW = width / paymentColumns(c);
    const w = wide ? colW : colW - 10;
    rows.forEach((row, index) => {
        const px = x + Math.floor(index / perColumn) * (colW + (wide ? 0 : 5));
        const py = y + (index % perColumn) * ROW_H;
        // Em duas colunas a forma não cabe: fica só parcela, data e valor.
        fit(c, row.title, px, py, w * (wide ? 0.19 : 0.34), { bold: true });
        if (wide) fit(c, upper(row.method), px + w * 0.21, py, w * 0.32);
        fit(c, row.due, px + w * (wide ? 0.55 : 0.36), py, w * (wide ? 0.19 : 0.28));
        fit(c, row.amount, px + w * (wide ? 0.75 : 0.65), py, w * (wide ? 0.25 : 0.35), { align: 'right' });
    });
}

export const paymentsSpec = (c, title = 'PAGAMENTO', share = 1.3) => ({
    title,
    share,
    height: paymentRows(c) * ROW_H,
    draw: (x, y, w) => payments(c, x, y, w),
});

export function totalRows(c, x, y, width) {
    c.totals.rows.forEach(([label, value], index) => {
        fit(c, label, x, y + index * ROW_H, width * 0.5, { color: COLOR.muted });
        fit(c, value, x + width * 0.5, y + index * ROW_H, width * 0.5, { align: 'right' });
    });
}

export function bigTotal(c, x, y, width, { fill = COLOR.fill, color = COLOR.text, stroke = null, radius = 0 } = {}) {
    box(c, x, y, width, BIG_H, { fill, stroke, radius });
    bigTotalText(c, x, y, width, color);
}

function bigTotalText(c, x, y, width, color) {
    const inner = width - 20;
    fit(c, c.labels.total, x + 10, y + 9, inner * 0.55, { bold: true, size: 8, color });
    fit(c, c.totals.total, x + 10 + inner * 0.55, y + 7, inner * 0.45, { bold: true, size: 12, min: 7, align: 'right', color });
}

// Totais com a faixa do total. Dentro de moldura, a faixa encosta nas bordas.
export const totalsSpec = (c, { framed = false, share = 1, style = {}, title = 'TOTAIS' } = {}) => ({
    title,
    share,
    height: TOTALS_H + BIG_H + (framed ? -5 : 5),
    draw: (x, y, w, frame) => {
        totalRows(c, x, y, w);
        if (!frame) {
            bigTotal(c, x, y + TOTALS_H + 5, w, style);
            return;
        }
        const { doc } = c;
        const top = frame.y + frame.h - BIG_H;
        doc.save();
        if (frame.radius) doc.roundedRect(frame.x, frame.y, frame.w, frame.h, frame.radius).clip();
        doc.rect(frame.x, top, frame.w, BIG_H).fill(COLOR.fill);
        doc.restore();
        rule(c, top, { x: frame.x, width: frame.w });
        bigTotalText(c, frame.x, top, frame.w, COLOR.text);
    },
});

export const totalRowsSpec = (c, title, share = 1) => ({
    title,
    share,
    height: TOTALS_H,
    draw: (x, y, w) => totalRows(c, x, y, w),
});

// ----------------------------------------------------------------------
// Produtos
// ----------------------------------------------------------------------
const PRICE_COLUMNS = [
    { key: 'price', title: 'UNITÁRIO', w: 52, align: 'right' },
    { key: 'discount', title: 'DESCONTO', w: 50, align: 'right' },
    { key: 'total', title: 'TOTAL', w: 58, align: 'right', bold: true },
];

// A descrição (w: 0) absorve a sobra da largura.
const FULL_COLUMNS = [
    { key: 'photo', title: 'FOTO', w: 44, align: 'center' },
    { key: 'code', title: 'CÓDIGO', w: 52 },
    { key: 'desc', title: 'DESCRIÇÃO', w: 0 },
    { key: 'ncm', title: 'NCM', w: 46, align: 'center' },
    { key: 'unit', title: 'UN', w: 28, align: 'center' },
    { key: 'qty', title: 'QTD', w: 42, align: 'right' },
    ...PRICE_COLUMNS,
];

// Código, NCM e referência descem para baixo da descrição.
const MERGED_COLUMNS = [
    { key: 'photo', title: 'FOTO', w: 44, align: 'center' },
    { key: 'desc', title: 'DESCRIÇÃO', w: 0 },
    { key: 'qtyUnit', title: 'QTD', w: 54, align: 'right' },
    ...PRICE_COLUMNS,
];

/**
 * Tabela de produtos, com quebra de folha.
 * open(y)        desenha o que vem antes do cabeçalho em cada folha e devolve o y;
 * close(y0, y1)  recebe o trecho ocupado pela tabela em cada folha.
 */
export function itemsTable(c, startY, {
    merged = false,
    x = c.x,
    width: tableWidth = null,
    photoSize = c.wide ? 28 : 34,
    head = {},
    line = { color: COLOR.soft },
    striped = false,
    size = 7.5,
    open = (y) => y,
    close = () => {},
} = {}) {
    const HEAD_H = 18;
    const base = (merged ? MERGED_COLUMNS : FULL_COLUMNS).filter((col) => c.withImages || col.key !== 'photo');
    const fixed = base.reduce((sum, col) => sum + (col.key === 'photo' ? photoSize + 10 : col.w), 0);
    // Refeito a cada folha: a largura útil pode mudar da primeira para as outras.
    let width = 0;
    let cols = [];
    let descW = 0;
    const placeColumns = () => {
        width = tableWidth ?? c.width;
        let cx = x;
        cols = base.map((col) => {
            let w = col.w || width - fixed;
            if (col.key === 'photo') w = photoSize + 10;
            const placed = { ...col, w, x: cx };
            cx += w;
            return placed;
        });
        descW = cols.find((col) => col.key === 'desc').w - 8;
    };
    placeColumns();
    const descStyle = { bold: merged, size };
    const extraOf = (item) => (merged ? item.details : item.extra);

    let top = 0;
    const openTable = (at) => {
        placeColumns();
        const y = open(at);
        top = y;
        if (head.fill) box(c, x, y, width, HEAD_H, { fill: head.fill, stroke: null });
        if (head.top) rule(c, y, { x, width });
        rule(c, y + HEAD_H, { x, width, weight: head.weight || LINE });
        cols.forEach((col) => fit(c, col.title, col.x + 4, y + 6.5, col.w - 8, {
            bold: true, size: 6.5, align: col.align, color: head.color || COLOR.text,
        }));
        return y + HEAD_H;
    };

    const rowHeights = c.items.map((item) => {
        const extra = extraOf(item);
        return Math.max(
            c.withImages ? photoSize + 7 : 22,
            measure(c, item.desc, descW, descStyle) + (extra ? measure(c, extra, descW, { size: 6.5 }) + 1 : 0) + 8,
        );
    });

    let y = openTable(ensure(c, startY, 34 + (rowHeights[0] || 22)));

    if (!c.items.length) {
        fit(c, 'Nenhum item informado.', x, y + 7, width, { size: 8, align: 'center', color: COLOR.muted });
        close(top, y + 22);
        return y + 22 + GAP;
    }

    c.items.forEach((item, index) => {
        const h = rowHeights[index];
        if (y + h > pageBottom(c)) {
            close(top, y);
            y = openTable(c.newPage());
        }
        if (striped && index % 2 === 0) box(c, x, y, width, h, { fill: COLOR.stripe, stroke: null });

        const middle = y + h / 2;
        cols.forEach((col) => {
            if (col.key === 'photo') {
                photo(c, item, col.x + 5, middle - photoSize / 2, photoSize);
                return;
            }
            if (col.key === 'desc') {
                const extra = extraOf(item);
                const descH = measure(c, item.desc, descW, descStyle);
                const extraH = extra ? measure(c, extra, descW, { size: 6.5 }) + 1 : 0;
                const dy = middle - (descH + extraH) / 2 + 1;
                paragraph(c, item.desc, col.x + 4, dy, descW, descStyle);
                if (extra) paragraph(c, extra, col.x + 4, dy + descH + 1, descW, { size: 6.5, color: COLOR.muted });
                return;
            }
            fit(c, item[col.key], col.x + 4, middle - size / 2 + 0.5, col.w - 8, { size, align: col.align, bold: col.bold });
        });
        y += h;
        const last = index === c.items.length - 1;
        if (line && !(last && line.skipLast)) rule(c, y, { x, width, color: line.color });
    });
    close(top, y);
    return y + GAP;
}

// Produtos em cartões, com foto grande.
export function itemCards(c, startY) {
    const perRow = c.width > 700 ? 3 : 2;
    const gutter = 7;
    const w = (c.width - gutter * (perRow - 1)) / perRow;
    const PHOTO = 54;
    const photoW = c.withImages ? PHOTO + 7 : 0;
    const textW = w - photoW - 14;
    const title = { bold: true, size: 7.5 };
    const small = { size: 6 };

    let y = ensure(c, startY, 100);
    heading(c, 'PRODUTOS', c.x + 2, y);
    y += 12;
    if (!c.items.length) {
        fit(c, 'Nenhum item informado.', c.x, y + 4, c.width, { size: 8, align: 'center', color: COLOR.muted });
        return y + 20 + GAP;
    }

    for (let i = 0; i < c.items.length; i += perRow) {
        const group = c.items.slice(i, i + perRow);
        const heights = group.map((item) => (
            measure(c, item.desc, textW, title) + measure(c, item.details, textW, small) + 2
        ));
        const h = Math.max(c.withImages ? PHOTO + 14 : 0, Math.max(...heights) + 5 + 21 + 14);
        y = ensure(c, y, h);
        const top = y;
        group.forEach((item, index) => {
            const x = c.x + index * (w + gutter);
            const tx = x + 7 + photoW;
            box(c, x, top, w, h, { radius: RADIUS });
            if (c.withImages) photo(c, item, x + 7, top + (h - PHOTO) / 2, PHOTO);

            let ty = top + (h - heights[index] - 26) / 2;
            paragraph(c, item.desc, tx, ty, textW, title);
            ty += measure(c, item.desc, textW, title) + 2;
            paragraph(c, item.details, tx, ty, textW, { ...small, color: COLOR.muted });
            ty = top + (h - heights[index] - 26) / 2 + heights[index] + 5;

            box(c, tx, ty, textW, 21, { fill: COLOR.fill, stroke: null, radius: 2 });
            const cell = (textW - 10) / 4;
            [['Qtd', item.qtyUnit], ['Unitário', item.price], ['Desconto', item.discount], ['Total', item.total]]
                .forEach(([label, value], n) => {
                    const align = n === 3 ? 'right' : 'left';
                    fit(c, label, tx + 5 + n * cell, ty + 4, cell - (n === 3 ? 0 : 3), { size: 5.5, color: COLOR.muted, align });
                    fit(c, value, tx + 5 + n * cell, ty + 11, cell - (n === 3 ? 0 : 3), { size: 7.5, bold: n === 3, align });
                });
        });
        y += h + gutter;
    }
    return y - gutter + GAP;
}

// ----------------------------------------------------------------------
// Observações e assinatura
// ----------------------------------------------------------------------
// Maior trecho inicial que cabe na altura, sem partir palavras.
function takeFitting(c, value, width, height) {
    if (measure(c, value, width) <= height) return [value, ''];
    const words = value.split(/(\s+)/);
    let low = 0;
    let high = words.length;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (measure(c, words.slice(0, mid).join(''), width) <= height) low = mid;
        else high = mid - 1;
    }
    const cut = Math.max(1, low);
    return [words.slice(0, cut).join('').trimEnd(), words.slice(cut).join('').trimStart()];
}

// Observação maior que a folha continua na seguinte.
export function notes(c, skin, startY) {
    if (!c.notes) return startY;
    const inset = { [SKINS.box.extra]: 20, [SKINS.bar.extra]: 16, [SKINS.left.extra]: LEFT_W + 10 }[skin.extra] || 0;
    const width = c.width - inset;
    let y = startY;
    let rest = c.notes;
    while (rest) {
        const full = measure(c, rest, width);
        y = ensure(c, y, Math.min(full, 60) + skin.extra);
        const [part, next] = takeFitting(c, rest, width, pageBottom(c) - y - skin.extra);
        const height = measure(c, part, width);
        y = skin.render(c, {
            title: 'OBSERVAÇÕES',
            height,
            draw: (x, ty, w) => paragraph(c, part, x, ty, w),
        }, c.x, y, c.width) + GAP;
        rest = next;
        if (rest) y = c.newPage();
    }
    return y;
}

export function signature(c, startY) {
    const y = ensure(c, startY, 46) + 30;
    const dateW = Math.min(110, c.width * 0.25);
    const signX = c.x + dateW + 24;
    const signW = Math.min(300, c.x + c.width - signX);
    rule(c, y, { width: dateW });
    rule(c, y, { x: signX, width: signW });
    fit(c, 'Data', c.x, y + 4, dateW, { size: 7, align: 'center', color: COLOR.muted });
    fit(c, c.labels.directSale ? 'Recebido por (assinatura do cliente)' : 'De acordo (assinatura do cliente)',
        signX, y + 4, signW, { size: 7, align: 'center', color: COLOR.muted });
}

// Observações e assinatura. Na folha deitada ficam lado a lado, se a
// observação for curta; `below` desenha algo logo abaixo da observação.
const SIDE_NOTES_MAX = 90;

export function notesAndSignature(c, skin, startY, { belowH = 0, below = () => {} } = {}) {
    const gutter = 26;
    const half = (c.width - gutter) / 2;
    const textH = c.notes ? measure(c, c.notes, half - LEFT_W - 10) : 0;
    const notesH = c.notes ? textH + skin.extra + GAP : 0;

    if (!c.wide || !(notesH + belowH) || textH > SIDE_NOTES_MAX) {
        let y = notes(c, skin, startY);
        if (belowH) {
            y = ensure(c, y, belowH + 54);
            below(y);
            y += belowH;
        }
        signature(c, y);
        return;
    }

    const y = ensure(c, startY, Math.max(notesH - GAP + belowH, 46));
    const leftSide = { ...c, width: half };
    const end = c.notes ? skin.render(leftSide, {
        title: 'OBSERVAÇÕES',
        height: textH,
        draw: (x, ty, w) => paragraph(c, c.notes, x, ty, w),
    }, c.x, y, half) + GAP : y;
    if (belowH) below(end);
    signature({ ...c, x: c.x + half + gutter, width: half }, y);
}

// Cabeçalho curto das folhas seguintes.
export function continuation(c) {
    fit(c, c.company.name, c.x, 24, c.width * 0.6, { bold: true, size: 9 });
    fit(c, `${c.labels.title} ${c.number}`, c.x + c.width * 0.6, 24, c.width * 0.4, { bold: true, size: 9, align: 'right' });
    rule(c, 38);
    return 48;
}

export function footers(c) {
    const { doc } = c;
    const { count } = doc.bufferedPageRange();
    const info = ['Documento sem valor fiscal', c.company.footer].filter(Boolean).join('   ·   ');
    for (let i = 0; i < count; i += 1) {
        doc.switchToPage(i);
        const y = doc.page.height - FOOTER_H;
        rule(c, y);
        fit(c, info, c.x, y + 7, c.width - 90, { size: 7, color: COLOR.muted });
        fit(c, `Página ${i + 1} de ${count}`, c.x + c.width - 80, y + 7, 80, { size: 7, align: 'right', color: COLOR.muted });
    }
}
