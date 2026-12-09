import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { diffSummaries } from './diff.ts';
import type { CostMap } from './costs.ts';
import { makeOrg, makePerson } from './fixtures.ts';
import { summarize } from './rollup.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));

describe('diffSummaries', () => {
  it('kişi eklenince headcount +1, toplam = kişinin maliyeti', () => {
    const a = makeOrg();
    const c = { p1: 100, p2: 100, p3: 100, p4: 100, p5: 100, p6: 100, p7: 100, p8: 100 };
    const b = { ...a, people: [...a.people, makePerson({ id: 'p9', departmentId: 'd2', payrollHospitalId: 'h2', effort: [{ hospitalId: 'h2', bp: 10000 }] })] };
    const d = diffSummaries(summarize(a, costsOf(c)), summarize(b, costsOf({ ...c, p9: 555 })));
    expect(d.headcount).toEqual({ before: 8, after: 9, diff: 1 });
    expect(d.total).toEqual({ before: 800, after: 1355, diff: 555 });
    expect(d.byDepartment.get('d2')!.diff).toBe(555);
    expect(d.byDepartment.get('d1')!.diff).toBe(0);
    expect(d.byPayrollHospital.get('h2')!.diff).toBe(555);
  });

  it('anahtarların birleşimi; eksik taraf 0', () => {
    const a = makeOrg();
    const b = { ...a, departments: [...a.departments, { id: 'd3', name: 'Yeni', description: '', accent: '#000', headPersonId: null }] };
    const d = diffSummaries(summarize(b, costsOf({ p1: 10 })), summarize(a, costsOf({ p1: 10 })));
    expect(d.byDepartment.get('d3')).toEqual({ before: 0, after: 0, diff: 0 });
    const sa = summarize(a, costsOf({ p1: 10 }));
    const sb = summarize(a, costsOf({ p1: 10 }));
    sb.byDepartment.set('dx', { headcount: 2, annual: 70, monthlyAvg: 6, rdBp: 0, rdAnnual: 0, servedHospitals: [] });
    const d2 = diffSummaries(sa, sb);
    expect(d2.byDepartment.get('dx')).toEqual({ before: 0, after: 70, diff: 70 });
    const d3 = diffSummaries(sb, sa);
    expect(d3.byDepartment.get('dx')).toEqual({ before: 70, after: 0, diff: -70 });
  });
});
