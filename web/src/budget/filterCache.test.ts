// Arama samanlığı satır başına bir kez katlanır: süzgeç her değiştiğinde (tuş vuruşu) yeniden katlanmaz.
import type { BudgetItem } from '@os/domain';
import { describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../chart/search.ts', async (orig) => {
  const m = await orig<typeof import('../chart/search.ts')>();
  return { ...m, foldTr: (s: string) => { calls.n += 1; return m.foldTr(s); } };
});

import { emptyFilter, facetOptions, listRows, matchItem } from './filterModel.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
const mk = (i: number): BudgetItem => ({
  id: `i${i}`, kind: 'opex', hospitalId: 'A', subLabel: null, sheetGroup: 'G', costCenter: 'C', name: `Kalem ${i}`,
  tip1: 'T1', tip2: 'T2', vendor: 'Firma', priority: null, runGrow: null, currency: 'TRY', monthly: flat(1), amountSource: 'computed',
  allocation: null, saving: null, details: { 'Ürün Adı': `Ürün ${i}`, Açıklama: 'x' }, tip1Source: 'T1', tip2Source: 'T2', vendorSource: 'Firma',
  monthlyOrig: flat(1), monthlyComputed: flat(1), excelMonthly: null, manual: null, decidedVersionId: null,
});

describe('samanlık önbelleği', () => {
  it('tekrarlanan süzgeç çağrıları satır başına bir katlama yapar (+ sorgu için bir)', () => {
    const rows = listRows(Array.from({ length: 50 }, (_, i) => mk(i)), 'opex', []);
    calls.n = 0;
    const f = { ...emptyFilter(), q: 'kalem 1' };
    for (let pass = 0; pass < 3; pass++) {
      for (const r of rows) matchItem(f, r);
      facetOptions(rows, 'tip1', f);
    }
    // 50 samanlık + 1 sorgu (tek girişli önbellek); satır başına her çağrıda yeniden katlanmaz
    expect(calls.n).toBeLessThanOrEqual(50 + 2 + 1 + 1);
  });
});
