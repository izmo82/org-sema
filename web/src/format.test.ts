import { describe, expect, it } from 'vitest';
import { fmt } from './format.ts';
import { t, tr } from './i18n/tr.ts';

// Node ICU (tr-TR) çıktıları: sayı ile birim arasında bölünmez boşluk (U+00A0).
const NB = ' ';

describe('fmt.money', () => {
  it('kuruşu tr-TR TL para birimiyle yazar', () => {
    expect(fmt.money(1_227_500)).toBe('₺12.275,00');
    expect(fmt.money(0)).toBe('₺0,00');
    expect(fmt.money(1)).toBe('₺0,01');
  });
  it('güvenli tamsayı olmayan değerde değer sızdırmadan tire döner', () => {
    expect(fmt.money(12.5)).toBe('—');
    expect(fmt.money(Number.NaN)).toBe('—');
  });
});

describe('fmt.moneyCompact', () => {
  it('14_748_052 kuruş = 147.480,52 ₺ ≈ "147,5 B ₺"', () => {
    expect(fmt.moneyCompact(14_748_052)).toBe(`147,5${NB}B${NB}₺`);
  });
  it('147_480_000 kuruş = 1.474.800 ₺ ≈ "1,5 Mn ₺"', () => {
    expect(fmt.moneyCompact(147_480_000)).toBe(`1,5${NB}Mn${NB}₺`);
  });
  it('küçük tutar kısaltılmaz', () => {
    expect(fmt.moneyCompact(9_900)).toBe(`99${NB}₺`);
  });
});

describe('fmt.pct', () => {
  it('baz puanı yüzdeye çevirir', () => {
    expect(fmt.pct(3334)).toBe('%33,34');
    expect(fmt.pct(10000)).toBe('%100');
    expect(fmt.pct(0)).toBe('%0');
  });
});

describe('fmt.date', () => {
  it('ISO tarihi saat dilimi kaymadan yazar', () => {
    expect(fmt.date('2019-03-01')).toBe('1 Mart 2019');
    expect(fmt.date('2026-12-31')).toBe('31 Aralık 2026');
  });
  it('geçersiz tarihte tire', () => {
    expect(fmt.date('olmaz')).toBe('—');
  });
});

describe('fmt.tenure', () => {
  const now = new Date('2026-12-07');
  it('yıl ve ay', () => {
    expect(fmt.tenure('2019-03-01', now)).toBe('7 yıl 9 ay');
  });
  it('ayın günü henüz gelmediyse o ay sayılmaz', () => {
    expect(fmt.tenure('2019-03-08', now)).toBe('7 yıl 8 ay');
  });
  it('yalnız yıl ya da yalnız ay', () => {
    expect(fmt.tenure('2019-12-07', now)).toBe('7 yıl');
    expect(fmt.tenure('2026-03-01', now)).toBe('9 ay');
  });
  it('bir aydan kısa ya da gelecekteki tarih', () => {
    expect(fmt.tenure('2026-11-20', now)).toBe(t('fmt.tenureUnderMonth'));
    expect(fmt.tenure('2027-01-01', now)).toBe(t('fmt.tenureNotStarted'));
  });
});

describe('t', () => {
  it('değişkenleri yerleştirir', () => {
    expect(t('fmt.years', { n: 3 })).toBe('3 yıl');
  });
  it('her sunucu hata kodunun Türkçe iletisi var', () => {
    const server = ['auth_failed', 'batchClosed', 'batchExpired', 'conflicts', 'csrf', 'duplicate', 'duplicateEmail', 'effortSum',
      'employeeNoTaken', 'entra_not_configured', 'entra_unavailable', 'fileRequired', 'forbidden', 'hasErrors', 'inactive',
      'invalidFile', 'invalidId', 'invalidImage', 'invalidState', 'invalidTarget', 'lastAdmin', 'multipartRequired',
      'noPayrollParams', 'not_found', 'scenarioArchived', 'scenarioClosed', 'stale', 'staleRevision', 'unauthorized',
      'unknownParamsYear', 'yearMismatch', 'rate_limited', 'validation', 'internal', 'bad_request', 'method_not_allowed',
      'payload_too_large', 'unsupported_media_type', 'network', 'generic'];
    for (const c of server) expect(tr).toHaveProperty(`err.${c}`);
    const op = ['notFound', 'cycle', 'invalidTarget', 'effortSum', 'inactive', 'duplicate', 'employeeNoTaken', 'generic'];
    for (const c of op) expect(tr).toHaveProperty(`opErr.${c}`);
    expect(tr).toHaveProperty('opWarn.effortKept');
    expect(t('err.employeeNoTaken')).toMatch(/ayrılmış/);
    expect(t('err.employeeNoTaken')).toMatch(/Excel/);
  });
});
