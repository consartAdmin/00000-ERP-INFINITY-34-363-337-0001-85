// ╔══════════════════════════════════════════════════════════════════════╗
// ║ stockByLocationProduct.js — saldo de UM produto por localização      ║
// ║ Usado no modal da tela Estoque por Localização e no cartão da aba    ║
// ║ Localização da Edição de Produtos.                                   ║
// ║ API: GET /api/products-stock-locations/status                        ║
// ║      GET /api/products-stock-locations/product/:code                 ║
// ║ Só classes do style.css (summary-pill, table...).                    ║
// ╚══════════════════════════════════════════════════════════════════════╝

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const fmtQty = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export function fmtDate(v) {
  if (!v) return '—';
  const s = String(v).slice(0, 10);
  const [y, m, d] = s.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
}

export function kindPill(kind, active = true) {
  if (kind === 'primary') return '<span class="summary-pill summary-pill--primary"><span>Principal</span></span>';
  if (kind === 'none') return '<span class="summary-pill summary-pill--warning"><span>Sem local</span></span>';
  return active ? '' : '<span class="summary-pill summary-pill--danger"><span>Inativa</span></span>';
}

let statusPromise = null;

/** { on, feature, locations, installed } — uma leitura por página. */
export function getStockByLocationStatus() {
  if (!statusPromise) {
    statusPromise = fetch(`/api/products-stock-locations/status?_=${Date.now()}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { on: false }))
      .catch(() => ({ on: false }));
  }
  return statusPromise;
}

export async function fetchProductStockLocations(productCode) {
  const res = await fetch(`/api/products-stock-locations/product/${encodeURIComponent(productCode)}?_=${Date.now()}`, {
    credentials: 'include',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `Erro HTTP ${res.status}`);
  return data;
}

/** HTML do saldo do produto por local (pílulas + tabela na ordem de saída). */
export function renderProductStockLocations(data) {
  const rows = data?.rows || [];
  const t = data?.totals || {};
  const first = rows[0];
  const pills = [
    `<span class="summary-pill summary-pill--success"><span>Saldo total <b>${fmtQty(t.qty)}</b></span></span>`,
    t.lots ? `<span class="summary-pill summary-pill--info"><span>Lotes <b>${t.lots}</b></span></span>` : '',
    `<span class="summary-pill summary-pill--info"><span>Locais com saldo <b>${t.locations || 0}</b></span></span>`,
    first ? `<span class="summary-pill summary-pill--primary"><span>Venda sai primeiro de: <b>${esc(first.location_label)}</b></span></span>` : '',
    data?.mismatches
      ? `<span class="summary-pill summary-pill--danger"><span>⚠ Soma dos locais diferente do saldo (${data.mismatches})</span></span>`
      : '<span class="summary-pill summary-pill--success"><span>Soma dos locais = saldo dos lotes ✓</span></span>',
  ].join('');

  const body = rows.length
    ? rows.map((r) => `
      <tr>
        <td>${r.exit_order}º</td>
        <td class="td-left">${esc(r.location_label)} ${kindPill(r.location_kind, r.location_active)}</td>
        <td>${esc(r.grade_name || '—')}</td>
        <td>${esc(r.lot_code || '—')}</td>
        <td>${fmtDate(r.expires_at)}</td>
        <td class="td-right"><b>${fmtQty(r.qty_on_hand)}</b></td>
        <td class="td-right">${Math.round(Number(r.share || 0) * 100)}%</td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="text-center text-muted">Produto sem saldo em estoque.</td></tr>';

  return `
    <div class="btn-inline btn-gap-2" style="flex-wrap:wrap;margin-bottom:10px">${pills}</div>
    <div class="table-scroll--rounded">
      <table class="table table-fixed table-zebra table-zebra-hover" aria-label="Saldo por localização">
        <colgroup><col style="width:70px"><col><col style="width:100px"><col style="width:120px"><col style="width:110px"><col style="width:110px"><col style="width:110px"></colgroup>
        <thead><tr>
          <th title="Ordem de saída">Saída</th><th class="th-left">Localização</th><th>Grade</th><th>Lote</th>
          <th>Validade</th><th class="th-right">Quantidade</th><th class="th-right">% do produto</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="text-muted" style="color:#64748b;font-size:.78rem;margin:8px 0 0">Ordem de saída: local principal primeiro, depois os outros locais e por último "Sem local"; dentro de cada local, o lote que vence primeiro. Reservas continuam no lote.</p>
  `;
}
