/* ╔══════════════════════════════════════════════════════════════════╗
   ║ inboundInvoices.fiscal.js — Vínculo fiscal obrigatório           ║
   ║ CONSART ERP | Frontend (ESM)                                     ║
   ║                                                                  ║
   ║ Coluna "Classif. fiscal" dos itens da NF-e de entrada:           ║
   ║  • produto com vínculo atual (productsFiscalV2) → mostra a       ║
   ║    classificação;                                                ║
   ║  • produto sem vínculo → botão "Vincular" obrigatório. Se o NCM  ║
   ║    da nota não tem nenhuma classificação (fiscalClassificationV2)║
   ║    o modal obriga a cadastrar uma nova antes de vincular.        ║
   ║ Salvar/lançar a nota fica bloqueado até todos os itens terem     ║
   ║ vínculo fiscal.                                                  ║
   ╚══════════════════════════════════════════════════════════════════╝ */

'use strict';

const digits = (value) => String(value ?? '').replace(/\D/g, '');
const text = (value) => String(value ?? '').trim();

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

function formatNcm(ncm) {
  const d = digits(ncm);
  return d.length === 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : d;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json?.ok === false) {
    const message = json?.code === 'DUPLICATE_CLASSIFICATION'
      ? 'Já existe uma classificação fiscal com esse nome. Use outro nome.'
      : (json?.message || json?.error || `Erro HTTP ${response.status}.`);
    throw new Error(message);
  }
  return json;
}

/** NCM da nota (XML): o vínculo de produto pode sobrescrever item.ncm. */
export function itemNfeNcm(item) {
  if (item && item._nfeNcm === undefined) item._nfeNcm = digits(item.ncm);
  return item?._nfeNcm || digits(item?.ncm);
}

export function initFiscalLink({ core, ROUTES, state, refs }) {
  const modal = core.qs('#fiscalLinkModal');
  const form = core.qs('#formFiscalLink');
  if (!modal || !form) {
    console.warn('[INBOUND][FISCAL] Modal de vínculo fiscal ausente no HTML.');
    return;
  }

  const f = {
    subtitle: core.qs('#fiscalLinkSubtitle'),
    alert: core.qs('#fiscalLinkAlert'),
    existingSection: core.qs('#flExistingSection'),
    existingList: core.qs('#flExistingList'),
    newSection: core.qs('#flNewSection'),
    name: core.qs('#fl_classification_name'),
    ncm: core.qs('#fl_ncm'),
    ncmDescription: core.qs('#fl_ncm_description'),
    cest: core.qs('#fl_cest'),
    profile: core.qs('#fl_fiscal_profile_id'),
    template: core.qs('#fl_template_id'),
    applySame: core.qs('#fl_apply_same_ncm'),
    applySameLabel: core.qs('#flApplySameLabel'),
    btnSave: core.qs('#btnSaveFiscalLink'),
    btnSaveLabel: core.qs('#btnSaveFiscalLink span'),
  };

  state.fiscalCheck = { links: {}, byNcm: {}, loading: false, error: null };
  let checkVersion = 0;
  let current = null; // { index, item, ncm, options }
  let combosLoaded = null;

  // ---------------------------------------------------------------
  // Situação fiscal de cada item
  // ---------------------------------------------------------------
  function itemFiscalStatus(item) {
    const code = text(item?.product_code);
    const ncm = itemNfeNcm(item);
    if (!code) return { kind: 'no-product', ncm };
    const link = state.fiscalCheck.links?.[code];
    if (link) return { kind: link.classification_active === false ? 'inactive' : 'ok', ncm, link };
    const options = state.fiscalCheck.byNcm?.[ncm] || [];
    return { kind: options.length ? 'link' : 'create', ncm, options };
  }

  function cellHtml(item, index) {
    if (state.fiscalCheck.loading) return '<span class="muted">Consultando…</span>';
    if (state.fiscalCheck.error) {
      return `<span class="fiscal-chip fiscal-chip--warn" title="${escapeHtml(state.fiscalCheck.error)}">Erro ao consultar</span>`;
    }
    const status = itemFiscalStatus(item);
    const readOnly = Boolean(state.inboundInvoiceReadOnly);

    if (status.kind === 'no-product') return '<span class="muted">Vincule o produto</span>';

    if (status.kind === 'ok' || status.kind === 'inactive') {
      const name = escapeHtml(status.link.classification_name);
      const linkNcm = digits(status.link.ncm_code);
      const differs = status.ncm && linkNcm && linkNcm !== status.ncm;
      const title = differs
        ? `Classificação do produto usa NCM ${formatNcm(linkNcm)}; a NF-e informa ${formatNcm(status.ncm)}.`
        : `NCM ${formatNcm(linkNcm)}`;
      const chipClass = status.kind === 'inactive' || differs ? 'fiscal-chip--warn' : 'fiscal-chip--ok';
      const changeBtn = readOnly ? '' : `<button type="button" class="fiscal-link-btn fiscal-link-btn--ghost"
        data-act="fiscal-link" data-index="${index}" title="Trocar classificação fiscal">Trocar</button>`;
      return `<div class="table-cell-inline"><span class="fiscal-chip ${chipClass}" title="${escapeHtml(title)}">
        ${status.kind === 'inactive' ? 'Inativa: ' : ''}${name}</span>${changeBtn}</div>`;
    }

    const label = status.kind === 'create' ? 'Cadastrar classificação' : 'Vincular';
    const hint = status.kind === 'create'
      ? `NCM ${formatNcm(status.ncm)} sem classificação fiscal`
      : `${status.options.length} classificação(ões) para o NCM`;
    if (readOnly) return `<span class="fiscal-chip fiscal-chip--missing">Sem vínculo</span>`;
    return `<button type="button" class="fiscal-link-btn fiscal-link-btn--required"
      data-act="fiscal-link" data-index="${index}" title="${escapeHtml(hint)}">${label}</button>
      <div class="muted fiscal-hint">${escapeHtml(hint)}</div>`;
  }

  function paintCells() {
    const items = Array.isArray(state.currentItems) ? state.currentItems : [];
    refs.itemsTbody?.querySelectorAll('td[data-fiscal-cell]').forEach((cell) => {
      const index = Number(cell.dataset.index);
      const item = items[index];
      cell.innerHTML = item ? cellHtml(item, index) : '';
    });
  }

  async function refreshFiscalCheck() {
    const items = Array.isArray(state.currentItems) ? state.currentItems : [];
    const version = ++checkVersion;
    const payload = items.map((item) => ({ product_code: text(item.product_code), ncm: itemNfeNcm(item) }));

    if (!payload.length) {
      state.fiscalCheck = { links: {}, byNcm: {}, loading: false, error: null };
      return;
    }

    state.fiscalCheck = { ...state.fiscalCheck, loading: true, error: null };
    paintCells();

    try {
      const json = await requestJson(ROUTES.fiscalCheck(), {
        method: 'POST',
        body: JSON.stringify({ items: payload }),
      });
      if (version !== checkVersion) return;
      state.fiscalCheck = {
        links: json.data?.links || {},
        byNcm: json.data?.byNcm || {},
        loading: false,
        error: null,
      };
    } catch (error) {
      if (version !== checkVersion) return;
      console.error('[INBOUND][FISCAL][CHECK]', error);
      state.fiscalCheck = { links: {}, byNcm: {}, loading: false, error: error?.message || 'Falha na consulta.' };
    }
    paintCells();
  }

  /** Para a validação do salvar: { ok, index, message }. */
  function validateFiscalLinks() {
    if (state.inboundInvoiceReadOnly) return { ok: true };
    if (state.fiscalCheck.loading) {
      return { ok: false, title: 'Aguarde', message: 'Consultando a classificação fiscal dos itens.' };
    }
    if (state.fiscalCheck.error) {
      return { ok: false, title: 'Classificação fiscal', message: `Não foi possível conferir o vínculo fiscal: ${state.fiscalCheck.error}` };
    }
    const items = Array.isArray(state.currentItems) ? state.currentItems : [];
    const index = items.findIndex((item) => {
      const kind = itemFiscalStatus(item).kind;
      return kind === 'link' || kind === 'create';
    });
    if (index < 0) return { ok: true };
    const status = itemFiscalStatus(items[index]);
    return {
      ok: false,
      index,
      title: 'Vínculo fiscal obrigatório',
      message: status.kind === 'create'
        ? `Item ${index + 1}: o NCM ${formatNcm(status.ncm)} não tem classificação fiscal. Cadastre e vincule antes de salvar.`
        : `Item ${index + 1}: o produto ${text(items[index].product_code)} não tem classificação fiscal. Vincule antes de salvar.`,
    };
  }

  // ---------------------------------------------------------------
  // Modal
  // ---------------------------------------------------------------
  function loadCombos() {
    combosLoaded ??= Promise.all([
      requestJson(`${ROUTES.fiscalProfiles()}?active=true&limit=500`).then((json) => {
        f.profile.innerHTML = '<option value="">Selecione...</option>' + (json.data || [])
          .map((row) => `<option value="${row.fiscal_profile_id}">${escapeHtml(row.profile_name)}</option>`).join('');
      }),
      requestJson(`${ROUTES.fiscalClassifications()}?active=true&limit=500`).then((json) => {
        const rows = (json.data || []).slice().sort((a, b) =>
          String(a.classification_name).localeCompare(String(b.classification_name), 'pt-BR'));
        f.template.innerHTML = '<option value="">Nenhuma (só NCM/CEST/perfil)</option>' + rows
          .map((row) => `<option value="${row.fiscal_classification_id}" data-profile="${row.fiscal_profile_id ?? ''}">${escapeHtml(row.classification_name)} — NCM ${escapeHtml(formatNcm(row.ncm_code))}</option>`)
          .join('');
      }),
    ]).catch((error) => {
      combosLoaded = null;
      console.warn('[INBOUND][FISCAL][COMBOS]', error);
      core.toast.error('Classificação fiscal', 'Não foi possível carregar perfis e classificações.');
    });
    return combosLoaded;
  }

  function selectedMode() {
    return form.querySelector('input[name="fl_choice"]:checked')?.value || 'new';
  }

  function syncMode() {
    const isNew = selectedMode() === 'new';
    f.newSection.hidden = !isNew;
    f.name.required = isNew;
    f.profile.required = isNew;
    f.btnSaveLabel.textContent = isNew ? 'Cadastrar e vincular' : 'Vincular';
  }

  function sameNcmPending(ncm) {
    const items = Array.isArray(state.currentItems) ? state.currentItems : [];
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => itemNfeNcm(item) === ncm && text(item.product_code))
      .filter(({ item }) => ['link', 'create'].includes(itemFiscalStatus(item).kind));
  }

  async function openFiscalLinkModal(index) {
    const item = state.currentItems?.[index];
    if (!item || state.inboundInvoiceReadOnly) return;
    const status = itemFiscalStatus(item);
    if (status.kind === 'no-product') {
      core.toast.warn('Vincule o produto', 'Vincule ou cadastre o produto do item antes da classificação fiscal.');
      return;
    }

    const ncm = status.ncm;
    const options = state.fiscalCheck.byNcm?.[ncm] || [];
    current = { index, item, ncm, options };
    form.reset();

    f.subtitle.textContent = [
      `Item ${index + 1}`,
      `${text(item.product_code)} — ${text(item.product_description || item.description)}`,
      ncm && `NCM ${formatNcm(ncm)}`,
    ].filter(Boolean).join(' · ');

    if (!ncm || ncm.length !== 8) {
      f.alert.className = 'fiscal-alert fiscal-alert--warn';
      f.alert.textContent = 'O item não tem NCM válido na NF-e. Informe o NCM da nova classificação.';
    } else if (!options.length) {
      f.alert.className = 'fiscal-alert fiscal-alert--warn';
      f.alert.innerHTML = `O NCM <b>${escapeHtml(formatNcm(ncm))}</b> não existe em nenhuma classificação fiscal. Cadastre uma nova classificação para vincular o produto.`;
    } else {
      f.alert.className = 'fiscal-alert fiscal-alert--info';
      f.alert.innerHTML = `Escolha a classificação fiscal do NCM <b>${escapeHtml(formatNcm(ncm))}</b> para o produto, ou cadastre uma nova.`;
    }

    f.existingSection.hidden = !options.length;
    const currentId = Number(status.link?.fiscal_classification_id) || null;
    f.existingList.innerHTML = options.map((row, i) => `
      <label class="fiscal-option">
        <input type="radio" name="fl_choice" value="${row.fiscal_classification_id}"
          ${(currentId ? currentId === Number(row.fiscal_classification_id) : i === 0) ? 'checked' : ''} />
        <span class="fiscal-option__name">${escapeHtml(row.classification_name)}</span>
        <span class="fiscal-option__meta">CEST ${escapeHtml(row.cest_code || '—')} · Perfil ${escapeHtml(row.profile_name || '—')}</span>
      </label>`).join('') + `
      <label class="fiscal-option fiscal-option--new">
        <input type="radio" name="fl_choice" value="new" />
        <span class="fiscal-option__name">+ Cadastrar nova classificação para este NCM</span>
      </label>`;

    if (!options.length) {
      // Sem classificação para o NCM: cadastro obrigatório.
      f.existingList.innerHTML = '<input type="radio" name="fl_choice" value="new" checked hidden />';
    }

    f.ncm.value = ncm || '';
    f.ncm.readOnly = ncm.length === 8;
    f.name.value = `NCM ${formatNcm(ncm)} - ${text(item.description).slice(0, 120)}`.slice(0, 150);
    f.ncmDescription.value = '';
    f.cest.value = digits(item.cest).slice(0, 7);

    const pending = sameNcmPending(ncm).filter(({ index: i }) => i !== index);
    f.applySame.checked = pending.length > 0;
    f.applySame.disabled = !pending.length;
    f.applySameLabel.textContent = pending.length
      ? `Aplicar também aos outros ${pending.length} item(ns) desta nota com o NCM ${formatNcm(ncm)} sem vínculo`
      : 'Nenhum outro item desta nota com o mesmo NCM sem vínculo';

    syncMode();
    modal.classList.add('is-open');
    await loadCombos();
  }

  function closeModal() {
    modal.classList.remove('is-open');
    current = null;
  }

  async function buildNewClassificationPayload() {
    const ncm = digits(f.ncm.value);
    if (ncm.length !== 8) throw new Error('Informe o NCM com 8 dígitos.');
    const cest = digits(f.cest.value);
    if (cest && cest.length !== 7) throw new Error('O CEST deve ter 7 dígitos (ou ficar em branco).');
    const profileId = Number(f.profile.value) || null;
    if (!profileId) throw new Error('Selecione o perfil fiscal (ICMS/PIS/COFINS) da classificação.');

    const payload = {
      classification_name: text(f.name.value),
      ncm_code: ncm,
      ncm_description: text(f.ncmDescription.value) || null,
      cest_code: cest || null,
      fiscal_profile_id: profileId,
      is_active: true,
    };

    // Copia IBS/CBS e Imposto Seletivo da classificação modelo.
    const templateId = Number(f.template.value) || null;
    if (templateId) {
      const { data: tpl } = await requestJson(`${ROUTES.fiscalClassifications()}/${templateId}`);
      [
        'is_cst', 'is_classification', 'is_rate', 'is_specific_rate', 'is_unit',
        'ibscbs_cst', 'ibscbs_classification', 'ibs_uf_rate', 'ibs_municipal_rate',
        'cbs_rate', 'donation_indicator', 'tax_reform_details',
      ].forEach((key) => { if (tpl?.[key] !== undefined && tpl[key] !== null) payload[key] = tpl[key]; });
    }
    return payload;
  }

  async function submitFiscalLink(event) {
    event?.preventDefault();
    if (!current) return;
    const { index, item, ncm } = current;
    const mode = selectedMode();

    f.btnSave.disabled = true;
    const previousLabel = f.btnSaveLabel.textContent;
    f.btnSaveLabel.textContent = 'Salvando…';

    try {
      let classificationId = Number(mode) || null;
      let classificationName = current.options.find((o) => Number(o.fiscal_classification_id) === classificationId)?.classification_name;

      if (mode === 'new') {
        if (!text(f.name.value)) throw new Error('Informe o nome da classificação fiscal.');
        const payload = await buildNewClassificationPayload();
        const { data } = await requestJson(ROUTES.fiscalClassifications(), {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        classificationId = Number(data?.fiscal_classification_id);
        classificationName = data?.classification_name || payload.classification_name;
        if (!classificationId) throw new Error('A classificação foi criada, mas o retorno não trouxe o ID.');
      }
      if (!classificationId) throw new Error('Selecione uma classificação fiscal.');

      const targets = [{ item, index }];
      if (f.applySame.checked) {
        sameNcmPending(ncm).forEach((row) => { if (row.index !== index) targets.push(row); });
      }
      const codes = [...new Set(targets.map(({ item: it }) => text(it.product_code)).filter(Boolean))];

      for (const productCode of codes) {
        await requestJson(ROUTES.productsFiscalCurrent(), {
          method: 'PUT',
          body: JSON.stringify({
            product_code: productCode,
            fiscal_classification_id: classificationId,
            source_system: 'INBOUND_INVOICE',
            source_reference: digits(refs.fldKey?.value) || null,
          }),
        });
      }

      closeModal();
      if (mode === 'new') combosLoaded = null; // a nova classificação entra no combo "modelo"
      await refreshFiscalCheck();
      core.toast.success(
        'Vínculo fiscal salvo',
        `${codes.length} produto(s) vinculado(s) à classificação "${classificationName}".`
      );
    } catch (error) {
      console.error('[INBOUND][FISCAL][SAVE]', error);
      core.toast.error('Erro no vínculo fiscal', error?.message || 'Não foi possível salvar o vínculo fiscal.');
    } finally {
      f.btnSave.disabled = false;
      if (current) f.btnSaveLabel.textContent = previousLabel;
    }
  }

  refs.itemsTbody?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act="fiscal-link"]');
    if (!button || button.disabled) return;
    void openFiscalLinkModal(Number(button.dataset.index));
  });

  form.addEventListener('submit', submitFiscalLink);
  form.addEventListener('change', (event) => {
    if (event.target?.name === 'fl_choice') syncMode();
    if (event.target === f.template) {
      const profile = f.template.selectedOptions[0]?.dataset.profile;
      if (profile && !f.profile.value) f.profile.value = profile;
    }
  });
  core.qs('#btnCloseFiscalLink')?.addEventListener('click', closeModal);
  core.qs('#btnCancelFiscalLink')?.addEventListener('click', closeModal);
  core.qs('#fiscalLinkBackdrop')?.addEventListener('click', closeModal);

  // Esc fecha só este modal, sem descartar a nota por baixo.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !modal.classList.contains('is-open')) return;
    event.preventDefault();
    event.stopPropagation();
    closeModal();
  }, true);

  state.actions = state.actions || {};
  state.actions.refreshFiscalCheck = refreshFiscalCheck;
  state.actions.paintFiscalCells = paintCells;
  state.actions.validateFiscalLinks = validateFiscalLinks;
  state.actions.openFiscalLinkModal = openFiscalLinkModal;
}
