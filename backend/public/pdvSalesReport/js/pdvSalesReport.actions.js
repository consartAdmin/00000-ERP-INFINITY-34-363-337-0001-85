import { buildPdfUrl, buildXlsxUrl, fetchReport } from './pdvSalesReport.api.js';
import { buildQueryParams, clearFilters, elements, getDateRange } from './pdvSalesReport.form.js';
import { showError } from './pdvSalesReport.modal.js';
import { renderActiveTab, renderSummary, renderTabSelection, totalPages } from './pdvSalesReport.render.js';
import { getCurrentTab, getPaging, setCurrentTab, setPage, setPageSize, setReportData } from './pdvSalesReport.state.js';
import { isValidTab, validateFilters } from './pdvSalesReport.validation.js';
import { Modal } from '/public/includes/js/modal.js';
import { saleDocUrl } from './pdvSalesReport.config.js';

export async function loadReport() {
  try {
    const params = buildQueryParams();
    validateFilters(params);
    const data = await fetchReport(params);
    setReportData(data);
    setPage(1);
    renderSummary(data.summary);
    renderActiveTab();
  } catch (error) {
    console.error('[pdvSalesReport] loadReport error:', error);
    showError(error.message || 'Erro ao carregar o relatório de vendas PDV.');
  }
}

export function resetFilters() {
  clearFilters();
  return loadReport();
}

export function setActiveTab(tabKey) {
  if (!isValidTab(tabKey)) return;
  setCurrentTab(tabKey);
  renderTabSelection(tabKey);
  renderActiveTab();
}

export function openPdf(mode) {
  window.open(buildPdfUrl(buildQueryParams(), mode), '_blank', 'noopener');
}

// Excel no padrão novo (.xlsx). Link com download mantém o Referer (gateway).
export function exportExcel(view) {
  const link = document.createElement('a');
  link.href = buildXlsxUrl(buildQueryParams(), view || 'day');
  link.download = '';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// Ícones PDF / Excel abrem o modal; "Gerar" usa o tipo escolhido + filtros atuais.
// Tipo começa na aba que está aberta.
const EXPORT_MODAL_ID = 'pdv-export-modal';
const PDF_MODE_BY_TYPE = { day: 'full', customer: 'customers', product: 'coupons' };
const EXCEL_VIEW_BY_TYPE = { day: 'day', customer: 'customer', product: 'coupon' };
let exportFormat = 'pdf';

export function openExportModal(format) {
  exportFormat = format === 'xlsx' ? 'xlsx' : 'pdf';
  if (elements.exportModalTitle) {
    elements.exportModalTitle.textContent = exportFormat === 'xlsx' ? 'Gerar Excel' : 'Gerar PDF';
  }
  if (elements.exportReportType) elements.exportReportType.value = getCurrentTab() || 'day';
  Modal.open(EXPORT_MODAL_ID, { focusSelector: '#sel-pdv-report-type' });
}

export function generateExport() {
  const type = elements.exportReportType?.value || 'day';
  Modal.close(EXPORT_MODAL_ID);
  if (exportFormat === 'xlsx') return exportExcel(EXCEL_VIEW_BY_TYPE[type]);
  return openPdf(PDF_MODE_BY_TYPE[type] || 'full');
}

/**
 * Obtém o nome do ZIP enviado pelo backend.
 */
function getDownloadFilename(response) {
  const disposition = response.headers.get('Content-Disposition');

  if (!disposition) {
    return `xmls-pdv-${new Date().toISOString().slice(0, 10)}.zip`;
  }

  const utf8Match = disposition.match(
    /filename\*=UTF-8''([^;]+)/i
  );

  if (utf8Match?.[1]) {
    return decodeURIComponent(utf8Match[1]);
  }

  const filenameMatch = disposition.match(
    /filename="?([^";]+)"?/i
  );

  return filenameMatch?.[1] ||
    `xmls-pdv-${new Date().toISOString().slice(0, 10)}.zip`;
}

/**
 * Extrai uma mensagem de erro da resposta do backend.
 */
async function getResponseError(response) {
  const contentType = response.headers.get('Content-Type') || '';

  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);

    if (data?.details) {
      return `${data.error || 'Erro no servidor'}: ${data.details}`;
    }

    return (
      data?.error ||
      data?.message ||
      'Não foi possível baixar os XMLs.'
    );
  }

  return (
    (await response.text().catch(() => '')) ||
    'Não foi possível baixar os XMLs.'
  );
}

/**
 * Baixa os XMLs autorizados de acordo com os filtros atuais.
 */
export async function downloadXmls() {
  const button = elements.btnDownloadXmls;

  if (!button) {
    console.error(
      '[PDV XML] Botão #btn-download-xmls não encontrado.'
    );

    return;
  }

  const originalContent = button.innerHTML;

  try {
    button.disabled = true;
    button.innerHTML = '⏳ Preparando XMLs...';

    const params = new URLSearchParams();

    const { startDate, endDate } = getDateRange();
    const month = elements.filterMonth?.value?.trim();
    const year = elements.filterYear?.value?.trim();

    if (startDate) {
      params.set('startDate', startDate);
    }

    if (endDate) {
      params.set('endDate', endDate);
    }

    if (month) {
      params.set('month', month);
    }

    if (year) {
      params.set('year', year);
    }

    const queryString = params.toString();

    const url = queryString
      ? `/api/reports/pdv-sales/xml?${queryString}`
      : '/api/reports/pdv-sales/xml';

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/zip'
      },
      credentials: 'same-origin'
    });

    if (!response.ok) {
      throw new Error(await getResponseError(response));
    }

    const zipBlob = await response.blob();

    if (!zipBlob.size) {
      throw new Error(
        'O servidor retornou um arquivo ZIP vazio.'
      );
    }

    const filename = getDownloadFilename(response);
    const objectUrl = URL.createObjectURL(zipBlob);
    const downloadLink = document.createElement('a');

    try {
      downloadLink.href = objectUrl;
      downloadLink.download = filename;
      downloadLink.style.display = 'none';

      document.body.appendChild(downloadLink);
      downloadLink.click();
    } finally {
      downloadLink.remove();

      setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1000);
    }
  } catch (error) {
    console.error('[PDV XML] Erro:', error);

    window.alert(
      error instanceof Error
        ? error.message
        : 'Erro ao baixar os XMLs.'
    );
  } finally {
    button.disabled = false;
    button.innerHTML = originalContent;
  }
}
// ---------------------------------------------------------------------
// Por cupom: botões por venda → Cupom (PDF, abre em nova aba) e XML (baixa)
// ---------------------------------------------------------------------
async function fetchSaleDoc(saleId, kind) {
  const response = await fetch(saleDocUrl(saleId, kind), { credentials: 'same-origin' });
  if (!response.ok) throw new Error(await getResponseError(response));
  const blob = await response.blob();
  if (!blob.size) throw new Error('O servidor retornou um arquivo vazio.');
  return { blob, filename: getDownloadFilename(response) };
}

export async function handleSaleDocClick(event) {
  const button = event.target.closest('[data-sale-doc]');
  if (!button || button.disabled) return;
  const kind = button.dataset.saleDoc;
  const saleId = button.dataset.saleId;

  // Abre a aba já no clique (senão o bloqueador de pop-up barra depois do fetch).
  const tab = kind === 'cupom' ? window.open('', '_blank') : null;
  button.classList.add('is-loading');
  try {
    const { blob, filename } = await fetchSaleDoc(saleId, kind);
    const objectUrl = URL.createObjectURL(blob);
    if (tab) {
      tab.location.href = objectUrl;
    } else {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  } catch (error) {
    tab?.close();
    showError(error.message || 'Não foi possível baixar o arquivo da venda.');
  } finally {
    button.classList.remove('is-loading');
  }
}

// Rodapé: Anterior / Próxima / linhas por página
export function goToPage(delta) {
  const next = getPaging().page + delta;
  if (next < 1 || next > totalPages()) return;
  setPage(next);
  renderActiveTab();
}

export function changePageSize(size) {
  setPageSize(size);
  renderActiveTab();
}
