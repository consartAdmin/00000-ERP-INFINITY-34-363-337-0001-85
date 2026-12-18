// ╔══════════════════════════════════════════════════════════════════════╗
// ║ emailProvidersController.js — Provedores de e-mail (ESM)             ║
// ║ Base: /api/email/accounts/providers                                  ║
// ║ Tabela email_providers criada no primeiro uso, com os provedores     ║
// ║ padrão (gmail, outlook, office365, hostinger, zoho) já cadastrados.  ║
// ║ email_accounts.provider guarda o "code" do provedor.                 ║
// ╚══════════════════════════════════════════════════════════════════════╝

import pool from '../config/db.js';

const DEFAULT_PROVIDERS = [
  ['gmail', 'Gmail', 'smtp.gmail.com', 587, false, 'imap.gmail.com', 993, true],
  ['outlook', 'Outlook', 'smtp-mail.outlook.com', 587, false, 'outlook.office365.com', 993, true],
  ['office365', 'Office 365', 'smtp.office365.com', 587, false, 'outlook.office365.com', 993, true],
  ['hostinger', 'Hostinger', 'smtp.hostinger.com', 465, true, 'imap.hostinger.com', 993, true],
  ['zoho', 'Zoho', 'smtp.zoho.com', 465, true, 'imap.zoho.com', 993, true],
];

let ensured = null;

async function ensureTable() {
  if (!ensured) {
    ensured = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS email_providers (
          id          SERIAL PRIMARY KEY,
          code        VARCHAR(60)  NOT NULL UNIQUE,
          name        VARCHAR(120) NOT NULL,
          smtp_host   VARCHAR(180),
          smtp_port   INTEGER,
          smtp_secure BOOLEAN NOT NULL DEFAULT FALSE,
          imap_host   VARCHAR(180),
          imap_port   INTEGER,
          imap_secure BOOLEAN NOT NULL DEFAULT TRUE,
          active      BOOLEAN NOT NULL DEFAULT TRUE,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      for (const p of DEFAULT_PROVIDERS) {
        await pool.query(
          `INSERT INTO email_providers (code, name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, imap_secure)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (code) DO NOTHING`,
          p,
        );
      }
    })().catch((err) => { ensured = null; throw err; });
  }
  return ensured;
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

const toPort = (value) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 && n <= 65535 ? n : null;
};
const toBool = (value, fallback) => {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return fallback;
};
const cleanHost = (value) => {
  const s = String(value ?? '').trim().toLowerCase();
  return s || null;
};

/* GET /api/email/accounts/providers */
export async function listEmailProvidersHandler(req, res) {
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT id, code, name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, imap_secure, active
         FROM email_providers WHERE active = TRUE ORDER BY name`,
    );
    return res.json({ ok: true, providers: rows });
  } catch (err) {
    console.error('[emailProvidersController] list', err?.message || err);
    return res.status(500).json({ ok: false, message: 'Erro ao listar provedores de e-mail.', details: err?.message || null });
  }
}

/* POST /api/email/accounts/providers */
export async function createEmailProviderHandler(req, res) {
  try {
    await ensureTable();
    const body = req.body || {};
    const name = String(body.name ?? '').trim();
    if (!name) return res.status(400).json({ ok: false, message: 'Informe o nome do provedor.' });

    const base = slugify(name);
    if (!base || base === 'custom') {
      return res.status(400).json({ ok: false, message: 'Nome de provedor inválido.' });
    }

    const exists = await pool.query(
      'SELECT id FROM email_providers WHERE code = $1 OR LOWER(name) = LOWER($2) LIMIT 1',
      [base, name],
    );
    if (exists.rowCount) {
      return res.status(409).json({ ok: false, message: `O provedor "${name}" já está cadastrado.` });
    }

    const { rows } = await pool.query(
      `INSERT INTO email_providers (code, name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, imap_secure)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, name, smtp_host, smtp_port, smtp_secure, imap_host, imap_port, imap_secure, active`,
      [
        base,
        name.slice(0, 120),
        cleanHost(body.smtp_host),
        toPort(body.smtp_port),
        toBool(body.smtp_secure, false),
        cleanHost(body.imap_host),
        toPort(body.imap_port),
        toBool(body.imap_secure, true),
      ],
    );
    return res.status(201).json({ ok: true, provider: rows[0] });
  } catch (err) {
    console.error('[emailProvidersController] create', err?.message || err);
    return res.status(500).json({ ok: false, message: 'Erro ao cadastrar provedor de e-mail.', details: err?.message || null });
  }
}
