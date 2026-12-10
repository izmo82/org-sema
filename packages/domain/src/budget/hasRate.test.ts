import { describe, expect, it } from 'vitest';
import { computeMonthly, hasRate, manualMonthly } from './amounts.ts';
import type { FxTable, SourceRow } from './types.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
const fx: FxTable = { TRY: flat(1_000_000), USD: flat(30_000_000), EUR: flat(0), GBP: [...flat(40_000_000).slice(1), 0] };
const row = (cur: SourceRow['currency'], price = 10): SourceRow => ({
  kind: 'opex', sheet: 'S', row: 3, prefix: 'P', sheetGroup: 'G', costCenter: 'C', name: 'K', tip1: '', tip2: '', vendor: null,
  priority: null, runGrow: null, currency: cur, price: [price, ...flat(0).slice(1)], qty: [1, ...flat(0).slice(1)],
  excelTry: null, details: {},
});

describe('hasRate ve kur nöbetçisi', () => {
  it('hasRate: TRY her zaman; diğerleri yalnız 12 kur da > 0 ise', () => {
    expect(hasRate(fx, 'TRY')).toBe(true);
    expect(hasRate(fx, 'USD')).toBe(true);
    expect(hasRate(fx, 'EUR')).toBe(false);
    expect(hasRate(fx, 'GBP')).toBe(false);
  });
  it('sıfır kurlu para biriminde sıfırdan farklı tutar çevirmek noFx atar', () => {
    expect(() => computeMonthly(row('EUR'), fx)).toThrow('noFx');
    expect(() => manualMonthly({ currency: 'EUR', annualOrig: 1000, month: 'even' }, fx)).toThrow('noFx');
  });
  it('sıfır tutar sıfır kurda atmaz', () => {
    expect(computeMonthly(row('EUR', 0), fx).tl).toEqual(flat(0));
  });
});
