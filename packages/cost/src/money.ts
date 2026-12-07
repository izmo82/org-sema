// Para kuruş cinsinden tamsayıdır. Oranlar milyonda bir (mikro) tamsayıya çevrilerek
// çarpılır; böylece 0,2075 gibi oranlarda kayan nokta yarım-kuruş hatası oluşmaz.

/** Kuruşa yuvarlama: Math.round, yarım yukarı. */
export const roundKurus = (x: number): number => Math.round(x);

/** Oran ölçeği: oranlar en çok 6 ondalık basamak taşır (0,00759 → 7_590). */
export const RATE_SCALE = 1_000_000;

/** Oran 6 ondalık basamakla tam ifade edilebiliyor mu? */
export function isMicroRate(rate: number): boolean {
  if (!Number.isFinite(rate)) return false;
  const scaled = rate * RATE_SCALE;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

/** Oranı mikro tamsayıya çevirir; [0, max] dışı ya da 6 basamaktan ince oran RangeError. */
export function toMicro(rate: number, max = 1): number {
  if (!Number.isFinite(rate) || rate < 0 || rate > max || !isMicroRate(rate)) {
    throw new RangeError('Geçersiz oran parametresi');
  }
  return Math.round(rate * RATE_SCALE);
}

export function assertKurus(x: number): void {
  if (!Number.isSafeInteger(x) || x < 0) throw new RangeError('Tutar negatif olmayan tamsayı kuruş olmalı');
}

/**
 * Σ tutar_i × mikroOran_i / 1e6, yarım yukarı yuvarlanmış (tam aritmetik).
 * Ara çarpım güvenli tamsayı sınırını aşarsa BigInt ile hesaplanır.
 */
export function weightedHalfUp(pairs: ReadonlyArray<readonly [amount: number, micro: number]>): number {
  let n = 0;
  let safe = true;
  for (const [a, m] of pairs) {
    n += a * m;
    if (!Number.isSafeInteger(n)) {
      safe = false;
      break;
    }
  }
  if (safe) {
    const r = n % RATE_SCALE;
    const q = (n - r) / RATE_SCALE;
    return 2 * r >= RATE_SCALE ? q + 1 : q;
  }
  let big = 0n;
  for (const [a, m] of pairs) big += BigInt(a) * BigInt(m);
  const scale = BigInt(RATE_SCALE);
  const result = Number((2n * big + scale) / (2n * scale));
  if (!Number.isSafeInteger(result)) throw new RangeError('Tutar hesaplanabilir aralığın dışında');
  return result;
}

/** tutar × mikroOran / 1e6, yarım yukarı. */
export function mulRate(amount: number, micro: number): number {
  return weightedHalfUp([[amount, micro]]);
}
