// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgetPdfModels.layouts.js — Os 10 modelos do PDF do orçamento        ║
// ║ Cada modelo é uma função que desenha o contexto `c` de cima a baixo.  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
    BIG_H, COLOR, FOOTER_H, GAP, LEFT_W, SKINS,
    bigTotal, blackBar, box, columns, companyBlock, continuation, customerFull, customerShort, customerWide,
    ensure, fieldRows, fieldsHeight, fieldsSpec, fit, header, itemCards, itemsTable,
    leftLabel, logo, measure, notes, notesAndSignature, notice, paragraph, paymentsSpec,
    rule, saleRow, saleStacked, saleWide, section, shippingRow, shippingStacked,
    totalRowsSpec, totalsSpec,
} from './budgetPdfModels.draw.js';
import { upper } from './budgetPdfModels.data.js';

const { plain, box: boxed, bar, left } = SKINS;

const shipping = (c, skin, y, title = 'TRANSPORTE') => (
    c.shipping ? section(c, skin, fieldsSpec(c, title, shippingRow(c)), y) : y
);

const titleWithNumber = (c) => `${c.labels.title} ${c.number}`;

// Cliente e venda: um abaixo do outro na folha em pé, lado a lado na deitada.
function customerAndSale(c, skin, startY, { gap, titles = ['CLIENTE', 'VENDA'] } = {}) {
    if (c.wide) {
        return columns(c, skin, [
            fieldsSpec(c, titles[0], customerWide(c), 2.1),
            fieldsSpec(c, titles[1], saleWide(c)),
        ], startY, { gap });
    }
    const y = section(c, skin, fieldsSpec(c, titles[0], customerFull(c)), startY, gap);
    return section(c, skin, fieldsSpec(c, titles[1], saleRow(c)), y, gap);
}

// Pagamento e totais; na folha deitada o transporte entra no meio.
function paymentAndTotals(c, skin, y, totals, options) {
    if (!c.wide) return columns(c, skin, [paymentsSpec(c), totals], y, options);
    return columns(c, skin, [
        paymentsSpec(c, 'PAGAMENTO', 1.1),
        ...(c.shipping ? [fieldsSpec(c, 'TRANSPORTE', shippingStacked(c), 1.2)] : []),
        totals,
    ], y, options);
}

// Fim comum: transporte (se ainda não saiu), observações e assinatura.
function closing(c, skin, y) {
    notesAndSignature(c, skin, c.wide ? y : shipping(c, skin, y));
}

// Barra preta com o número do orçamento.
function blackBarModel(c) {
    let y = header(c, { number: false });
    box(c, c.x, y, c.width, 30, { fill: COLOR.text, stroke: null });
    fit(c, titleWithNumber(c), c.x + 12, y + 9, c.width * 0.65, { bold: true, size: 15, min: 9, color: COLOR.white });
    fit(c, `Emitido em ${c.issueDate}`, c.x + c.width * 0.65, y + 11.5, c.width * 0.35 - 12, { size: 8, align: 'right', color: COLOR.white });
    y = c.wide ? customerAndSale(c, plain, y + 40) : columns(c, plain, [
        fieldsSpec(c, 'CLIENTE', customerShort(c), 1.5),
        fieldsSpec(c, 'VENDA', saleStacked(c)),
    ], y + 40);
    y = itemsTable(c, y, { head: { fill: COLOR.text, color: COLOR.white } });
    y = paymentAndTotals(c, plain, y, totalsSpec(c, { style: { fill: COLOR.text, color: COLOR.white } }), { gutter: 22 });
    closing(c, plain, y);
}

// Coluna lateral com empresa, cliente, venda e transporte. Na folha deitada
// não há altura para tudo: venda e transporte vão para a área dos produtos.
const SIDE_W = 158;
const SIDE_W_LANDSCAPE = 190;

function sideColumnModel(c) {
    const { doc } = c;
    const wide = doc.page.width > doc.page.height;
    const sideW = wide ? SIDE_W_LANDSCAPE : SIDE_W;
    const margin = 14;
    const w = sideW - margin * 2;
    c.x = sideW + 18;
    c.width = doc.page.width - c.x - 24;

    const background = (logoH) => {
        const { height } = doc.page;
        box(c, 0, 0, sideW, height, { fill: COLOR.fill, stroke: null });
        if (c.logo) {
            box(c, 0, 0, sideW, logoH, { fill: COLOR.white, stroke: null });
            rule(c, logoH, { x: 0, width: sideW });
            logo(c, margin + 6, logoH * 0.2, w - 12, logoH * 0.6, 'center');
        }
        doc.lineWidth(0.4).strokeColor(COLOR.text).moveTo(sideW, 0).lineTo(sideW, height).stroke();
    };
    c.newPage = () => {
        doc.addPage();
        background(60);
        return continuation(c);
    };

    // Valor em até duas linhas; campo vazio não ocupa a coluna.
    const side = (label, value, y, bold = false) => {
        if (!value) return y;
        fit(c, label, margin, y, w, { size: 6, color: COLOR.muted });
        const style = { bold, size: bold ? 9 : 8 };
        const h = Math.min(measure(c, value, w, style), style.size * 2.4);
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(style.size).fillColor(COLOR.text)
            .text(value, margin, y + 8, { width: w, height: h + 1, ellipsis: true });
        return y + 8 + h + 5;
    };
    const sideTitle = (title, y) => {
        fit(c, title, margin, y + 7, w, { bold: true });
        rule(c, y + 18, { x: margin, width: w });
        return y + 24;
    };

    const logoH = wide ? 84 : 104;
    background(logoH);
    const { company, customer, sale, shipping: ship } = c;
    let sy = (c.logo ? logoH : 14) + 12;
    paragraph(c, company.name, margin, sy, w, { bold: true, size: 9 });
    sy += measure(c, company.name, w, { bold: true, size: 9 }) + 3;
    [company.documents, company.address, company.city, company.contact].filter(Boolean).forEach((line) => {
        // Os trechos separados por espaço triplo viram uma linha cada.
        line.split('   ').forEach((part) => {
            paragraph(c, part, margin, sy, w, { size: 6.5, color: COLOR.muted, lineGap: 1.5 });
            sy += measure(c, part, w, { size: 6.5, lineGap: 1.5 }) + 1;
        });
    });
    sy = sideTitle('CLIENTE', sy);
    sy = side('Nome / Razão social', customer.name, sy, true);
    sy = side('CNPJ / CPF', customer.taxId, sy);
    sy = side('Inscrição estadual', customer.stateRegistration, sy);
    sy = side('Endereço', customer.street, sy);
    sy = side('Bairro', customer.neighborhood, sy);
    sy = side('Cidade / UF / CEP', [customer.city, customer.zip].filter(Boolean).join(' - '), sy);
    sy = side('Telefone', customer.phone, sy);
    sy = side('E-mail', customer.email, sy);
    if (!wide) {
        sy = sideTitle('VENDA', sy);
        sy = side('Vendedor', sale.seller, sy);
        sy = side('Operação', sale.operation, sy);
        sy = side('Pedido do cliente', sale.order, sy);
        sy = side('Frete por conta de', sale.freight, sy);
        if (ship) {
            sy = sideTitle('TRANSPORTE', sy);
            sy = side('Transportadora', ship.carrier, sy);
            sy = side('Placa / UF', ship.plate, sy);
            sy = side('Volumes', ship.volumes, sy);
            side('Peso bruto / líquido', ship.weight, sy);
        }
    }

    let y = notice(c, 28);
    fit(c, titleWithNumber(c), c.x, y, c.width - 70, { bold: true, size: 18, min: 10 });
    fit(c, c.issueDate, c.x + c.width - 66, y + 9, 66, { size: 8, align: 'right' });
    rule(c, y + 26, { weight: 0.8 });
    y += 32;
    if (wide) y = fieldRows(c, saleRow(c), c.x, y + 2, c.width) + 8;
    y = itemsTable(c, y, { merged: true });
    y = columns(c, plain, [paymentsSpec(c, 'PAGAMENTO', 1.25), totalRowsSpec(c, 'TOTAIS')], y, { gutter: 18, gap: 6 });
    y = ensure(c, y, BIG_H);
    bigTotal(c, c.x, y, c.width);
    y += BIG_H + GAP;
    if (wide) y = shipping(c, plain, y);
    notesAndSignature(c, plain, y);
}

// Fotos grandes na lista de produtos.
function largePhotosModel(c) {
    let y = header(c);
    rule(c, y - 4, { weight: 0.8 });
    const fields = [...(c.wide ? customerWide(c) : customerFull(c)), ...saleRow(c)];
    y = fieldRows(c, fields, c.x, y + 4, c.width) + GAP;
    y = itemsTable(c, y, { merged: true, photoSize: 62, size: 8.5, head: { fill: COLOR.fill }, line: { color: COLOR.text } });
    y = paymentAndTotals(c, plain, y, totalsSpec(c, { style: { stroke: COLOR.text } }), { gutter: 22 });
    closing(c, plain, y);
}

// Produtos em cartões.
function productCardsModel(c) {
    let y = customerAndSale(c, boxed, header(c));
    y = itemCards(c, y);
    y = paymentAndTotals(c, boxed, y, totalsSpec(c, { framed: true }));
    closing(c, boxed, y);
}

// Folha deitada, com empresa, cliente e número lado a lado.
function landscapeModel(c) {
    const top = 24;
    const numberW = 130;
    const customerW = 340;
    const companyW = c.width - numberW - customerW - 20;
    const hasLogo = logo(c, c.x, top, 84, 78);
    const textX = c.x + (hasLogo ? 94 : 0);
    const end = companyBlock(c, textX, top + 4, c.x + companyW - textX, { size: 8.5, small: 6.2 });
    const h = Math.max(78, end - top);

    const customerX = c.x + companyW + 10;
    box(c, customerX, top, customerW, h, { radius: 3 });
    fieldRows(c, customerShort(c), customerX + 10, top + 9, customerW - 20);

    const numberX = c.x + c.width - numberW;
    box(c, numberX, top, numberW, h, { radius: 3, fill: COLOR.fill });
    fit(c, upper(c.labels.shortTitle), numberX + 11, top + 12, numberW - 22, { size: 8 });
    fit(c, `Nº ${c.number}`, numberX + 11, top + 25, numberW - 22, { bold: true, size: 17, min: 9 });
    fit(c, c.issueDate, numberX + 11, top + 50, numberW - 22, { size: 8 });

    let y = notice(c, top + h + 8);
    y = fieldRows(c, saleRow(c), c.x, y, c.width) + 8;
    y = itemsTable(c, y, { photoSize: 34, head: { fill: COLOR.fill, top: true } });
    const middle = c.shipping ? [fieldsSpec(c, 'TRANSPORTE', shippingStacked(c), 1.2)] : [];
    y = columns(c, plain, [
        paymentsSpec(c, 'PAGAMENTO', 1.1),
        ...middle,
        totalsSpec(c, { style: { stroke: COLOR.text, radius: 3 } }),
    ], y, { gutter: 22 });
    notesAndSignature(c, plain, y);
}

// Pagamento e totais dividindo a mesma seção.
function paymentBesideTotals(c) {
    const pay = paymentsSpec(c);
    const totals = totalsSpec(c);
    return {
        title: 'PAGAMENTO',
        height: Math.max(pay.height, totals.height),
        draw: (x, y, w) => {
            pay.draw(x, y, w * 0.52, null);
            totals.draw(x + w * 0.58, y, w * 0.42, null);
        },
    };
}

// Títulos das seções numa coluna à esquerda.
function leftTitlesModel(c) {
    let y = header(c);
    const flat = (spec) => { y = section(c, left, spec, y, 0); };
    flat(fieldsSpec(c, 'CLIENTE', c.wide ? customerWide(c) : customerFull(c)));
    flat(fieldsSpec(c, 'VENDA', saleRow(c)));
    y = itemsTable(c, y, {
        merged: true,
        x: c.x + LEFT_W + 10,
        width: c.width - LEFT_W - 10,
        line: { color: COLOR.soft, skipLast: true },
        close: (y0, y1) => leftLabel(c, 'PRODUTOS', y0, y1),
    }) - GAP;
    if (c.wide) flat(paymentBesideTotals(c));
    else {
        flat(paymentsSpec(c));
        flat(totalsSpec(c));
    }
    if (c.shipping) flat(fieldsSpec(c, 'TRANSPORTE', shippingRow(c)));
    notesAndSignature(c, left, y);
}

// Proposta comercial, em formato de carta.
function proposalModel(c) {
    const { customer, labels, sale } = c;
    logo(c, c.x, 24, 96, 58);
    const end = companyBlock(c, c.x + 120, 27, c.width - 120, { size: 9, align: 'right' });
    let y = Math.max(end, 82) + 8;
    rule(c, y, { weight: 0.8 });
    y = notice(c, y + 14);
    fit(c, labels.directSale ? labels.shortTitle : 'Proposta comercial', c.x, y, c.width, { bold: true, size: 17 });
    const reference = [
        `${labels.shortTitle} nº ${c.number}`,
        c.issueDate,
        sale.order ? `Pedido do cliente ${sale.order}` : '',
    ].filter(Boolean).join('  |  ');
    fit(c, reference, c.x, y + 21, c.width, { size: 8, color: COLOR.muted });
    const referenceEnd = y + 42;

    // Na folha deitada o destinatário fica ao lado do título.
    const toX = c.wide ? c.x + c.width * 0.45 : c.x;
    const toW = c.x + c.width - toX;
    y = c.wide ? y + 2 : referenceEnd;
    fit(c, `À ${customer.name}`, toX, y, toW, { bold: true, size: 9.5 });
    const contact = [
        customer.taxId ? `CNPJ / CPF ${customer.taxId}` : '',
        customer.stateRegistration ? `IE ${customer.stateRegistration}` : '',
        customer.phone,
        customer.email,
    ].filter(Boolean).join('  |  ');
    const address = [customer.streetAndNeighborhood, customer.city, customer.zip ? `CEP ${customer.zip}` : ''].filter(Boolean).join(' - ');
    y += 14;
    [address, contact].filter(Boolean).forEach((line) => {
        fit(c, line, toX, y, toW, { size: 8, min: 6, color: COLOR.muted });
        y += 11;
    });
    y = Math.max(y + 8, c.wide ? referenceEnd : 0);
    const intro = labels.directSale
        ? 'Relacionamos abaixo os produtos e as condições da venda.'
        : 'Prezados, apresentamos abaixo os produtos e as condições do orçamento solicitado.';
    fit(c, intro, c.x, y, c.width, { size: 9 });

    y = itemsTable(c, y + 20, { merged: true, head: { top: true }, line: { color: COLOR.soft, skipLast: true } }) - GAP;
    y = ensure(c, y, BIG_H + 4);
    bigTotal(c, c.x, y, c.width);
    rule(c, y, { weight: 0.8 });
    rule(c, y + BIG_H, { weight: 0.8 });
    const shippingFields = c.wide ? shippingStacked : shippingRow;
    const delivery = fieldsSpec(c, 'ENTREGA', [
        ...(c.shipping ? shippingFields(c) : []),
        c.wide
            ? [[60, 'Operação', sale.operation], [40, 'Frete por conta de', sale.freight]]
            : [[1, 'Frete por conta de', sale.freight], [1, 'Operação', sale.operation]],
    ]);
    y = columns(c, plain, [
        paymentsSpec(c, 'CONDIÇÕES DE PAGAMENTO', 1),
        ...(c.wide ? [delivery] : []),
        totalRowsSpec(c, 'COMPOSIÇÃO DO VALOR'),
    ], y + BIG_H + 12, { gutter: 26 });
    if (!c.wide) y = section(c, plain, delivery, y);
    notesAndSignature(c, plain, y, sale.seller ? {
        belowH: 26,
        below: (at) => {
            fit(c, 'Atenciosamente,', c.x, at + 4, c.width / 2, { size: 9 });
            fit(c, sale.seller, c.x, at + 17, c.width / 2, { bold: true, size: 9 });
        },
    } : {});
}

// Cliente e total juntos no topo.
function totalOnTopModel(c) {
    let y = header(c);
    const rows = c.wide ? customerWide(c) : customerShort(c);
    const h = Math.max(fieldsHeight(rows) + 20, 68);
    const totalW = 172;
    const totalX = c.x + c.width - totalW;
    box(c, totalX, y, totalW, h, { fill: COLOR.fill, stroke: null });
    box(c, c.x, y, c.width, h, { weight: 0.8 });
    c.doc.lineWidth(0.8).moveTo(totalX, y).lineTo(totalX, y + h).stroke();
    fieldRows(c, rows, c.x + 12, y + 11, c.width - totalW - 20);
    fit(c, c.labels.total, totalX + 12, y + 12, totalW - 24, { bold: true, size: 8 });
    fit(c, c.totals.total, totalX + 12, y + 25, totalW - 24, { bold: true, size: 22, min: 10 });
    fit(c, c.paymentSummary, totalX + 12, y + 53, totalW - 24, { size: 8, min: 6 });
    y = fieldRows(c, saleRow(c), c.x, y + h + 10, c.width) + GAP;
    y = itemsTable(c, y, { striped: true, line: null, head: { weight: 0.8 }, close: (y0, y1) => rule(c, y1, { weight: 0.8 }) });
    y = paymentAndTotals(c, plain, y, totalRowsSpec(c, 'COMPOSIÇÃO DO TOTAL'), { gutter: 26 });
    closing(c, plain, y);
}

// Títulos em faixa preta.
function blackTitlesModel(c) {
    let y = customerAndSale(c, bar, header(c), { gap: 8, titles: ['DADOS DO CLIENTE', 'DADOS DA VENDA'] });
    const count = `${c.items.length} ${c.items.length === 1 ? 'item' : 'itens'}`;
    y = itemsTable(c, y, {
        head: { fill: COLOR.fill },
        line: { color: COLOR.soft, skipLast: true },
        open: (at) => { blackBar(c, 'PRODUTOS', count, c.x, at, c.width); return at + 16; },
        close: (y0, y1) => box(c, c.x, y0, c.width, y1 - y0),
    });
    y = paymentAndTotals(c, bar, y, totalsSpec(c, { framed: true }));
    closing(c, bar, y);
}

// Canhoto destacável para o cliente aprovar: no pé da última folha ou, na
// folha deitada, numa faixa à direita da primeira.
const SLIP_H = 78;

const APPROVAL_CHOICES = ['Aprovado', 'Aprovado com alterações', 'Não aprovado'];
const SIDE_SLIP_W = 164;

function approvalSideSlip(c, x) {
    const { doc, labels } = c;
    const top = 24;
    const h = doc.page.height - FOOTER_H - 10 - top;
    const inner = x + 12;
    const w = SIDE_SLIP_W - 24;
    doc.lineWidth(0.8).strokeColor(COLOR.text).dash(3, { space: 3 })
        .moveTo(x - 10, top).lineTo(x - 10, top + h).stroke().undash();
    box(c, x, top, SIDE_SLIP_W, h, { radius: 3 });

    let y = top + 12;
    if (logo(c, inner + 20, y, w - 40, 58, 'center')) y += 70;
    fit(c, labels.directSale ? 'RECEBIMENTO DA VENDA DIRETA' : 'APROVAÇÃO DO ORÇAMENTO', inner, y, w, { bold: true, size: 8 });
    fit(c, `Nº ${c.number}`, inner, y + 13, w, { bold: true, size: 15, min: 8 });
    fit(c, c.issueDate, inner, y + 33, w, { size: 8 });
    y += 52;
    [['Cliente', c.customer.name, 8], [labels.total, c.totals.total, 13]].forEach(([label, value, size]) => {
        fit(c, label, inner, y, w, { size: 6, color: COLOR.muted });
        fit(c, value, inner, y + 9, w, { bold: true, size, min: 5.5 });
        y += 14 + size;
    });
    if (!labels.directSale) {
        y += 10;
        APPROVAL_CHOICES.forEach((label) => {
            box(c, inner, y, 9, 9);
            fit(c, label, inner + 15, y + 1, w - 15, { size: 8 });
            y += 18;
        });
    }
    ['Data', 'Nome', 'Assinatura'].forEach((label, index) => {
        const lineY = top + h - 22 - (2 - index) * 42;
        rule(c, lineY, { x: inner, width: w });
        fit(c, label, inner, lineY + 4, w, { size: 6.5, align: 'center', color: COLOR.muted });
    });
}

function approvalSlip(c, startY) {
    ensure(c, startY, SLIP_H + 12);
    const { doc, labels } = c;
    const y = doc.page.height - FOOTER_H - 10 - SLIP_H;
    rule(c, y - 9, { weight: 0.8, dash: 3 });
    box(c, c.x, y, c.width, SLIP_H, { radius: 3 });
    const hasLogo = logo(c, c.x + 10, y + 12, 72, SLIP_H - 24);
    const x = c.x + (hasLogo ? 96 : 12);
    const w = c.x + c.width - 12 - x;
    const title = labels.directSale ? 'RECEBIMENTO DA VENDA DIRETA' : 'APROVAÇÃO DO ORÇAMENTO';
    fit(c, `${title} Nº ${c.number}`, x, y + 10, w * 0.44, { bold: true, size: 8 });
    fit(c, c.customer.name, x + w * 0.45, y + 10, w * 0.34, { size: 8 });
    fit(c, c.totals.total, x + w * 0.8, y + 10, w * 0.2, { bold: true, size: 8, align: 'right' });
    if (!labels.directSale) {
        let cx = x;
        APPROVAL_CHOICES.forEach((label) => {
            box(c, cx, y + 26, 8, 8);
            fit(c, label, cx + 12, y + 26.5, 100, { size: 8 });
            cx += 12 + doc.widthOfString(label) + 16;
        });
    }
    const gap = 14;
    const free = w - gap * 2;
    [['Data', 0.2], ['Nome', 0.35], ['Assinatura', 0.45]].reduce((cx, [label, share]) => {
        rule(c, y + 60, { x: cx, width: free * share });
        fit(c, label, cx, y + 63, free * share, { size: 6.5, align: 'center', color: COLOR.muted });
        return cx + free * share + gap;
    }, x);
}

function approvalSlipModel(c) {
    if (c.wide) {
        approvalSideSlipModel(c);
        return;
    }
    let y = header(c);
    y = section(c, boxed, fieldsSpec(c, 'CLIENTE', customerFull(c)), y);
    y = section(c, boxed, fieldsSpec(c, 'VENDA', saleRow(c)), y);
    y = itemsTable(c, y, { head: { fill: COLOR.fill, top: true } });
    y = columns(c, boxed, [paymentsSpec(c), totalsSpec(c, { framed: true })], y);
    approvalSlip(c, notes(c, boxed, shipping(c, boxed, y)));
}

function approvalSideSlipModel(c) {
    // As folhas seguintes não têm canhoto e usam a largura toda.
    const fullWidth = c.width;
    const { newPage } = c;
    c.newPage = () => {
        c.width = fullWidth;
        return newPage();
    };
    approvalSideSlip(c, c.x + fullWidth - SIDE_SLIP_W);
    c.width = fullWidth - SIDE_SLIP_W - 20;

    let y = header(c);
    y = section(c, boxed, fieldsSpec(c, 'CLIENTE E VENDA', [...customerWide(c), ...saleRow(c)]), y);
    y = itemsTable(c, y, { head: { fill: COLOR.fill, top: true } });
    y = paymentAndTotals(c, boxed, y, totalsSpec(c, { framed: true }));
    notes(c, boxed, y);
    c.width = fullWidth;
}

export const LAYOUTS = Object.freeze({
    BLACK_BAR: blackBarModel,
    SIDE_COLUMN: sideColumnModel,
    LARGE_PHOTOS: largePhotosModel,
    PRODUCT_CARDS: productCardsModel,
    LANDSCAPE: landscapeModel,
    LEFT_TITLES: leftTitlesModel,
    PROPOSAL: proposalModel,
    TOTAL_ON_TOP: totalOnTopModel,
    BLACK_TITLES: blackTitlesModel,
    APPROVAL_SLIP: approvalSlipModel,
});
