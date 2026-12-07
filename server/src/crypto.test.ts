import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptBytes, decryptPay, encryptBytes, encryptPay } from './crypto.ts';

const key = randomBytes(32);

describe('encryptPay / decryptPay', () => {
  it('gidiş-dönüş', () => {
    for (const v of [0, 1, 722_500, 2_600_550, 25_000_000, Number.MAX_SAFE_INTEGER]) {
      expect(decryptPay(key, encryptPay(key, v))).toBe(v);
    }
  });

  it('düzen: iv(12) | tag(16) | şifreli', () => {
    const blob = encryptPay(key, 722_500);
    expect(blob.length).toBeGreaterThan(28);
  });

  it('her şifrelemede farklı iv', () => {
    const a = encryptPay(key, 722_500);
    const b = encryptPay(key, 722_500);
    expect(a.subarray(0, 12).equals(b.subarray(0, 12))).toBe(false);
    expect(a.equals(b)).toBe(false);
  });

  it('düz metin blob içinde görünmez', () => {
    expect(encryptPay(key, 722_500).toString('utf8')).not.toContain('722500');
  });

  it('bozulmuş tag, şifreli metin ya da yanlış anahtar fırlatır', () => {
    const blob = encryptPay(key, 722_500);
    const badTag = Buffer.from(blob);
    badTag[12] = badTag[12]! ^ 0xff;
    expect(() => decryptPay(key, badTag)).toThrow();
    const badCt = Buffer.from(blob);
    badCt[badCt.length - 1] = badCt[badCt.length - 1]! ^ 0x01;
    expect(() => decryptPay(key, badCt)).toThrow();
    expect(() => decryptPay(randomBytes(32), blob)).toThrow();
    expect(() => decryptPay(key, Buffer.alloc(10))).toThrow();
  });

  it('geçersiz giriş reddedilir, hata değeri içermez', () => {
    for (const v of [1.5, -1, Number.NaN, 2 ** 60]) {
      expect(() => encryptPay(key, v)).toThrow(/geçersiz/i);
    }
    expect(() => encryptPay(Buffer.alloc(16), 1)).toThrow(/32/);
    try { encryptPay(key, 123_456.5); } catch (e) { expect((e as Error).message).not.toContain('123456'); }
  });
});

describe('encryptBytes / decryptBytes', () => {
  it('gidiş-dönüş; düz metin görünmez; bozulmuş veri ya da yanlış anahtar fırlatır', () => {
    const plain = Buffer.from(JSON.stringify({ payAmount: 4_500_000, firstName: 'Gülşen' }));
    const blob = encryptBytes(key, plain);
    expect(decryptBytes(key, blob).equals(plain)).toBe(true);
    expect(blob.toString('utf8')).not.toContain('4500000');
    expect(blob.toString('utf8')).not.toContain('Gülşen');
    const bad = Buffer.from(blob);
    bad[bad.length - 1]! ^= 1;
    expect(() => decryptBytes(key, bad)).toThrow();
    expect(() => decryptBytes(randomBytes(32), blob)).toThrow();
    expect(() => decryptBytes(key, blob.subarray(0, 10))).toThrow();
  });
});
