import { describe, expect, it } from 'vitest';
import { managerPath } from './paths.ts';

const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
/** Yoldaki (x, y) çiftleri: başlangıç, kontrol noktaları, bitiş. */
const points = (d: string) => {
  const n = nums(d);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push({ x: n[i]!, y: n[i + 1]! });
  return out;
};

describe('managerPath (kap dışı yönetici bağı)', () => {
  it('kişi yöneticinin altındaysa: yöneticinin altından kişinin üstüne, aşağı doğru tek eğri', () => {
    const m = { x: 0, y: 0, w: 200, h: 60 };
    const p = { x: 400, y: 300, w: 200, h: 60 };
    const pts = points(managerPath(m, p));
    expect(pts[0]).toEqual({ x: 100, y: 60 });
    expect(pts[pts.length - 1]).toEqual({ x: 500, y: 300 });
    for (const q of pts) {
      expect(q.y).toBeGreaterThanOrEqual(60);
      expect(q.y).toBeLessThanOrEqual(300);
    }
  });

  it('kişi aynı derinlikte ya da yukarıdaysa: yan kenarlardan bağlanır, döngü yapmaz (y ve x taşmaz)', () => {
    for (const p of [
      { x: 600, y: 0, w: 200, h: 60 }, // aynı satır, sağda
      { x: 600, y: -200, w: 200, h: 60 }, // yukarıda, sağda
      { x: -700, y: 20, w: 200, h: 60 }, // aynı satır, solda
    ]) {
      const m = { x: 0, y: 0, w: 200, h: 60 };
      const pts = points(managerPath(m, p));
      const ys = [m.y + m.h / 2, p.y + p.h / 2];
      const right = p.x > m.x;
      expect(pts[0]!.x).toBe(right ? m.x + m.w : m.x);
      expect(pts[pts.length - 1]!.x).toBe(right ? p.x : p.x + p.w);
      for (const q of pts) {
        expect(q.y).toBeGreaterThanOrEqual(Math.min(...ys));
        expect(q.y).toBeLessThanOrEqual(Math.max(...ys));
        expect(q.x).toBeGreaterThanOrEqual(Math.min(pts[0]!.x, pts[pts.length - 1]!.x));
        expect(q.x).toBeLessThanOrEqual(Math.max(pts[0]!.x, pts[pts.length - 1]!.x));
      }
    }
  });
});
