import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cnpjDigits, isValidCnpjOrCpf, formatCnpj, maskToken,
  encryptToken, decryptToken, sanitizeAccountInput, toPublicAccount,
} from './whatsappAccounts.helpers.js';

test('CNPJ: dígitos, validação e formato', () => {
  assert.equal(cnpjDigits('57.134.713/0001-65'), '57134713000165');
  assert.equal(isValidCnpjOrCpf('57.134.713/0001-65'), true);
  assert.equal(isValidCnpjOrCpf('57.134.713/0001-66'), false);
  assert.equal(isValidCnpjOrCpf('11111111111111'), false);
  assert.equal(isValidCnpjOrCpf('529.982.247-25'), true);
  assert.equal(formatCnpj('57134713000165'), '57.134.713/0001-65');
});

test('token mascarado', () => {
  assert.equal(maskToken(''), null);
  assert.equal(maskToken('EAAabcdefghijklmnopXYZ1'), 'EAAabc…XYZ1');
});

test('token cifrado com a chave e legível de volta', () => {
  const enc = encryptToken('EAA-segredo', 'chave');
  assert.match(enc, /^enc:v1:/);
  assert.equal(decryptToken(enc, 'chave'), 'EAA-segredo');
  assert.throws(() => decryptToken(enc, ''));
  assert.equal(encryptToken('EAA-segredo', ''), 'EAA-segredo');
  assert.equal(decryptToken('EAA-segredo', ''), 'EAA-segredo');
});

test('sanitize: criar exige CNPJ válido e empresa', () => {
  const { errors } = sanitizeAccountInput({ cnpj: '123' });
  assert.equal(errors.length, 2);
  const ok = sanitizeAccountInput({
    cnpj: '57.134.713/0001-65', company_name: ' Consart ', phone_number_id: '1470180762845923', access_token: '',
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.data.cnpj, '57134713000165');
  assert.equal(ok.data.company_name, 'Consart');
  assert.equal('access_token' in ok.data, false); // vazio = mantém
});

test('sanitize: IDs da Meta só com números; edição parcial', () => {
  const { errors } = sanitizeAccountInput({ waba_id: 'abc' }, { partial: true });
  assert.deepEqual(errors, ['waba_id deve ter só números.']);
  const { data } = sanitizeAccountInput({ is_active: false }, { partial: true });
  assert.deepEqual(data, { is_active: false });
});

test('toPublicAccount não expõe o token', () => {
  const pub = toPublicAccount({
    id: '3', cnpj: '57134713000165', company_name: 'Consart', phone_number_id: '1', access_token: 'EAAabcdefghijklmnopXYZ1', is_active: true,
  });
  assert.equal(pub.id, 3);
  assert.equal(pub.ready, true);
  assert.equal(pub.token_masked, 'EAAabc…XYZ1');
  assert.equal(JSON.stringify(pub).includes('EAAabcdefghijklmnopXYZ1'), false);
});
