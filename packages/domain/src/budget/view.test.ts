import { describe, expect, it } from 'vitest';
import { annual } from './amounts.ts';
import { flat, item } from './testItem.ts';
import { hospitalFlows, savingMonthly, viewRows } from './view.ts';

const sum = (rows: { monthly: number[] }[]): number => rows.reduce((a, r) => a + annual(r.monthly), 0);
// 1_000_001 kuruş yıllık: 11 ay 83_333, 1 ay 83_338
const odd = [...flat(83_333).slice(1), 83_338];
const alloc = [{ hospitalId: 'A', bp: 5000 }, { hospitalId: 'B', bp: 3000 }, { hospitalId: 'C', bp: 2000 }];

describe('viewRows', () => {
  it('dağıtımsız kalem yalnız kaynak hastanede', () => {
    const it1 = item();
    expect(viewRows([it1], ['A'], false)).toHaveLength(1);
    expect(viewRows([it1], ['B'], false)).toHaveLength(0);
    expect(viewRows([it1], [], false)).toHaveLength(1);
    expect(viewRows([it1], ['A'], false)[0]!.incoming).toBe(false);
  });

  it('dağıtılan kalem payı ve incoming', () => {
    const it1 = item({ monthly: odd, allocation: alloc });
    expect(annual(odd)).toBe(1_000_001);
    const b = viewRows([it1], ['B'], false);
    expect(b).toHaveLength(1);
    expect(b[0]!.incoming).toBe(true);
    expect(b[0]!.shareBp).toBe(3000);
    expect(Math.abs(annual(b[0]!.monthly) - 300_000)).toBeLessThanOrEqual(12);
    const ab = viewRows([it1], ['A', 'B'], false);
    expect(ab[0]!.incoming).toBe(false);
    expect(ab[0]!.shareBp).toBe(8000);
    expect(annual(ab[0]!.monthly)).toBe(
      annual(viewRows([it1], ['A'], false)[0]!.monthly) + annual(viewRows([it1], ['B'], false)[0]!.monthly),
    );
    const all = viewRows([it1], [], false);
    expect(annual(all[0]!.monthly)).toBe(1_000_001);
    expect(all[0]!.shareBp).toBeNull();
    expect(all[0]!.incoming).toBe(false);
  });

  it('kuruş tamlığı', () => {
    const items = [
      item({ id: 'x', monthly: odd, allocation: alloc }),
      item({ id: 'y', hospitalId: 'B', monthly: flat(7_777), allocation: [{ hospitalId: 'A', bp: 3333 }, { hospitalId: 'C', bp: 6667 }] }),
      item({ id: 'z', hospitalId: 'C', monthly: flat(1_234) }),
    ];
    const total = sum(viewRows(items, [], false));
    const each = ['A', 'B', 'C'].reduce((a, h) => a + sum(viewRows(items, [h], false)), 0);
    expect(each).toBe(total);
  });

  it('excluded görünmez', () => {
    expect(viewRows([item({ amountSource: 'excluded', monthly: flat(0) })], [], false)).toHaveLength(0);
  });
});

describe('savingMonthly', () => {
  it('kapalıyken ya da tasarruf yokken aynı', () => {
    expect(savingMonthly(item({ saving: { mode: 'amount', value: 5 } }), false)).toEqual(flat(10_000));
    expect(savingMonthly(item(), true)).toEqual(flat(10_000));
  });
  it('tasarruf yüzde ve tutar, tutar yıllığı aşamaz, aylara orantılı, dağıtımla orantılı bölünür', () => {
    const base = item({ saving: { mode: 'percent', value: 1000 } }); // %10 of 120_000
    expect(annual(savingMonthly(base, true))).toBe(108_000);
    const amt = item({ saving: { mode: 'amount', value: 6_000 } });
    expect(annual(savingMonthly(amt, true))).toBe(114_000);
    const big = item({ saving: { mode: 'amount', value: 999_999_999 } });
    expect(annual(savingMonthly(big, true))).toBe(0);
    // aylara orantılı
    const uneven = item({ monthly: [...flat(0).slice(1), 120_000].reverse(), saving: { mode: 'percent', value: 5000 } });
    const s = savingMonthly(uneven, true);
    expect(s[0]).toBe(60_000);
    expect(s.slice(1)).toEqual(flat(0).slice(1));
    // dağıtımla orantılı
    const al = item({ allocation: alloc, saving: { mode: 'percent', value: 1000 } });
    const b = viewRows([al], ['B'], true)[0]!;
    expect(annual(b.monthly)).toBe(36_000 - 3_600);
    expect(sum(viewRows([al], [], true))).toBe(108_000);
    const parts = ['A', 'B', 'C'].reduce((a, h) => a + sum(viewRows([al], [h], true)), 0);
    expect(parts).toBe(108_000);
  });
});

describe('hospitalFlows', () => {
  it('direct + incoming − outgoing = after; Σ after = genel toplam', () => {
    const items = [
      item({ id: 'x', monthly: odd, allocation: alloc }),
      item({ id: 'y', hospitalId: 'B', monthly: flat(7_777), allocation: [{ hospitalId: 'A', bp: 3333 }, { hospitalId: 'C', bp: 6667 }] }),
      item({ id: 'z', hospitalId: 'C', monthly: flat(1_234) }),
      item({ id: 'e', amountSource: 'excluded', monthly: flat(0) }),
    ];
    const m = hospitalFlows(items, ['A', 'B', 'C'], false);
    let tot = 0;
    for (const f of m.values()) {
      expect(f.direct + f.incoming - f.outgoing).toBe(f.after);
      tot += f.after;
    }
    expect(tot).toBe(sum(viewRows(items, [], false)));
    expect(m.get('A')!.direct).toBe(1_000_001);
    expect(m.get('A')!.outgoing).toBe(1_000_001 - annual(viewRows([items[0]!], ['A'], false)[0]!.monthly));
    for (const h of ['A', 'B', 'C']) expect(m.get(h)!.after).toBe(sum(viewRows(items, [h], false)));
  });
});
