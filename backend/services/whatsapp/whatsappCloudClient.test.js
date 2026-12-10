// node --test services/whatsapp/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  buildDocumentTemplatePayload,
  uploadMedia,
  sendTemplate,
  getWhatsAppConfig,
  tokenFingerprint,
  WhatsAppApiError,
} from './whatsappCloudClient.js';

const config = getWhatsAppConfig({ WHATSAPP_TOKEN: 'tkn', WHATSAPP_PHONE_NUMBER_ID: '123' });

test('normalizePhone: formatos brasileiros', () => {
  assert.equal(normalizePhone('(31) 99999-8888'), '5531999998888');
  assert.equal(normalizePhone('31 3333-4444'), '553133334444');
  assert.equal(normalizePhone('+55 31 99999-8888'), '5531999998888');
  assert.equal(normalizePhone('031 99999-8888'), '5531999998888');
  assert.equal(normalizePhone('0055 31 99999-8888'), '5531999998888');
  assert.equal(normalizePhone('5531999998888'), '5531999998888');
  assert.equal(normalizePhone('+1 (555) 138-2079'), '15551382079');
  assert.equal(normalizePhone('+351 912 345 678'), '351912345678');
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone('1234'), null);
});

test('buildDocumentTemplatePayload: cabeçalho de documento e variáveis', () => {
  const payload = buildDocumentTemplatePayload({
    to: '5531999998888',
    templateName: 'orcamento_enviado',
    language: 'pt_BR',
    mediaId: 'MID',
    filename: '10 - Cliente.pdf',
    bodyParams: ['Cliente', '10', 'R$ 1,00', 'Consart'],
  });

  assert.equal(payload.type, 'template');
  assert.equal(payload.template.name, 'orcamento_enviado');
  assert.deepEqual(payload.template.language, { code: 'pt_BR' });
  assert.deepEqual(payload.template.components[0], {
    type: 'header',
    parameters: [{ type: 'document', document: { id: 'MID', filename: '10 - Cliente.pdf' } }],
  });
  assert.equal(payload.template.components[1].parameters.length, 4);
  assert.equal(payload.template.components[1].parameters[2].text, 'R$ 1,00');
});

test('uploadMedia + sendTemplate chamam a Graph API com o token', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    const body = url.endsWith('/media')
      ? { id: 'MEDIA1' }
      : { contacts: [{ wa_id: '5531999998888' }], messages: [{ id: 'wamid.X' }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };

  const mediaId = await uploadMedia({ buffer: Buffer.from('%PDF'), filename: 'a.pdf' }, { config, fetchImpl });
  assert.equal(mediaId, 'MEDIA1');
  assert.equal(calls[0].url, 'https://graph.facebook.com/v25.0/123/media');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tkn');
  assert.ok(calls[0].opts.body instanceof FormData);

  const result = await sendTemplate(
    { to: '5531999998888', templateName: 't', language: 'pt_BR', mediaId, filename: 'a.pdf', bodyParams: ['x'] },
    { config, fetchImpl },
  );
  assert.equal(result.messageId, 'wamid.X');
  assert.equal(calls[1].url, 'https://graph.facebook.com/v25.0/123/messages');
  assert.equal(JSON.parse(calls[1].opts.body).template.components[0].parameters[0].document.id, 'MEDIA1');
});

test('erro da Graph API vira WhatsAppApiError com a mensagem da Meta', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    error: { message: 'Template name does not exist in the translation', code: 132001 },
  }), { status: 404 });

  await assert.rejects(
    sendTemplate({ to: '1', templateName: 'x', language: 'pt_BR' }, { config, fetchImpl }),
    (err) => err instanceof WhatsAppApiError && err.code === 132001 && /Template name/.test(err.message) && /code 132001/.test(err.message),
  );
});

test('sem configuração não chama a API', async () => {
  const empty = getWhatsAppConfig({});
  await assert.rejects(
    sendTemplate({ to: '1', templateName: 'x', language: 'pt_BR' }, { config: empty, fetchImpl: () => assert.fail() }),
    (err) => err.code === 'NOT_CONFIGURED',
  );
});

test('tokenFingerprint não expõe o token', () => {
  const fp = tokenFingerprint('EAAg9EiftaRoBTIQ5Nxxxxxxxxxxxxxxxxxxx1234');
  assert.equal(fp.starts_with, 'EAAg9EiftaRoBTIQ5N');
  assert.equal(fp.ends_with, '1234');
  assert.equal(fp.length, 41);
  assert.equal(tokenFingerprint(''), null);
});
