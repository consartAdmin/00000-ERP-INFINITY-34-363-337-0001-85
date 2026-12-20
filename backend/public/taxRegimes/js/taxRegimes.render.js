// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: taxRegimes.render.js                                          ║
// ║ MODULE: Regime Tributário — Rendering                               ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatMoney(value) {
  return money.format(Number(value) || 0);
}

export function formatPct(value, digits = 2) {
  return value == null || value === ''
    ? '-'
    : `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`;
}

export function formatDate(value) {
  if (!value) return '';
  const [year, month, day] = String(value).slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

function createCell(content) {
  const cell = document.createElement('td');

  if (content instanceof Node) {
    cell.appendChild(content);
  } else {
    cell.textContent = content ?? '';
  }

  return cell;
}

function describeParams(row) {
  switch (row.regime) {
    case 'SIMPLES':
    case 'SIMPLES_EXCESSO':
      return `Anexo ${row.simples_annex || '-'}` +
        (row.rbt12 ? ` · RBT12 ${formatMoney(row.rbt12)}` : ' · RBT12 pelas notas');
    case 'MEI':
      return `DAS ${formatMoney(row.mei_monthly_das)} / mês`;
    case 'PRESUMIDO':
      return `IRPJ ${formatPct(row.irpj_presumption_pct)} × ${formatPct(row.irpj_rate)} · ` +
        `CSLL ${formatPct(row.csll_presumption_pct)} × ${formatPct(row.csll_rate)} · ` +
        `PIS ${formatPct(row.pis_rate)} · COFINS ${formatPct(row.cofins_rate)}`;
    case 'REAL':
      return `Margem ${formatPct(row.estimated_profit_margin_pct)} · ` +
        `PIS ${formatPct(row.pis_rate)} · COFINS ${formatPct(row.cofins_rate)}`;
    default:
      return '';
  }
}

export function renderTable(tbody, rows) {
  tbody.innerHTML = '';

  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = createCell('Nenhum regime cadastrado. Clique em "＋ Novo regime".');
    cell.colSpan = 6;
    cell.className = 'loading-cell';
    row.appendChild(cell);
    tbody.appendChild(row);
    return;
  }

  const fragment = document.createDocumentFragment();

  rows.forEach((item) => {
    const row = document.createElement('tr');
    row.dataset.id = String(item.tax_regime_id);

    const badge = document.createElement('span');
    badge.className = `tr-badge${item.is_active ? '' : ' tr-badge--off'}`;
    badge.textContent = item.is_active ? 'Ativo' : 'Inativo';

    const validity = `${formatDate(item.valid_from)} até ${item.valid_to ? formatDate(item.valid_to) : 'atual'}`;
    const regimeCell = createCell(item.regime_label);
    regimeCell.className = 'tr-left';
    regimeCell.title = item.regime_label || '';
    const params = describeParams(item);
    const paramsCell = createCell(params);
    paramsCell.className = 'tr-left';
    paramsCell.title = params;

    row.append(
      createCell(item.tax_regime_id),
      regimeCell,
      createCell(item.crt),
      createCell(validity),
      paramsCell,
      createCell(badge),
    );

    fragment.appendChild(row);
  });

  tbody.appendChild(fragment);
}

export { describeParams };

export function renderBrackets(tbody, annex, rbt12) {
  tbody.innerHTML = '';
  if (!annex?.brackets) return;

  const revenue = Number(rbt12) || 0;
  const currentIndex = revenue > 0
    ? annex.brackets.findIndex((bracket) => revenue <= bracket.limit)
    : -1;

  annex.brackets.forEach((bracket, index) => {
    const row = document.createElement('tr');
    const effectiveAtTop = ((bracket.limit * bracket.rate / 100) - bracket.deduction) / bracket.limit * 100;

    if (index === currentIndex) row.classList.add('is-current');

    row.append(
      createCell(`${index + 1}ª`),
      createCell(formatMoney(bracket.limit)),
      createCell(formatPct(bracket.rate)),
      createCell(formatMoney(bracket.deduction)),
      createCell(formatPct(effectiveAtTop)),
    );

    tbody.appendChild(row);
  });
}
