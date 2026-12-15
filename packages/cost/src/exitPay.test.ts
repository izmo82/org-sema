import { describe, expect, it } from 'vitest';
import { anniversaryBetween, ceilingAt, exitEntitlements, exitParamsSchema, serviceSpan, type ExitParams } from './exitPay.ts';

// Sentetik parametre (CLAUDE.md: testler gerçek değer kullanmaz); kurallar 1475 m.14, 4857 m.17/53 biçiminde.
const P: ExitParams = {
  year: 2030,
  severanceDaysPerYear: 30,
  severanceMinYears: 1,
  severanceCeilings: [{ from: '2030-01-01', amount: 5_000_000 }, { from: '2030-07-01', amount: 6_000_000 }],
  noticeTiers: [{ minMonths: 0, weeks: 2 }, { minMonths: 6, weeks: 4 }, { minMonths: 18, weeks: 6 }, { minMonths: 36, weeks: 8 }],
  leaveTiers: [{ minYears: 1, days: 14 }, { minYears: 6, days: 20 }, { minYears: 15, days: 26 }],
  unusedLeaveYears: 1,
  verified: false,
  sourceNote: '',
};

describe('serviceSpan', () => {
  it('tam yıl yıldönümünde dolar, artan gün son yıldönümünden sayılır', () => {
    expect(serviceSpan('2020-03-15', '2030-03-14')).toEqual({ years: 9, remDays: 364, months: 119 });
    expect(serviceSpan('2020-03-15', '2030-03-15')).toEqual({ years: 10, remDays: 0, months: 120 });
    expect(serviceSpan('2020-03-15', '2030-04-20')).toEqual({ years: 10, remDays: 36, months: 121 });
  });
  it('29 Şubat girişte artık olmayan yılda yıldönümü 1 Mart', () => {
    expect(serviceSpan('2024-02-29', '2025-02-28')).toEqual({ years: 0, remDays: 365, months: 11 });
    expect(serviceSpan('2024-02-29', '2025-03-01')).toEqual({ years: 1, remDays: 0, months: 12 });
  });
  it('aynı gün 0; çıkış girişten önceyse ya da tarih geçersizse null', () => {
    expect(serviceSpan('2030-05-05', '2030-05-05')).toEqual({ years: 0, remDays: 0, months: 0 });
    expect(serviceSpan('2030-05-06', '2030-05-05')).toBeNull();
    expect(serviceSpan('2030-02-30', '2030-05-05')).toBeNull();
  });
});

describe('ceilingAt', () => {
  it('çıkış tarihindeki dönem tavanı (30 Haziran / 1 Temmuz sınırı)', () => {
    expect(ceilingAt(P, '2030-06-30')).toBe(5_000_000);
    expect(ceilingAt(P, '2030-07-01')).toBe(6_000_000);
    expect(ceilingAt(P, '2030-12-31')).toBe(6_000_000);
  });
  it('ilk dönemden önceki tarih için null', () => {
    expect(ceilingAt({ ...P, severanceCeilings: [{ from: '2030-03-01', amount: 1 }] }, '2030-02-28')).toBeNull();
  });
});

describe('exitEntitlements', () => {
  it('çıkış günü (son çalışılan gün) hizmete dahil: yıldönümünden bir gün önce çıkan 1 tam yıl sayılır', () => {
    const r = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2029-04-21', exitDate: '2030-04-20' }, P);
    if (!r.ok) throw new Error('beklenmedik');
    expect([r.years, r.remDays, r.months, r.severance, r.noticeWeeks, r.leaveDays]).toEqual([1, 0, 12, 3_000_000, 4, 14]);
    const one = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2030-04-20', exitDate: '2030-04-20' }, P);
    expect(one).toMatchObject({ ok: true, years: 0, remDays: 1, severance: 0 });
  });
  it('10 yıl 36 gün, tavan altında: kıdem oranlı, ihbar 8 hafta, izin 20 gün', () => {
    const r = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2020-03-15', exitDate: '2030-04-19' }, P);
    expect(r).toEqual({
      ok: true, years: 10, months: 121, remDays: 36, noticeWeeks: 8, leaveDays: 20, leaveSource: 'assumed',
      // 3.000.000 × 30 × (10×365 + 36) / (30×365) = 30.295.890,41 → yarım yukarı
      severance: Math.round((3_000_000 * (10 * 365 + 36)) / 365),
      notice: Math.round((3_000_000 * 56) / 30),
      leave: 2_000_000,
      total: Math.round((3_000_000 * (10 * 365 + 36)) / 365) + Math.round((3_000_000 * 56) / 30) + 2_000_000,
      ceilingApplied: false,
    });
  });
  it('tavan yalnız kıdemi sınırlar; ihbar ve izin tam brütle', () => {
    const r = exitEntitlements({ grossMonthly: 9_000_000, startDate: '2028-07-02', exitDate: '2030-07-01' }, P);
    if (!r.ok) throw new Error('beklenmedik');
    expect(r.ceilingApplied).toBe(true);
    expect(r.severance).toBe(12_000_000); // 2 yıl × 6.000.000
    expect(r.notice).toBe(Math.round((9_000_000 * 42) / 30)); // 24 ay → 6 hafta
    expect(r.leave).toBe(Math.round((9_000_000 * 14) / 30));
  });
  it('1 yıldan az: kıdem ve izin yok, ihbar basamağa göre', () => {
    const r = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2030-01-10', exitDate: '2030-07-08' }, P);
    if (!r.ok) throw new Error('beklenmedik');
    expect([r.severance, r.leave, r.noticeWeeks]).toEqual([0, 0, 2]); // 5 tam ay
    const r6 = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2030-01-10', exitDate: '2030-07-09' }, P);
    if (!r6.ok) throw new Error('beklenmedik');
    expect(r6.noticeWeeks).toBe(4);
  });
  // tarihler çıkış günü dahil sayıma göre (2026-12-15 inceleme düzeltmesi): giriş bir gün sonra, sınırlar aynı
  it('basamak sınırları: 18 ve 36 ay, 6 ve 15 yıl', () => {
    const w = (s: string, e: string) => { const r = exitEntitlements({ grossMonthly: 100, startDate: s, exitDate: e }, P); return r.ok ? [r.noticeWeeks, r.leaveDays] : null; };
    expect(w('2028-08-02', '2030-01-31')).toEqual([4, 14]); // 17 ay
    expect(w('2028-07-02', '2030-01-01')).toEqual([6, 14]);
    expect(w('2027-07-02', '2030-07-01')).toEqual([8, 14]);
    expect(w('2024-07-02', '2030-06-30')).toEqual([8, 14]);
    expect(w('2024-07-02', '2030-07-01')).toEqual([8, 20]);
    expect(w('2015-07-02', '2030-07-01')).toEqual([8, 26]);
  });
  it('izin çarpanı (kullanılmamış yıl sayısı) ondalık olabilir', () => {
    const r = exitEntitlements({ grossMonthly: 3_000_000, startDate: '2020-03-15', exitDate: '2030-04-20' }, { ...P, unusedLeaveYears: 1.5 });
    if (!r.ok) throw new Error('beklenmedik');
    expect([r.leaveDays, r.leave]).toEqual([30, 3_000_000]);
  });
  it('hesaplanamama nedenleri', () => {
    expect(exitEntitlements({ grossMonthly: 1, startDate: null, exitDate: '2030-04-20' }, P)).toEqual({ ok: false, reason: 'noStartDate' });
    expect(exitEntitlements({ grossMonthly: 1, startDate: '2030-05-01', exitDate: '2030-04-20' }, P)).toEqual({ ok: false, reason: 'startAfterExit' });
    expect(exitEntitlements({ grossMonthly: null, startDate: '2020-01-01', exitDate: '2030-04-20' }, P)).toEqual({ ok: false, reason: 'noGross' });
    expect(exitEntitlements({ grossMonthly: 1, startDate: '2020-01-01', exitDate: '2031-01-02' }, P)).toEqual({ ok: false, reason: 'yearMismatch' });
  });
});

describe('exitParamsSchema', () => {
  it('geçerli parametreyi kabul eder', () => {
    expect(exitParamsSchema.parse(P)).toEqual(P);
  });
  it('ilk ihbar basamağı 0 ay değilse, basamaklar artan değilse ya da tavan yılı tutmuyorsa reddeder', () => {
    expect(exitParamsSchema.safeParse({ ...P, noticeTiers: [{ minMonths: 6, weeks: 4 }] }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, leaveTiers: [{ minYears: 6, days: 20 }, { minYears: 1, days: 14 }] }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, severanceCeilings: [{ from: '2029-07-01', amount: 1 }] }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, severanceCeilings: [] }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, severanceCeilings: [{ from: '2030-07-01', amount: 2 }, { from: '2030-01-01', amount: 1 }] }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, unusedLeaveYears: -1 }).success).toBe(false);
    expect(exitParamsSchema.safeParse({ ...P, severanceCeilings: [{ from: '2030-02-30', amount: 1 }] }).success).toBe(false);
  });
});

describe('girilen kalan izin günü (2026-12-15, Yönetim > İzinler)', () => {
  const base = { grossMonthly: 3_000_000, startDate: '2024-01-01', exitDate: '2030-06-30' };
  it('girilen kalan gün varsayımın yerini alır', () => {
    const e = exitEntitlements({ ...base, unusedLeaveDays: 5 }, P);
    expect(e.ok && [e.leave, e.leaveDays, e.leaveSource]).toEqual([500_000, 5, 'entered']);
    const a = exitEntitlements(base, P);
    expect(a.ok && [a.leave, a.leaveDays, a.leaveSource]).toEqual([2_000_000, 20, 'assumed']);
    const n = exitEntitlements({ ...base, unusedLeaveDays: null }, P);
    expect(n.ok && n.leaveSource).toBe('assumed');
  });
  it('yarım gün ve sıfır gün', () => {
    const h = exitEntitlements({ ...base, unusedLeaveDays: 2.5 }, P);
    expect(h.ok && h.leave).toBe(250_000);
    const z = exitEntitlements({ ...base, unusedLeaveDays: 0 }, P);
    expect(z.ok && [z.leave, z.leaveSource]).toEqual([0, 'entered']);
  });
  it('kıdem ve ihbar girilen günden etkilenmez', () => {
    const e = exitEntitlements({ ...base, unusedLeaveDays: 5 }, P);
    const a = exitEntitlements(base, P);
    expect(e.ok && a.ok && [e.severance, e.notice]).toEqual(a.ok ? [a.severance, a.notice] : null);
  });
});

describe('anniversaryBetween', () => {
  it('başlangıç hariç, bitiş dahil aralıkta yıldönümü', () => {
    expect(anniversaryBetween('2020-02-10', '2026-12-15', '2027-02-09')).toBe(false);
    expect(anniversaryBetween('2020-02-10', '2026-12-15', '2027-02-10')).toBe(true);
    expect(anniversaryBetween('2020-02-10', '2026-12-15', '2026-12-15')).toBe(false);
    expect(anniversaryBetween('2020-02-10', '2027-02-10', '2027-03-01')).toBe(false);
  });
  it('29 Şubat girişte artık olmayan yılda yıldönümü 1 Mart', () => {
    expect(anniversaryBetween('2020-02-29', '2026-12-15', '2027-02-28')).toBe(false);
    expect(anniversaryBetween('2020-02-29', '2026-12-15', '2027-03-01')).toBe(true);
  });
  it('bitiş başlangıçtan önce ya da geçersiz tarih: false', () => {
    expect(anniversaryBetween('2020-02-10', '2027-03-01', '2027-02-01')).toBe(false);
    expect(anniversaryBetween('2020-02-10', '2026-13-01', '2027-03-01')).toBe(false);
  });
});
