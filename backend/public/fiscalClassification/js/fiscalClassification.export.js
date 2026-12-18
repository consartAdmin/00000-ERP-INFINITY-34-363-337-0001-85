// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalClassification.export.js                               ║
// ║ MODULE: Fiscal Classification — Exportar PDF / Excel               ║
// ║ POST /api/v2/fiscal-classifications/export                         ║
// ║ Exporta a lista filtrada e ordenada da tela (todas as páginas).    ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { ROUTES } from './fiscalClassification.config.js';
import { getFiscalProfileName } from './fiscalClassification.profiles.js';
import { state } from './fiscalClassification.state.js';
import { notify } from './fiscalClassification.utils.js';

function filtersPayload() {
  const { query, ncm, cest, profileId, active } = state.filters;
  return {
    query,
    ncm,
    cest,
    profileName: profileId ? (getFiscalProfileName(profileId) || `#${profileId}`) : '',
    active,
  };
}

export async function exportClassifications(format, button) {
  const label = button?.querySelector('span');
  const original = label?.textContent;
  if (button) button.disabled = true;
  if (label) label.textContent = 'Gerando...';

  try {
    const response = await fetch(ROUTES.fiscalClassificationsExport, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        format,
        ids: state.filteredRows.map((row) => row.fiscal_classification_id),
        filters: filtersPayload(),
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.message || data?.error || `Erro HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `classificacoes-fiscais-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) {
    notify(`Não foi possível gerar o relatório: ${error.message}`, 'error');
  } finally {
    if (button) button.disabled = false;
    if (label) label.textContent = original;
  }
}
