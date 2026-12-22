// Elle dağıtım (2026-12-22; docs/superpowers/specs/2026-12-22-elle-dagitim-design.md): özet şeridi hücresi ve düzenleme formu.
import { activeManualSplit, distributionOf, splitByBp, type CostMap, type EffortShare, type Hospital, type Id, type OrgState } from '@os/domain';
import { formatEffortInput, parseEffortPercent } from '../hospitals/effortInput.ts';

export interface DistributionCell {
  hospital: Hospital;
  /** Dağıtılan (ARGE dahil): "Fatura edilebilir" ile aynı rakam. */
  distributed: number;
  /** Dağıtılanın ARGE kısmı (kurala girmez). */
  rd: number;
  /** ARGE dışı dağıtılan içindeki en büyük en çok üç pay, büyükten küçüğe (eşitlikte hastane sırası). */
  top: { hospital: Hospital; bp: number }[];
  /** İlk üçün dışında kalan pay alan hastane sayısı. */
  more: number;
  manual: boolean;
}

const TOP = 3;

/** ARGE dışı dağıtılanın hedef payları (bp, Σ 10000; hiç dağıtılan yoksa boş). Hastane sırasıyla. */
function targetShares(s: OrgState, costs: CostMap, distributorId: Id): { hospitalId: Id; annual: number; bp: number }[] {
  const d = distributionOf(s, costs, distributorId);
  const out = d.byTarget.reduce((a, x) => a + x.annual, 0);
  if (out <= 0) return [];
  const bps = splitByBp(10000, d.byTarget.map((x) => x.annual));
  return d.byTarget.map((x, i) => ({ ...x, bp: bps[i]! }));
}

/** Her dağıtıcı hastane için bir hücre (hastane sırası). Dağıtıcı yoksa boş. */
export function distributionCells(s: OrgState, costs: CostMap): DistributionCell[] {
  const byId = new Map(s.hospitals.map((h) => [h.id, h]));
  return s.hospitals.filter((h) => h.isDistributor).map((h) => {
    const d = distributionOf(s, costs, h.id);
    const shares = targetShares(s, costs, h.id)
      .filter((x) => x.bp > 0)
      .map((x) => ({ hospital: byId.get(x.hospitalId)!, bp: x.bp }))
      .sort((a, b) => b.bp - a.bp);
    return { hospital: h, distributed: d.distributed, rd: d.rd, top: shares.slice(0, TOP), more: Math.max(0, shares.length - TOP), manual: d.manual };
  });
}

/** Etkin elle dağıtım kuralı olan bir dağıtıcı var mı (rozet). */
export function hasActiveManualSplit(s: OrgState): boolean {
  return s.hospitals.some((h) => activeManualSplit(s, h.id) !== null);
}

export interface SplitRow {
  hospital: Hospital;
  /** Şu anki yıllık tutar (12 ay) bu hedefe. */
  annual: number;
  text: string;
  /** Ayrıştırılamayan metinde null. */
  bp: number | null;
}

/** Düzenleme formu: hedefler dağıtıcı dışı bütün hastaneler (hastane sırası); başlangıç kuraldan, yoksa otomatik paydan. */
export function splitForm(s: OrgState, costs: CostMap, distributorId: Id): SplitRow[] {
  const shares = new Map(targetShares(s, costs, distributorId).map((x) => [x.hospitalId, x]));
  const rule = activeManualSplit(s, distributorId);
  const ruleBp = rule ? new Map(rule.map((e) => [e.hospitalId, e.bp])) : null;
  return [...s.hospitals].sort((a, b) => a.sortOrder - b.sortOrder).filter((h) => h.id !== distributorId).map((h) => {
    const bp = ruleBp ? ruleBp.get(h.id) ?? 0 : shares.get(h.id)?.bp ?? 0;
    return { hospital: h, annual: shares.get(h.id)?.annual ?? 0, text: formatEffortInput(bp), bp };
  });
}

export function setSplitText(rows: readonly SplitRow[], hospitalId: Id, text: string): SplitRow[] {
  return rows.map((r) => (r.hospital.id === hospitalId ? { ...r, text, bp: text.trim() === '' ? 0 : parseEffortPercent(text) } : r));
}

export function splitStatus(rows: readonly SplitRow[]): { sumBp: number; diffBp: number; valid: boolean } {
  const sumBp = rows.reduce((a, r) => a + (r.bp ?? 0), 0);
  return { sumBp, diffBp: sumBp - 10000, valid: sumBp === 10000 && rows.every((r) => r.bp !== null) };
}

/** Kaydedilecek kural: payı olan hedefler, hastane sırasıyla. */
export function toSplit(rows: readonly SplitRow[]): EffortShare[] {
  return rows.filter((r) => (r.bp ?? 0) > 0).map((r) => ({ hospitalId: r.hospital.id, bp: r.bp! }));
}

/**
 * Pencerenin tutar sütunu (2026-12-22, son inceleme I2): paylar açılıştakiyle aynıyken gerçek tutarlar (yuvarlanmış
 * yüzdeden yeniden bölmek kartlardaki rakamlardan kayar); bir pay değişince ARGE dışı dağıtılan yeni paylarla bölünür.
 */
export function splitAmounts(rows: readonly SplitRow[], initial: readonly SplitRow[]): number[] {
  if (rows.every((r, i) => r.bp === initial[i]?.bp)) return rows.map((r) => r.annual);
  const out = initial.reduce((a, r) => a + r.annual, 0);
  const bps = rows.map((r) => r.bp ?? 0);
  return bps.some((b) => b > 0) ? splitByBp(out, bps) : rows.map(() => 0);
}
