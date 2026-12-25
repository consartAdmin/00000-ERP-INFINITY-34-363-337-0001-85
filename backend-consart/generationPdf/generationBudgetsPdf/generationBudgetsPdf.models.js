// ╔══════════════════════════════════════════════════════════════════════╗
// ║ generationBudgetsPdf.models.js — PDF do orçamento nos 10 modelos      ║
// ║ escolhidos na engrenagem dos Orçamentos (Parâmetros globais).         ║
// ║ Cores da NF-e: títulos em preto, cinza claro e linhas finas.          ║
// ╚══════════════════════════════════════════════════════════════════════╝

import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetPdfFilename, contentDisposition } from './generationBudgetsPdf.filename.js';
import { FIXED_ORIENTATION } from './generationBudgetsPdf.templates.js';
import { buildBudgetPdfData } from './models/budgetPdfModels.data.js';
import { MARGIN, continuation, footers } from './models/budgetPdfModels.draw.js';
import { LAYOUTS } from './models/budgetPdfModels.layouts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function openOutput(doc, { output, res, stream, filename, dir }) {
    if (output === 'response') {
        if (!res?.setHeader) throw new Error('Para output="response", informe { res }.');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', contentDisposition(filename));
        doc.pipe(res);
        return Promise.resolve();
    }

    if (output === 'stream') {
        const writable = stream || res;
        if (!writable?.write) throw new Error('Para output="stream", informe { stream } ou { res }.');
        doc.pipe(writable);
        return Promise.resolve();
    }

    if (output === 'file') {
        fs.mkdirSync(dir, { recursive: true });
        const fullPath = path.join(dir, filename.replace(/[/\\:*?"<>|]+/g, '-'));
        const file = fs.createWriteStream(fullPath);
        doc.pipe(file);
        return new Promise((resolve, reject) => {
            file.on('finish', () => resolve(fullPath));
            file.on('error', reject);
        });
    }

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    return new Promise((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });
}

export function createModelGenerator(template) {
    const layout = LAYOUTS[template];

    return async function generateBudgetPdf(budget = {}, options = {}) {
        const {
            company = {},
            output = 'response',
            res = null,
            stream = null,
            filename = budgetPdfFilename(budget),
            dir = path.resolve(__dirname, '../../public/pdfs'),
            paymentMethodResolver = null,
            orientation = 'portrait',
            withImages = true,
        } = options;

        const data = await buildBudgetPdfData(budget, { company, paymentMethodResolver, withImages });
        const wanted = FIXED_ORIENTATION[template] || String(orientation).toLowerCase();

        const doc = new PDFDocument({
            size: 'A4',
            layout: wanted === 'landscape' ? 'landscape' : 'portrait',
            // Rodapé e quebras de folha são controlados pelos modelos; margem
            // inferior 0 evita que o PDFKit abra outra folha sozinho.
            margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 },
            bufferPages: true,
            info: { Title: filename.replace(/\.pdf$/i, '') },
        });
        const done = openOutput(doc, { output, res, stream, filename, dir });

        const context = {
            ...data,
            doc,
            x: MARGIN,
            width: doc.page.width - MARGIN * 2,
            wide: doc.page.width > doc.page.height, // folha deitada
        };
        context.newPage = () => {
            doc.addPage();
            return continuation(context);
        };

        layout(context);
        footers(context);
        doc.end();
        return done;
    };
}
