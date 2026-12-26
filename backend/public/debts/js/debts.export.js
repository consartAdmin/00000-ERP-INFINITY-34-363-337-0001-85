// ╔══════════════════════════════════════════════════════════════════════╗
// ║ debts.export.js — Exportar PDF / Excel                               ║
// ║ GET /api/debts/export?format=pdf|xlsx + os mesmos filtros da lista   ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import { API_BASE } from './debts.api.js';
import { buildQuery, showToast } from './debts.utils.js';
import { getFilters } from './debts.filters.js';

export async function exportDebts(format, button) {
  const filters = getFilters();
  delete filters.page;
  delete filters.limit;

  const qs = buildQuery({ ...filters, format });
  const label = button?.querySelector('.btn-tool-label');
  const original = label?.textContent;
  if (button) button.disabled = true;
  if (label) label.textContent = 'Gerando...';

  try {
    const token = localStorage.getItem('token');
    const response = await fetch(`${API_BASE}/debts/export?${qs}`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.message || `Erro HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `compromissos-financeiros-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) {
    console.error('[debts.export]', error);
    showToast(`Não foi possível exportar: ${error.message}`, 'error');
  } finally {
    if (button) button.disabled = false;
    if (label) label.textContent = original;
  }
}
