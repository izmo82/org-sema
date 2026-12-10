/**
 * Hastane sütunlarının sırası (saf). Hastaneler ekranında yönetici sütunları başlıktaki tutamaçtan sürükleyip bırakarak
 * ya da sütun menüsündeki "Sola taşı" / "Sağa taşı" ile yer değiştirir; sıra herkes için kaydedilir
 * (`PUT /api/hospitals/order { ids }`: bütün hastanelerin tam permütasyonu). Kayıt sürerken pano iyimser sırayla çizilir
 * (`sortByOrder`); hata olursa sunucudaki sıraya döner. Girdiler değiştirilmez; her işlev yeni dizi döndürür.
 */
import type { Id } from '@os/domain';

/** `id` bir adım sola (-1) ya da sağa (+1); uçta, bilinmeyen kimlikte ya da tek sütunda değişmez. */
export function moveHospital(ids: readonly Id[], id: Id, dir: -1 | 1): Id[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const out = [...ids];
  out[i] = ids[j]!;
  out[j] = id;
  return out;
}

/** Sütun menüsü: hangi yöne taşınabilir (uçtaki giriş kapalı). */
export function moveOptions(ids: readonly Id[], id: Id): { left: boolean; right: boolean } {
  const i = ids.indexOf(id);
  return { left: i > 0, right: i >= 0 && i < ids.length - 1 };
}

/** Sürükle-bırak: `fromId`, `toId`'nin yerine geçer (sağa sürüklenirse onun sağına, sola sürüklenirse soluna). */
export function reorder(ids: readonly Id[], fromId: Id, toId: Id): Id[] {
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return [...ids];
  const out = ids.filter((x) => x !== fromId);
  out.splice(to, 0, fromId);
  return out;
}

export function sameOrder(a: readonly Id[], b: readonly Id[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Öğeler verilen sırayla; sırada olmayanlar sonda (kendi sıralarıyla). Sıra yoksa girdinin kendisi. */
export function sortByOrder<T>(items: readonly T[], order: readonly Id[] | null, idOf: (t: T) => Id): readonly T[] {
  if (!order) return items;
  const pos = new Map(order.map((id, i) => [id, i]));
  return items
    .map((t, i) => ({ t, k: pos.get(idOf(t)) ?? order.length + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.t);
}

/** İşaretçinin altındaki sütun (ekran x'i): sütunun içinde o sütun, aralıkta en yakını, panonun dışında uçtaki. */
export function columnUnder(cols: readonly { id: Id; left: number; right: number }[], x: number): Id | null {
  let best: Id | null = null;
  let dist = Infinity;
  for (const c of cols) {
    const d = x < c.left ? c.left - x : x > c.right ? x - c.right : 0;
    if (d < dist) { dist = d; best = c.id; }
  }
  return best;
}
