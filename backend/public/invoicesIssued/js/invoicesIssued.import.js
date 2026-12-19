// ╔══════════════════════════════════════════════════════════════════════╗
// ║ invoicesIssued.import.js — Importar notas do sistema anterior        ║
// ║ Chaves de acesso (situação na SEFAZ) e/ou XMLs (cliente, valor)      ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { API_BASE } from './invoicesIssued.config.js';
import { apiFetch } from './invoicesIssued.api.js';

const $ = (id) => document.getElementById(id);

const RESULT_LABEL = {
  imported: 'Importada',
  updated: 'Atualizada',
  skipped: 'Já existia',
  error: 'Erro',
};

const STATUS_LABEL = {
  AUTORIZADO: 'autorizada',
  CANCELADO: 'cancelada',
  DENEGADO: 'denegada',
  PENDENTE: 'pendente',
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getAuthHeader() {
  const token = [
    localStorage.getItem('auth_token'),
    localStorage.getItem('token'),
    sessionStorage.getItem('auth_token'),
    sessionStorage.getItem('token'),
  ].map((v) => String(v || '').trim()).find(Boolean);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function setVisible(visible) {
  const modal = $('importLegacyModal');
  if (!modal) return;
  modal.classList.toggle('is-hidden', !visible);
  modal.classList.toggle('is-open', visible);
  modal.setAttribute('aria-hidden', visible ? 'false' : 'true');
  document.body.classList.toggle('modal-open', visible);
}

function renderResults(sections) {
  const box = $('importLegacyResult');
  if (!box) return;
  const rows = sections.flatMap((s) => s.results || []);
  const totals = sections.reduce((acc, s) => {
    for (const k of ['imported', 'updated', 'skipped', 'errors']) acc[k] += Number(s[k] || 0);
    return acc;
  }, { imported: 0, updated: 0, skipped: 0, errors: 0 });

  box.innerHTML = `
    <p class="import-legacy-summary">
      <strong>${totals.imported}</strong> importada(s) ·
      <strong>${totals.updated}</strong> atualizada(s) ·
      <strong>${totals.skipped}</strong> já existia(m) ·
      <strong>${totals.errors}</strong> com erro
    </p>
    <div class="import-legacy-table-wrap">
      <table class="import-legacy-table">
        <thead><tr><th>Nota</th><th>Chave / arquivo</th><th>Resultado</th></tr></thead>
        <tbody>
          ${rows.map((r) => `
            <tr class="is-${escapeHtml(r.result)}">
              <td>${escapeHtml(r.number || '—')}</td>
              <td class="mono">${escapeHtml(r.key || '')}${r.file ? `<br><small>${escapeHtml(r.file)}</small>` : ''}</td>
              <td>${escapeHtml(RESULT_LABEL[r.result] || r.result)}${r.status ? ` (${escapeHtml(STATUS_LABEL[r.status] || r.status)})` : ''}${r.message ? `<br><small>${escapeHtml(r.message)}</small>` : ''}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

async function runImport() {
  const btn = $('btnRunImportLegacy');
  const keysText = String($('importLegacyKeys')?.value || '').trim();
  const files = Array.from($('importLegacyFiles')?.files || []);
  const box = $('importLegacyResult');

  if (!keysText && !files.length) {
    if (box) box.innerHTML = '<p class="import-legacy-summary">Cole ao menos uma chave ou selecione os XMLs.</p>';
    return;
  }

  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Importando...';
  if (box) box.innerHTML = '<p class="import-legacy-summary">Importando, aguarde...</p>';

  const sections = [];
  try {
    // XML primeiro: cria as notas completas; as chaves depois só atualizam ou criam as que faltam
    if (files.length) {
      const form = new FormData();
      files.forEach((f) => form.append('files', f, f.name));
      const res = await fetch(`${API_BASE}/import/xml`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeader(),
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false) throw new Error(data?.error || `Erro HTTP ${res.status}`);
      sections.push(data);
    }

    if (keysText) {
      sections.push(await apiFetch(`${API_BASE}/import/keys`, {
        method: 'POST',
        body: JSON.stringify({ keys: keysText }),
      }));
    }

    renderResults(sections);
    $('statusFilter')?.dispatchEvent(new Event('change')); // recarrega a lista (busca automática)
  } catch (err) {
    if (sections.length) renderResults(sections);
    if (box) box.insertAdjacentHTML('beforeend', `<p class="import-legacy-summary is-error">${escapeHtml(err?.message || err)}</p>`);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

/** Botão só aparece com INVOICES_ISSUED_LEGACY_IMPORT = ON (tela Funcionalidades). */
async function isLegacyImportEnabled() {
  try {
    const res = await fetch(`/api/app-features/INVOICES_ISSUED_LEGACY_IMPORT/resolve?_=${Date.now()}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...getAuthHeader() },
    });
    if (!res.ok) return false;
    const json = await res.json().catch(() => ({}));
    const feature = json?.feature ?? json?.data?.feature ?? null;
    return Boolean(feature)
      && feature.enabled !== false
      && String(feature.optionCode ?? feature.option_code ?? 'OFF').toUpperCase() === 'ON';
  } catch {
    return false;
  }
}

export async function initImportLegacy() {
  const openBtn = $('btnImportLegacy');
  if (openBtn) openBtn.hidden = !(await isLegacyImportEnabled());

  $('btnImportLegacy')?.addEventListener('click', () => {
    $('importLegacyResult').innerHTML = '';
    setVisible(true);
    $('importLegacyKeys')?.focus();
  });

  document.querySelectorAll('[data-import-close]').forEach((el) => el.addEventListener('click', () => setVisible(false)));

  $('importLegacyFiles')?.addEventListener('change', (e) => {
    const n = e.target.files?.length || 0;
    const info = $('importLegacyFilesInfo');
    if (info) info.textContent = n ? `${n} arquivo(s) selecionado(s).` : 'Completa cliente, valor e data, e permite baixar XML e DANFE.';
  });

  $('btnRunImportLegacy')?.addEventListener('click', runImport);
}
