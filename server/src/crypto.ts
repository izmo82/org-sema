import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const IV_LEN = 12;
const TAG_LEN = 16;

function checkKey(key: Buffer): void {
  if (key.length !== 32) throw new Error('Şifreleme anahtarı 32 bayt olmalı');
}

/** Ücret (kuruş) → AES-256-GCM: iv(12) | tag(16) | şifreli. Hata iletileri değeri içermez. */
export function encryptPay(key: Buffer, kurus: number): Buffer {
  checkKey(key);
  if (!Number.isSafeInteger(kurus) || kurus < 0) throw new Error('Geçersiz ücret değeri');
  const iv = randomBytes(IV_LEN);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(kurus), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function decryptPay(key: Buffer, blob: Buffer): number {
  checkKey(key);
  if (blob.length <= IV_LEN + TAG_LEN) throw new Error('Geçersiz şifreli ücret');
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, IV_LEN));
  d.setAuthTag(blob.subarray(IV_LEN, IV_LEN + TAG_LEN));
  const plain = Buffer.concat([d.update(blob.subarray(IV_LEN + TAG_LEN)), d.final()]).toString('utf8');
  const n = Number(plain);
  if (!/^\d+$/.test(plain) || !Number.isSafeInteger(n)) throw new Error('Geçersiz şifreli ücret');
  return n;
}

/** Rastgele uzunlukta veri → AES-256-GCM (iv(12) | tag(16) | şifreli); ör. içe aktarma önizleme yükü. */
export function encryptBytes(key: Buffer, plain: Buffer): Buffer {
  checkKey(key);
  const iv = randomBytes(IV_LEN);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function decryptBytes(key: Buffer, blob: Buffer): Buffer {
  checkKey(key);
  if (blob.length < IV_LEN + TAG_LEN) throw new Error('Geçersiz şifreli veri');
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, IV_LEN));
  d.setAuthTag(blob.subarray(IV_LEN, IV_LEN + TAG_LEN));
  return Buffer.concat([d.update(blob.subarray(IV_LEN + TAG_LEN)), d.final()]);
}
