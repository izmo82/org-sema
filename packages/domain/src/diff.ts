import type { Summary } from './rollup.ts';
import type { Id } from './types.ts';

export interface Delta { before: number; after: number; diff: number }
export interface SummaryDiff {
  total: Delta;
  headcount: Delta;
  byDepartment: Map<Id, Delta>;
  byPayrollHospital: Map<Id, Delta>;
}

const delta = (before: number, after: number): Delta => ({ before, after, diff: after - before });

function diffMaps(a: Summary['byDepartment'], b: Summary['byDepartment']): Map<Id, Delta> {
  const out = new Map<Id, Delta>();
  for (const k of [...a.keys(), ...[...b.keys()].filter((k) => !a.has(k))]) {
    out.set(k, delta(a.get(k)?.annual ?? 0, b.get(k)?.annual ?? 0));
  }
  return out;
}

/** a (önce) -> b (sonra). Anahtarlar iki tarafın birleşimi; eksik taraf 0. */
export function diffSummaries(a: Summary, b: Summary): SummaryDiff {
  return {
    total: delta(a.total.annual, b.total.annual),
    headcount: delta(a.total.headcount, b.total.headcount),
    byDepartment: diffMaps(a.byDepartment, b.byDepartment),
    byPayrollHospital: diffMaps(a.byPayrollHospital, b.byPayrollHospital),
  };
}
