import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { allocate, allocateMany, allocationTargets, inAllocationScope, invoiceTotals, isUndistributable } from './allocation.ts';
import type { CostMap } from './costs.ts';
import { makePerson } from './fixtures.ts';
import type { OrgState, Person } from './types.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));

function org(people: Person[]): OrgState {
  return {
    version: 1,
    rootName: 'X',
    hospitals: ['A', 'B', 'C'].map((id, i) => ({ id, code: id, name: id, isDistributor: id === 'A', sortOrder: i })),
    departments: [
      { id: 'bt', name: 'BT', description: '', accent: '#000', headPersonId: null },
      { id: 'ik', name: 'IK', description: '', accent: '#000', headPersonId: null },
    ],
    units: [{ id: 'u1', departmentId: 'bt', name: 'Ağ', description: '', headPersonId: null }],
    people,
  };
}
const split = (id: string, bps: [string, number][], over: Partial<Person> = {}) =>
  makePerson({ id, departmentId: 'bt', payrollHospitalId: 'A', effort: bps.map(([hospitalId, bp]) => ({ hospitalId, bp })), ...over });

describe('allocate', () => {
  it('A 5000 / B 3000 / C 2000, 1000 ₺ -> retained 500, B 300, C 200', () => {
    const s = org([split('p', [['A', 5000], ['B', 3000], ['C', 2000]])]);
    const r = allocate(s, costsOf({ p: 100_000 }), 'A');
    expect(r.retained).toBe(50_000);
    expect(r.undistributable).toBe(0);
    expect(r.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'B', annual: 30_000 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'C', annual: 20_000 },
    ]);
    expect(r.total).toBe(100_000);
    expect(r.sourceHospitalId).toBe('A');
  });

  it('varsayılan efor (A 10000): tümü undistributable', () => {
    const s = org([split('p', [['A', 10000]])]);
    const r = allocate(s, costsOf({ p: 777 }), 'A');
    expect(r.undistributable).toBe(777);
    expect(r.retained).toBe(0);
    expect(r.rows).toEqual([]);
    expect(r.total).toBe(777);
  });

  it('yalnız kaynak hastane kadrosu ve aktif kişiler', () => {
    const s = org([
      split('a', [['A', 5000], ['B', 5000]]),
      split('b', [['B', 5000], ['C', 5000]], { payrollHospitalId: 'B' }),
      split('c', [['A', 5000], ['B', 5000]]),
    ]);
    const r = allocate(s, costsOf({ a: 100, b: 999 }), 'A'); // c maliyetsiz = pasif
    expect(r.total).toBe(100);
  });

  it('departman ve birim filtresi', () => {
    const s = org([
      split('a', [['A', 5000], ['B', 5000]]),
      split('b', [['A', 5000], ['B', 5000]], { departmentId: 'ik' }),
      split('c', [['A', 5000], ['C', 5000]], { unitId: 'u1' }),
    ]);
    const c = costsOf({ a: 100, b: 200, c: 400 });
    const d = allocate(s, c, 'A', { departmentId: 'bt' });
    expect(d.total).toBe(500);
    expect(d.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'B', annual: 50 },
      { departmentId: 'bt', unitId: 'u1', targetHospitalId: 'C', annual: 200 },
    ]);
    const u = allocate(s, c, 'A', { unitId: 'u1' });
    expect(u.total).toBe(400);
    const dep2 = allocate(s, c, 'A', { departmentId: 'ik' });
    expect(dep2.rows).toEqual([{ departmentId: 'ik', unitId: null, targetHospitalId: 'B', annual: 100 }]);
  });

  it('aynı (departman, birim, hedef) satırları toplanır; sıra departman, birim, hastane', () => {
    const s = org([
      split('a', [['A', 5000], ['C', 5000]], { departmentId: 'ik' }),
      split('b', [['A', 5000], ['C', 5000]]),
      split('c', [['A', 5000], ['B', 5000]]),
      split('d', [['A', 5000], ['C', 5000]]),
    ]);
    const r = allocate(s, costsOf({ a: 10, b: 20, c: 40, d: 60 }), 'A');
    expect(r.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'B', annual: 20 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'C', annual: 40 },
      { departmentId: 'ik', unitId: null, targetHospitalId: 'C', annual: 5 },
    ]);
    expect(r.total).toBe(130);
  });

  it('yuvarlama: kalan kuruş en büyük paya, toplam tam eşit; sıfır satır yok', () => {
    const s = org([split('p', [['A', 3333], ['B', 3333], ['C', 3334]]), split('q', [['A', 9999], ['B', 1]])]);
    const r = allocate(s, costsOf({ p: 100, q: 100 }), 'A');
    expect(r.retained + r.undistributable + r.rows.reduce((a, x) => a + x.annual, 0)).toBe(r.total);
    expect(r.total).toBe(200);
    // p: 33/33/34 ; q: 100*9999/10000 = 99.99 -> 100, B 0
    expect(r.rows.every((x) => x.annual > 0)).toBe(true);
    expect(r.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'B', annual: 33 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'C', annual: 34 },
    ]);
    expect(r.retained).toBe(33 + 100);
  });
});

describe('dağıtım kapsamı ve dağıtılamayan kuralı (ekranın kişi sayıları bunlardan; Task 14 fix 1)', () => {
  it('isUndistributable: efor yok ya da tamamı kaynakta; kaynakta kısmi pay ya da başka hastane dağıtılır', () => {
    const [none, all, part, other] = [split('a', []), split('b', [['A', 10000]]), split('c', [['A', 5000], ['B', 5000]]), split('d', [['B', 10000]])];
    expect([none, all, part, other].map((p) => isUndistributable(p, 'A'))).toEqual([true, true, false, false]);
    // kaynak değişince aynı kişi dağıtılabilir olur
    expect(isUndistributable(all, 'B')).toBe(false);
  });
  it('inAllocationScope: kaynak kadrosu + maliyet + filtre; allocate toplamı kapsamdakilerin toplamı', () => {
    const s = org([
      split('a', [['A', 5000], ['B', 5000]]),
      split('b', [['A', 10000]], { departmentId: 'ik' }),
      split('c', [['B', 10000]], { unitId: 'u1' }),
      split('d', [['A', 10000]], { payrollHospitalId: 'B' }),
      split('e', []),
    ]);
    const costs = costsOf({ a: 100, b: 200, c: 400, d: 800 });
    const ids = (f?: { departmentId?: string; unitId?: string }) => s.people.filter((p) => inAllocationScope(p, costs, 'A', f)).map((p) => p.id);
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(ids({ departmentId: 'bt' })).toEqual(['a', 'c']);
    expect(ids({ unitId: 'u1' })).toEqual(['c']);
    expect(allocate(s, costs, 'A').total).toBe(100 + 200 + 400);
    expect(allocate(s, costs, 'A').undistributable).toBe(200);
  });
  it('maliyeti sıfırlanan (costZeroed) kişi kapsam dışı: ₺0 dağıtılamayan sayılmaz', () => {
    const s = org([split('a', [['A', 10000]], { costZeroed: true }), split('b', [['A', 10000]])]);
    const costs = costsOf({ a: 0, b: 200 });
    expect(s.people.filter((p) => inAllocationScope(p, costs, 'A')).map((p) => p.id)).toEqual(['b']);
    expect(allocate(s, costs, 'A')).toMatchObject({ total: 200, undistributable: 200 });
  });
});

describe('allocateMany (çoklu kaynak)', () => {
  const people = () => [
    split('a', [['A', 5000], ['B', 3000], ['C', 2000]]),
    split('b', [['B', 6000], ['A', 4000]], { payrollHospitalId: 'B' }),
    split('c', [['C', 10000]], { payrollHospitalId: 'C' }),
  ];
  const c = costsOf({ a: 100_000, b: 50_000, c: 7_000 });

  it('tek kaynak: allocate ile aynı', () => {
    const s = org(people());
    const one = allocate(s, c, 'A');
    const many = allocateMany(s, c, ['A']);
    expect(many).toEqual({ sourceHospitalIds: ['A'], total: one.total, retained: one.retained, undistributable: one.undistributable, rows: one.rows });
  });

  it('iki kaynak: kaynaklar ayrı hesaplanıp toplanır; aralarındaki pay dağıtılan sayılır', () => {
    const s = org(people());
    const r = allocateMany(s, c, ['B', 'A']);
    expect(r.sourceHospitalIds).toEqual(['A', 'B']); // hastane sırası
    expect(r.total).toBe(150_000);
    expect(r.retained).toBe(50_000 + 30_000);
    expect(r.undistributable).toBe(0);
    expect(r.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'A', annual: 20_000 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'B', annual: 30_000 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'C', annual: 20_000 },
    ]);
    expect(r.total).toBe(r.retained + r.undistributable + r.rows.reduce((x, y) => x + y.annual, 0));
  });

  it('bilinmeyen ve yinelenen kimlikler düşer; boş liste boş sonuç', () => {
    const s = org(people());
    expect(allocateMany(s, c, ['A', 'A', 'Z']).sourceHospitalIds).toEqual(['A']);
    expect(allocateMany(s, c, [])).toEqual({ sourceHospitalIds: [], total: 0, retained: 0, undistributable: 0, rows: [] });
  });

  it('filtre her kaynağa uygulanır', () => {
    const s = org([...people(), split('d', [['A', 5000], ['C', 5000]], { departmentId: 'ik' })]);
    const r = allocateMany(s, costsOf({ a: 100_000, b: 50_000, c: 7_000, d: 1_000 }), ['A', 'B'], { departmentId: 'ik' });
    expect(r.total).toBe(1_000);
    expect(r.rows).toEqual([{ departmentId: 'ik', unitId: null, targetHospitalId: 'C', annual: 500 }]);
  });
});

describe('allocationTargets', () => {
  it('tek kaynakta kaynak dışındakiler, çok kaynakta bütün hastaneler (hastane sırasıyla)', () => {
    const s = org([]);
    expect(allocationTargets(s, ['B']).map((h) => h.id)).toEqual(['A', 'C']);
    expect(allocationTargets(s, ['C', 'A']).map((h) => h.id)).toEqual(['A', 'B', 'C']);
    expect(allocationTargets(s, []).map((h) => h.id)).toEqual(['A', 'B', 'C']);
  });
});

describe('invoiceTotals (fatura tutarları)', () => {
  it('dağıtıcının fatura edilebilir tutarı = tek kaynak dağıtılan; gelen = dağıtıcılardan düşen pay', () => {
    const s = org([
      split('a', [['A', 5000], ['B', 3000], ['C', 2000]]),
      split('b', [['B', 6000], ['A', 4000]], { payrollHospitalId: 'B' }), // B dağıtıcı değil: fatura kesmez
    ]);
    const c = costsOf({ a: 100_000, b: 50_000 });
    const r = invoiceTotals(s, c);
    expect([...r.billable]).toEqual([['A', 50_000]]);
    expect(r.incoming.get('A') ?? 0).toBe(0);
    expect(r.incoming.get('B')).toBe(30_000);
    expect(r.incoming.get('C')).toBe(20_000);
  });

  it('dağıtıcı başka dağıtıcıdan pay alabilir; dağıtıcı yoksa boş', () => {
    const base = org([
      split('a', [['A', 5000], ['B', 5000]]),
      split('b', [['B', 5000], ['A', 5000]], { payrollHospitalId: 'B' }),
    ]);
    const s = { ...base, hospitals: base.hospitals.map((h) => ({ ...h, isDistributor: h.id !== 'C' })) };
    const r = invoiceTotals(s, costsOf({ a: 1_000, b: 3_000 }));
    expect(r.billable.get('A')).toBe(500);
    expect(r.billable.get('B')).toBe(1_500);
    expect(r.incoming.get('A')).toBe(1_500);
    expect(r.incoming.get('B')).toBe(500);
    const none = invoiceTotals({ ...s, hospitals: s.hospitals.map((h) => ({ ...h, isDistributor: false })) }, costsOf({ a: 1_000 }));
    expect(none.billable.size).toBe(0);
    expect(none.incoming.size).toBe(0);
  });
});
