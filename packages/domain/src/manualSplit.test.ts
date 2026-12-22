// Elle dağıtım kuralı (2026-12-22; docs/superpowers/specs/2026-12-22-elle-dagitim-design.md).
import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { allocate, distributionOf } from './allocation.ts';
import type { CostMap } from './costs.ts';
import { makePerson } from './fixtures.ts';
import { activeManualSplit, effortOnlySplit, effortSplit, rdAnnualOf, summarize } from './rollup.ts';
import type { EffortShare, Hospital, OrgState, Person } from './types.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));

// Hastane sırası: D (dağıtıcı), A, B, C, R (ARGE)
function org(people: Person[], opts: { rule?: EffortShare[]; distributor?: boolean; rd?: boolean } = {}): OrgState {
  const hospitals: Hospital[] = ['D', 'A', 'B', 'C', 'R'].map((id, i) => ({ id, code: id, name: id, isDistributor: id === 'D', sortOrder: i }));
  const d = hospitals[0]!;
  if (opts.distributor === false) d.isDistributor = false;
  if (opts.rule) d.manualSplit = opts.rule;
  if (opts.rd !== false) hospitals[4]!.isRd = true;
  return {
    version: 1,
    rootName: 'X',
    hospitals,
    departments: [{ id: 'bt', name: 'BT', description: '', accent: '#000', headPersonId: null }],
    units: [],
    people,
  };
}
const person = (id: string, bps: [string, number][], over: Partial<Person> = {}) =>
  makePerson({ id, departmentId: 'bt', payrollHospitalId: 'D', effort: bps.map(([hospitalId, bp]) => ({ hospitalId, bp })), ...over });
const RULE: EffortShare[] = [{ hospitalId: 'B', bp: 7500 }, { hospitalId: 'C', bp: 2500 }];
const sum = (parts: { annual: number }[]) => parts.reduce((a, p) => a + p.annual, 0);

// Basit tohumlu rastgele (testler tekrar edilebilir)
function rng(seed: number) {
  let x = seed;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
}

describe('elle dağıtım kuralı', () => {
  it('kural yokken effortSplit eski sonucu verir (kural yok / işaret kapalı / boş liste)', () => {
    const p = person('p', [['D', 4000], ['A', 4000], ['B', 2000]], { rdBp: 0 });
    const base = effortSplit(org([p]), p, 100_001);
    expect(effortSplit(org([p], { rule: RULE, distributor: false }), p, 100_001)).toEqual(base);
    expect(effortSplit(org([p], { rule: [] }), p, 100_001)).toEqual(base);
    expect(base).toEqual([{ hospitalId: 'D', annual: 40_001 }, { hospitalId: 'A', annual: 40_000 }, { hospitalId: 'B', annual: 20_000 }]);
  });

  it('dağıtıcı işareti kapalıysa kural etkin değil; etkinse hastane sırasında kopya', () => {
    expect(activeManualSplit(org([], { rule: RULE, distributor: false }), 'D')).toBeNull();
    expect(activeManualSplit(org([]), 'D')).toBeNull();
    expect(activeManualSplit(org([], { rule: [RULE[1]!, RULE[0]!] }), 'D')).toEqual(RULE);
    expect(activeManualSplit(org([], { rule: RULE }), 'nope')).toBeNull();
  });

  it('dağıtıcı dışına giden ARGE dışı tutarı kurala göre böler, kaynakta kalanı korur', () => {
    const p = person('p', [['D', 4000], ['A', 6000]]);
    expect(effortSplit(org([p], { rule: RULE }), p, 100_000)).toEqual([
      { hospitalId: 'D', annual: 40_000 }, { hospitalId: 'B', annual: 45_000 }, { hospitalId: 'C', annual: 15_000 },
    ]);
  });

  it('kural yalnız kadrosu dağıtıcı olan kişiye uygulanır', () => {
    const p = person('p', [['A', 5000], ['B', 5000]], { payrollHospitalId: 'A' });
    expect(effortSplit(org([p], { rule: RULE }), p, 1000)).toEqual(effortSplit(org([p]), p, 1000));
  });

  it('ARGE parçası kurala girmez (ARGE hastanesi varken)', () => {
    const p = person('p', [['D', 4000], ['A', 4000]], { rdBp: 2000 });
    expect(effortSplit(org([p], { rule: RULE }), p, 100_000)).toEqual([
      { hospitalId: 'D', annual: 40_000 }, { hospitalId: 'B', annual: 30_000 }, { hospitalId: 'C', annual: 10_000 }, { hospitalId: 'R', annual: 20_000 },
    ]);
  });

  it('ARGE parçası kurala girmez (ARGE hastanesi yokken: eforla bölünür)', () => {
    const p = person('p', [['D', 4000], ['A', 4000]], { rdBp: 2000 });
    // rd 20000 eforla: D 10000, A 10000; kalan 80000 eforla: D 40000, dışarı 40000 → B 30000, C 10000
    expect(effortSplit(org([p], { rule: RULE, rd: false }), p, 100_000)).toEqual([
      { hospitalId: 'D', annual: 50_000 }, { hospitalId: 'A', annual: 10_000 }, { hospitalId: 'B', annual: 30_000 }, { hospitalId: 'C', annual: 10_000 },
    ]);
  });

  it('Σ parça = annual (kuruş kaybı yok)', () => {
    const r = rng(42);
    const rule: EffortShare[] = [{ hospitalId: 'A', bp: 3333 }, { hospitalId: 'B', bp: 3333 }, { hospitalId: 'C', bp: 3334 }];
    for (let i = 0; i < 300; i++) {
      const own = Math.floor(r() * 5000);
      const rd = Math.floor(r() * 3000);
      const out = 10000 - own - rd;
      const effort: [string, number][] = [['D', own], ['A', Math.floor(out / 2)], ['R', out - Math.floor(out / 2)]];
      const p = person(`p${i}`, effort.filter(([, bp]) => bp > 0), { rdBp: rd });
      const annual = 1 + Math.floor(r() * 9_999_999) * 2 + 1;
      for (const rdOn of [true, false]) {
        const parts = effortSplit(org([p], { rule, rd: rdOn }), p, annual);
        expect(sum(parts)).toBe(annual);
        expect(parts.every((x) => Number.isSafeInteger(x.annual) && x.annual > 0)).toBe(true);
      }
    }
  });

  it('dağıtılamayan kişi dağıtılamayan kalır, toplam dağıtılan değişmez', () => {
    const people = [
      person('a', [['D', 2000], ['A', 8000]]),
      person('b', [['D', 10000]]),
      person('c', [], { rdBp: 0 }),
      person('d', [['D', 5000], ['B', 3000]], { rdBp: 2000 }),
    ];
    const costs = costsOf({ a: 100_000, b: 50_000, c: 30_000, d: 70_001 });
    const before = allocate(org(people), costs, 'D');
    const after = allocate(org(people, { rule: RULE }), costs, 'D');
    expect(after.total).toBe(before.total);
    expect(after.retained).toBe(before.retained);
    expect(after.undistributable).toBe(before.undistributable);
    expect(sum(after.rows)).toBe(sum(before.rows));
    expect(after.rows.some((r) => r.targetHospitalId === 'A')).toBe(false);
  });

  it('distributionOf: distributed = Σ allocate rows; ARGE ayrı; byTarget kurala uyar', () => {
    const people = [person('a', [['D', 2000], ['A', 8000]]), person('d', [['D', 5000], ['B', 3000]], { rdBp: 2000 })];
    const costs = costsOf({ a: 100_000, d: 70_000 });
    const s = org(people, { rule: RULE });
    const d = distributionOf(s, costs, 'D');
    expect(d.manual).toBe(true);
    expect(d.distributed).toBe(sum(allocate(s, costs, 'D').rows));
    expect(d.rd).toBe(rdAnnualOf(70_000, 2000));
    expect(d.distributed).toBe(d.rd + sum(d.byTarget));
    // ARGE dışı dağıtılan: a 80000 + d 21000 = 101000 → B 75750, C 25250
    expect(d.byTarget).toEqual([{ hospitalId: 'B', annual: 75_750 }, { hospitalId: 'C', annual: 25_250 }]);
    const plain = distributionOf(org(people), costs, 'D');
    expect(plain.manual).toBe(false);
    expect(plain.distributed).toBe(d.distributed);
    expect(plain.byTarget).toEqual([{ hospitalId: 'A', annual: 80_000 }, { hospitalId: 'B', annual: 21_000 }]);
  });

  it('distributionOf ARGE hastanesi yokken: ARGE payı eforla, dağıtıcı dışına düşeni rd sayılır', () => {
    const p = person('d', [['D', 5000], ['B', 3000]], { rdBp: 2000 });
    const s = org([p], { rule: RULE, rd: false });
    const d = distributionOf(s, costsOf({ d: 80_000 }), 'D');
    expect(d.distributed).toBe(sum(allocate(s, costsOf({ d: 80_000 }), 'D').rows));
    expect(d.distributed).toBe(d.rd + sum(d.byTarget));
  });

  it('effortOnlySplit ARGE ayırmadan eforla böler ve kuraldan etkilenmez', () => {
    const p = person('p', [['D', 4000], ['A', 4000]], { rdBp: 2000 });
    const expected = [{ hospitalId: 'D', annual: 500 }, { hospitalId: 'A', annual: 500 }];
    expect(effortOnlySplit(org([p], { rule: RULE }), p, 1000)).toEqual(expected);
    expect(effortOnlySplit(org([p], { rule: RULE, rd: false }), p, 1000)).toEqual(expected);
  });

  it('summarize: rdAnnual kuraldan etkilenmez, annual kurala uyar', () => {
    const p = person('p', [['D', 4000], ['A', 4000]], { rdBp: 2000 });
    const costs = costsOf({ p: 100_000 });
    for (const rd of [true, false]) {
      const a = summarize(org([p], { rd }), costs);
      const b = summarize(org([p], { rd, rule: RULE }), costs);
      for (const h of ['D', 'A', 'B', 'C', 'R']) expect(b.byEffortHospital.get(h)!.rdAnnual).toBe(a.byEffortHospital.get(h)!.rdAnnual);
      expect(b.byEffortHospital.get('A')!.annual).toBe(rd ? 0 : 10_000);
      expect(b.byEffortHospital.get('B')!.annual).toBe(30_000);
    }
  });
});
