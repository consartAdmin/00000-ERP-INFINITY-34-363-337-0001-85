// ╔══════════════════════════════════════════════════════════════════════╗
// ║ uploadBucketsImplementation.js — Documentos da Implantação (GCS)     ║
// ║ Objetos: implantacao/{modulo|cliente|demanda}/{id}/{uuid}.{ext}      ║
// ║ Mesmo bucket e mesmos formatos dos anexos de clientes.               ║
// ║ ⚠ Documentos privados: servidos só pelo backend (sem URL pública).  ║
// ╚══════════════════════════════════════════════════════════════════════╝

import crypto from 'node:crypto';
import { Storage } from '@google-cloud/storage';
import {
  getCustomerAttachmentMimeType,
  getSupportedCustomerAttachmentExtensions,
  isInlineCustomerAttachment,
  fixUploadedFileName,
  getCustomerAttachmentBucketInfo,
  CUSTOMER_ATTACHMENT_MAX_BYTES,
} from './uploadBucketsCustomers.js';

const PREFIX = process.env.GCS_PREFIX_IMPLEMENTATION || 'implantacao';
const { bucket: BUCKET_NAME } = getCustomerAttachmentBucketInfo();
const storage = new Storage();
const bucket = storage.bucket(BUCKET_NAME);

export const IMPLEMENTATION_MAX_BYTES = CUSTOMER_ATTACHMENT_MAX_BYTES;
export { fixUploadedFileName, isInlineCustomerAttachment as isInlineImplementationDoc };

const httpError = (status, message) => Object.assign(new Error(message), { status });

const extOf = (name) => {
  const m = /\.([a-z0-9]{1,10})$/i.exec(String(name || '').trim());
  return m ? m[1].toLowerCase() : '';
};

const isOwnPath = (p) => String(p || '').startsWith(`${PREFIX}/`) && !String(p).includes('..');

/** folder: 'modulo/<key>' | 'cliente/<project_id>' | 'demanda/<demand_id>' */
export async function uploadImplementationDoc({ folder, buffer, originalName }) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError(400, 'Arquivo não informado ou vazio.');
  if (buffer.length > IMPLEMENTATION_MAX_BYTES) throw httpError(400, 'Arquivo maior que 20 MB.');
  const ext = extOf(originalName);
  const mimeType = getCustomerAttachmentMimeType(originalName);
  if (!mimeType) {
    throw httpError(400, `Formato não permitido. Use: ${getSupportedCustomerAttachmentExtensions().join(', ')}.`);
  }
  const safeFolder = String(folder || 'geral').replace(/[^a-zA-Z0-9/_-]+/g, '-');
  const objectPath = `${PREFIX}/${safeFolder}/${crypto.randomUUID()}.${ext}`;
  await bucket.file(objectPath).save(buffer, {
    resumable: false,
    contentType: mimeType,
    metadata: { cacheControl: 'private, no-store', metadata: { original_name: encodeURIComponent(String(originalName || '')) } },
  });
  return { objectPath, mimeType, sizeBytes: buffer.length };
}

export function createImplementationDocReadStream(objectPath) {
  if (!isOwnPath(objectPath)) throw httpError(400, 'Caminho de documento inválido.');
  return bucket.file(String(objectPath)).createReadStream();
}

export async function deleteImplementationDocObject(objectPath) {
  if (!isOwnPath(objectPath)) return false;
  try {
    await bucket.file(String(objectPath)).delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    console.warn('[uploadBucketsImplementation] Falha ao excluir objeto:', objectPath, error?.message);
    return false;
  }
}
