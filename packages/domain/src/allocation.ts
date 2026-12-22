import type { CostMap } from './costs.ts';
import { activeManualSplit, effortSplit, hospitalOrder, rdAnnualOf, rdHospitalId, splitPartsOf } from './rollup.ts';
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

/** Birden çok kaynaklı dağıtım: kaynaklar hastane sırasıyla; satırlar (departman, birim, hedef) başına toplanmış. */
export interface MultiAllocation {
  sourceHospitalIds: Id[];
  total: number;
  retained: number;
  undistributable: number;
  rows: AllocationRow[];
}

/**
 * Çoklu kaynak (2026-12-14): her kaynak `allocate` ile ayrı hesaplanır ve toplanır. Seçili kaynaklar arasındaki paylar
 * da dağıtılan sayılır (A'nın B'ye payı B satırında: A, B'ye fatura keser). Bilinmeyen ve yinelenen kimlikler düşer.
 * Tek kaynakta sonuç `allocate` ile birebir aynıdır.
 */
export function allocateMany(s: OrgState, costs: CostMap, sourceHospitalIds: readonly Id[], filter?: AllocationFilter): MultiAllocation {
  const known = new Set(s.hospitals.map((h) => h.id));
  const ids = [...new Set(sourceHospitalIds)].filter((id) => known.has(id));
  const hOrd = hospitalOrder(s);
  ids.sort((a, b) => hOrd(a) - hOrd(b));
  if (ids.length === 1) {
    const a = allocate(s, costs, ids[0]!, filter);
    return { sourceHospitalIds: ids, total: a.total, retained: a.retained, undistributable: a.undistributable, rows: a.rows };
  }
  const dOrd = new Map(s.departments.map((d, i) => [d.id, i]));
  const uOrd = new Map(s.units.map((u, i) => [u.id, i]));
  let total = 0;
  let retained = 0;
  let undistributable = 0;
  const agg = new Map<string, AllocationRow>();
  for (const id of ids) {
    const a = allocate(s, costs, id, filter);
    total += a.total;
    retained += a.retained;
    undistributable += a.undistributable;
    for (const r of a.rows) {
      const key = `${r.departmentId}\u0000${r.unitId ?? ''}\u0000${r.targetHospitalId}`;
      const row = agg.get(key);
      if (row) row.annual += r.annual;
      else agg.set(key, { ...r });
    }
  }
  const rows = [...agg.values()].sort(
    (a, b) =>
      (dOrd.get(a.departmentId) ?? Infinity) - (dOrd.get(b.departmentId) ?? Infinity) ||
      (a.unitId === null ? -1 : (uOrd.get(a.unitId) ?? Infinity)) - (b.unitId === null ? -1 : (uOrd.get(b.unitId) ?? Infinity)) ||
      hOrd(a.targetHospitalId) - hOrd(b.targetHospitalId),
  );
  return { sourceHospitalIds: ids, total, retained, undistributable, rows };
}

/** Dağıtım matrisinin hedef sütunları: tek kaynakta kaynak dışındaki hastaneler, aksi hâlde bütün hastaneler (durum sırasıyla). */
export function allocationTargets(s: OrgState, sourceHospitalIds: readonly Id[]): OrgState['hospitals'] {
  const ids = new Set(sourceHospitalIds);
  if (ids.size !== 1) return s.hospitals;
  return s.hospitals.filter((h) => !ids.has(h.id));
}

/**
 * Fatura tutarları (Hastaneler ekranı, 2026-12-14): her dağıtıcı hastane tek kaynak olarak dağıtılır (filtresiz).
 * `billable`: dağıtıcının diğer hastanelere düşen toplamı (= Dağıtım ekranında "Dağıtılan"); yalnız dağıtıcılar.
 * `incoming`: dağıtıcılardan hastaneye düşen tutarların toplamı (dağıtıcı başka dağıtıcıdan pay alabilir).
 */
export function invoiceTotals(s: OrgState, costs: CostMap): { billable: Map<Id, number>; incoming: Map<Id, number> } {
  const billable = new Map<Id, number>();
  const incoming = new Map<Id, number>();
  for (const h of s.hospitals) {
    if (!h.isDistributor) continue;
    let sum = 0;
    for (const r of allocate(s, costs, h.id).rows) {
      sum += r.annual;
      incoming.set(r.targetHospitalId, (incoming.get(r.targetHospitalId) ?? 0) + r.annual);
    }
    billable.set(h.id, sum);
  }
  return { billable, incoming };
}

/** Bir dağıtıcının dağıtım özeti (özet şeridi, 2026-12-22). */
export interface Distribution {
  /** Dağıtılan toplam: `allocate(...).rows` toplamı (Maliyet dağıtımı "Dağıtılan" ve hastane kartı "Fatura edilebilir" ile aynı). */
  distributed: number;
  /** Dağıtılanın ARGE parçası (kurala girmez) = distributed − Σ byTarget. */
  rd: number;
  /** ARGE dışı dağıtılan, hedef başına (hastane sırası, sıfırlar yok): elle dağıtım kuralının konusu. */
  byTarget: { hospitalId: Id; annual: number }[];
  /** Elle dağıtım kuralı etkin mi. */
  manual: boolean;
}

/**
 * Dağıtıcının dağıtılanı ve ARGE dışı kısmın hedeflere dağılımı. ARGE hastanesi yokken ve kural yokken kişi başı ±1
 * kuruşluk yuvarlama farkı `rd`'de kalır (ARGE eforla bölünürken tutar tek parça bölünür); toplam her zaman tam.
 */
export function distributionOf(s: OrgState, costs: CostMap, distributorId: Id, filter?: AllocationFilter): Distribution {
  const a = allocate(s, costs, distributorId, filter);
  const distributed = a.rows.reduce((x, r) => x + r.annual, 0);
  const rdH = rdHospitalId(s);
  const by = new Map<Id, number>();
  for (const p of s.people) {
    const c = costs.get(p.id);
    if (!c || !inAllocationScope(p, costs, distributorId, filter) || isUndistributable(p, distributorId, rdH)) continue;
    for (const [h, x] of splitPartsOf(s, p, c.annual).rest) if (h !== distributorId && x !== 0) by.set(h, (by.get(h) ?? 0) + x);
  }
  const ord = hospitalOrder(s);
  const byTarget = [...by.entries()].sort(([x], [y]) => ord(x) - ord(y)).map(([hospitalId, annual]) => ({ hospitalId, annual }));
  return { distributed, rd: distributed - byTarget.reduce((x, t) => x + t.annual, 0), byTarget, manual: activeManualSplit(s, distributorId) !== null };
}
