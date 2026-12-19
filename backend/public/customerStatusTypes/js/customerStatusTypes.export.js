// ╔══════════════════════════════════════════════════════════════════════╗
// ║ customerStatusTypes.export.js — Exportar PDF / Excel                  ║
// ║ GET /api/customer-status-types/export?format=pdf|xlsx&q=&is_active=   ║
// ║ Usa a busca e o filtro Situação da tela.                              ║
// ╚══════════════════════════════════════════════════════════════════════╝

import { state } from './customerStatusTypes.state.js';
import { showToast } from './customerStatusTypes.utils.js';

export async function exportTypes(format, button) {
  const params = new URLSearchParams({ format });
  const q = String(state.search || '').trim();
  if (q) params.set('q', q);
  if (state.status === 'true' || state.status === 'false') params.set('is_active', state.status);

  const label = button?.querySelector('.btn-tool-label');
  const original = label?.textContent;
  if (button) button.disabled = true;
  if (label) label.textContent = 'Gerando...';

  try {
    const response = await fetch(`/api/customer-status-types/export?${params}`, { credentials: 'include' });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || `Erro HTTP ${response.status}`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `status-clientes-${new Date().toISOString().slice(0, 10)}.${format}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) {
    console.error('[customerStatusTypes.export]', error);
    showToast(`Não foi possível exportar: ${error.message}`, 'error');
  } finally {
    if (button) button.disabled = false;
    if (label) label.textContent = original;
  }
}
