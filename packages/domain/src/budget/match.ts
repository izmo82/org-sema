import type { Id } from '../types.ts';
import type { AmountSource, BudgetKind } from './types.ts';

/**
 * Ad katlama (web `foldTr` ile aynı kural, domain'e bağımsız kopya):
 * kırp, tek boşluk, küçük harf (tr), aksan sil, ı/İ/I → i. "IŞIK İlker" → "isik ilker".
 */
export function normName(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Yeniden yüklemede aynı kalemi bulan anahtar; hastane boşsa ayrı bir değer olarak girer. */
export function matchKey(x: {
  kind: BudgetKind; hospitalId: Id | null; subLabel: string | null; sheetGroup: string; costCenter: string; name: string;
}): string {
  return [x.kind, x.hospitalId ?? '', x.subLabel ?? '', x.sheetGroup, x.costCenter, x.name]
    .map((p) => normName(p))
    .join('|');
}

export interface Existing {
  id: Id;
  key: string;
  /** Yıllık TL, kuruş. */
  annual: number;
  /** `sourceSignature` (fiyat, adet, para birimi). */
  signature: string;
  /** Açıklayıcı alanların kararlı birleşimi; çağıran üretir. */
  descriptor: string;
  amountSource: AmountSource;
  hasEdits: boolean;
}

export interface Incoming {
  tempId: string;
  key: string;
  annual: number;
  signature: string;
  descriptor: string;
}

export interface ReimportPlan {
  added: string[];
  changed: { tempId: string; id: Id; signatureChanged: boolean }[];
  unchanged: { tempId: string; id: Id }[];
  removed: { id: Id; hasEdits: boolean }[];
  ambiguous: { tempId: string; candidates: Id[] }[];
}

type Outcome =
  | { t: 'match'; id: Id }
  | { t: 'added' }
  | { t: 'ambiguous'; candidates: Id[] };

/**
 * Yeniden yükleme planı. Öncelik: elle eşleme, belirsiz cevabı, otomatik eşleşme.
 * Geçersiz (bilinmeyen ya da alınmış kimlik) elle eşleme/cevap yok sayılır.
 * Otomatik kural (karar 11): tek aday eşleşir; çok adayda önce birebir ikiz (`annual`, `signature`, `descriptor` üçü de
 * gelenle eşit) varsa soru sorulmaz, ikizlerden `existing` sırasındaki ilk boş olan eşleşir (n gelen ikiz ↔ n mevcut ikiz
 * sırayla bire bir; `existing` KAYNAK SIRASINDA verilmelidir: ilk yüklemedeki dosya sırası, bkz. `loadBudget`
 * `order by ... seq`). İkiz yoksa en yakın, ikinci en yakından
 * en az %10 yakınsa (d1·10 ≤ d2·9, d1 < d2) ve sonraki bir gelene kesin daha yakın değilse eşleşir; değilse belirsiz.
 * Belirsiz kalemin adayları yalnız hâlâ eşleşmemiş mevcutlardır; mevcutlar belirsizi bekleyen olarak da `removed` listesinde kalır
 * (çağıran cevap geldikten sonra yeniden planlar).
 */
export function planReimport(
  existing: Existing[],
  incoming: Incoming[],
  manualPairs: Record<string, Id>,
  ambiguousAnswers: Record<string, Id | 'new'>,
): ReimportPlan {
  const exById = new Map(existing.map((e) => [e.id, e]));
  const taken = new Set<Id>();
  const outcome = new Map<string, Outcome>();
  const has = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

  // 1) Elle eşleme.
  for (const inc of incoming) {
    if (!has(manualPairs, inc.tempId)) continue;
    const id = manualPairs[inc.tempId]!;
    if (exById.has(id) && !taken.has(id)) {
      taken.add(id);
      outcome.set(inc.tempId, { t: 'match', id });
    }
  }
  // 2) Belirsiz cevapları.
  for (const inc of incoming) {
    if (outcome.has(inc.tempId) || !has(ambiguousAnswers, inc.tempId)) continue;
    const ans = ambiguousAnswers[inc.tempId]!;
    if (ans === 'new') {
      outcome.set(inc.tempId, { t: 'added' });
    } else if (exById.has(ans) && !taken.has(ans)) {
      taken.add(ans);
      outcome.set(inc.tempId, { t: 'match', id: ans });
    }
  }
  // 3) Otomatik eşleşme: anahtar grubu başına.
  const groups = new Map<string, Incoming[]>();
  for (const inc of incoming) {
    if (outcome.has(inc.tempId)) continue;
    const g = groups.get(inc.key);
    if (g) g.push(inc);
    else groups.set(inc.key, [inc]);
  }
  for (const [key, group] of groups) {
    const pool = existing.filter((e) => e.key === key && !taken.has(e.id));
    const free = (): Existing[] => pool.filter((e) => !taken.has(e.id));
    group.forEach((inc, i) => {
      const cands = free();
      if (cands.length === 0) {
        outcome.set(inc.tempId, { t: 'added' });
        return;
      }
      if (cands.length === 1) {
        taken.add(cands[0]!.id);
        outcome.set(inc.tempId, { t: 'match', id: cands[0]!.id });
        return;
      }
      // Birebir ikiz: imza ve açıklayıcı alan eşit; tutar da eşit ya da (kur değişimi) hem mevcutlarda hem gelenlerde
      // tutarı birbirine eşit ikiz kardeşler var (mevcut tutar eski kurda olabilir). Soru yok; ilk boş ikiz eşleşir.
      const sameKind = (a: { annual: number; signature: string; descriptor: string }, b: { annual: number; signature: string; descriptor: string }) =>
        a.annual === b.annual && a.signature === b.signature && a.descriptor === b.descriptor;
      const incHasSibling = group.some((o) => o !== inc && sameKind(o, inc));
      const twin = cands.find((e) => e.signature === inc.signature && e.descriptor === inc.descriptor
        && (e.annual === inc.annual || (incHasSibling && cands.some((o) => o !== e && sameKind(o, e)))));
      if (twin) {
        taken.add(twin.id);
        outcome.set(inc.tempId, { t: 'match', id: twin.id });
        return;
      }
      const ranked = cands
        .map((e) => ({ e, d: Math.abs(e.annual - inc.annual) }))
        .sort((a, b) => a.d - b.d);
      const d1 = ranked[0]!.d;
      const d2 = ranked[1]!.d;
      const best = ranked[0]!.e;
      const clear = d1 < d2 && d1 * 10 <= d2 * 9;
      const laterCloser = group.slice(i + 1).some((later) => Math.abs(later.annual - best.annual) < d1);
      if (clear && !laterCloser) {
        taken.add(best.id);
        outcome.set(inc.tempId, { t: 'match', id: best.id });
      } else {
        outcome.set(inc.tempId, { t: 'ambiguous', candidates: cands.map((e) => e.id) });
      }
    });
  }

  const plan: ReimportPlan = { added: [], changed: [], unchanged: [], removed: [], ambiguous: [] };
  for (const inc of incoming) {
    const o = outcome.get(inc.tempId) ?? { t: 'added' as const };
    if (o.t === 'added') {
      plan.added.push(inc.tempId);
    } else if (o.t === 'ambiguous') {
      // Sonradan tüketilen adaylar düşer; hiç aday kalmadıysa yeni kalemdir.
      const candidates = o.candidates.filter((id) => !taken.has(id));
      if (candidates.length === 0) plan.added.push(inc.tempId);
      else plan.ambiguous.push({ tempId: inc.tempId, candidates });
    } else {
      const e = exById.get(o.id)!;
      const signatureChanged = e.signature !== inc.signature;
      if (signatureChanged || e.annual !== inc.annual || e.descriptor !== inc.descriptor) {
        plan.changed.push({ tempId: inc.tempId, id: o.id, signatureChanged });
      } else {
        plan.unchanged.push({ tempId: inc.tempId, id: o.id });
      }
    }
  }
  for (const e of existing) {
    if (!taken.has(e.id)) plan.removed.push({ id: e.id, hasEdits: e.hasEdits });
  }
  return plan;
}

/** Önceki tutar kararı yeni sürümde korunur mu: `computed` dışı ve kaynak imzası aynı ise. */
export function keepDecision(prev: AmountSource, signatureChanged: boolean): boolean {
  return prev !== 'computed' && !signatureChanged;
}
