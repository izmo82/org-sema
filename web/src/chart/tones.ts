// Departman aksanı → 8 ton tokenından biri (tokens.css --dept-1…8). Yönetici aksan rengini seçmiş olabilir; ona en
// yakın boş ton verilir (her departman ayrı ton, sırayla). Aksan yoksa ilk boş ton; 8'den fazla departmanda döner.
import type { Id } from '@os/domain';
import type { DeptTone } from '../components/Avatar.tsx';

/** tokens.css ile aynı değerler (docs/DESIGN.md "Departman aksanları"). */
export const TONE_HEX: readonly string[] = ['#0e6e6b', '#1f5fa8', '#4b45a6', '#8a2f7a', '#a3441c', '#7e5a06', '#2f6e2a', '#4d5f73'];

function rgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const TONE_RGB = TONE_HEX.map((h) => rgb(h)!);

export function departmentTones(departments: readonly { id: Id; accent: string }[]): Map<Id, DeptTone> {
  const out = new Map<Id, DeptTone>();
  let used = new Set<number>();
  departments.forEach((d, i) => {
    if (used.size === TONE_HEX.length) used = new Set();
    if (i >= TONE_HEX.length) {
      // 8'den fazla departman: renk tek başına anlam taşımaz (ad her zaman yazılır); sırayla döner
      out.set(d.id, ((i % TONE_HEX.length) + 1) as DeptTone);
      return;
    }
    const c = rgb(d.accent);
    let best = -1;
    let bestDist = Infinity;
    for (let t = 0; t < TONE_RGB.length; t++) {
      if (used.has(t)) continue;
      const dist = c ? (c[0] - TONE_RGB[t]![0]) ** 2 + (c[1] - TONE_RGB[t]![1]) ** 2 + (c[2] - TONE_RGB[t]![2]) ** 2 : t;
      if (dist < bestDist) { bestDist = dist; best = t; }
    }
    used.add(best);
    out.set(d.id, (best + 1) as DeptTone);
  });
  return out;
}

/** Yeni departmanın aksanı: mevcut departmanların kullanmadığı ilk tonun rengi (hepsi doluysa sırayla). */
export function nextAccent(departments: readonly { id: Id; accent: string }[]): string {
  const used = new Set(departmentTones(departments).values());
  for (let i = 0; i < TONE_HEX.length; i++) if (!used.has((i + 1) as DeptTone)) return TONE_HEX[i]!;
  return TONE_HEX[departments.length % TONE_HEX.length]!;
}
