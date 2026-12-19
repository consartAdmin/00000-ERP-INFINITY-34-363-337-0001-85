// ╔════════════════════════════════════════════════════════════════════╗
// ║ FILE: customersList.settings.js                                    ║
// ║ MODULE: Customers List — ⚙ Configurações de Clientes               ║
// ║ Por campo do cadastro: Obrigatório (ao salvar o cliente), PDF e    ║
// ║ Excel (colunas dos relatórios). Vale para a empresa toda.          ║
// ║ API: GET/PUT /api/customers/settings                               ║
// ╚════════════════════════════════════════════════════════════════════╝

import { API_BASE } from './customersList.config.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const URL_SETTINGS = `${API_BASE}/api/customers/settings`;
const KINDS = ['required', 'pdf', 'excel'];
const FIELD_PROP = { required: 'required_fields', pdf: 'pdf_fields', excel: 'excel_fields' };

const st = { modal: null, fields: [], busy: false };

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function initCustomersSettings() {
  document.getElementById('btnSettings')?.addEventListener('click', () => void openSettings());
}

function buildModal() {
  if (st.modal) return st.modal;

  const wrap = document.createElement('div');
  wrap.id = 'customersSettingsModal';
  wrap.className = 'modal';
  wrap.innerHTML = `
    <div class="modal__backdrop" data-cfg-close></div>
    <div class="modal__dialog">
      <div class="modal__panel modal-width-7" role="dialog" aria-modal="true" aria-labelledby="cfgTitle">
        <header class="modal__header modal-header-color-6">
          <div>
            <h3 id="cfgTitle" class="modal__title">Configurações de Clientes</h3>
            <div class="muted" style="font-size:.8rem;">Valem para todos os usuários desta empresa.</div>
          </div>
          <button type="button" class="modal__close" aria-label="Fechar" data-cfg-close>&times;</button>
        </header>

        <div class="modal__body">
          <div class="modal-section">
            <div style="display:flex; align-items:center; justify-content:space-between; margin:4px 0 8px;">
              <h4 class="section-title">Campos do cadastro</h4>
              <button type="button" id="cfgRestore" class="btn btn-toolbar btn-sm" title="Voltar para os campos padrão">Restaurar padrão</button>
            </div>

            <div class="table-scroll table-row-h-28" style="max-height:58vh;">
              <table class="table table-fixed table-zebra table-zebra-hover table-sticky-head" style="width:100%;">
                <thead>
                  <tr>
                    <th style="text-align:left; padding-left:12px;">Campo</th>
                    <th class="table-col-w-5 text-center">Obrigatório</th>
                    <th class="table-col-w-4 text-center">PDF <input type="checkbox" data-cfg-all="pdf" title="Marcar/desmarcar todos" aria-label="Marcar todos do PDF" /></th>
                    <th class="table-col-w-4 text-center">Excel <input type="checkbox" data-cfg-all="excel" title="Marcar/desmarcar todos" aria-label="Marcar todos do Excel" /></th>
                  </tr>
                </thead>
                <tbody id="cfgTbody"></tbody>
              </table>
            </div>

            <div class="muted" style="font-size:.8rem; margin-top:6px;">
              Obrigatório: o cliente só é salvo com o campo preenchido (aviso "Cliente não foi salvo" dizendo qual falta).
              Caixa cinza = sempre obrigatório. "—" = não se aplica. PDF em paisagem: sugestão de até 12 campos.
            </div>
          </div>
        </div>

        <footer class="modal__footer modal-footer-color-2">
          <button type="button" class="btn btn-cancel btn-sm" data-cfg-close>Cancelar</button>
          <button type="button" id="cfgSave" class="btn btn-save btn-sm">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>
            <span>Salvar</span>
          </button>
        </footer>
      </div>
    </div>`;

  document.body.appendChild(wrap);
  st.modal = wrap;

  wrap.querySelectorAll('[data-cfg-close]').forEach((el) => el.addEventListener('click', closeSettings));
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSettings(); });
  wrap.querySelector('#cfgRestore').addEventListener('click', restoreDefaults);
  wrap.querySelector('#cfgSave').addEventListener('click', () => void saveSettings());
  wrap.querySelectorAll('[data-cfg-all]').forEach((el) => {
    el.addEventListener('change', () => {
      wrap.querySelectorAll(`input[data-cfg-kind="${el.dataset.cfgAll}"]:not(:disabled)`)
        .forEach((cb) => { cb.checked = el.checked; });
    });
  });
  wrap.querySelector('#cfgTbody').addEventListener('change', syncAllBoxes);

  return wrap;
}

function cell(field, kind, checked) {
  const def = field[kind];
  if (def === null || def === undefined) return '<span class="muted">—</span>';
  const locked = kind === 'required' && def === 'locked';
  return `<input type="checkbox" data-cfg-kind="${kind}" data-cfg-key="${esc(field.key)}"
    ${checked || locked ? 'checked' : ''} ${locked ? 'disabled title="Sempre obrigatório"' : ''}
    aria-label="${esc(field.label)}: ${kind === 'required' ? 'obrigatório' : kind.toUpperCase()}" />`;
}

function render(selected) {
  const tbody = st.modal.querySelector('#cfgTbody');
  let html = '';
  let group = null;
  for (const f of st.fields) {
    if (f.group !== group) {
      group = f.group;
      html += `<tr><td colspan="4" style="text-align:left; padding-left:12px; font-weight:700;">${esc(group)}</td></tr>`;
    }
    html += `<tr>
      <td style="text-align:left; padding-left:24px;">${esc(f.label)}</td>
      <td class="text-center">${cell(f, 'required', selected.required.has(f.key))}</td>
      <td class="text-center">${cell(f, 'pdf', selected.pdf.has(f.key))}</td>
      <td class="text-center">${cell(f, 'excel', selected.excel.has(f.key))}</td>
    </tr>`;
  }
  tbody.innerHTML = html;
  syncAllBoxes();
}

function syncAllBoxes() {
  for (const kind of ['pdf', 'excel']) {
    const all = [...st.modal.querySelectorAll(`input[data-cfg-kind="${kind}"]`)];
    const head = st.modal.querySelector(`[data-cfg-all="${kind}"]`);
    const on = all.filter((cb) => cb.checked).length;
    head.checked = all.length > 0 && on === all.length;
    head.indeterminate = on > 0 && on < all.length;
  }
}

function defaultsSelected() {
  const pick = (kind) => new Set(st.fields.filter((f) => f[kind] === true || f[kind] === 'locked').map((f) => f.key));
  return { required: pick('required'), pdf: pick('pdf'), excel: pick('excel') };
}

function restoreDefaults() {
  render(defaultsSelected());
}

async function openSettings() {
  const m = buildModal();
  try {
    const r = await fetch(URL_SETTINGS, { headers: { Accept: 'application/json' } });
    const js = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(js?.error || `HTTP ${r.status}`);
    const data = js.data || {};
    st.fields = Array.isArray(data.fields) ? data.fields : [];
    render({
      required: new Set(data.required_fields || []),
      pdf: new Set(data.pdf_fields || []),
      excel: new Set(data.excel_fields || []),
    });
    m.classList.add('is-open');
    setTimeout(() => m.querySelector('#cfgSave')?.focus(), 30);
  } catch (err) {
    console.error('[customersList.settings] open', err);
    showCenterModal({
      variant: 'error',
      title: 'Configurações de Clientes',
      message: `Não foi possível carregar as configurações. (${esc(err.message)})`,
    });
  }
}

function closeSettings() {
  if (st.busy) return;
  st.modal?.classList.remove('is-open');
}

function collect() {
  const out = {};
  for (const kind of KINDS) {
    out[FIELD_PROP[kind]] = [...st.modal.querySelectorAll(`input[data-cfg-kind="${kind}"]`)]
      .filter((cb) => cb.checked)
      .map((cb) => cb.dataset.cfgKey);
  }
  return out;
}

async function saveSettings() {
  if (st.busy) return;
  const body = collect();
  if (!body.pdf_fields.length || !body.excel_fields.length) {
    showCenterModal({
      variant: 'warning',
      title: 'Configurações de Clientes',
      message: `Marque pelo menos um campo para o ${body.pdf_fields.length ? 'Excel' : 'PDF'}.`,
    });
    return;
  }

  const btn = st.modal.querySelector('#cfgSave');
  st.busy = true;
  btn.disabled = true;
  try {
    const r = await fetch(URL_SETTINGS, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const js = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(js?.error || `HTTP ${r.status}`);
    st.busy = false;
    closeSettings();
    showCenterModal({
      variant: 'success',
      title: 'Salvo',
      message: 'Configurações de Clientes gravadas.',
      timeoutMs: 2000,
    });
  } catch (err) {
    console.error('[customersList.settings] save', err);
    showCenterModal({
      variant: 'error',
      title: 'Configurações de Clientes',
      message: `Não foi possível salvar. (${esc(err.message)})`,
    });
  } finally {
    st.busy = false;
    btn.disabled = false;
  }
}
