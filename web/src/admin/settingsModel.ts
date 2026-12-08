// Ayarlar ekranının saf mantığı (testli): saklama süresi alanı, kalıcı silme onayı ve durum satırı.
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';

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

/**
 * Durum satırı. Değişiklik yokken kaydedilmiş durumu söyler; anahtar ya da süre kaydedilmeden değiştiyse "Şu an: …"
 * ile kaydedilmiş durumu ve "kaydedince …" ile sonucu birlikte söyler: ekran hiçbir zaman anahtarın tersini
 * tek başına yazmaz (KVKK: açık görünen bir silme ayarı kapalı diye okunmamalı).
 */
export function retentionStatus(saved: number | null, next: number | null, invalid: boolean): { pending: boolean; text: string } {
  if (!invalid && next === saved) {
    return { pending: false, text: saved === null ? t('settings.retention.off') : t('settings.retention.on', { days: fmt.count(saved) }) };
  }
  const now = saved === null ? t('settings.retention.nowOff') : t('settings.retention.nowOn', { days: fmt.count(saved) });
  const after = invalid
    ? t('settings.retention.afterInvalid')
    : next === null ? t('settings.retention.afterOff') : t('settings.retention.afterOn', { days: fmt.count(next) });
  return { pending: true, text: t('settings.retention.pending', { now, after }) };
}
