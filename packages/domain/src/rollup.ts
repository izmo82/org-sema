import { roundKurus } from '@os/cost';
import type { CostMap } from './costs.ts';
import { splitByBp } from './costs.ts';
import type { Id, OrgState, Person } from './types.ts';

export interface Rollup {
  headcount: number;
  annual: number;
  monthlyAvg: number;
  /** Kişilerin ARGE payı toplamı (bp); kişi-yıl = rdBp / 10000. */
  rdBp: number;
  /** ARGE'ye ayrılan yıllık maliyet (kuruş). */
  rdAnnual: number;
  servedHospitals: { hospitalId: Id; share: number; annual: number }[];
}
export interface Summary {
  total: Rollup;
  byDepartment: Map<Id, Rollup>;
  byUnit: Map<Id, Rollup>;
  byPayrollHospital: Map<Id, Rollup>;
  byEffortHospital: Map<Id, { annual: number; rdAnnual: number }>;
  /** Maliyeti sıfırlanan kişilerin özgün tutarı, efor payıyla hastaneye bölünmüş (toplamlara dahil değil). */
  zeroedByHospital: Map<Id, number>;
  /** Maliyeti sıfırlanan kişilerin özgün tutarı, kadro hastanesine göre (tamamı kadro hastanesinde; Hastaneler başlığı, 2026-12-14). */
  zeroedByPayrollHospital: Map<Id, number>;
  zeroedTotal: number;
  /** Maliyeti sıfırlanan (senaryoda çıkış) etkin kişi sayısı; kişi sayımlarına dahil kalırlar, ARGE paylarına değil. */
  zeroedCount: number;
}

/** Hastane sırası (state.hospitals); bilinmeyen hastane sona. */
export function hospitalOrder(s: OrgState): (id: Id) => number {
  const idx = new Map(s.hospitals.map((h, i) => [h.id, i]));
  return (id) => idx.get(id) ?? s.hospitals.length;
}

/** Kişinin ARGE maliyeti (kuruş): yıllık maliyet x rdBp / 10000, kuruşa yuvarlanır. */
export function rdAnnualOf(annual: number, rdBp: number): number {
  return roundKurus((annual * rdBp) / 10000);
}

/** ARGE hastanesi: `isRd` işaretli ilk hastane (hastane sırasında); yoksa null. */
export function rdHospitalId(s: OrgState): Id | null {
  return s.hospitals.find((h) => h.isRd === true)?.id ?? null;
}

/**
 * Kişinin maliyetinin hastanelere bölünmüş hali (tek kural; bütün ekranlar buradan okur).
 * ARGE hastanesi yoksa ya da kişinin ARGE'si 0 ise: efor paylarıyla (en büyük kalan, hastane sırası).
 * ARGE hastanesi varsa ve rdBp > 0 ise (2026-12-10): ARGE tutarı (`rdAnnualOf`) ARGE hastanesine, kalan efor paylarıyla;
 * efor ARGE hastanesini de içeriyorsa iki parça tek satırda toplanır; sıfır parçalar atılır; sonuç hastane sırasında.
 * Her iki durumda da parçaların toplamı tam `annual` (efor boş ve ARGE < %100 ise yalnız ARGE parçası; eski davranışla aynı boşluk).
 */
export function effortSplit(s: OrgState, person: Person, annual: number): { hospitalId: Id; annual: number }[] {
  const ord = hospitalOrder(s);
  // ARGE'si olup hastane eforu boş kişi (ARGE %100): ARGE dışı kalan (ya da ARGE hastanesi yoksa tümü) kadro hastanesine;
  // kişi hastane rakamlarından kaybolmaz, parçalar toplamı yine tam `annual` (son inceleme C1).
  const own = [...person.effort].sort((a, b) => ord(a.hospitalId) - ord(b.hospitalId));
  const shares = own.length === 0 && person.rdBp > 0 ? [{ hospitalId: person.payrollHospitalId, bp: 10000 }] : own;
  const rdH = person.rdBp > 0 ? rdHospitalId(s) : null;
  if (rdH === null) {
    const parts = splitByBp(annual, shares.map((e) => e.bp));
    return shares.map((e, i) => ({ hospitalId: e.hospitalId, annual: parts[i]! }));
  }
  const rd = rdAnnualOf(annual, person.rdBp);
  const parts = splitByBp(annual - rd, shares.map((e) => e.bp));
  const byHospital = new Map<Id, number>();
  shares.forEach((e, i) => byHospital.set(e.hospitalId, (byHospital.get(e.hospitalId) ?? 0) + parts[i]!));
  byHospital.set(rdH, (byHospital.get(rdH) ?? 0) + rd);
  return [...byHospital.entries()]
    .filter(([, a]) => a !== 0)
    .sort(([a], [b]) => ord(a) - ord(b))
    .map(([hospitalId, a]) => ({ hospitalId, annual: a }));
}

function rollupOf(s: OrgState, costs: CostMap, people: Person[], splits: Map<Id, { hospitalId: Id; annual: number }[]>): Rollup {
  const ord = hospitalOrder(s);
  let annual = 0;
  let rdBp = 0;
  let rdAnnual = 0;
  const perHospital = new Map<Id, number>();
  for (const p of people) {
    const cost = costs.get(p.id)!.annual;
    annual += cost;
    // Senaryoda çıkış (maliyeti sıfırlanan): ARGE payı da 0 (kişi-yıl ve pay hesabına girmez)
    const rd = p.costZeroed ? 0 : p.rdBp;
    rdBp += rd;
    rdAnnual += rdAnnualOf(cost, rd);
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
    rdBp,
    rdAnnual,
    servedHospitals: annual > 0 ? rows.map((r, i) => ({ hospitalId: r.hospitalId, share: shares[i]!, annual: r.annual })) : [],
  };
}

/** Maliyeti olan (aktif) kişiler üzerinden toplamlar. Para: kuruş, her bölme tam toplanır. */
export function summarize(s: OrgState, costs: CostMap, zeroed?: CostMap): Summary {
  const people = s.people.filter((p) => costs.has(p.id));
  const splits = new Map(people.map((p) => [p.id, effortSplit(s, p, costs.get(p.id)!.annual)]));
  const group = (match: (p: Person) => boolean) => rollupOf(s, costs, people.filter(match), splits);

  const byEffortHospital = new Map<Id, { annual: number; rdAnnual: number }>(
    s.hospitals.map((h) => [h.id, { annual: 0, rdAnnual: 0 }]),
  );
  const rdH = rdHospitalId(s);
  for (const p of people) {
    for (const part of splits.get(p.id)!) {
      const e = byEffortHospital.get(part.hospitalId) ?? { annual: 0, rdAnnual: 0 };
      e.annual += part.annual;
      byEffortHospital.set(part.hospitalId, e);
    }
    const rdAmount = rdAnnualOf(costs.get(p.id)!.annual, p.rdBp);
    // ARGE hastanesi varsa kişinin ARGE tutarının tamamı orada (effortSplit kuralıyla aynı).
    if (rdH !== null) {
      if (rdAmount > 0) {
        const e = byEffortHospital.get(rdH) ?? { annual: 0, rdAnnual: 0 };
        e.rdAnnual += rdAmount;
        byEffortHospital.set(rdH, e);
      }
      continue;
    }
    // ARGE hastanesi yoksa: kişinin ARGE tutarı aynı efor paylarıyla (aynı sıra, en büyük kalan) bölünür; toplam tam tutar.
    for (const part of effortSplit(s, p, rdAmount)) {
      const e = byEffortHospital.get(part.hospitalId) ?? { annual: 0, rdAnnual: 0 };
      e.rdAnnual += part.annual;
      byEffortHospital.set(part.hospitalId, e);
    }
  }

  const zeroedByHospital = new Map<Id, number>();
  const zeroedByPayrollHospital = new Map<Id, number>();
  let zeroedTotal = 0;
  let zeroedCount = 0;
  if (zeroed) {
    for (const p of s.people) {
      const z = zeroed.get(p.id);
      if (!p.active || !p.costZeroed || !z) continue;
      zeroedTotal += z.annual;
      zeroedCount += 1;
      zeroedByPayrollHospital.set(p.payrollHospitalId, (zeroedByPayrollHospital.get(p.payrollHospitalId) ?? 0) + z.annual);
      for (const part of effortSplit(s, p, z.annual)) zeroedByHospital.set(part.hospitalId, (zeroedByHospital.get(part.hospitalId) ?? 0) + part.annual);
    }
  }

  return {
    total: group(() => true),
    byDepartment: new Map(s.departments.map((d) => [d.id, group((p) => p.departmentId === d.id)])),
    byUnit: new Map(s.units.map((u) => [u.id, group((p) => p.unitId === u.id)])),
    byPayrollHospital: new Map(s.hospitals.map((h) => [h.id, group((p) => p.payrollHospitalId === h.id)])),
    byEffortHospital,
    zeroedByHospital,
    zeroedByPayrollHospital,
    zeroedTotal,
    zeroedCount,
  };
}
