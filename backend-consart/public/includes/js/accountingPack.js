// ╔══════════════════════════════════════════════════════════════════════╗
// ║ accountingPack.js — "Enviar à contabilidade" (ESM)                   ║
// ║ CONSART ERP                                                          ║
// ║                                                                      ║
// ║ Liga o botão + modal #accModal (HTML na própria tela) ao backend:    ║
// ║   GET  <endpoint>/resumo  → números do filtro + e-mail do contador   ║
// ║   GET  <endpoint>/zip     → baixa o mesmo .zip que será enviado      ║
// ║   POST <endpoint>/enviar  → envia o .zip (XMLs + PDF + Excel)        ║
// ║                                                                      ║
// ║ Uso:                                                                 ║
// ║   initAccountingPack({                                               ║
// ║     buttonId: 'btnNfiAccounting',                                    ║
// ║     endpoint: '/api/nfe-inbox/contabilidade',                        ║
// ║     getFilters: () => ({ dataIni, dataFim, situacao, ... }),         ║
// ║   });                                                                ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { Modal } from '/public/includes/js/modal.js';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const $ = (id) => document.getElementById(id);

function getAuthToken() {
  const candidates = [
    localStorage.getItem('auth_token'),
    localStorage.getItem('token'),
    sessionStorage.getItem('auth_token'),
    sessionStorage.getItem('token'),
  ];
  return candidates.map((v) => String(v || '').trim()).find(Boolean) || '';
}

function authHeaders(extra = {}) {
  const token = getAuthToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

function toQuery(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') params.set(k, String(v).trim());
  });
  return params.toString();
}

const money = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const int = (v) => (Number(v) || 0).toLocaleString('pt-BR');

async function readError(response) {
  const type = response.headers.get('Content-Type') || '';
  const data = type.includes('application/json') ? await response.json().catch(() => ({})) : {};
  return data?.error || data?.message || `Erro HTTP ${response.status}.`;
}

function filenameFrom(response, fallback) {
  const cd = response.headers.get('Content-Disposition') || '';
  const utf8 = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8?.[1]) {
    try { return decodeURIComponent(utf8[1]); } catch { /* segue */ }
  }
  return cd.match(/filename="?([^";]+)"?/i)?.[1] || fallback;
}

function setBusy(button, busy, label) {
  if (!button) return;
  const span = button.querySelector('span');
  if (busy) {
    button.dataset.label = span?.textContent || '';
    if (span) span.textContent = label;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    if (span && button.dataset.label) span.textContent = button.dataset.label;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

export function initAccountingPack({ buttonId, endpoint, getFilters }) {
  const button = $(buttonId);
  const modal = $('accModal');
  if (!button || !modal) return;

  // Backend sem o envio à contabilidade (rota 404): esconde o botão e o item do menu
  fetch(`${endpoint}/resumo`, { credentials: 'include', cache: 'no-store' })
    .then((r) => {
      if (r.status !== 404) return;
      button.style.display = 'none';
      button.dataset.accUnavailable = '1';
    })
    .catch(() => { });

  Modal.setup();
  // O modal fica no <body> para não herdar overflow/zoom de containers.
  if (modal.parentElement !== document.body) document.body.appendChild(modal);

  let currentFilters = {};
  let summary = null;

  const fields = {
    filterText: $('accFilterText'),
    count: $('accCount'),
    amount: $('accAmount'),
    xmls: $('accXmls'),
    file: $('accFile'),
    fromText: $('accFromText'),
    to: $('accTo'),
    subject: $('accSubject'),
    message: $('accMessage'),
  };
  const btnDownload = $('btnAccDownload');
  const btnSend = $('btnAccSend');

  function fill(data) {
    summary = data;
    fields.filterText.textContent = data.filter_text || '—';
    fields.count.value = `${int(data.count)} notas (${int(data.authorized)} autorizadas, ${int(data.cancelled)} canceladas)`;
    fields.amount.value = money(data.amount);
    fields.xmls.value = data.count
      ? `${int(data.xmls_estimated)} de ${int(data.count)}${data.xmls_estimated < data.count ? ' (o restante é buscado no envio)' : ''}`
      : '—';
    fields.file.value = `${data.zip_name}  ·  XMLs + ${data.report_name}.pdf + ${data.report_name}.xlsx`;
    fields.fromText.textContent = data.from_email
      ? `Enviado por ${data.from_email} · Para vem de Empresas › Contabilista`
      : 'Enviado pela sua conta padrão (E-mails por Usuário) · Para vem de Empresas › Contabilista';
    fields.to.value = data.to || '';
    fields.to.placeholder = data.to ? '' : 'Cadastre em Empresas › Contabilista ou digite aqui';
    fields.subject.value = data.subject || '';
    fields.message.value = data.message || '';
    const empty = !data.count;
    btnDownload.disabled = empty;
    btnSend.disabled = empty;
  }

  async function openModal() {
    currentFilters = (typeof getFilters === 'function' ? getFilters() : {}) || {};
    summary = null;
    fields.filterText.textContent = 'Carregando…';
    [fields.count, fields.amount, fields.xmls, fields.file].forEach((f) => { f.value = '…'; });
    btnDownload.disabled = true;
    btnSend.disabled = true;
    Modal.open(modal, { focusSelector: '#accTo' });

    try {
      const response = await fetch(`${endpoint}/resumo?${toQuery(currentFilters)}`, {
        headers: authHeaders({ Accept: 'application/json' }),
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(await readError(response));
      fill(await response.json());
    } catch (error) {
      fields.filterText.textContent = error?.message || 'Erro ao carregar o resumo.';
      [fields.count, fields.amount, fields.xmls, fields.file].forEach((f) => { f.value = '—'; });
    }
  }

  async function download() {
    setBusy(btnDownload, true, 'Gerando…');
    try {
      const response = await fetch(`${endpoint}/zip?${toQuery(currentFilters)}`, {
        headers: authHeaders({ Accept: 'application/zip, application/json' }),
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(await readError(response));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filenameFrom(response, summary?.zip_name || 'NFe-contabilidade.zip');
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      showCenterModal({ variant: 'error', title: 'Não foi possível gerar o arquivo', message: error?.message || String(error) });
    } finally {
      setBusy(btnDownload, false);
    }
  }

  async function send(event) {
    event?.preventDefault?.();
    const to = fields.to.value.trim();
    if (!to) {
      fields.to.focus();
      showCenterModal({ variant: 'warning', title: 'Informe o e-mail', message: 'Preencha o e-mail da contabilidade no campo Para.' });
      return;
    }

    setBusy(btnSend, true, 'Enviando…');
    btnDownload.disabled = true;
    try {
      const response = await fetch(`${endpoint}/enviar`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify({
          filters: currentFilters,
          to,
          subject: fields.subject.value.trim(),
          message: fields.message.value,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = await response.json();
      Modal.close(modal);
      const missing = Number(data.count) - Number(data.xmls);
      showCenterModal({
        variant: missing > 0 ? 'warning' : 'success',
        title: 'E-mail enviado',
        message: `${data.message} ${int(data.xmls)} XMLs + relatório PDF e Excel em ${data.zip}.`
          + (missing > 0 ? ` ${int(missing)} nota(s) sem XML disponível (marcadas como "Não" no relatório).` : ''),
      });
    } catch (error) {
      showCenterModal({ variant: 'error', title: 'E-mail não enviado', message: error?.message || String(error) });
    } finally {
      setBusy(btnSend, false);
      btnDownload.disabled = !summary?.count;
    }
  }

  button.addEventListener('click', openModal);
  btnDownload?.addEventListener('click', download);
  $('accForm')?.addEventListener('submit', send);
}

export default { initAccountingPack };
