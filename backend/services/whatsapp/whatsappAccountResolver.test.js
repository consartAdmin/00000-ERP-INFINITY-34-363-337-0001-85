import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWhatsAppConfig, clearWhatsAppAccountCache } from './whatsappAccountResolver.js';

const ENV = { WHATSAPP_TOKEN: 'envtoken', WHATSAPP_PHONE_NUMBER_ID: '999' };
const CNPJ = '57134713000165';

test('usa a conta do painel pelo CNPJ da empresa ativa', async () => {
  clearWhatsAppAccountCache();
  const cfg = await resolveWhatsAppConfig({
    env: ENV,
    deps: {
      ownCnpj: async () => '57.134.713/0001-65',
      findByCnpj: async (c) => (c === CNPJ
        ? { id: 1, cnpj: CNPJ, phone_number_id: '123', access_token: 'acctoken', template_name: 'orc2', is_active: true }
        : null),
    },
  });
  assert.equal(cfg.source, 'account');
  assert.equal(cfg.token, 'acctoken');
  assert.equal(cfg.phoneNumberId, '123');
  assert.equal(cfg.templateName, 'orc2');
  assert.equal(cfg.configured, true);
});

test('conta inativa ou sem token cai no .env', async () => {
  clearWhatsAppAccountCache();
  const cfg = await resolveWhatsAppConfig({
    cnpj: CNPJ,
    env: ENV,
    deps: { ownCnpj: async () => '', findByCnpj: async () => ({ phone_number_id: '1', access_token: 'x', is_active: false }) },
  });
  assert.equal(cfg.source, 'env');
  assert.equal(cfg.token, 'envtoken');
});

test('cópia de cliente pergunta ao ERP central com a chave', async () => {
  clearWhatsAppAccountCache();
  let called = null;
  const cfg = await resolveWhatsAppConfig({
    cnpj: CNPJ,
    env: { ...ENV, WHATSAPP_ACCOUNTS_API_URL: 'https://erp.example/consart/', WHATSAPP_ACCOUNTS_API_KEY: 'k' },
    deps: {
      ownCnpj: async () => '',
      findByCnpj: async () => null,
      fetchImpl: async (url, opts) => {
        called = { url, key: opts.headers['X-WhatsApp-Accounts-Key'] };
        return new Response(JSON.stringify({ ok: true, account: { cnpj: CNPJ, phone_number_id: '55', access_token: 'remote' } }));
      },
    },
  });
  assert.equal(called.url, `https://erp.example/consart/api/whatsapp/accounts/by-cnpj/${CNPJ}`);
  assert.equal(called.key, 'k');
  assert.equal(cfg.source, 'central');
  assert.equal(cfg.token, 'remote');
});

test('sem CNPJ nenhum usa o .env', async () => {
  clearWhatsAppAccountCache();
  const cfg = await resolveWhatsAppConfig({ env: ENV, deps: { ownCnpj: async () => null, findByCnpj: async () => null } });
  assert.equal(cfg.source, 'env');
  assert.equal(cfg.phoneNumberId, '999');
});
