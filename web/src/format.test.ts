import { describe, expect, it } from 'vitest';
import { dayInputTR, fmt, formatPercentTR, fte, parseDayTR, parseMoneyTR, parsePercentTR, rdPct } from './format.ts';
import { t, tr } from './i18n/tr.ts';

// Node ICU (tr-TR) çıktıları: sayı ile birim arasında bölünmez boşluk (U+00A0).
const NB = ' ';

describe('fmt.count', () => {
  it('tr-TR basamak ayırıcı; geçersizde tire', () => {
    expect(fmt.count(0)).toBe('0');
    expect(fmt.count(206)).toBe('206');
    expect(fmt.count(1234)).toBe('1.234');
    expect(fmt.count(1.5)).toBe('—');
  });
});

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

describe('fmt.moneyWhole', () => {
  it('tablolarda tam lira: aynı tr-TR TRY biçimi, kuruş hanesi yok, yarım yukarı yuvarlanır', () => {
    expect(fmt.moneyWhole(1_227_500)).toBe('₺12.275');
    expect(fmt.moneyWhole(4_862_901_711)).toBe('₺48.629.017');
    expect(fmt.moneyWhole(150)).toBe('₺2');
    expect(fmt.moneyWhole(149)).toBe('₺1');
    expect(fmt.moneyWhole(0)).toBe('₺0');
  });
  it('güvenli tamsayı olmayan değerde değer sızdırmadan tire döner', () => {
    expect(fmt.moneyWhole(1.5)).toBe('—');
    expect(fmt.moneyWhole(Number.POSITIVE_INFINITY)).toBe('—');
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

describe('parseMoneyTR: Türkçe tutar girişi → kuruş', () => {
  it('binlik nokta, ondalık virgül', () => {
    expect(parseMoneyTR('12.345,67')).toBe(1234567);
    expect(parseMoneyTR('12345')).toBe(1234500);
    expect(parseMoneyTR('12,5')).toBe(1250);
    expect(parseMoneyTR('1.234.567')).toBe(123456700);
    expect(parseMoneyTR('0,01')).toBe(1);
    expect(parseMoneyTR('0')).toBe(0);
  });
  it('baştaki/sondaki boşluk ve TL işareti yok sayılır', () => {
    expect(parseMoneyTR('  45.000 ')).toBe(4500000);
    expect(parseMoneyTR('₺45.000,00')).toBe(4500000);
    expect(parseMoneyTR('45 000')).toBe(4500000);
  });
  it('geçersiz girdi null', () => {
    for (const bad of ['', ' ', 'abc', '12,345,6', '1.23', '12.34.5', ',5', '12,', '1e5', '12a', '--5', '1.2345,00']) {
      expect(parseMoneyTR(bad), bad).toBeNull();
    }
  });
  it('negatif ve iki haneden fazla kuruş reddedilir', () => {
    expect(parseMoneyTR('-100')).toBeNull();
    expect(parseMoneyTR('12,345')).toBeNull();
  });
  it('güvenli tamsayı sınırını aşan tutar null', () => {
    expect(parseMoneyTR('99999999999999999')).toBeNull();
  });
});

describe('parsePercentTR: senaryo ücret artışı girişi', () => {
  it('virgüllü ondalık ve işaret', () => {
    expect(parsePercentTR('12,5')).toBe(12.5);
    expect(parsePercentTR('%25')).toBe(25);
    expect(parsePercentTR('-3,25')).toBe(-3.25);
    expect(parsePercentTR('−3')).toBe(-3);
    expect(parsePercentTR(' 0 ')).toBe(0);
    expect(parsePercentTR('999,99')).toBe(999.99);
    expect(parsePercentTR('-100')).toBe(-100);
  });
  it('aralık dışı, ikiden çok ondalık ya da biçimsiz girdi null', () => {
    for (const bad of ['', 'abc', '12,345', '1000', '-100,01', '12.5', '1,', ',5', '5%5']) {
      expect(parsePercentTR(bad), bad).toBeNull();
    }
  });
  it('formatPercentTR ters işlem: 12.5 → "12,5", -3 → "−3"', () => {
    expect(formatPercentTR(12.5)).toBe('12,5');
    expect(formatPercentTR(-3)).toBe('−3');
    expect(formatPercentTR(0)).toBe('0');
    expect(parsePercentTR(formatPercentTR(-3.25))).toBe(-3.25);
  });
});

describe('parseDayTR / dayInputTR (gg.aa.yyyy tarih alanı)', () => {
  it('Türkçe gün.ay.yıl yazımını ISO güne çevirir; tek haneli gün/ay ve / - ayırıcıları kabul eder', () => {
    expect(parseDayTR('15.01.2027')).toBe('2027-01-15');
    expect(parseDayTR(' 5.1.2027 ')).toBe('2027-01-05');
    expect(parseDayTR('05/01/2027')).toBe('2027-01-05');
    expect(parseDayTR('29-02-2028')).toBe('2028-02-29');
  });
  it('takvimde olmayan, eksik ya da ABD sıralı girişte null', () => {
    expect(parseDayTR('29.02.2027')).toBeNull();
    expect(parseDayTR('31.04.2027')).toBeNull();
    expect(parseDayTR('01/15/2027')).toBeNull();
    expect(parseDayTR('15.01.27')).toBeNull();
    expect(parseDayTR('15.01')).toBeNull();
    expect(parseDayTR('')).toBeNull();
    expect(parseDayTR('2027-01-15')).toBeNull();
  });
  it('ISO günü alan biçiminde yazar; geçersizde boş', () => {
    expect(dayInputTR('2027-01-15')).toBe('15.01.2027');
    expect(dayInputTR('')).toBe('');
    expect(dayInputTR('2027-02-30')).toBe('');
  });
  it('gidiş-dönüş', () => {
    expect(parseDayTR(dayInputTR('2019-03-01'))).toBe('2019-03-01');
  });
});

describe('ARGE gösterimi: rdPct ve fte (kişi-yıl)', () => {
  it('rdPct: baz puan → yüzde, tr-TR', () => {
    expect(rdPct(4000)).toBe('%40');
    expect(rdPct(1250)).toBe('%12,5');
    expect(rdPct(0)).toBe('%0');
    expect(rdPct(10000)).toBe('%100');
    expect(rdPct(1.5)).toBe('—');
  });
  it('fte: baz puan toplamı → kişi-yıl (10000 = 1)', () => {
    expect(fte(6500)).toBe('0,65');
    expect(fte(12000)).toBe('1,2');
    expect(fte(10000)).toBe('1');
    expect(fte(0)).toBe('0');
    expect(fte(123456)).toBe('12,35');
    expect(fte(Number.NaN)).toBe('—');
  });
  it('Hastane özeti CEO cümlesi: sayıdan sonra ek yok', () => {
    expect(t('rd.headline', { pct: rdPct(1750), fte: fte(349500), cost: '51,8 Mn ₺' }))
      .toBe('BT kadrosunda ARGE payı %17,5: 34,95 kişi-yıl, 51,8 Mn ₺.');
    expect(t('rd.headline', { pct: rdPct(4000), fte: fte(10000), cost: 'x' })).toBe('BT kadrosunda ARGE payı %40: 1 kişi-yıl, x.');
  });
});
