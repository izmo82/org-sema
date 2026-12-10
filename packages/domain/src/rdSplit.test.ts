// ARGE payı ARGE hastanesine (Teknopark) yazılır: effortSplit kuralı, summarize ARGE kırılımı, dağıtım (2026-12-10).
import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { allocate } from './allocation.ts';
import type { CostMap } from './costs.ts';
import { makePerson } from './fixtures.ts';
import { effortSplit, rdAnnualOf, rdHospitalId, summarize } from './rollup.ts';
import type { Hospital, OrgState, Person } from './types.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));
const hosp = (id: string, i: number, isRd = false): Hospital => ({ id, code: id, name: id, isDistributor: false, sortOrder: i, ...(isRd ? { isRd: true } : {}) });

/** Hastaneler verilen sırada; `rd` ARGE hastanesinin kimliği (yoksa ARGE hastanesi yok). */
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

describe('rdHospitalId', () => {
  it('isRd olan ilk hastane; yoksa null', () => {
    expect(rdHospitalId(org(['AH', 'KUH', 'TP'], 'TP', []))).toBe('TP');
    expect(rdHospitalId(org(['AH', 'KUH', 'TP'], null, []))).toBeNull();
  });
});

describe('effortSplit: ARGE payı ARGE hastanesine', () => {
  const p = person('p', [['AH', 5000], ['KUH', 5000]], { rdBp: 4000 });

  it('yıllık 100_000_000, ARGE %40, efor AH %50 / KUH %50 → TP 40 M, AH 30 M, KUH 30 M (hastane sırasında)', () => {
    const s = org(['TP', 'AH', 'KUH'], 'TP', [p]);
    expect(effortSplit(s, p, 100_000_000)).toEqual([
      { hospitalId: 'TP', annual: 40_000_000 },
      { hospitalId: 'AH', annual: 30_000_000 },
      { hospitalId: 'KUH', annual: 30_000_000 },
    ]);
    // Sıra hastane sırasını izler (TP sonda ise sonda)
    const s2 = org(['AH', 'KUH', 'TP'], 'TP', [p]);
    expect(effortSplit(s2, p, 100_000_000)).toEqual([
      { hospitalId: 'AH', annual: 30_000_000 },
      { hospitalId: 'KUH', annual: 30_000_000 },
      { hospitalId: 'TP', annual: 40_000_000 },
    ]);
  });

  it('efor TP\'yi içeriyorsa (TP %50, AH %50), ARGE %40: TP 70 M, AH 30 M; tek TP parçası', () => {
    const q = person('q', [['TP', 5000], ['AH', 5000]], { rdBp: 4000 });
    const s = org(['AH', 'KUH', 'TP'], 'TP', [q]);
    const out = effortSplit(s, q, 100_000_000);
    expect(out).toEqual([
      { hospitalId: 'AH', annual: 30_000_000 },
      { hospitalId: 'TP', annual: 70_000_000 },
    ]);
    expect(out.filter((x) => x.hospitalId === 'TP')).toHaveLength(1);
  });

  it('ARGE hastanesi yoksa çıktı bugünküyle aynı (efor paylarıyla bölünür, ARGE dikkate alınmaz)', () => {
    const s = org(['AH', 'KUH', 'TP'], null, [p]);
    expect(effortSplit(s, p, 100_000_000)).toEqual([
      { hospitalId: 'AH', annual: 50_000_000 },
      { hospitalId: 'KUH', annual: 50_000_000 },
    ]);
  });

  it('ARGE hastanesi var ama kişinin ARGE\'si 0: bugünkü bölme', () => {
    const z = person('z', [['AH', 5000], ['KUH', 5000]]);
    expect(effortSplit(org(['AH', 'KUH', 'TP'], 'TP', [z]), z, 100_000_000)).toEqual([
      { hospitalId: 'AH', annual: 50_000_000 },
      { hospitalId: 'KUH', annual: 50_000_000 },
    ]);
  });

  it('yuvarlama: yıllık 100_001, ARGE 3330, efor 3334/3333/3333 → parçaların toplamı tam 100_001', () => {
    const r = person('r', [['AH', 3334], ['KUH', 3333], ['BAH', 3333]], { rdBp: 3330 });
    const s = org(['AH', 'KUH', 'TP', 'BAH'], 'TP', [r]);
    const out = effortSplit(s, r, 100_001);
    expect(out.reduce((a, x) => a + x.annual, 0)).toBe(100_001);
    expect(out.map((x) => x.hospitalId)).toEqual(['AH', 'KUH', 'TP', 'BAH']);
    expect(out.find((x) => x.hospitalId === 'TP')!.annual).toBe(rdAnnualOf(100_001, 3330));
    for (const x of out) expect(Number.isSafeInteger(x.annual)).toBe(true);
  });

  it('ARGE %100, efor boş → [{TP, yıllık}]', () => {
    const f = person('f', [], { rdBp: 10000 });
    expect(effortSplit(org(['AH', 'KUH', 'TP'], 'TP', [f]), f, 123_457)).toEqual([{ hospitalId: 'TP', annual: 123_457 }]);
  });

  it('ARGE hastanesi yokken ARGE %100, efor boş → tümü kadro hastanesinde (kişi hastane rakamlarından kaybolmaz)', () => {
    const f = person('f', [], { rdBp: 10000, payrollHospitalId: 'KUH' });
    const s = org(['AH', 'KUH', 'TP'], null, [f]);
    expect(effortSplit(s, f, 123_457)).toEqual([{ hospitalId: 'KUH', annual: 123_457 }]);
    const sum = summarize(s, costsOf({ f: 123_457 }));
    expect(sum.byEffortHospital.get('KUH')).toEqual({ annual: 123_457, rdAnnual: 123_457 });
    expect([...sum.byEffortHospital.values()].reduce((a, e) => a + e.annual, 0)).toBe(sum.total.annual);
  });

  it('sıfır parçalar atılır', () => {
    const t = person('t', [['AH', 9999], ['KUH', 1]], { rdBp: 5000 });
    const out = effortSplit(org(['AH', 'KUH', 'TP'], 'TP', [t]), t, 100);
    expect(out.every((x) => x.annual > 0)).toBe(true);
    expect(out.reduce((a, x) => a + x.annual, 0)).toBe(100);
  });
});

describe('summarize: ARGE kırılımı ARGE hastanesinde', () => {
  it('TP rdAnnual = toplam ARGE; diğer hastanelerde 0; annual sütun toplamı = kadro toplamı', () => {
    const a = person('a', [['AH', 5000], ['KUH', 5000]], { rdBp: 4000 });
    const b = person('b', [['KUH', 10000]], { rdBp: 2500, payrollHospitalId: 'KUH' });
    const c = person('c', [['AH', 10000]]);
    const s = org(['AH', 'KUH', 'TP'], 'TP', [a, b, c]);
    const costs = costsOf({ a: 100_000_000, b: 40_000_000, c: 10_000_000 });
    const sum = summarize(s, costs);
    const rdTotal = rdAnnualOf(100_000_000, 4000) + rdAnnualOf(40_000_000, 2500);
    expect(sum.total.rdAnnual).toBe(rdTotal);
    expect(sum.byEffortHospital.get('TP')).toEqual({ annual: rdTotal, rdAnnual: rdTotal });
    expect(sum.byEffortHospital.get('AH')!.rdAnnual).toBe(0);
    expect(sum.byEffortHospital.get('KUH')!.rdAnnual).toBe(0);
    expect(sum.byEffortHospital.get('AH')!.annual).toBe(30_000_000 + 10_000_000);
    expect(sum.byEffortHospital.get('KUH')!.annual).toBe(30_000_000 + 30_000_000);
    const col = [...sum.byEffortHospital.values()].reduce((x, e) => x + e.annual, 0);
    expect(col).toBe(sum.total.annual);
  });

  it('ARGE hastanesi yoksa ARGE kırılımı bugünkü gibi efor paylarıyla', () => {
    const a = person('a', [['AH', 5000], ['KUH', 5000]], { rdBp: 4000 });
    const sum = summarize(org(['AH', 'KUH', 'TP'], null, [a]), costsOf({ a: 100_000_000 }));
    expect(sum.byEffortHospital.get('AH')).toEqual({ annual: 50_000_000, rdAnnual: 20_000_000 });
    expect(sum.byEffortHospital.get('KUH')).toEqual({ annual: 50_000_000, rdAnnual: 20_000_000 });
    expect(sum.byEffortHospital.get('TP')).toEqual({ annual: 0, rdAnnual: 0 });
  });
});

describe('allocate: ARGE parçası ARGE hastanesine', () => {
  it('kaynak KUH: KUH kadrolu, efor %100 KUH, ARGE %40, yıllık 100 M → dağıtılamayan 60 M, satır TP 40 M', () => {
    const k = person('k', [['KUH', 10000]], { rdBp: 4000, payrollHospitalId: 'KUH' });
    const s = org(['AH', 'KUH', 'TP'], 'TP', [k]);
    const r = allocate(s, costsOf({ k: 100_000_000 }), 'KUH');
    expect(r).toEqual({
      sourceHospitalId: 'KUH',
      total: 100_000_000,
      retained: 0,
      undistributable: 60_000_000,
      rows: [{ departmentId: 'bt', unitId: null, targetHospitalId: 'TP', annual: 40_000_000 }],
    });
  });

  it('kaynak TP: TP kadrolu kişinin ARGE parçası retained', () => {
    const t1 = person('t1', [['AH', 10000]], { rdBp: 4000, payrollHospitalId: 'TP' });
    const t2 = person('t2', [['TP', 10000]], { rdBp: 4000, payrollHospitalId: 'TP' });
    const s = org(['AH', 'KUH', 'TP'], 'TP', [t1, t2]);
    const r = allocate(s, costsOf({ t1: 100_000_000, t2: 100_000_000 }), 'TP');
    expect(r.retained).toBe(40_000_000 + 40_000_000);
    expect(r.undistributable).toBe(60_000_000);
    expect(r.rows).toEqual([{ departmentId: 'bt', unitId: null, targetHospitalId: 'AH', annual: 60_000_000 }]);
    expect(r.retained + r.undistributable + r.rows.reduce((a, x) => a + x.annual, 0)).toBe(r.total);
  });

  it('ARGE %100, efor boş: dağıtılamayan 0, tümü TP satırında', () => {
    const f = person('f', [], { rdBp: 10000, payrollHospitalId: 'KUH' });
    const r = allocate(org(['AH', 'KUH', 'TP'], 'TP', [f]), costsOf({ f: 777 }), 'KUH');
    expect(r.undistributable).toBe(0);
    expect(r.rows).toEqual([{ departmentId: 'bt', unitId: null, targetHospitalId: 'TP', annual: 777 }]);
    expect(r.total).toBe(777);
  });

  it('dağıtılabilir kişi: ARGE parçası TP satırına, kalan efora göre', () => {
    const k = person('k', [['KUH', 5000], ['AH', 5000]], { rdBp: 4000, payrollHospitalId: 'KUH' });
    const r = allocate(org(['AH', 'KUH', 'TP'], 'TP', [k]), costsOf({ k: 100_000_000 }), 'KUH');
    expect(r.retained).toBe(30_000_000);
    expect(r.undistributable).toBe(0);
    expect(r.rows).toEqual([
      { departmentId: 'bt', unitId: null, targetHospitalId: 'AH', annual: 30_000_000 },
      { departmentId: 'bt', unitId: null, targetHospitalId: 'TP', annual: 40_000_000 },
    ]);
  });

  it('ARGE hastanesi yoksa bugünkü gibi: tümü dağıtılamayan', () => {
    const k = person('k', [['KUH', 10000]], { rdBp: 4000, payrollHospitalId: 'KUH' });
    const r = allocate(org(['AH', 'KUH', 'TP'], null, [k]), costsOf({ k: 100_000_000 }), 'KUH');
    expect(r).toMatchObject({ undistributable: 100_000_000, retained: 0, rows: [] });
  });
});
