import { annual, hospitalFlows, type BudgetItem } from '@os/domain';
import { describe, expect, it } from 'vitest';
import {
  allocationList, allocatedTotal, draftShares, evenShares, flowSummary, previewFlows, searchItems, shareAmounts,
} from './allocationModel.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
/** Test kalemi (web testleri etki alanı paketinin test yardımcısına bağlanmaz). */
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
const HOSPITALS = [{ id: 'A', name: 'Ankara' }, { id: 'B', name: 'Bursa' }, { id: 'C', name: 'Çorum' }, { id: 'T', name: 'Teknopark' }];
const sum = (xs: Iterable<number>) => [...xs].reduce((a, b) => a + b, 0);

describe('draftShares', () => {
  it("'33,34' + '33,33' + '33,33' = 10000 geçerli", () => {
    const d = draftShares({ A: '33,34', B: '33,33', C: '33,33' });
    expect(d.sumBp).toBe(10000);
    expect(d.valid).toBe(true);
    expect(d.errors).toEqual({});
    expect(d.shares).toEqual([{ hospitalId: 'A', bp: 3334 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'C', bp: 3333 }]);
  });

  it('9999 geçersiz', () => {
    const d = draftShares({ A: '33,33', B: '33,33', C: '33,33' });
    expect(d.sumBp).toBe(9999);
    expect(d.valid).toBe(false);
  });

  it('biçimsiz, negatif ve %100 üstü giriş hatalıdır; boş ve 0 pay sayılmaz', () => {
    const d = draftShares({ A: 'abc', B: '-5', C: '101', T: '' });
    expect(d.errors).toEqual({ A: 'invalid', B: 'invalid', C: 'invalid' });
    expect(d.valid).toBe(false);
    const z = draftShares({ A: '100', B: '0', C: '  ' });
    expect(z.shares).toEqual([{ hospitalId: 'A', bp: 10000 }]);
    expect(z.valid).toBe(true);
  });

  it('geçersiz alan varsa toplam 10000 olsa da kaydedilemez', () => {
    expect(draftShares({ A: '100', B: 'x' }).valid).toBe(false);
  });
});

describe('evenShares', () => {
  it('evenShares 3 hastane 3334/3333/3333', () => {
    expect(evenShares(['A', 'B', 'C']).map((s) => s.bp)).toEqual([3334, 3333, 3333]);
  });
  it('kalan baz puan ilk hastanelere dağılır, toplam tam 10000', () => {
    const s = evenShares(['A', 'B', 'C', 'T', 'X', 'Y', 'Z']);
    expect(s.map((x) => x.bp)).toEqual([1429, 1429, 1429, 1429, 1428, 1428, 1428]);
    expect(sum(s.map((x) => x.bp))).toBe(10000);
    expect(evenShares([])).toEqual([]);
  });
});

describe('previewFlows', () => {
  const items = [
    item({ id: 'x', hospitalId: 'A', monthly: flat(10_001) }),
    item({ id: 'y', hospitalId: 'B', monthly: flat(5_000), allocation: [{ hospitalId: 'B', bp: 5000 }, { hospitalId: 'C', bp: 5000 }] }),
  ];
  const shares = [{ hospitalId: 'A', bp: 3334 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'C', bp: 3333 }];

  it('önce→sonra, toplam değişmez', () => {
    const p = previewFlows(items, 'x', shares, HOSPITALS.map((h) => h.id));
    const total = sum(items.map((i) => annual(i.monthly)));
    expect(sum(p.before.values())).toBe(total);
    expect(sum(p.after.values())).toBe(total);
    // önce: yalnız doğrudan ve y'nin dağıtımı; sonra: x üç hastaneye bölünmüş
    expect(p.before.get('A')).toBe(annual(items[0]!.monthly));
    expect(p.after.get('A')).toBeLessThan(p.before.get('A')!);
    expect(p.after.get('C')).toBeGreaterThan(p.before.get('C')!);
    // payların toplamı kalemin yıllık tutarı
    expect(sum(p.perHospital.map((x) => x.amount))).toBe(annual(items[0]!.monthly));
    expect(p.perHospital.map((x) => x.id)).toEqual(['A', 'B', 'C']);
  });

  it('girdiyi değiştirmez; boş pay listesi dağıtımı kaldırır', () => {
    const before = JSON.stringify(items);
    const p = previewFlows(items, 'y', [], HOSPITALS.map((h) => h.id));
    expect(JSON.stringify(items)).toBe(before);
    expect(p.after.get('C')).toBe(0);
    expect(p.after.get('B')).toBe(annual(items[1]!.monthly));
  });

  it('önceki durum hospitalFlows ile birebir', () => {
    const ids = HOSPITALS.map((h) => h.id);
    const flows = hospitalFlows(items, ids, false);
    const p = previewFlows(items, 'x', shares, ids);
    for (const id of ids) expect(p.before.get(id)).toBe(flows.get(id)!.after);
  });
});

describe('shareAmounts', () => {
  it('geçerli dağıtımda paylar kalemin tutarını kuruşu kuruşuna toplar', () => {
    const it = item({ monthly: [10_001, 3, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41] });
    const r = shareAmounts(it.monthly, [{ hospitalId: 'A', bp: 3334 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'C', bp: 3333 }]);
    expect(sum(r.amounts.values()) + (r.rest ?? 0)).toBe(annual(it.monthly));
    expect(r.rest).toBeNull();
  });
  it('%100 altında kalan "dağıtılmamış" olarak ayrılır; üstünde null', () => {
    const m = flat(10_000);
    const under = shareAmounts(m, [{ hospitalId: 'A', bp: 4000 }]);
    expect(under.rest).toBe(annual(m) - under.amounts.get('A')!);
    expect(under.amounts.get('A')).toBe(annual(m) * 0.4);
    expect(shareAmounts(m, [{ hospitalId: 'A', bp: 6000 }, { hospitalId: 'B', bp: 6000 }])).toEqual({ amounts: new Map(), rest: null });
  });
});

describe('flowSummary', () => {
  const items = [
    item({ id: 'a', hospitalId: 'A', monthly: flat(10_001), allocation: [{ hospitalId: 'A', bp: 3334 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'T', bp: 3333 }] }),
    item({ id: 'b', hospitalId: 'B', monthly: flat(777), kind: 'capex' }),
    item({ id: 'c', hospitalId: 'C', monthly: flat(1_234), amountSource: 'excluded' }),
  ];

  it('Σ sonra = Σ doğrudan (dağıtım parayı taşır, yaratmaz)', () => {
    const s = flowSummary(items, HOSPITALS);
    expect(s.total.after).toBe(s.total.direct);
    expect(s.total.incoming).toBe(s.total.outgoing);
    expect(s.total.direct).toBe(annual(items[0]!.monthly) + annual(items[1]!.monthly));
    for (const r of s.rows) expect(r.after).toBe(r.direct + r.incoming - r.outgoing);
  });

  it('Teknopark yalnız pay alınca görünür; hareketsiz hastane satırı yok; çıkarılan sayılmaz', () => {
    const s = flowSummary(items, HOSPITALS);
    expect(s.rows.map((r) => r.id).sort()).toEqual(['A', 'B', 'T']);
    expect(s.rows.map((r) => r.after)).toEqual([...s.rows.map((r) => r.after)].sort((a, b) => b - a));
    const none = flowSummary([items[1]!], HOSPITALS);
    expect(none.rows.map((r) => r.id)).toEqual(['B']);
  });

  it('hastane listesinde olmayan hedef toplamı bozmaz', () => {
    const s = flowSummary(items, HOSPITALS.filter((h) => h.id !== 'T'));
    expect(s.total.after).toBe(s.total.direct);
  });
});

describe('allocationList ve searchItems', () => {
  const items = [
    item({ id: 'a', name: 'Lisans', hospitalId: 'A', monthly: flat(100), allocation: [{ hospitalId: 'B', bp: 10000 }] }),
    item({ id: 'b', name: 'Bakım', hospitalId: 'B', monthly: flat(900), allocation: [{ hospitalId: 'B', bp: 5000 }, { hospitalId: 'C', bp: 5000 }] }),
    item({ id: 'c', name: 'Işık Şirketi Hizmeti', hospitalId: 'C', vendor: 'Işık' }),
    item({ id: 'd', name: 'Çıkarılan', hospitalId: 'A', amountSource: 'excluded', allocation: [{ hospitalId: 'B', bp: 10000 }] }),
  ];

  it('yalnız dağıtılan ve çıkarılmayan kalemler, yıllık tutara göre büyükten küçüğe', () => {
    expect(allocationList(items, []).map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('hastane seçimi kaynak ya da hedefe bakar', () => {
    expect(allocationList(items, ['A']).map((i) => i.id)).toEqual(['a']);
    expect(allocationList(items, ['C']).map((i) => i.id)).toEqual(['b']);
    expect(allocationList(items, ['B']).map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('kalem araması Türkçe katlar; çıkarılan kalem aday değildir', () => {
    expect(searchItems(items, 'isik').map((i) => i.id)).toEqual(['c']);
    expect(searchItems(items, 'cikarilan')).toEqual([]);
    expect(searchItems(items, '').map((i) => i.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('pay sırası (sunucu hospital_id sırası)', () => {
  const monthly = flat(1); // kalan kuruş eşit ağırlıkta: ilk dizine gider, sıra önemli
  const mk = (allocation: { hospitalId: string; bp: number }[]) => item({ id: 'z', hospitalId: 'a', monthly, allocation });

  it('draftShares giriş sırası ne olursa olsun hastane kimliğine göre sıralı döner', () => {
    expect(draftShares({ b: '50', c: '25', a: '25' }).shares.map((s) => s.hospitalId)).toEqual(['a', 'b', 'c']);
  });

  it('editör payları, kayıttan sonra hospitalFlows sonucuyla birebir (eşit ağırlık, ters giriş sırası)', () => {
    const d = draftShares({ b: '50', a: '50' });
    const shown = shareAmounts(monthly, d.shares).amounts;
    // kayıttan sonra sunucu hospital_id sırasıyla yükler
    const saved = hospitalFlows([mk([...d.shares].sort((x, y) => (x.hospitalId < y.hospitalId ? -1 : 1)))], ['a', 'b'], false);
    expect(shown.get('b')).toBe(saved.get('b')!.incoming);
    expect(shown.get('a')).toBe(saved.get('a')!.direct - saved.get('a')!.outgoing);
  });

  it('hospitalFlows ve önizleme, kayıtlı dizinin sırasından bağımsızdır', () => {
    const asc = [{ hospitalId: 'a', bp: 5000 }, { hospitalId: 'b', bp: 5000 }];
    const desc = [...asc].reverse();
    expect(hospitalFlows([mk(desc)], ['a', 'b'], false)).toEqual(hospitalFlows([mk(asc)], ['a', 'b'], false));
    const p1 = previewFlows([mk(null as never)], 'z', desc, ['a', 'b']);
    const p2 = previewFlows([mk(null as never)], 'z', asc, ['a', 'b']);
    expect(p1.after).toEqual(p2.after);
    expect(shareAmounts(monthly, desc).amounts).toEqual(shareAmounts(monthly, asc).amounts);
  });
});

describe('allocatedTotal', () => {
  it('dağıtılan, çıkarılmayan kalemlerin yıllık toplamı', () => {
    const items = [
      item({ id: 'a', monthly: flat(100), allocation: [{ hospitalId: 'A', bp: 10000 }] }),
      item({ id: 'b', monthly: flat(50), allocation: [{ hospitalId: 'B', bp: 10000 }], amountSource: 'excluded' }),
      item({ id: 'c', monthly: flat(70) }),
    ];
    expect(allocatedTotal(items, false)).toBe(1200);
  });
  it('tasarruf anahtarı açıkken tasarruflu tutar', () => {
    const items = [item({ monthly: flat(100), allocation: [{ hospitalId: 'A', bp: 10000 }], saving: { mode: 'amount', value: 200 } })];
    expect(allocatedTotal(items, true)).toBe(1000);
  });
});
