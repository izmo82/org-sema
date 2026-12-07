import { roundKurus } from '@os/cost';
import type { CostMap } from './costs.ts';
import { splitByBp } from './costs.ts';
import type { Id, OrgState, Person } from './types.ts';

export interface Rollup {
  headcount: number;
  annual: number;
  monthlyAvg: number;
  servedHospitals: { hospitalId: Id; share: number; annual: number }[];
}
export interface Summary {
  total: Rollup;
  byDepartment: Map<Id, Rollup>;
  byUnit: Map<Id, Rollup>;
  byPayrollHospital: Map<Id, Rollup>;
  byEffortHospital: Map<Id, { annual: number }>;
}

/** Hastane sırası (state.hospitals); bilinmeyen hastane sona. */
export function hospitalOrder(s: OrgState): (id: Id) => number {
  const idx = new Map(s.hospitals.map((h, i) => [h.id, i]));
  return (id) => idx.get(id) ?? s.hospitals.length;
}

/** Kişinin maliyetinin efora göre bölünmüş hali (en büyük kalan; sıfır paylar atılır). */
export function effortSplit(s: OrgState, person: Person, annual: number): { hospitalId: Id; annual: number }[] {
  const ord = hospitalOrder(s);
  const shares = [...person.effort].sort((a, b) => ord(a.hospitalId) - ord(b.hospitalId));
  const parts = splitByBp(annual, shares.map((e) => e.bp));
  return shares.map((e, i) => ({ hospitalId: e.hospitalId, annual: parts[i]! }));
}

function rollupOf(s: OrgState, costs: CostMap, people: Person[], splits: Map<Id, { hospitalId: Id; annual: number }[]>): Rollup {
  const ord = hospitalOrder(s);
  let annual = 0;
  const perHospital = new Map<Id, number>();
  for (const p of people) {
    annual += costs.get(p.id)!.annual;
    for (const part of splits.get(p.id)!) perHospital.set(part.hospitalId, (perHospital.get(part.hospitalId) ?? 0) + part.annual);
  }
  const rows = [...perHospital.entries()]
    .filter(([, a]) => a > 0)
    .map(([hospitalId, a]) => ({ hospitalId, annual: a }))
    .sort((a, b) => b.annual - a.annual || ord(a.hospitalId) - ord(b.hospitalId));
  const shares = annual > 0 ? splitByBp(10000, rows.map((r) => r.annual)) : [];
  return {
    headcount: people.length,
    annual,
    monthlyAvg: roundKurus(annual / 12),
    servedHospitals: annual > 0 ? rows.map((r, i) => ({ hospitalId: r.hospitalId, share: shares[i]!, annual: r.annual })) : [],
  };
}

/** Maliyeti olan (aktif) kişiler üzerinden toplamlar. Para: kuruş, her bölme tam toplanır. */
export function summarize(s: OrgState, costs: CostMap): Summary {
  const people = s.people.filter((p) => costs.has(p.id));
  const splits = new Map(people.map((p) => [p.id, effortSplit(s, p, costs.get(p.id)!.annual)]));
  const group = (match: (p: Person) => boolean) => rollupOf(s, costs, people.filter(match), splits);

  const byEffortHospital = new Map<Id, { annual: number }>(s.hospitals.map((h) => [h.id, { annual: 0 }]));
  for (const parts of splits.values()) {
    for (const part of parts) {
      const e = byEffortHospital.get(part.hospitalId) ?? { annual: 0 };
      e.annual += part.annual;
      byEffortHospital.set(part.hospitalId, e);
    }
  }

  return {
    total: group(() => true),
    byDepartment: new Map(s.departments.map((d) => [d.id, group((p) => p.departmentId === d.id)])),
    byUnit: new Map(s.units.map((u) => [u.id, group((p) => p.unitId === u.id)])),
    byPayrollHospital: new Map(s.hospitals.map((h) => [h.id, group((p) => p.payrollHospitalId === h.id)])),
    byEffortHospital,
  };
}
