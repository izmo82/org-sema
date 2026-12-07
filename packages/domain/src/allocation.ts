import type { CostMap } from './costs.ts';
import { effortSplit, hospitalOrder } from './rollup.ts';
import type { Id, OrgState } from './types.ts';

export interface AllocationRow { departmentId: Id; unitId: Id | null; targetHospitalId: Id; annual: number }
export interface Allocation {
  sourceHospitalId: Id;
  total: number;
  retained: number;
  undistributable: number;
  rows: AllocationRow[];
}

/**
 * Tek seviyeli maliyet dağıtımı: kaynak hastane kadrosundaki (aktif) kişilerin maliyeti
 * eforlarına göre bölünür. Kaynağın kendi payı `retained`; eforu yalnız kaynakta olan (ya da
 * boş) kişinin tümü `undistributable`. total = retained + undistributable + Σrows.
 */
export function allocate(
  s: OrgState,
  costs: CostMap,
  sourceHospitalId: Id,
  filter?: { departmentId?: Id; unitId?: Id },
): Allocation {
  const hOrd = hospitalOrder(s);
  const dOrd = new Map(s.departments.map((d, i) => [d.id, i]));
  const uOrd = new Map(s.units.map((u, i) => [u.id, i]));
  let total = 0;
  let retained = 0;
  let undistributable = 0;
  const agg = new Map<string, AllocationRow>();

  for (const p of s.people) {
    const c = costs.get(p.id);
    if (!c || p.payrollHospitalId !== sourceHospitalId) continue;
    if (filter?.departmentId !== undefined && p.departmentId !== filter.departmentId) continue;
    if (filter?.unitId !== undefined && p.unitId !== filter.unitId) continue;
    total += c.annual;
    const onlySource = p.effort.length === 0 || (p.effort.length === 1 && p.effort[0]!.hospitalId === sourceHospitalId && p.effort[0]!.bp === 10000);
    if (onlySource) {
      undistributable += c.annual;
      continue;
    }
    for (const part of effortSplit(s, p, c.annual)) {
      if (part.hospitalId === sourceHospitalId) {
        retained += part.annual;
        continue;
      }
      if (part.annual === 0) continue;
      const key = `${p.departmentId}\u0000${p.unitId ?? ''}\u0000${part.hospitalId}`;
      const row = agg.get(key);
      if (row) row.annual += part.annual;
      else agg.set(key, { departmentId: p.departmentId, unitId: p.unitId, targetHospitalId: part.hospitalId, annual: part.annual });
    }
  }

  const rows = [...agg.values()].sort(
    (a, b) =>
      (dOrd.get(a.departmentId) ?? Infinity) - (dOrd.get(b.departmentId) ?? Infinity) ||
      (a.unitId === null ? -1 : (uOrd.get(a.unitId) ?? Infinity)) - (b.unitId === null ? -1 : (uOrd.get(b.unitId) ?? Infinity)) ||
      hOrd(a.targetHospitalId) - hOrd(b.targetHospitalId),
  );
  return { sourceHospitalId, total, retained, undistributable, rows };
}
