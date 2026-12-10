import { describe, expect, it } from 'vitest';
import {
  annual, computeMonthly, discrepancy, effectiveMonthly, manualMonthly, normalizeCurrency, sourceSignature, toCents,
} from './amounts.ts';
import type { FxTable, SourceRow } from './types.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
const fx: FxTable = {
  TRY: flat(1_000_000),
  USD: [35_500_000, ...flat(36_000_000).slice(1)],
  EUR: flat(38_000_000),
  GBP: flat(45_000_000),
};

function row(over: Partial<SourceRow> = {}): SourceRow {
  return {
    kind: 'opex', sheet: 'S', row: 2, prefix: 'P', sheetGroup: 'G', costCenter: 'CC', name: 'Kalem',
    tip1: 'a', tip2: 'b', vendor: 'Firma A', priority: null, runGrow: null, currency: 'TRY',
    price: [100, ...flat(0).slice(1)], qty: [2, ...flat(0).slice(1)], excelTry: null, details: {},
    ...over,
  };
}

describe('toCents', () => {
  it('toCents ikili kayan nokta artığını yutar', () => {
    expect(toCents(0.1, 3)).toBe(30);
    expect(toCents(1234.565, 1)).toBe(123457);
  });
});

describe('computeMonthly', () => {
  it('USD satırı her ay o ayın kuruyla', () => {
    const r = computeMonthly(row({ currency: 'USD', price: [100, ...flat(0).slice(1)], qty: [2, ...flat(0).slice(1)] }), fx);
    expect(r.orig[0]).toBe(20_000);
    expect(r.tl[0]).toBe(710_000);
  });
  it('TL satırı kur 1', () => {
    const r = computeMonthly(row(), fx);
    expect(r.tl).toEqual(r.orig);
    expect(r.orig[0]).toBe(20_000);
  });
});

describe('discrepancy', () => {
  it('fark kuralı', () => {
    expect(discrepancy(10_000_000, 10_050_000)).toBe('none');
    expect(discrepancy(10_000_000, 10_200_000)).toBe('ask');
    expect(discrepancy(50_000, 0)).toBe('none');
    expect(discrepancy(0, null)).toBe('excelEmpty');
    expect(discrepancy(5_000_000, 0)).toBe('ask');
  });
});

describe('manualMonthly', () => {
  it('elle tutar tek ay ve eşit böl', () => {
    const one = manualMonthly({ currency: 'TRY', annualOrig: 2_850_000_00, month: 10 }, fx);
    expect(one.tl[9]).toBe(2_850_000_00);
    expect(one.tl.filter((x) => x !== 0)).toHaveLength(1);

    const even = manualMonthly({ currency: 'USD', annualOrig: 3_000_000, month: 'even' }, fx);
    expect(annual(even.orig)).toBe(3_000_000);
    expect(even.orig).toHaveLength(12);
    expect(even.tl[0]).toBe(Math.round((even.orig[0]! * 35_500_000) / 1_000_000));
    expect(even.tl[5]).toBe(Math.round((even.orig[5]! * 36_000_000) / 1_000_000));
  });
});

describe('effectiveMonthly', () => {
  it('excluded 12 sıfır', () => {
    expect(effectiveMonthly('excluded', flat(5), flat(6), flat(7))).toEqual(flat(0));
  });
  it('kaynağa göre seçer', () => {
    expect(effectiveMonthly('computed', flat(5), flat(6), flat(7))).toEqual(flat(5));
    expect(effectiveMonthly('excel', flat(5), flat(6), flat(7))).toEqual(flat(6));
    expect(effectiveMonthly('manual', flat(5), flat(6), flat(7))).toEqual(flat(7));
  });
});

describe('normalizeCurrency', () => {
  it('para birimi normalize', () => {
    expect(normalizeCurrency('tl')).toBe('TRY');
    expect(normalizeCurrency('TL')).toBe('TRY');
    expect(normalizeCurrency('try')).toBe('TRY');
    expect(normalizeCurrency('')).toBe('TRY');
    expect(normalizeCurrency(null)).toBe('TRY');
    expect(normalizeCurrency('GPB')).toBe('GBP');
    expect(normalizeCurrency(' usd ')).toBe('USD');
    expect(normalizeCurrency('JPY')).toBeNull();
  });
});

describe('sourceSignature', () => {
  it('imza fiyat ya da adet değişince değişir; kur ya da firma değişince değişmez', () => {
    const base = sourceSignature(row());
    expect(sourceSignature(row({ price: [101, ...flat(0).slice(1)] }))).not.toBe(base);
    expect(sourceSignature(row({ qty: [3, ...flat(0).slice(1)] }))).not.toBe(base);
    expect(sourceSignature(row({ currency: 'USD' }))).not.toBe(base);
    expect(sourceSignature(row({ vendor: 'Firma B' }))).toBe(base);
    expect(sourceSignature(row())).toBe(base);
  });
});
