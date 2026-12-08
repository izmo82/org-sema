// Ayarlar ekranının saf mantığı (testli): saklama süresi alanı ve kalıcı silme onayı.
export const RETENTION_MIN = 30;
export const RETENTION_MAX = 3650;

/** "365" / "3.650" → gün; aralık dışı ya da tam sayı değilse null. */
export function parseDays(input: string): number | null {
  const s = input.trim().replace(/\.(?=\d{3}$)/, '');
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return n >= RETENTION_MIN && n <= RETENTION_MAX ? n : null;
}

/** Kaydı onaya bağlayan değişiklik: silmeyi açmak ya da süreyi kısaltmak (daha çok kişinin verisi silinebilir). */
export function confirmKind(before: number | null, after: number | null): 'enable' | 'shorter' | null {
  if (after === null) return null;
  if (before === null) return 'enable';
  return after < before ? 'shorter' : null;
}
