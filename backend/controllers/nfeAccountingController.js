// ╔══════════════════════════════════════════════════════════════════════╗
// ║ nfeAccountingController.js — "Enviar à contabilidade"                ║
// ║ CONSART ERP | ESM                                                    ║
// ║                                                                      ║
// ║ Um único .zip com os XMLs de todas as notas do filtro da tela +      ║
// ║ relatório PDF + relatório Excel, para baixar ou enviar por e-mail.   ║
// ║                                                                      ║
// ║ Recebidas (Caixa de Entrada DF-e):                                    ║
// ║   GET  /api/nfe-inbox/contabilidade/resumo   ?situacao&manifestacao&dataIni&dataFim&q
// ║   GET  /api/nfe-inbox/contabilidade/zip      (mesmos filtros)         ║
// ║   POST /api/nfe-inbox/contabilidade/enviar   { filtros, to, subject, message }
// ║ Emitidas (Notas Fiscais Emitidas):                                    ║
// ║   GET  /api/invoices-issued/contabilidade/resumo ?q&status&dateFrom&dateTo
// ║   GET  /api/invoices-issued/contabilidade/zip                         ║
// ║   POST /api/invoices-issued/contabilidade/enviar                      ║
// ║                                                                      ║
// ║ O e-mail sai pela conta padrão do usuário logado (E-mails por        ║
// ║ Usuário); o "Para" sugerido é Empresas › Contabilista (accountant_email).
// ╚══════════════════════════════════════════════════════════════════════╝

import archiver from 'archiver';

import pool from '../config/db.js';
import * as nfeInboxApi from '../repositories/nfeInbox/nfeInbox.index.js';
import { TB as TB_INBOX, MIN_XML_LEN } from '../repositories/nfeInbox/nfeInbox.constants.js';
import tecnoSpeedDfeApi from '../repositories/tecnoSpeedDFe/tecnoSpeedDFe.index.js';
import invoicesIssuedApi from '../repositories/invoicesIssued/invoicesIssued.index.js';
import { getIssuedInvoiceXml } from './invoicesIssuedController.js';
import { resolveSendAccountId } from './invoicesIssuedEmailController.js';
import { sendMailByAccount } from '../services/email/sendMailByAccount.js';
import { createAuditLog } from '../repositories/auditLogs/auditLogs.index.js';
import { generateNfeAccountingPdf } from '../generationPdf/generationNfeAccountingPdf.js';
import { generateNfeAccountingExcel } from '../generationExcel/generationNfeAccountingExcel.js';

export const MAX_NOTES = 5000;
// Gmail/Outlook recusam anexos acima de ~25 MB (já contando a codificação base64).
export const MAX_ZIP_BYTES = 18 * 1024 * 1024;
const XML_CONCURRENCY = 4;

const SITUACAO_LABELS = { AUTORIZADA: 'Autorizada', CANCELADA: 'Cancelada', DENEGADA: 'Denegada' };
const MANIFESTACAO_LABELS = {
    SEM: 'Sem manifestação',
    CIENCIA: 'Ciência da operação',
    CONFIRMACAO: 'Confirmada',
    DESCONHECIMENTO: 'Desconhecida',
    NAO_REALIZADA: 'Não realizada',
};

/* ======================================================================
   Helpers
====================================================================== */

const safe = (v) => String(v ?? '').trim();
const onlyDigits = (v) => String(v ?? '').replace(/\D/g, '');
const isCancelled = (s) => /CANCEL/i.test(String(s || ''));

function ymd(v) {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(safe(v));
    return m ? m[1] : '';
}

function br(v) {
    const d = ymd(v);
    return d ? d.split('-').reverse().join('/') : '';
}

function periodText(from, to) {
    if (from && to) return `${br(from)} a ${br(to)}`;
    if (from) return `a partir de ${br(from)}`;
    if (to) return `até ${br(to)}`;
    return 'Todo o período';
}

function titleCase(s) {
    const t = safe(s);
    return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : '';
}

function money(v) {
    const n = Number(v);
    return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function sanitizeFilename(value, fallback = 'arquivo') {
    return safe(value || fallback).replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_') || fallback;
}

function parseRecipients(value) {
    const list = (Array.isArray(value) ? value : [value])
        .flatMap((item) => safe(item).split(/[;,\n]+/))
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    return [...new Set(list)];
}

const isValidEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getUserId(req) {
    const id = Number(req.user?.user_id ?? req.user?.id ?? null);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i], i);
        }
    });
    await Promise.all(workers);
    return out;
}

function httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

/* ======================================================================
   Fontes (recebidas / emitidas)
   Cada fonte devolve linhas normalizadas:
   { date, number, series, key, party_name, party_doc, total, status, has_xml, _raw }
====================================================================== */

const SOURCES = {
    recebidas: {
        label: 'recebidas',
        readFilters(src = {}) {
            return {
                cnpjEmpresa: src.cnpjEmpresa ? onlyDigits(src.cnpjEmpresa) : null,
                situacao: safe(src.situacao) || null,
                manifestacao: safe(src.manifestacao) || null,
                dataIni: ymd(src.dataIni) || null,
                dataFim: ymd(src.dataFim) || null,
                q: safe(src.q) || null,
                // Notas marcadas na lista (Ações em lote); vazio = todas do filtro
                ids: safe(src.ids) || null,
                sort: safe(src.sort) || undefined,
                order: safe(src.order) || undefined,
            };
        },
        filterLines(f) {
            return [
                ['Período', periodText(f.dataIni, f.dataFim)],
                ['Situação', SITUACAO_LABELS[f.situacao] || f.situacao || 'Todas'],
                ['Manifestação', MANIFESTACAO_LABELS[f.manifestacao] || f.manifestacao || 'Todas'],
                ['Busca', f.q || '—'],
                ...(f.ids ? [['Seleção', `${String(f.ids).split(',').filter(Boolean).length} nota(s) marcada(s)`]] : []),
            ];
        },
        period: (f) => ({ from: f.dataIni, to: f.dataFim }),
        async load(f) {
            const total = await nfeInboxApi.count(f);
            if (total > MAX_NOTES) {
                throw httpError(422, `O filtro tem ${total} notas. O limite é ${MAX_NOTES}; diminua o período.`);
            }
            const raw = total
                ? await nfeInboxApi.list({ ...f, limit: MAX_NOTES, offset: 0 })
                : [];
            return raw.map((r) => ({
                date: r.data_emissao || r.data_autorizacao,
                number: r.numero,
                series: r.serie,
                key: onlyDigits(r.chave_nfe),
                party_name: r.emitente_razao,
                party_doc: r.emitente_cnpj,
                total: r.valor_total,
                status: r.situacao || 'AUTORIZADA',
                has_xml: r.has_xml === true,
                _raw: r,
            }));
        },
        companyCnpj: (rows) => onlyDigits(rows[0]?._raw?.cnpj_empresa),
        async fetchXmls(rows) {
            const ids = rows.map((r) => r._raw.id).filter((id) => id != null);
            const stored = new Map();
            if (ids.length) {
                const { rows: dbRows } = await pool.query(
                    `SELECT id, xml_completo FROM ${TB_INBOX}
                      WHERE id = ANY($1) AND length(substr(xml_completo, 1, ${MIN_XML_LEN + 1})) > ${MIN_XML_LEN}`,
                    [ids],
                );
                dbRows.forEach((r) => stored.set(String(r.id), r.xml_completo));
            }
            return mapLimit(rows, XML_CONCURRENCY, async (row) => {
                const r = row._raw;
                let xml = stored.get(String(r.id)) || null;
                if (!xml && row.key.length === 44) {
                    try {
                        xml = await tecnoSpeedDfeApi.downloadXmlByKey(row.key, r.cnpj_empresa);
                        if (xml && String(xml).length > MIN_XML_LEN) {
                            await nfeInboxApi.saveXmlCompletoById(r.id, xml).catch(() => null);
                        } else {
                            xml = null;
                        }
                    } catch {
                        xml = null;
                    }
                }
                return xml ? String(xml) : null;
            });
        },
    },

    emitidas: {
        label: 'emitidas',
        readFilters(src = {}) {
            const status = safe(src.status);
            return {
                q: safe(src.q),
                status: status && status.toUpperCase() !== 'TODOS' ? status : undefined,
                dateFrom: ymd(src.dateFrom) || undefined,
                dateTo: ymd(src.dateTo) || undefined,
                sortBy: safe(src.sortBy) || undefined,
                sortDirection: safe(src.sortDirection) || undefined,
            };
        },
        filterLines(f) {
            return [
                ['Emissão', periodText(f.dateFrom, f.dateTo)],
                ['Status', f.status ? titleCase(f.status) : 'Todos'],
                ['Busca', f.q || '—'],
            ];
        },
        period: (f) => ({ from: f.dateFrom, to: f.dateTo }),
        async load(f) {
            const out = await invoicesIssuedApi.search({ ...f, limit: MAX_NOTES + 1, offset: 0 });
            if (out && out.ok === false) throw httpError(500, out.error || 'Erro ao consultar as notas emitidas.');
            const raw = Array.isArray(out?.rows) ? out.rows : [];
            if (raw.length > MAX_NOTES) {
                throw httpError(422, `O filtro tem mais de ${MAX_NOTES} notas; diminua o período.`);
            }
            return raw.map((r) => {
                const key = onlyDigits(r.nfe_key);
                return {
                    date: r.issued_date || r.issued_at,
                    number: r.nfe_number,
                    series: r.nfe_series ?? r.series ?? '',
                    key,
                    party_name: r.customer_name,
                    party_doc: r.customer_tax_id,
                    total: r.total_amount,
                    status: r.nfe_status_name || r.nfe_status_code || r.nfe_status || '',
                    // Estimativa (o resumo não busca XML): com chave ou id do provedor.
                    has_xml: key.length === 44 || Boolean(safe(r.nfe_provider_id)),
                    _raw: r,
                };
            });
        },
        companyCnpj: () => '',
        async fetchXmls(rows) {
            return mapLimit(rows, XML_CONCURRENCY, async (row) => {
                try {
                    const xml = await getIssuedInvoiceXml(row._raw);
                    return xml ? String(xml) : null;
                } catch (err) {
                    console.error('[nfeAccounting][emitidas][xml]', row._raw?.invoice_id, err?.message || err);
                    return null;
                }
            });
        },
    },
};

function getSource(kind) {
    const s = SOURCES[kind];
    if (!s) throw httpError(400, 'Tipo inválido.');
    return s;
}

/* ======================================================================
   Empresa / contador / conta de envio
====================================================================== */

async function loadEnterprise(cnpj = '') {
    try {
        const { rows } = await pool.query(
            `
              SELECT id, trade_name, corporate_name, cnpj, accountant_name, accountant_email
                FROM enterprises
               WHERE COALESCE(is_active, true) = true
               ORDER BY (regexp_replace(COALESCE(cnpj, ''), '\\D', '', 'g') = $1) DESC,
                        (NULLIF(TRIM(accountant_email), '') IS NOT NULL) DESC,
                        id ASC
               LIMIT 1
            `,
            [onlyDigits(cnpj)],
        );
        return rows[0] || null;
    } catch (err) {
        console.error('[nfeAccounting][enterprise]', err?.message || err);
        return null;
    }
}

async function loadAccountEmail(accountId) {
    try {
        const { rows } = await pool.query(
            'SELECT email_address AS email, label FROM public."emailAccounts" WHERE id = $1 LIMIT 1',
            [accountId],
        );
        return rows[0] || null;
    } catch {
        return null;
    }
}

function companyLabel(ent) {
    return safe(ent?.trade_name) || safe(ent?.corporate_name) || '';
}

function buildNames(source, f, companyName) {
    const { from, to } = source.period(f);
    const span = from || to ? `${from || 'inicio'}_a_${to || 'hoje'}` : 'todas';
    const base = `NFe-${source.label}_${span}`;
    const period = periodText(from, to);
    const subject = `XMLs NF-e ${source.label}${companyName ? ` — ${companyName}` : ''} — ${period}`;
    const message = [
        'Olá,',
        '',
        `Segue em anexo o arquivo .zip com os XMLs das NF-e ${source.label} (${period.toLowerCase().startsWith('todo') ? 'todo o período' : `período de ${period}`}) e o relatório das notas em PDF e Excel.`,
        '',
        'Atenciosamente,',
        companyName || 'CONSART ERP',
    ].join('\n');
    return {
        zipName: sanitizeFilename(`${base}.zip`),
        reportBase: `relatorio-nfe-${source.label}`,
        subject,
        message,
    };
}

/* ======================================================================
   Pacote (ZIP)
====================================================================== */

function zipToBuffer(entries) {
    return new Promise((resolve, reject) => {
        const archive = archiver('zip', { zlib: { level: 9 } });
        const chunks = [];
        archive.on('data', (c) => chunks.push(c));
        archive.on('error', reject);
        archive.on('end', () => resolve(Buffer.concat(chunks)));
        entries.forEach(({ name, content }) => archive.append(content, { name }));
        archive.finalize();
    });
}

/** Monta o ZIP completo. Exportado para testes. */
export async function buildAccountingPack(kind, query = {}) {
    const source = getSource(kind);
    const f = source.readFilters(query);
    const rows = await source.load(f);
    if (!rows.length) throw httpError(404, 'Nenhuma nota encontrada para os filtros informados.');

    const ent = await loadEnterprise(source.companyCnpj(rows));
    const companyName = companyLabel(ent);
    const names = buildNames(source, f, companyName);
    const filterLines = source.filterLines(f);

    const xmls = await source.fetchXmls(rows);
    const entries = [];
    const used = new Set();
    rows.forEach((row, i) => {
        row.has_xml = Boolean(xmls[i]);
        if (!xmls[i]) return;
        let name = `XML/${row.key || sanitizeFilename(`NFe-${row.number || i + 1}`)}-nfe.xml`;
        if (used.has(name)) name = name.replace(/\.xml$/, `-${i + 1}.xml`);
        used.add(name);
        entries.push({ name, content: xmls[i] });
    });

    const reportArgs = { kind, rows, filterLines, companyName };
    const [pdf, xlsx] = await Promise.all([
        generateNfeAccountingPdf(reportArgs),
        generateNfeAccountingExcel(reportArgs),
    ]);
    entries.push({ name: `${names.reportBase}.pdf`, content: pdf });
    entries.push({ name: `${names.reportBase}.xlsx`, content: xlsx });

    const buffer = await zipToBuffer(entries);
    const active = rows.filter((r) => !isCancelled(r.status));
    return {
        buffer,
        zipName: names.zipName,
        subject: names.subject,
        message: names.message,
        enterprise: ent,
        companyName,
        filterLines,
        stats: {
            count: rows.length,
            authorized: active.length,
            cancelled: rows.length - active.length,
            amount: active.reduce((s, r) => s + (Number(r.total) || 0), 0),
            xmls: rows.filter((r) => r.has_xml).length,
            missing_xml: rows.filter((r) => !r.has_xml).map((r) => r.key || r.number),
        },
    };
}

function sendError(res, err, tag) {
    const status = Number(err?.status) || 500;
    if (status >= 500) console.error(`[nfeAccounting][${tag}]`, err);
    return res.status(status).json({ ok: false, error: err?.message || 'Erro inesperado.' });
}

/* ======================================================================
   Handlers
====================================================================== */

function summaryHandler(kind) {
    return async (req, res) => {
        try {
            const source = getSource(kind);
            const f = source.readFilters(req.query);
            const rows = await source.load(f);
            const ent = await loadEnterprise(source.companyCnpj(rows));
            const companyName = companyLabel(ent);
            const names = buildNames(source, f, companyName);
            const accountId = await resolveSendAccountId(req);
            const account = await loadAccountEmail(accountId);
            const active = rows.filter((r) => !isCancelled(r.status));

            return res.json({
                ok: true,
                kind,
                count: rows.length,
                authorized: active.length,
                cancelled: rows.length - active.length,
                amount: active.reduce((s, r) => s + (Number(r.total) || 0), 0),
                xmls_estimated: rows.filter((r) => r.has_xml).length,
                filter_text: source.filterLines(f).map(([k, v]) => `${k}: ${v}`).join(' · '),
                zip_name: names.zipName,
                report_name: names.reportBase,
                subject: names.subject,
                message: names.message,
                to: safe(ent?.accountant_email),
                accountant_name: safe(ent?.accountant_name),
                company_name: companyName,
                from_email: safe(account?.email),
                max_notes: MAX_NOTES,
            });
        } catch (err) {
            return sendError(res, err, `${kind}:resumo`);
        }
    };
}

function zipHandler(kind) {
    return async (req, res) => {
        try {
            const pack = await buildAccountingPack(kind, req.query);
            await createAuditLog({
                tabela: kind === 'emitidas' ? 'invoicesIssued' : 'nfeInbox',
                register_id: null,
                operation: 'ACCOUNTING_ZIP_DOWNLOAD',
                user_id: getUserId(req),
                before: null,
                after: { filters: pack.filterLines, ...pack.stats, missing_xml: pack.stats.missing_xml.slice(0, 50) },
            }).catch(() => null);

            res.setHeader('Content-Type', 'application/zip');
            res.setHeader('Content-Disposition', `attachment; filename="${pack.zipName}"; filename*=UTF-8''${encodeURIComponent(pack.zipName)}`);
            res.setHeader('Content-Length', pack.buffer.length);
            res.setHeader('X-Notes-Count', String(pack.stats.count));
            res.setHeader('X-Xml-Count', String(pack.stats.xmls));
            return res.end(pack.buffer);
        } catch (err) {
            return sendError(res, err, `${kind}:zip`);
        }
    };
}

function sendHandler(kind) {
    return async (req, res) => {
        try {
            const body = req.body || {};
            const recipients = parseRecipients(body.to);
            if (!recipients.length) {
                return res.status(400).json({ ok: false, error: 'Informe o e-mail da contabilidade (Para).' });
            }
            if (recipients.length > 10) {
                return res.status(400).json({ ok: false, error: 'Informe no máximo 10 e-mails.' });
            }
            const invalid = recipients.filter((e) => !isValidEmail(e));
            if (invalid.length) {
                return res.status(400).json({ ok: false, error: `E-mail inválido: ${invalid.join(', ')}` });
            }

            const pack = await buildAccountingPack(kind, body.filters || {});
            if (pack.buffer.length > MAX_ZIP_BYTES) {
                const mb = (pack.buffer.length / 1024 / 1024).toFixed(1);
                return res.status(413).json({
                    ok: false,
                    error: `O arquivo ficou com ${mb} MB, acima do limite de e-mail (${MAX_ZIP_BYTES / 1024 / 1024} MB). Diminua o período ou use "Baixar .zip".`,
                });
            }

            const accountId = await resolveSendAccountId(req);
            const subject = safe(body.subject) || pack.subject;
            const text = safe(body.message) || pack.message;
            const s = pack.stats;
            const html = `
              <div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b">
                ${escapeHtml(text).replace(/\n/g, '<br/>')}
                <hr style="border:none;border-top:1px solid #dbe3ee;margin:16px 0"/>
                <p style="font-size:12px;color:#64748b;margin:0">
                  ${escapeHtml(pack.filterLines.map(([k, v]) => `${k}: ${v}`).join(' · '))}<br/>
                  ${s.count} notas (${s.authorized} autorizadas, ${s.cancelled} canceladas) · ${escapeHtml(money(s.amount))} · ${s.xmls} XMLs no arquivo
                </p>
              </div>`;

            const info = await sendMailByAccount(
                {
                    account_id: accountId,
                    to: recipients.join(', '),
                    subject,
                    text,
                    html,
                    attachments: [{ filename: pack.zipName, content: pack.buffer, contentType: 'application/zip' }],
                },
                { pgPool: pool },
            );

            await createAuditLog({
                tabela: kind === 'emitidas' ? 'invoicesIssued' : 'nfeInbox',
                register_id: null,
                operation: 'ACCOUNTING_EMAIL_SENT',
                user_id: getUserId(req),
                before: null,
                after: {
                    to: recipients,
                    subject,
                    account_id: accountId,
                    zip: pack.zipName,
                    bytes: pack.buffer.length,
                    filters: pack.filterLines,
                    ...s,
                    missing_xml: s.missing_xml.slice(0, 50),
                },
            }).catch(() => null);

            return res.json({
                ok: true,
                message: `E-mail enviado para ${recipients.join(', ')}.`,
                messageId: info?.messageId || null,
                zip: pack.zipName,
                ...s,
                missing_xml: s.missing_xml.slice(0, 50),
            });
        } catch (err) {
            if (!err?.status) {
                console.error(`[nfeAccounting][${kind}:enviar]`, err);
                return res.status(500).json({ ok: false, error: 'Erro ao enviar o e-mail.', details: err?.message || String(err) });
            }
            return sendError(res, err, `${kind}:enviar`);
        }
    };
}

export const inboxAccountingSummary = summaryHandler('recebidas');
export const inboxAccountingZip = zipHandler('recebidas');
export const inboxAccountingSend = sendHandler('recebidas');

export const issuedAccountingSummary = summaryHandler('emitidas');
export const issuedAccountingZip = zipHandler('emitidas');
export const issuedAccountingSend = sendHandler('emitidas');
