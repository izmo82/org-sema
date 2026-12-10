import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { makePerson } from './fixtures.ts';
import { rdHeadline } from './rd.ts';
import { summarize } from './rollup.ts';
import type { CostMap } from './costs.ts';
import type { OrgState } from './types.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));
const orgOf = (rd: number[]): OrgState => ({
  version: 1,
  rootName: 'X',
  hospitals: [{ id: 'h1', code: 'H1', name: 'H1', isDistributor: false, sortOrder: 0 }],
  departments: [{ id: 'd1', name: 'D', description: '', accent: '', headPersonId: null }],
  units: [],
  people: rd.map((bp, i) => makePerson({ id: `p${i}`, rdBp: bp })),
});

describe('rdHeadline', () => {
  it('3 aktif kişi 4000/2500/0: pay 2167, 0,65 kişi-yıl, yıllık ARGE', () => {
    const s = summarize(orgOf([4000, 2500, 0]), costsOf({ p0: 1_000_000, p1: 2_000_000, p2: 3_000_000 }));
    expect(rdHeadline(s)).toEqual({ shareBp: 2167, fteBp: 6500, annual: 400_000 + 500_000 });
  });
  it('hiç ARGE yoksa ya da kişi yoksa null', () => {
    expect(rdHeadline(summarize(orgOf([0, 0]), costsOf({ p0: 100, p1: 100 })))).toBeNull();
    expect(rdHeadline(summarize(orgOf([]), costsOf({})))).toBeNull();
  });
  it('maliyeti sıfırlanan kişi (rdBp > 0) kişi-yıl, pay ve ARGE maliyetinden düşer; çalışan sayısından da', () => {
    const org = orgOf([4000, 2500, 0]);
    org.people[0] = { ...org.people[0]!, costZeroed: true };
    const costs = costsOf({ p0: 0, p1: 2_000_000, p2: 3_000_000 });
    const s = summarize(org, costs, costsOf({ p0: 1_000_000 }));
    // p0 sıfırlandı: kalan 2 kişi, yalnız p1 (2500 bp)
    expect(rdHeadline(s)).toEqual({ shareBp: 1250, fteBp: 2500, annual: 500_000 });
  });
  it("yalnız ARGE'li kişi sıfırlanmışsa cümle yok (null)", () => {
    const org = orgOf([4000, 0]);
    org.people[0] = { ...org.people[0]!, costZeroed: true };
    expect(rdHeadline(summarize(org, costsOf({ p0: 0, p1: 100 }), costsOf({ p0: 1_000_000 })))).toBeNull();
  });
});
