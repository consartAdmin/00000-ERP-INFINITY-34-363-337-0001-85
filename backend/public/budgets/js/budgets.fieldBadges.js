// ╔══════════════════════════════════════════════════════════════════════╗
// ║ budgets.fieldBadges.js — informação extra dentro dos campos          ║
// ║ - Cliente: CNPJ/CPF à direita do nome (campo CNPJ/CPF ficou oculto). ║
// ║ - Produto: Grade · U.M à direita da descrição (selects ocultos).     ║
// ║ Os campos ocultos continuam existindo e sendo preenchidos; aqui só   ║
// ║ se mostra o valor deles. Sincroniza a cada 400 ms porque vários      ║
// ║ pontos do código mudam .value sem disparar evento.                   ║
// ╚══════════════════════════════════════════════════════════════════════╝

function fmtDoc(v) {
  const d = String(v || '').replace(/\D+/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(v || '').trim();
}

function selectedText(sel) {
  if (!sel || !sel.value) return '';
  const t = String(sel.selectedOptions?.[0]?.textContent || '').trim();
  if (!t || /^selecione|^sem grade|^tabela de pre/i.test(t)) return '';
  return t;
}

function ensureBadge(input) {
  const host = input.closest('.fields') || input.parentElement;
  host.classList.add('field-badge-host');
  let badge = host.querySelector(':scope > .field-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'field-badge';
    badge.hidden = true;
    host.appendChild(badge);
  }
  return badge;
}

function setBadge(input, text) {
  if (!input) return;
  const badge = ensureBadge(input);
  const value = String(text || '');
  if (badge.dataset.text === value) return;
  badge.dataset.text = value;
  badge.textContent = value;
  badge.hidden = !value;
  // o texto digitado não passa por baixo da etiqueta
  input.style.paddingRight = value ? `${badge.offsetWidth + 34}px` : '';
}

function sync() {
  const cli = document.getElementById('cliBusca');
  const doc = document.getElementById('cliDoc');
  if (cli) setBadge(cli, cli.value.trim() ? fmtDoc(doc?.value) : '');

  const prod = document.getElementById('prodBusca');
  if (prod) syncProductBadge(prod);
}

/* ── Produto: Grade · U.M; com mais de uma opção, passar o mouse (ou clicar) abre a lista ── */
const PICK_FIELDS = { grade: 'grade', um: 'um' };

function optionLabels(sel) {
  return Array.from(sel?.options || []).map((o) => String(o.textContent || '').trim());
}

function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function syncProductBadge(prod) {
  const picked = !!prod.dataset.sku && prod.value.trim() !== '';
  const parts = [];
  if (picked) {
    for (const key of Object.keys(PICK_FIELDS)) {
      const sel = document.getElementById(PICK_FIELDS[key]);
      const text = selectedText(sel);
      if (!text) continue;
      const labels = optionLabels(sel).filter((t) => t && !/^selecione|^sem grade|^—$/i.test(t));
      parts.push({ key, text, multi: !sel.disabled && labels.length > 1, sig: labels.join('|') });
    }
  }
  const badge = ensureBadge(prod);
  const sig = JSON.stringify(parts);
  if (badge.dataset.text === sig) return;
  badge.dataset.text = sig;
  closePicker();
  badge.innerHTML = parts.map((p) => p.multi
    ? `<span class="field-badge__pick" data-pick="${p.key}" tabindex="0" role="button" aria-haspopup="listbox"
         title="Trocar ${p.key === 'um' ? 'a U.M' : 'a grade'}">${escapeHtml(p.text)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>`
    : `<span>${escapeHtml(p.text)}</span>`).join('<span class="field-badge__sep">·</span>');
  badge.hidden = !parts.length;
  prod.style.paddingRight = parts.length ? `${badge.offsetWidth + 34}px` : '';
}

let pickerEl = null;
let pickerCloseTimer = null;

function closePicker() {
  clearTimeout(pickerCloseTimer);
  pickerEl?.remove();
  pickerEl = null;
}

function openPicker(trigger) {
  const sel = document.getElementById(PICK_FIELDS[trigger.dataset.pick]);
  if (!sel) return;
  if (pickerEl && pickerEl.__trigger === trigger) return;
  closePicker();
  const host = trigger.closest('.field-badge-host');
  pickerEl = document.createElement('div');
  pickerEl.className = 'field-badge-picker';
  pickerEl.setAttribute('role', 'listbox');
  pickerEl.__trigger = trigger;
  Array.from(sel.options).forEach((o, i) => {
    const label = String(o.textContent || '').trim();
    if (!label || /^selecione|^—$/i.test(label)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'option');
    btn.textContent = label;
    if (i === sel.selectedIndex) btn.classList.add('is-selected');
    btn.addEventListener('mousedown', (ev) => ev.preventDefault());
    btn.addEventListener('click', () => {
      closePicker();
      if (sel.selectedIndex === i) return;
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
    });
    pickerEl.appendChild(btn);
  });
  // posição relativa ao campo (dentro do host): sem contas com getBoundingClientRect sob zoom
  pickerEl.style.right = `${host.clientWidth - trigger.offsetLeft - trigger.offsetWidth - trigger.offsetParent.offsetLeft}px`;
  host.appendChild(pickerEl);
  pickerEl.addEventListener('mouseenter', () => clearTimeout(pickerCloseTimer));
  pickerEl.addEventListener('mouseleave', schedulePickerClose);
}

function schedulePickerClose() {
  clearTimeout(pickerCloseTimer);
  pickerCloseTimer = setTimeout(closePicker, 250);
}

function bindPicker() {
  document.addEventListener('mouseover', (ev) => {
    const t = ev.target.closest?.('.field-badge__pick');
    if (t) { clearTimeout(pickerCloseTimer); openPicker(t); }
  });
  document.addEventListener('mouseout', (ev) => {
    if (ev.target.closest?.('.field-badge__pick')) schedulePickerClose();
  });
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest?.('.field-badge__pick');
    if (t) { openPicker(t); return; }
    if (pickerEl && !pickerEl.contains(ev.target)) closePicker();
  });
  document.addEventListener('keydown', (ev) => {
    const t = ev.target.closest?.('.field-badge__pick');
    if (t && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openPicker(t); pickerEl?.querySelector('button')?.focus(); }
    else if (ev.key === 'Escape' && pickerEl) closePicker();
  });
}

export function initFieldBadges() {
  if (window.__budgetFieldBadges) return;
  window.__budgetFieldBadges = true;
  bindPicker();
  document.addEventListener('input', sync, true);
  document.addEventListener('change', sync, true);
  setInterval(sync, 400);
  sync();
}
