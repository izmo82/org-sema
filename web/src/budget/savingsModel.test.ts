import { annual, type BudgetItem } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { savingsSummary, savingsRows } from './savingsModel.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
function item(over: Partial<BudgetItem> = {}): BudgetItem {
  const monthly = over.monthly ?? flat(10_000);
  return {
    id: 'i1', kind: 'opex', hospitalId: 'A', subLabel: null, sheetGroup: 'G', costCenter: 'CC', name: 'Kalem',
    tip1: 'T1', tip2: 'T2', vendor: 'Firma', priority: null, runGrow: null, currency: 'TRY',
    monthly, amountSource: 'computed', allocation: null, saving: null,
    details: {}, tip1Source: 'T1', tip2Source: 'T2', vendorSource: 'Firma',
    monthlyOrig: monthly, monthlyComputed: monthly, excelMonthly: null, manual: null, decidedVersionId: null,
    ...over,
  };
}
const HOSPITALS = [{ id: 'A', name: 'Ankara' }, { id: 'B', name: 'Bursa' }, { id: 'T', name: 'Teknopark' }];
const sum = (xs: Iterable<number>) => [...xs].reduce((a, b) => a + b, 0);

const ITEMS = [
  item({ id: 'o1', hospitalId: 'A', tip1: 'Bakım', monthly: flat(10_001), saving: { mode: 'percent', value: 1234 } }),
  item({
    id: 'o2', hospitalId: 'A', tip1: 'Yazılım', monthly: flat(7_777), saving: { mode: 'amount', value: 1_000_001 },
    allocation: [{ hospitalId: 'A', bp: 3334 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'T', bp: 3333 }],
  }),
  item({ id: 'c1', kind: 'capex', hospitalId: 'B', tip2: 'Cihaz', monthly: flat(50_003), saving: { mode: 'amount', value: 99_999_999 } }),
  item({ id: 'n1', hospitalId: 'B', monthly: flat(500) }),
  item({ id: 'x1', hospitalId: 'B', monthly: flat(500), amountSource: 'excluded', saving: { mode: 'amount', value: 100 } }),
];

describe('savingsSummary', () => {
  it('tür, kategori ve hastane kırılımlarının toplamı genel hedef toplamına eşit', () => {
    const s = savingsSummary(ITEMS, HOSPITALS);
    expect(s.target).toBeGreaterThan(0);
    expect(s.byKind.opex + s.byKind.capex).toBe(s.target);
    expect(sum(s.byCategory.map((r) => r.value))).toBe(s.target);
    expect(sum(s.byHospital.map((r) => r.value))).toBe(s.target);
  });

  it('tasarruf yıllığı aşamaz; çıkarılan kalem sayılmaz; mevcut − hedef = tasarruflu', () => {
    const s = savingsSummary(ITEMS, HOSPITALS);
    const rows = savingsRows(ITEMS);
    expect(rows.map((r) => r.item.id).sort()).toEqual(['c1', 'o1', 'o2']);
    const c1 = rows.find((r) => r.item.id === 'c1')!;
    expect(c1.saved).toBe(annual(c1.item.monthly));
    expect(s.after).toBe(s.current - s.target);
    expect(s.current).toBe(sum(ITEMS.filter((i) => i.amountSource !== 'excluded').map((i) => annual(i.monthly))));
  });

  it('dağıtımlı kalemin tasarrufu hedef hastanelere paylaşılır (Teknopark pay alır)', () => {
    const s = savingsSummary(ITEMS, HOSPITALS);
    expect(s.byHospital.map((r) => r.id)).toContain('T');
  });

  it('hedef yoksa sıfır ve boş kırılım', () => {
    const s = savingsSummary([item()], HOSPITALS);
    expect(s.target).toBe(0);
    expect(s.byHospital).toEqual([]);
    expect(s.byCategory).toEqual([]);
  });
});
