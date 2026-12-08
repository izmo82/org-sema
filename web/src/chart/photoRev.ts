// Fotoğraf sürümü (yalnız bellekte): yükleme/kaldırma canlı sürümü artırmaz ve fotoğraf adresi aynı kalır; yönetici
// fotoğrafı değiştirince kartlar yeni görseli `?r=<n>` ile ister. Sayfa yenilenince sıfırlanır (sunucu no-store).
import { useSyncExternalStore } from 'react';

const revs = new Map<string, number>();
const subs = new Set<() => void>();

export function bumpPhoto(personId: string): void {
  revs.set(personId, (revs.get(personId) ?? 0) + 1);
  for (const f of subs) f();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => { subs.delete(f); };
};

export function usePhotoRev(personId: string): number {
  return useSyncExternalStore(subscribe, () => revs.get(personId) ?? 0, () => 0);
}

export function photoUrl(personId: string, rev: number): string {
  const base = `/api/people/${encodeURIComponent(personId)}/photo`;
  return rev > 0 ? `${base}?r=${rev}` : base;
}
