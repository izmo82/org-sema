import { exitParamsSchema, type ExitParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { copyExitFormForYear, emptyExitForm, fromExitForm, toExitForm } from './exitParamsForm.ts';

const P: ExitParams = {
  year: 2030,
  severanceDaysPerYear: 30,
  severanceMinYears: 1,
  severanceCeilings: [{ from: '2030-01-01', amount: 5_000_012 }, { from: '2030-07-01', amount: 6_000_000 }],
  noticeTiers: [{ minMonths: 0, weeks: 2 }, { minMonths: 6, weeks: 4 }],
  leaveTiers: [{ minYears: 1, days: 14 }, { minYears: 6, days: 20 }],
  unusedLeaveYears: 1.5,
  verified: true,
  sourceNote: 'kaynak',
};

describe('çıkış hakları formu', () => {
  it('gidiş-dönüş aynı parametreyi verir ve sunucu şemasından geçer', () => {
    const f = toExitForm(P);
    expect(f.ceilings[0]).toEqual({ from: '2030-01-01', amount: '50.000,12' });
    expect(f.unusedLeaveYears).toBe('1,5');
    const r = fromExitForm(f, 2030);
    expect(r).toEqual({ ok: true, params: P });
    if (r.ok) expect(exitParamsSchema.parse(r.params)).toEqual(P);
  });

  it('boş yıl yasal kurallarla dolu, tavan tutarı boş olduğu için kaydedilemez', () => {
    const f = emptyExitForm(2031);
    const r = fromExitForm(f, 2031);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.ceilings[0]).toEqual({ amount: 'params.err.money' });
    const filled = { ...f, ceilings: [{ from: '2031-01-01', amount: '10,00' }] };
    expect(fromExitForm(filled, 2031).ok).toBe(true);
  });

  it('yeni yıl taslağı tavan günlerini yeni yıla taşır, doğrulama ve notu sıfırlar', () => {
    const c = copyExitFormForYear(toExitForm(P), 2031);
    expect(c.ceilings.map((x) => x.from)).toEqual(['2031-01-01', '2031-07-01']);
    expect([c.verified, c.sourceNote]).toEqual([false, '']);
    expect(fromExitForm(c, 2031).ok).toBe(true);
  });

  it('satır hataları: gün yıl dışı / sırasız, ilk ihbar 0 ay değil, basamak sırasız, tam sayı değil', () => {
    const f = toExitForm(P);
    f.ceilings = [{ from: '2030-07-01', amount: '1,00' }, { from: '2030-01-01', amount: '1,00' }, { from: '2029-12-31', amount: '1,00' }, { from: '', amount: '1,00' }];
    f.noticeTiers = [{ minMonths: '3', weeks: '2' }, { minMonths: '2', weeks: 'x' }];
    f.leaveTiers = [{ minYears: '6', days: '20' }, { minYears: '6', days: '14' }];
    f.severanceDaysPerYear = '0';
    f.unusedLeaveYears = '11';
    const r = fromExitForm(f, 2030);
    if (r.ok) throw new Error('beklenmedik');
    expect(r.errors.ceilings).toEqual([undefined, { from: 'exitParams.err.order' }, { from: 'exitParams.err.dayYear' }, { from: 'exitParams.err.day' }]);
    expect(r.errors.noticeTiers).toEqual([{ minMonths: 'exitParams.err.firstZero' }, { weeks: 'exitParams.err.int' }]);
    expect(r.errors.leaveTiers).toEqual([undefined, { minYears: 'exitParams.err.order' }]);
    expect(r.errors.scalar).toEqual({ severanceDaysPerYear: 'exitParams.err.int', unusedLeaveYears: 'exitParams.err.decimal' });
  });

  it('boş tablo kaydedilemez', () => {
    const r = fromExitForm({ ...toExitForm(P), leaveTiers: [] }, 2030);
    expect(r.ok ? null : r.errors.tables).toEqual({ leaveTiers: 'exitParams.err.rowsMin' });
  });
});
