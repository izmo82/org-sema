// Kural A (kullanıcı, 2026-12-10): "hastaneler toplamı ve arge efor toplamının 100 olması lazım" — her kişide
// Σ hastane eforu + rdBp = 10000. Kural B: ARGE hastanesi varsa ARGE parçası oraya, kalan efor paylarıyla.
// Mevcut verinin ölçeklenmesi (migration 016 ile aynı kural) saf fonksiyon `scaleEffortForRd`.
import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { allocate, isUndistributable } from './allocation.ts';
import type { CostMap } from './costs.ts';
import { makeOrg, makePerson } from './fixtures.ts';
import { applyOps, scaleEffortForRd, validateEffort } from './ops.ts';
import { effortSplit } from './rollup.ts';
import { opBodySchema, storedOpBodySchema } from './types.ts';
import type { Hospital, OpBody, OrgState, Person } from './types.ts';
import { validateState } from './validate.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));
const hosp = (id: string, i: number, isRd = false): Hospital => ({ id, code: id, name: id, isDistributor: false, sortOrder: i, ...(isRd ? { isRd: true } : {}) });
function org(order: string[], rd: string | null, people: Person[]): OrgState {
  return {
    version: 1,
    rootName: 'X',
    hospitals: order.map((id, i) => hosp(id, i, id === rd)),
    departments: [{ id: 'bt', name: 'BT', description: '', accent: '#000', headPersonId: null }],
    units: [],
    people,
  };
}
const person = (id: string, effort: [string, number][], over: Partial<Person> = {}) =>
  makePerson({ id, departmentId: 'bt', payrollHospitalId: 'AH', effort: effort.map(([hospitalId, bp]) => ({ hospitalId, bp })), ...over });

let seq = 0;
const run = (live: OrgState, ...bodies: OpBody[]) =>
  applyOps(live, bodies.map((body) => ({ id: `o${++seq}`, createdAt: '', createdBy: 'a', body })));

describe('Kural B: effortSplit (efor + ARGE = %100)', () => {
  const p = person('p', [['AH', 3000], ['KUH', 3000]], { rdBp: 4000 });

  it('AH 3000 + KUH 3000 + ARGE 4000, yıllık 100 M, ARGE hastanesi TP → TP 40 M, AH 30 M, KUH 30 M', () => {
    expect(effortSplit(org(['AH', 'KUH', 'TP'], 'TP', [p]), p, 100_000_000)).toEqual([
      { hospitalId: 'AH', annual: 30_000_000 },
      { hospitalId: 'KUH', annual: 30_000_000 },
      { hospitalId: 'TP', annual: 40_000_000 },
    ]);
  });

  it('ARGE hastanesi yokken aynı kişi → yalnız efor ağırlıklarıyla: AH 50 M, KUH 50 M (tam tutar dağılır)', () => {
    expect(effortSplit(org(['AH', 'KUH', 'TP'], null, [p]), p, 100_000_000)).toEqual([
      { hospitalId: 'AH', annual: 50_000_000 },
      { hospitalId: 'KUH', annual: 50_000_000 },
    ]);
  });

  it('ARGE %100, efor boş → TP tam tutar', () => {
    const f = person('f', [], { rdBp: 10000 });
    expect(effortSplit(org(['AH', 'KUH', 'TP'], 'TP', [f]), f, 100_000_001)).toEqual([{ hospitalId: 'TP', annual: 100_000_001 }]);
  });

  it('yuvarlama: yıllık 100_001, ARGE 3330, efor 2223/2223/2224 → parçalar toplamı tam 100_001', () => {
    const r = person('r', [['AH', 2223], ['KUH', 2223], ['BAH', 2224]], { rdBp: 3330 });
    const out = effortSplit(org(['AH', 'KUH', 'TP', 'BAH'], 'TP', [r]), r, 100_001);
    expect(out.reduce((a, x) => a + x.annual, 0)).toBe(100_001);
    for (const x of out) expect(Number.isSafeInteger(x.annual)).toBe(true);
  });
});

describe('Kural A: validateEffort ve validateState', () => {
  const ids = new Set(['a', 'b']);

  it('validateEffort(efor, hastaneler, rdBp): toplam + ARGE = 10000', () => {
    expect(validateEffort([{ hospitalId: 'a', bp: 6000 }], ids, 4000)).toBeNull();
    expect(validateEffort([{ hospitalId: 'a', bp: 3000 }, { hospitalId: 'b', bp: 3000 }], ids, 4000)).toBeNull();
    expect(validateEffort([{ hospitalId: 'a', bp: 10000 }], ids, 4000)).toBe('effortSum');
    expect(validateEffort([{ hospitalId: 'a', bp: 5000 }], ids, 4000)).toBe('effortSum');
    // ARGE %100: efor boş olabilir; ARGE < %100 iken boş efor geçersiz
    expect(validateEffort([], ids, 10000)).toBeNull();
    expect(validateEffort([], ids, 9000)).toBe('effortSum');
    // rdBp verilmezse 0 (eski çağrılar aynı davranır)
    expect(validateEffort([{ hospitalId: 'a', bp: 10000 }], ids)).toBeNull();
    expect(validateEffort([{ hospitalId: 'z', bp: 6000 }], ids, 4000)).toBe('invalidTarget');
  });

  it('validateState: efor + ARGE ≠ %100 effortSum; = %100 sorunsuz; ARGE %100 ve efor boş sorunsuz', () => {
    const s = structuredClone(makeOrg());
    s.people[2]!.rdBp = 4000; // efor h1 %100
    expect(validateState(s)).toEqual([{ path: 'people[2].effort', error: 'effortSum' }]);
    s.people[2]!.effort = [{ hospitalId: 'h1', bp: 6000 }];
    expect(validateState(s)).toEqual([]);
    s.people[2]!.rdBp = 10000;
    s.people[2]!.effort = [];
    expect(validateState(s)).toEqual([]);
  });
});

describe('Kural A: senaryo işlemleri', () => {
  it('setEffort {effort, rdBp}: toplamı denetler, ikisini birlikte yazar', () => {
    const ok = run(makeOrg(), { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 });
    expect(ok.results[0]).toEqual({ opId: expect.any(String), ok: true });
    expect(ok.state.people.find((p) => p.id === 'p3')).toMatchObject({ effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 });

    const bad = run(makeOrg(), { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 10000 }], rdBp: 4000 });
    expect(bad.results[0]).toMatchObject({ ok: false, error: 'effortSum' });
    expect(bad.state.people.find((p) => p.id === 'p3')).toMatchObject({ effort: [{ hospitalId: 'h1', bp: 10000 }], rdBp: 0 });

    const full = run(makeOrg(), { kind: 'setEffort', personId: 'p3', effort: [], rdBp: 10000 });
    expect(full.results[0]!.ok).toBe(true);
    expect(full.state.people.find((p) => p.id === 'p3')).toMatchObject({ effort: [], rdBp: 10000 });
  });

  it('setEffort rdBp olmadan: kişinin kayıtlı ARGE\'si sayılır', () => {
    const r = run(makeOrg(),
      { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 },
      { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 3000 }, { hospitalId: 'h2', bp: 3000 }] },
      { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 10000 }] },
    );
    expect(r.results.map((x) => x.ok)).toEqual([true, true, false]);
    expect(r.results[2]!.error).toBe('effortSum');
    expect(r.state.people.find((p) => p.id === 'p3')).toMatchObject({ effort: [{ hospitalId: 'h1', bp: 3000 }, { hospitalId: 'h2', bp: 3000 }], rdBp: 4000 });
  });

  it('setRd yalnız toplam yine 10000 olduğunda geçerli', () => {
    const bad = run(makeOrg(), { kind: 'setRd', personId: 'p3', rdBp: 4000 });
    expect(bad.results[0]).toMatchObject({ ok: false, error: 'effortSum' });
    const ok = run(makeOrg(),
      { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 },
      { kind: 'setRd', personId: 'p3', rdBp: 4000 },
      { kind: 'setRd', personId: 'p3', rdBp: 3000 },
    );
    expect(ok.results.map((x) => x.ok)).toEqual([true, true, false]);
  });

  it('addPerson: efor + ARGE = %100', () => {
    const base = makePerson({ id: 'n1', employeeNo: '2001', departmentId: 'd1' });
    expect(run(makeOrg(), { kind: 'addPerson', person: { ...base, rdBp: 4000, effort: [{ hospitalId: 'h1', bp: 6000 }] } }).results[0]!.ok).toBe(true);
    expect(run(makeOrg(), { kind: 'addPerson', person: { ...base, rdBp: 4000 } }).results[0]).toMatchObject({ ok: false, error: 'effortSum' });
  });

  it('setPayrollHospital: varsayılan efor (kadroda kalan pay) yeni kadroya taşınır, ARGE korunur', () => {
    const r = run(makeOrg(),
      { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 },
      { kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' },
    );
    expect(r.results[1]).toEqual({ opId: expect.any(String), ok: true });
    expect(r.state.people.find((p) => p.id === 'p3')).toMatchObject({ payrollHospitalId: 'h2', effort: [{ hospitalId: 'h2', bp: 6000 }], rdBp: 4000 });
    // ARGE %100, efor boş: taşınacak efor yok, uyarı yok
    const f = run(makeOrg(),
      { kind: 'setEffort', personId: 'p3', effort: [], rdBp: 10000 },
      { kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' },
    );
    expect(f.results[1]).toEqual({ opId: expect.any(String), ok: true });
    expect(f.state.people.find((p) => p.id === 'p3')!.effort).toEqual([]);
  });

  it('Zod: setEffort rdBp isteğe bağlı 0..10000 tamsayı; boş efor kabul', () => {
    const e = [{ hospitalId: 'h1', bp: 6000 }];
    expect(opBodySchema.safeParse({ kind: 'setEffort', personId: 'p1', effort: e, rdBp: 4000 }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setEffort', personId: 'p1', effort: e }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setEffort', personId: 'p1', effort: [], rdBp: 10000 }).success).toBe(true);
    for (const rdBp of [10001, -1, 12.5, '40']) expect(opBodySchema.safeParse({ kind: 'setEffort', personId: 'p1', effort: e, rdBp }).success).toBe(false);
    expect(storedOpBodySchema.safeParse({ kind: 'setEffort', personId: 'p1', effort: e, rdBp: 4000 }).success).toBe(true);
    // rdBp verilmeyen gövdede alan eklenmez (eski işlemler aynen kalır)
    const parsed = opBodySchema.parse({ kind: 'setEffort', personId: 'p1', effort: e });
    expect('rdBp' in parsed).toBe(false);
  });
});

describe('dağıtılamayan (isUndistributable) ARGE ile', () => {
  it('ARGE hastanesi varken ARGE %100 ve efor boş dağıtılamayan değil; yokken dağıtılamayan', () => {
    const f = person('f', [], { rdBp: 10000, payrollHospitalId: 'KUH' });
    expect(isUndistributable(f, 'KUH', 'TP')).toBe(false);
    expect(isUndistributable(f, 'KUH', null)).toBe(true);
    expect(isUndistributable(f, 'KUH')).toBe(true);
  });

  it('ARGE dışı eforun tamamı kaynakta (KUH 6000 + ARGE 4000): dağıtılamayan; ARGE parçası TP satırına', () => {
    const k = person('k', [['KUH', 6000]], { rdBp: 4000, payrollHospitalId: 'KUH' });
    expect(isUndistributable(k, 'KUH', 'TP')).toBe(true);
    const r = allocate(org(['AH', 'KUH', 'TP'], 'TP', [k]), costsOf({ k: 100_000_000 }), 'KUH');
    expect(r).toEqual({
      sourceHospitalId: 'KUH', total: 100_000_000, retained: 0, undistributable: 60_000_000,
      rows: [{ departmentId: 'bt', unitId: null, targetHospitalId: 'TP', annual: 40_000_000 }],
    });
  });

  it('ARGE %100, efor boş, ARGE hastanesi var: dağıtılamayan 0, tümü TP', () => {
    const f = person('f', [], { rdBp: 10000, payrollHospitalId: 'KUH' });
    const r = allocate(org(['AH', 'KUH', 'TP'], 'TP', [f]), costsOf({ f: 777 }), 'KUH');
    expect(r).toMatchObject({ total: 777, undistributable: 0, retained: 0 });
    expect(r.rows).toEqual([{ departmentId: 'bt', unitId: null, targetHospitalId: 'TP', annual: 777 }]);
  });
});

describe('scaleEffortForRd (mevcut veri ölçekleme; migration 016 ile aynı kural)', () => {
  const ord = (id: string) => ['AH', 'KUH', 'TP', 'BAH'].indexOf(id);
  const e = (...x: [string, number][]) => x.map(([hospitalId, bp]) => ({ hospitalId, bp }));

  it('efor AH 5000 / KUH 5000, ARGE 4000 → AH 3000 / KUH 3000', () => {
    expect(scaleEffortForRd(e(['AH', 5000], ['KUH', 5000]), 4000, ord)).toEqual(e(['AH', 3000], ['KUH', 3000]));
  });

  it('tek hastane 10000, ARGE 10000 → efor boş', () => {
    expect(scaleEffortForRd(e(['AH', 10000]), 10000, ord)).toEqual([]);
  });

  it('en büyük kalan; eşitlikte hastane sırası önce; toplam tam 10000 − ARGE', () => {
    // 3334/3333/3333 × 0,6 = 2000,4 / 1999,8 / 1999,8 → 2000 / 2000 / 2000
    expect(scaleEffortForRd(e(['BAH', 3333], ['AH', 3334], ['KUH', 3333]), 4000, ord)).toEqual(e(['AH', 2000], ['KUH', 2000], ['BAH', 2000]));
    // 5000/5000 × 0,3333 → eşit kalan: hastane sırasında önce gelen (KUH < BAH) fazladan 1 bp alır
    expect(scaleEffortForRd(e(['BAH', 5000], ['KUH', 5000]), 6667, ord)).toEqual(e(['KUH', 1667], ['BAH', 1666]));
    const out = scaleEffortForRd(e(['AH', 1], ['KUH', 9999]), 5000, ord);
    expect(out.reduce((a, x) => a + x.bp, 0)).toBe(5000);
  });

  it('sıfır paylar atılır', () => {
    expect(scaleEffortForRd(e(['AH', 1], ['KUH', 9999]), 9000, ord)).toEqual(e(['KUH', 1000]));
  });

  it('ARGE 0: girdi aynen (kopya)', () => {
    const x = e(['AH', 6000], ['KUH', 4000]);
    const out = scaleEffortForRd(x, 0, ord);
    expect(out).toEqual(x);
    expect(out).not.toBe(x);
  });
});
