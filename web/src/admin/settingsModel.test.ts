import { describe, expect, it } from 'vitest';
import { confirmKind, parseDays } from './settingsModel.ts';

describe('saklama süresi alanı', () => {
  it('30–3650 arası tam sayı gün kabul eder; boşluk ve binlik nokta tolere edilir', () => {
    expect(parseDays('30')).toBe(30);
    expect(parseDays(' 365 ')).toBe(365);
    expect(parseDays('3.650')).toBe(3650);
    expect(parseDays('3650')).toBe(3650);
  });
  it('aralık dışı, ondalık, negatif ve metin reddedilir', () => {
    for (const s of ['', '29', '3651', '30,5', '-40', 'yüz', '1e3', '0']) expect(parseDays(s)).toBeNull();
  });
});

describe('kalıcı silme onayı', () => {
  it('kapalıdan açığa geçiş ve süre kısalması onay ister', () => {
    expect(confirmKind(null, 365)).toBe('enable');
    expect(confirmKind(730, 365)).toBe('shorter');
  });
  it('kapatma, uzatma ve değişmeyen süre onaysız kaydedilir', () => {
    expect(confirmKind(365, null)).toBeNull();
    expect(confirmKind(365, 730)).toBeNull();
    expect(confirmKind(365, 365)).toBeNull();
    expect(confirmKind(null, null)).toBeNull();
  });
});
