import type { CostMap } from './costs.ts';
import { effortSplit, hospitalOrder, rdAnnualOf, rdHospitalId } from './rollup.ts';
import type { Id, OrgState, Person } from './types.ts';

export interface AllocationRow { departmentId: Id; unitId: Id | null; targetHospitalId: Id; annual: number }
export interface Allocation {
  sourceHospitalId: Id;
  total: number;
  retained: number;
  undistributable: number;
  rows: AllocationRow[];
}

export interface AllocationFilter { departmentId?: Id; unitId?: Id }

/** Dağıtımın kapsamı: kaynak hastane kadrosunda, maliyeti olan (etkin) ve filtreye uyan kişi. Senaryoda maliyeti sıfırlanan (çıkış) kişi kapsam dışı: ₺0 'dağıtılamayan' sayılmaz. */
export function inAllocationScope(p: Person, costs: CostMap, sourceHospitalId: Id, filter?: AllocationFilter): boolean {
  if (p.costZeroed || !costs.has(p.id) || p.payrollHospitalId !== sourceHospitalId) return false;
  if (filter?.departmentId !== undefined && p.departmentId !== filter.departmentId) return false;
  return filter?.unitId === undefined || p.unitId === filter.unitId;
}

/**
 * Dağıtılamayan: eforu girilmemiş ya da ARGE dışı eforunun tamamı kaynakta (tek satır, kaynak hastane); ARGE dışı
 * maliyetinin hepsi `undistributable`'a gider. Kural A ile tek satırın payı 10000 − rdBp'dir (ARGE 0 iken eskisi gibi %100).
 * `rdHospitalId` (ARGE hastanesi) verilmişse ARGE %100 ve eforu boş kişi dağıtılamayan değildir: tümü ARGE hastanesine gider.
 */
export function isUndistributable(p: Person, sourceHospitalId: Id, rdHospitalId: Id | null = null): boolean {
  if (p.effort.length === 0) return !(rdHospitalId !== null && p.rdBp >= 10000);
  return p.effort.length === 1 && p.effort[0]!.hospitalId === sourceHospitalId;
}

/**
 * Tek seviyeli maliyet dağıtımı: kaynak hastane kadrosundaki (aktif) kişilerin maliyeti
 * eforlarına göre bölünür (`effortSplit`). Kaynağın kendi payı `retained`; eforu yalnız kaynakta olan (ya da
 * boş) kişinin tümü `undistributable`. total = retained + undistributable + Σrows.
 * ARGE hastanesi varsa (2026-12-10): kişinin ARGE parçası ARGE hastanesi satırına gider (kaynak ARGE hastanesiyse
 * `retained`); dağıtılamayan kişide yalnız ARGE dışı tutar `undistributable` olur.
 */
export function allocate(
  s: OrgState,
  costs: CostMap,
  sourceHospitalId: Id,
  filter?: AllocationFilter,
): Allocation {
  const hOrd = hospitalOrder(s);
  const rdH = rdHospitalId(s);
  const dOrd = new Map(s.departments.map((d, i) => [d.id, i]));
  const uOrd = new Map(s.units.map((u, i) => [u.id, i]));
  let total = 0;
  let retained = 0;
  let undistributable = 0;
  const agg = new Map<string, AllocationRow>();

  for (const p of s.people) {
    const c = costs.get(p.id);
    if (!c || !inAllocationScope(p, costs, sourceHospitalId, filter)) continue;
    total += c.annual;
    const add = (hospitalId: Id, annual: number) => {
      if (hospitalId === sourceHospitalId) {
        retained += annual;
        return;
      }
      if (annual === 0) return;
      const key = `${p.departmentId}\u0000${p.unitId ?? ''}\u0000${hospitalId}`;
      const row = agg.get(key);
      if (row) row.annual += annual;
      else agg.set(key, { departmentId: p.departmentId, unitId: p.unitId, targetHospitalId: hospitalId, annual });
    };
    if (isUndistributable(p, sourceHospitalId, rdH)) {
      const rd = rdH !== null ? rdAnnualOf(c.annual, p.rdBp) : 0;
      undistributable += c.annual - rd;
      if (rd > 0) add(rdH!, rd);
      continue;
    }
    for (const part of effortSplit(s, p, c.annual)) add(part.hospitalId, part.annual);
  }

  const rows = [...agg.values()].sort(
    (a, b) =>
      (dOrd.get(a.departmentId) ?? Infinity) - (dOrd.get(b.departmentId) ?? Infinity) ||
      (a.unitId === null ? -1 : (uOrd.get(a.unitId) ?? Infinity)) - (b.unitId === null ? -1 : (uOrd.get(b.unitId) ?? Infinity)) ||
      hOrd(a.targetHospitalId) - hOrd(b.targetHospitalId),
  );
  return { sourceHospitalId, total, retained, undistributable, rows };
}
