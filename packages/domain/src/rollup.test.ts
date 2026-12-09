import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { makeOrg, makePerson } from './fixtures.ts';
import { roundKurus } from '@os/cost';
import { rdAnnualOf, summarize } from './rollup.ts';
import type { CostMap } from './costs.ts';
import type { OrgState } from './types.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));

describe('summarize', () => {
  it('departman = birimler + doğrudan bağlı kişiler; toplam tüm kişiler', () => {
    const org = makeOrg();
    const c = costsOf({ p1: 1200, p2: 2400, p3: 3600, p4: 4800, p5: 6000, p6: 7200, p7: 8400, p8: 9600 });
    const s = summarize(org, c);
    expect(s.total.annual).toBe(43200);
    expect(s.total.headcount).toBe(8);
    expect(s.total.monthlyAvg).toBe(3600);
    const d1 = s.byDepartment.get('d1')!;
    const u1 = s.byUnit.get('u1')!;
    const u2 = s.byUnit.get('u2')!;
    expect(d1.annual).toBe(u1.annual + u2.annual + 1200);
    expect(d1.headcount).toBe(5);
    expect(u1.headcount).toBe(2);
    expect(s.byDepartment.get('d2')!.annual).toBe(7200 + 8400 + 9600);
  });

  it('bordro hastanesi ve efor hastanesi kırılımı', () => {
    const org = makeOrg();
    const c = costsOf({ p1: 1000, p2: 1000, p3: 1000, p4: 1000, p5: 1000, p6: 1000, p7: 1000, p8: 1000 });
    const s = summarize(org, c);
    expect(s.byPayrollHospital.get('h1')!.annual).toBe(7000);
    expect(s.byPayrollHospital.get('h2')!.annual).toBe(1000);
    expect(s.byPayrollHospital.get('h2')!.headcount).toBe(1);
    expect(s.byEffortHospital.get('h1')!.annual).toBe(7600);
    expect(s.byEffortHospital.get('h2')!.annual).toBe(400);
  });

  it('servedHospitals: A %100 100, B(%50/C%50) 300 -> A 100, B 150, C 150', () => {
    const org: OrgState = {
      version: 1,
      rootName: 'X',
      hospitals: ['A', 'B', 'C'].map((id, i) => ({ id, code: id, name: id, isDistributor: false, sortOrder: i })),
      departments: [{ id: 'bt', name: 'BT', description: '', accent: '#000', headPersonId: null }],
      units: [],
      people: [
        makePerson({ id: 'a', departmentId: 'bt', payrollHospitalId: 'A', effort: [{ hospitalId: 'A', bp: 10000 }] }),
        makePerson({
          id: 'b',
          departmentId: 'bt',
          payrollHospitalId: 'B',
          effort: [
            { hospitalId: 'B', bp: 5000 },
            { hospitalId: 'C', bp: 5000 },
          ],
        }),
      ],
    };
    const s = summarize(org, costsOf({ a: 100, b: 300 }));
    const sh = s.byDepartment.get('bt')!.servedHospitals;
    expect(sh.map((x) => [x.hospitalId, x.annual])).toEqual([['B', 150], ['C', 150], ['A', 100]]);
    expect(sh.reduce((a, x) => a + x.share, 0)).toBe(10000);
    expect(sh.map((x) => x.share)).toEqual([3750, 3750, 2500]);
    expect(s.total.servedHospitals.reduce((a, x) => a + x.annual, 0)).toBe(400);
  });

  it('0 kişilik departman/birim/hastane: sıfır ve boş servedHospitals', () => {
    const org = makeOrg();
    const s = summarize(
      { ...org, departments: [...org.departments, { id: 'd3', name: 'Boş', description: '', accent: '#000', headPersonId: null }] },
      costsOf({ p1: 100 }),
    );
    expect(s.byDepartment.get('d3')).toEqual({ headcount: 0, annual: 0, monthlyAvg: 0, rdBp: 0, rdAnnual: 0, servedHospitals: [] });
    expect(s.byUnit.size).toBe(3);
    expect(s.byPayrollHospital.size).toBe(2);
    expect(s.byEffortHospital.size).toBe(2);
  });

  it('pasif (maliyeti olmayan) kişi sayılmaz', () => {
    const org = makeOrg();
    const s = summarize(org, costsOf({ p1: 100 }));
    expect(s.total.headcount).toBe(1);
  });

  it('pay yuvarlaması: kişi başına parçalar tam toplam, share toplamı 10000', () => {
    const org = makeOrg();
    const p8 = org.people.find((p) => p.id === 'p8')!;
    const s = summarize({ ...org, people: [p8] }, costsOf({ p8: 1001 }));
    const sh = s.total.servedHospitals;
    expect(sh.reduce((a, x) => a + x.annual, 0)).toBe(1001);
    expect(sh.reduce((a, x) => a + x.share, 0)).toBe(10000);
    expect(sh[0]).toEqual({ hospitalId: 'h1', annual: 601, share: 6004 });
  });
});

describe('ARGE toplamları', () => {
  const orgOf = (people: ReturnType<typeof makePerson>[]): OrgState => ({
    version: 1,
    rootName: 'X',
    hospitals: ['X', 'Y'].map((id, i) => ({ id, code: id, name: id, isDistributor: false, sortOrder: i })),
    departments: [{ id: 'bt', name: 'BT', description: '', accent: '#000', headPersonId: null }],
    units: [],
    people,
  });

  it('ARGE toplamları', () => {
    const org = orgOf([
      makePerson({ id: 'a', departmentId: 'bt', payrollHospitalId: 'X', rdBp: 4000, effort: [{ hospitalId: 'X', bp: 10000 }] }),
      makePerson({
        id: 'b', departmentId: 'bt', payrollHospitalId: 'X', rdBp: 2500,
        effort: [{ hospitalId: 'X', bp: 5000 }, { hospitalId: 'Y', bp: 5000 }],
      }),
      makePerson({ id: 'c', departmentId: 'bt', payrollHospitalId: 'X', rdBp: 10000, active: false }),
    ]);
    // Pasif kişi maliyet haritasında yok (costPeople yalnız aktifleri verir).
    const s = summarize(org, costsOf({ a: 12_000_000, b: 30_000_000 }));
    expect(s.total.rdBp).toBe(6500);
    expect(s.total.rdAnnual).toBe(4_800_000 + 7_500_000);
    expect(s.byEffortHospital.get('X')!.rdAnnual).toBe(4_800_000 + 3_750_000);
    expect(s.byEffortHospital.get('Y')!.rdAnnual).toBe(3_750_000);
    const hospSum = [...s.byEffortHospital.values()].reduce((a, h) => a + h.rdAnnual, 0);
    expect(hospSum).toBe(s.total.rdAnnual);
    expect(s.byDepartment.get('bt')!.rdAnnual).toBe(s.total.rdAnnual);
    // Mevcut sayılar değişmez.
    expect(s.total.annual).toBe(42_000_000);
    expect(s.byEffortHospital.get('X')!.annual).toBe(12_000_000 + 15_000_000);
  });

  it('ARGE kuruş tamlığı tek kuruş bölmede', () => {
    for (const annual of [1, 7, 101, 999_999]) {
      const org = orgOf([
        makePerson({
          id: 'a', departmentId: 'bt', rdBp: 3333,
          effort: [{ hospitalId: 'X', bp: 3333 }, { hospitalId: 'Y', bp: 6667 }],
        }),
      ]);
      const s = summarize(org, costsOf({ a: annual }));
      const rd = rdAnnualOf(annual, 3333);
      expect(s.total.rdAnnual).toBe(rd);
      expect(s.byEffortHospital.get('X')!.rdAnnual + s.byEffortHospital.get('Y')!.rdAnnual).toBe(rd);
    }
  });

  it('rdAnnualOf: roundKurus(annual * rdBp / 10000)', () => {
    expect(rdAnnualOf(12_000_000, 4000)).toBe(4_800_000);
    expect(rdAnnualOf(100, 0)).toBe(0);
    expect(rdAnnualOf(5, 5000)).toBe(roundKurus(2.5));
  });
});
