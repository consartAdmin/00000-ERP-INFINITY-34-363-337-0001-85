// ╔══════════════════════════════════════════════════════════════════════╗
// ║ tabStockByLocation.js — Edição de Produtos, aba Localização          ║
// ║ Cartão "📍 Saldo por localização" (só com STOCK_BY_LOCATION ligada)  ║
// ║ Carrega ao abrir a aba Localização e no botão Atualizar.             ║
// ║ A aba Estoque continua igual (Renato: saldo por local só aqui).      ║
// ║ Fase 2: botão "⇄ Transferir entre locais" (stockLocationTransfer).  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import {
  esc,
  fetchProductStockLocations,
  getStockByLocationStatus,
  renderProductStockLocations,
} from '/public/includes/js/stockByLocationProduct.js?v=psl-01';
import { describeTransfer, openTransferModal } from '/public/includes/js/stockLocationTransfer.js?v=psl-02';
import { showCenterModal } from '/public/includes/js/centerAlertModal.js';

const card = document.getElementById('stockByLocationCard');
const body = document.getElementById('stockByLocationBody');

function productCode() {
  const fromUrl = new URLSearchParams(location.search).get('product_code');
  return String(fromUrl || '').trim();
}

async function load() {
  const code = productCode();
  if (!code) {
    body.innerHTML = '<p style="color:#64748b">Salve o produto para ver o saldo por localização.</p>';
    return;
  }
  body.innerHTML = '<p>Carregando…</p>';
  try {
    body.innerHTML = renderProductStockLocations(await fetchProductStockLocations(code));
  } catch (err) {
    body.innerHTML = `<p>Erro ao carregar o saldo por localização: ${esc(err.message)}</p>`;
  }
}

async function init() {
  if (!card || !body) return;
  const status = await getStockByLocationStatus();
  if (!status?.on) return;
  card.style.display = '';

  document.getElementById('btnStockByLocationRefresh')?.addEventListener('click', load);
  document.getElementById('btnStockByLocationTransfer')?.addEventListener('click', () => {
    const code = productCode();
    if (!code) return;
    openTransferModal(code, {
      onDone: (result) => {
        load();
        showCenterModal({ variant: 'success', title: 'Transferido', message: describeTransfer(result) }).catch(() => {});
      },
    });
  });
  document.querySelector('.aba-btn[data-aba="aba-localizacao"]')?.addEventListener('click', () => setTimeout(load, 50));

  const panel = document.getElementById('aba-localizacao');
  if (panel && !panel.hidden) load();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
