import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const METHOD = 'aes-256-gcm';
const [IV_BYTES, TAG_BYTES] = [12, 16];

/**
 * Locks the pictures of licences before they reach the database, so a stolen copy of it shows nobody's papers.
 * The id of the picture is part of the lock: bytes that are moved to another row do not open.
 * @param {Buffer} key 32 bytes
 */
export function createSafe(key) {
  return {
    lock(bytes, id) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(METHOD, key, iv).setAAD(Buffer.from(id));
      const locked = Buffer.concat([cipher.update(bytes), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), locked]);
    },
    open(bytes, id) {
      const start = IV_BYTES + TAG_BYTES;
      const decipher = createDecipheriv(METHOD, key, bytes.subarray(0, IV_BYTES), {
        authTagLength: TAG_BYTES,
      })
        .setAAD(Buffer.from(id))
        .setAuthTag(bytes.subarray(IV_BYTES, start));
      return Buffer.concat([decipher.update(bytes.subarray(start)), decipher.final()]);
    },
  };
}
