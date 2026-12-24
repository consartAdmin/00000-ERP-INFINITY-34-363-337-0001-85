// ╔══════════════════════════════════════════════════════════════════════╗
// ║ FILE: fiscalProfile.actions.js                                      ║
// ║ MODULE: Fiscal Profile — Actions                                    ║
// ║ CONSART ERP                                                         ║
// ╚══════════════════════════════════════════════════════════════════════╝

'use strict';

import {
  createFiscalProfile,
  deactivateFiscalProfile,
  listFiscalProfiles,
  updateFiscalProfile,
} from './fiscalProfile.api.js';
import { fetchAllRows } from '/public/includes/js/fetchAllRows.js';
import { fillForm, readForm, resetForm } from './fiscalProfile.form.js';
import { confirmDeleteProfile, toast } from './fiscalProfile.modal.js';
import { dom, state } from './fiscalProfile.state.js';
import { validateFiscalProfile } from './fiscalProfile.validation.js';

export function showListPage() {
  state.currentView = 'list';
  dom.formPage?.classList.remove('is-open');
}

export function showFormPage({ focus = true } = {}) {
  state.currentView = 'form';
  dom.formPage?.classList.add('is-open');
  if (focus) setTimeout(() => dom.fields.profileName?.focus(), 30);
}

export async function loadProfiles() {
  if (state.loading) return;
  state.loading = true;
  try {
    // A API devolve no máximo 100 por vez; busca e paginação são do navegador
    const rows = await fetchAllRows(async ({ limit, offset }) => {
      const response = await listFiscalProfiles(new URLSearchParams({ limit, offset }));
      if (Array.isArray(response?.data)) return response.data;
      return Array.isArray(response?.rows) ? response.rows : [];
    }, { limit: 100 });
    state.list?.setRows(rows);
  } catch (error) {
    console.error('[fiscalProfile] Erro ao carregar perfis', error);
    state.list?.renderError('Não foi possível carregar os perfis fiscais.');
  } finally {
    state.loading = false;
  }
}

export function newProfile() {
  resetForm();
  showFormPage({ focus: true });
}

export function editProfile(profile) {
  fillForm(profile);
  showFormPage();
}

export function returnToList() {
  resetForm();
  showListPage();
}

export async function removeProfile(profile) {
  const id = profile.fiscal_profile_id;
  if (!id || !(await confirmDeleteProfile(profile))) return;

  try {
    await deactivateFiscalProfile(id);

    if (String(dom.fields.id.value) === String(id)) {
      resetForm();
    }

    await loadProfiles();

    toast.success(
      'Perfil desativado',
      `O perfil "${profile.profile_name}" foi desativado com sucesso.`,
    );
  } catch (error) {
    console.error('[fiscalProfile] Erro ao remover perfil', error);
    toast.error(
      'Erro ao desativar',
      error.message || 'Não foi possível desativar o perfil fiscal.',
    );
  }
}

export async function submitProfile(event) {
  event.preventDefault();

  const { id, payload } = readForm();
  const validation = validateFiscalProfile(payload);

  if (!validation.valid) {
    toast.warn(validation.title, validation.message);
    dom.fields[validation.field]?.focus();
    return;
  }

  try {
    if (id) {
      await updateFiscalProfile(id, payload);
    } else {
      await createFiscalProfile(payload);
    }

    resetForm();
    await loadProfiles();
    showListPage();

    toast.success('Perfil salvo', 'Perfil fiscal salvo com sucesso.');
  } catch (error) {
    console.error('[fiscalProfile] Erro ao salvar perfil', error);
    toast.error(
      'Erro ao salvar',
      error.message || 'Não foi possível salvar o perfil fiscal.',
    );
  }
}

