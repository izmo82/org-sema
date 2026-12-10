import { describe, expect, it } from 'vitest';
import { dashboard } from './aggregate.ts';
import { flat, item } from './testItem.ts';
import { viewRows } from './view.ts';

const opts = { topN: 10, vendorTopN: 10 };
const rowsOf = (items: ReturnType<typeof item>[], on = false) => viewRows(items, [], on);

describe('dashboard', () => {
  it('byTip1 yalnız OPEX, byTip2 yalnız CAPEX, azalan sıra', () => {
    const d = dashboard(rowsOf([
      item({ id: '1', tip1: 'a', monthly: flat(100) }),
      item({ id: '2', tip1: 'b', monthly: flat(300) }),
      item({ id: '3', kind: 'capex', tip1: 'a', tip2: 'x', monthly: flat(50) }),
      item({ id: '4', kind: 'capex', tip2: 'y', monthly: flat(70) }),
    ]), opts);
    expect(d.byTip1.map((r) => r.key)).toEqual(['b', 'a']);
    expect(d.byTip1.every((r) => r.capex === 0)).toBe(true);
    expect(d.byTip2.map((r) => r.key)).toEqual(['y', 'x']);
    expect(d.byTip2.every((r) => r.opex === 0)).toBe(true);
    expect(d.opex).toBe(4800);
    expect(d.capex).toBe(1440);
  });

  it('firma ilk 10 ve unknownVendor ayrı', () => {
    const items = Array.from({ length: 12 }, (_, i) => item({ id: `v${i}`, vendor: `F${i}`, monthly: flat(100 + i) }));
    items.push(item({ id: 'n', vendor: null, monthly: flat(5) }));
    const d = dashboard(rowsOf(items), opts);
    expect(d.byVendor).toHaveLength(10);
    expect(d.byVendor[0]!.key).toBe('F11');
    expect(d.byVendor.some((r) => r.key === '')).toBe(false);
    expect(d.unknownVendor).toBe(60);
  });

  it('eşitlikte ad sırası', () => {
    const d = dashboard(rowsOf([
      item({ id: '1', name: 'Z', tip1: 'z' }), item({ id: '2', name: 'A', tip1: 'a' }),
    ]), opts);
    expect(d.byTip1.map((r) => r.key)).toEqual(['a', 'z']);
    expect(d.top.map((r) => r.item.name)).toEqual(['A', 'Z']);
  });

  it('top 10 kalem', () => {
    const items = Array.from({ length: 15 }, (_, i) => item({ id: `k${i}`, name: `K${i}`, monthly: flat(10 + i) }));
    const d = dashboard(rowsOf(items), opts);
    expect(d.top).toHaveLength(10);
    expect(d.top[0]!.item.name).toBe('K14');
  });

  it('aylık OPEX/CAPEX', () => {
    const d = dashboard(rowsOf([
      item({ id: '1', monthly: flat(100) }),
      item({ id: '2', kind: 'capex', monthly: [...flat(0).slice(1), 900] }),
    ]), opts);
    expect(d.monthly.opex).toEqual(flat(100));
    expect(d.monthly.capex[11]).toBe(900);
    expect(d.monthly.capex[0]).toBe(0);
  });

  it('allocated ve savingsOn true iken toplamlar tasarruflu', () => {
    const items = [
      item({ id: '1', monthly: flat(1000), saving: { mode: 'percent', value: 1000 }, allocation: [{ hospitalId: 'A', bp: 5000 }, { hospitalId: 'B', bp: 5000 }] }),
      item({ id: '2', hospitalId: 'B', monthly: flat(1000) }),
    ];
    const off = dashboard(rowsOf(items, false), opts);
    const on = dashboard(rowsOf(items, true), opts);
    expect(off.opex).toBe(24_000);
    expect(on.opex).toBe(24_000 - 1_200);
    expect(on.savingTarget).toBe(1_200);
    expect(off.savingTarget).toBe(1_200);
    expect(on.allocated).toBe(12_000 - 1_200);
    expect(off.allocated).toBe(12_000);
  });
});
