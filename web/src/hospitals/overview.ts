/**
 * Hastane özeti matrisi (saf): kadro yeri (satır) × hizmet verilen hastane (sütun). Hücre, o kadrodaki aktif kişilerin
 * o hastaneye düşen yıllık maliyet payları toplamıdır (`effortSplit`, kuruş kaybı yok). Satır toplamı kadro maliyeti
 * (`byPayrollHospital`), sütun toplamı efor payı maliyeti (`byEffortHospital`) ile birebir aynıdır. Bütün hastaneler satır
 * ve sütun olarak görünür (filtresiz); bordro parametresi yoksa tutarlar null, kişi sayıları yine dolu.
 * ARGE payı: hizmet verilen hastane başına kişilerin ARGE maliyeti (`rdAnnualOf`), `summarize` byEffortHospital.rdAnnual ile
 * birebir: ARGE hastanesi işaretli değilse aynı efor paylarıyla bölünür; işaretliyse tamamı ARGE hastanesinde (Kural B,
 * 2026-12-10). ARGE hastanesi varken kişinin ARGE parçası (`effortSplit`) eforu orada olmasa da ARGE hastanesi hücresine ve
 * sütununa girer; o hücrede/sütunda kişi sayısına da katılır (eforu > 0 ya da ARGE'si > 0). Hücre, satır ve sütun tutarları
 * her durumda `summarize` byPayrollHospital / byEffortHospital ile birebir aynıdır.
 * Sıfırlanan maliyet (senaryoda çıkış): bayraklı kişilerin özgün tutarı efor paylarıyla hastaneye bölünür; toplamlara girmez
 * (bayraklı kişi 0 maliyetle sayılır, kişi sayıları değişmez). Kimse sıfırlanmadıysa `zeroed` null.
 */
import { activeManualSplit, effortOnlySplit, effortSplit, hospitalOrder, rdAnnualOf, rdHospitalId, type CostMap, type Hospital, type Id, type OrgState, type Person } from '@os/domain';

export const cellKey = (payrollId: Id, servedId: Id): string => `${payrollId}|${servedId}`;

export interface Tally { annual: number | null; people: number }

export interface OverviewMatrix {
  /** Satır ve sütun sırası (hastane sırası). */
  hospitals: Hospital[];
  /** `cellKey(kadro, hizmet)`; people = o kadrodan o hastanede eforu > 0 olan (ARGE hastanesinde: ya da ARGE'si > 0) kişi. */
  cells: Map<string, Tally>;
  /** Kadro yeri: kadrodaki aktif kişi sayısı ve kadro maliyeti. */
  row: Map<Id, Tally>;
  /** Hizmet verilen hastane: eforu > 0 olan (ARGE hastanesinde: ya da ARGE'si > 0) kişi sayısı ve efor payı maliyeti. */
  col: Map<Id, Tally>;
  total: Tally;
  /** Hizmet verilen hastanenin ARGE payı (kuruş); parametre yoksa null. */
  rd: Map<Id, number | null>;
  /** ARGE maliyeti toplamı; parametre yoksa null. */
  rdTotal: number | null;
  /** Etkin kişilerin ARGE payları toplamı (bp); 0 ise ARGE satırı gösterilmez. */
  rdBp: number;
  /** ARGE hastanesi (`isRd`); yoksa null (ARGE payı efora göre bölünür). */
  rdHospitalId: Id | null;
  /** Sıfırlanan maliyet: hastane başına tutar (efor bölüşümü), toplam ve kişi sayısı; sıfırlanan yoksa null. */
  zeroed: { byHospital: Map<Id, number>; total: number; people: number } | null;
}

const zero = (money: boolean): Tally => ({ annual: money ? 0 : null, people: 0 });

export function buildOverview(s: OrgState, costs: CostMap | null, zeroedCostMap: CostMap | null = null): OverviewMatrix {
  const ord = hospitalOrder(s);
  const hospitals = [...s.hospitals].sort((a, b) => ord(a.id) - ord(b.id));
  const money = costs !== null;
  const cells = new Map<string, Tally>();
  const row = new Map<Id, Tally>();
  const col = new Map<Id, Tally>();
  const rd = new Map<Id, number | null>();
  let rdTotal: number | null = money ? 0 : null;
  let rdBp = 0;
  for (const r of hospitals) {
    row.set(r.id, zero(money));
    col.set(r.id, zero(money));
    rd.set(r.id, money ? 0 : null);
    for (const c of hospitals) cells.set(cellKey(r.id, c.id), zero(money));
  }
  const total = zero(money);
  const zByHospital = new Map<Id, number>();
  let zTotal = 0;
  let zPeople = 0;
  const add = (t: Tally | undefined, annual: number | null, people: number) => {
    if (!t) return;
    t.people += people;
    if (t.annual !== null && annual !== null) t.annual += annual;
  };
  const rdH = rdHospitalId(s);
  for (const p of s.people) {
    if (!p.active) continue;
    const annual = costs ? costs.get(p.id)?.annual ?? 0 : null;
    add(row.get(p.payrollHospitalId), annual, 1);
    add(total, annual, 1);
    // Kişinin hizmet verdiği hastaneler (eforu > 0; ARGE hastanesi varsa ve ARGE'si > 0 ise o da) ve oraya düşen tutar
    // (`effortSplit`: ARGE parçası dahil, toplamı tam yıllık tutar).
    const served = servedBy(s, p, rdH);
    // ARGE hastanesi yokken ARGE %100 ve eforu boş kişi: kadro hastanesinde (effortSplit ile aynı; son inceleme C1)
    if (rdH === null && p.rdBp > 0 && served.size === 0) served.add(p.payrollHospitalId);
    const split = annual === null ? null : new Map(effortSplit(s, p, annual).map((x) => [x.hospitalId, x.annual]));
    for (const h of served) {
      const part = split === null ? null : split.get(h) ?? 0;
      add(col.get(h), part, 1);
      add(cells.get(cellKey(p.payrollHospitalId, h)), part, 1);
    }
    if (p.costZeroed && costs !== null) {
      const z = zeroedCostMap?.get(p.id);
      if (z) {
        zPeople += 1;
        zTotal += z.annual;
        for (const part of effortSplit(s, p, z.annual)) zByHospital.set(part.hospitalId, (zByHospital.get(part.hospitalId) ?? 0) + part.annual);
      }
    }
    // Senaryoda çıkış: ARGE payı da 0 (maliyeti zaten 0)
    rdBp += p.costZeroed ? 0 : p.rdBp;
    if (annual !== null && p.rdBp > 0) {
      const rdAnnual = rdAnnualOf(annual, p.rdBp);
      rdTotal = (rdTotal ?? 0) + rdAnnual;
      // ARGE hastanesi varsa tamamı orada (summarize ile aynı); yoksa efor paylarıyla (ARGE elle dağıtım kuralına girmez)
      const parts = rdH !== null ? [{ hospitalId: rdH, annual: rdAnnual }] : effortOnlySplit(s, p, rdAnnual);
      for (const part of parts) {
        const v = rd.get(part.hospitalId);
        if (v !== undefined && v !== null) rd.set(part.hospitalId, v + part.annual);
      }
    }
  }
  const zeroed = zPeople > 0 ? { byHospital: zByHospital, total: zTotal, people: zPeople } : null;
  return { hospitals, cells, row, col, total, rd, rdTotal, rdBp, rdHospitalId: rdH, zeroed };
}

export interface OverviewDelta { cells: Map<string, number>; row: Map<Id, number>; col: Map<Id, number>; total: number }

/** Senaryo − canlı; iki tarafta da tutar yoksa null. Sıfır farklar haritaya yazılmaz. */
export function overviewDelta(live: OverviewMatrix, view: OverviewMatrix): OverviewDelta | null {
  if (live.total.annual === null || view.total.annual === null) return null;
  const diff = <K>(a: Map<K, Tally>, b: Map<K, Tally>): Map<K, number> => {
    const out = new Map<K, number>();
    for (const k of new Set([...a.keys(), ...b.keys()])) {
      const d = (b.get(k)?.annual ?? 0) - (a.get(k)?.annual ?? 0);
      if (d !== 0) out.set(k, d);
    }
    return out;
  };
  return { cells: diff(live.cells, view.cells), row: diff(live.row, view.row), col: diff(live.col, view.col), total: view.total.annual - live.total.annual };
}

export type OverviewPick =
  | { kind: 'cell'; payrollId: Id; servedId: Id }
  | { kind: 'row'; payrollId: Id }
  | { kind: 'col'; servedId: Id }
  | null;

/** Kişi bu hastaneye hizmet veriyor mu: eforu > 0, ya da hastane ARGE hastanesi ve kişinin ARGE'si > 0. */
const serves = (p: Person, h: Id, rdH: Id | null) => p.effort.some((e) => e.hospitalId === h && e.bp > 0) || (rdH !== null && h === rdH && p.rdBp > 0);

/** Kural etkinken tutarı hesaplamak için kullanılan yer tutucu yıllık tutar (yalnız hangi hedefe pay düştüğü sorulur). */
const PROBE_ANNUAL = 100_000_000;

/**
 * Kişinin hizmet verdiği hastaneler: eforu > 0 olanlar, ARGE'si > 0 ise ARGE hastanesi; kadro hastanesinde elle dağıtım
 * kuralı etkinse kuralın bu kişiden pay aktardığı hedefler de (2026-12-22, son inceleme C1: tutar kaybolmasın).
 */
function servedBy(s: OrgState, p: Person, rdH: Id | null): Set<Id> {
  const served = new Set(p.effort.filter((e) => e.bp > 0).map((e) => e.hospitalId));
  if (rdH !== null && p.rdBp > 0) served.add(rdH);
  if (activeManualSplit(s, p.payrollHospitalId) !== null) {
    for (const x of effortSplit(s, p, PROBE_ANNUAL)) if (x.annual > 0) served.add(x.hospitalId);
  }
  return served;
}

/**
 * Matris seçimine uyan kişi. `rdH` (ARGE hastanesi) verilirse o sütunda ARGE'li kişiler de sayılır (matris sayımıyla aynı).
 * `s` verilirse elle dağıtım kuralının pay aktardığı hedefler de sayılır (matris sayımıyla aynı).
 */
export function matchesPick(p: Person, pick: OverviewPick, rdH: Id | null = null, s?: OrgState): boolean {
  if (!pick) return true;
  if (pick.kind === 'row') return p.payrollHospitalId === pick.payrollId;
  const has = (h: Id) => (s ? servedBy(s, p, rdH).has(h) : serves(p, h, rdH));
  if (pick.kind === 'col') return has(pick.servedId);
  return p.payrollHospitalId === pick.payrollId && has(pick.servedId);
}
