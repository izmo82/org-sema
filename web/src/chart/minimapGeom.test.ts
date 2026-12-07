import { describe, expect, it } from 'vitest';
import { clampFrame, MINIMAP, minimapBox } from './minimapGeom.ts';

const content = (b: { w: number; h: number }) => {
  const box = minimapBox(b);
  return { box, cw: b.w * box.m, ch: b.h * box.m };
};

describe('minimapBox (kutu şemanın en-boy oranında; boş şerit yok)', () => {
  it('olağan oranda kutu içeriğe tam oturur (harf kutusu yok)', () => {
    const { box, cw, ch } = content({ w: 2000, h: 1000 });
    expect(cw).toBeCloseTo(box.w);
    expect(ch).toBeCloseTo(box.h);
    expect(box.w).toBeLessThanOrEqual(MINIMAP.maxW);
  });
  it('çok geniş şema (kişi düzeyi): kutu genişler, yükseklik en az MIN_H; içerik eski 208 px kutudan kalın', () => {
    const b = { w: 6000, h: 300 };
    const { box, ch } = content(b);
    expect(box.h).toBeGreaterThanOrEqual(MINIMAP.minH);
    expect(box.w).toBe(MINIMAP.maxW);
    expect(ch).toBeGreaterThan((208 / b.w) * b.h);
    // kutu içeriğin en çok MIN_H'ye tamamlanmış hâli
    expect(box.h).toBeLessThanOrEqual(Math.max(MINIMAP.minH, ch) + 0.5);
  });
  it('çok uzun şema: yükseklik en çok MAX_H, genişlik en az MIN_W', () => {
    const { box } = content({ w: 600, h: 4000 });
    expect(box.h).toBeLessThanOrEqual(MINIMAP.maxH);
    expect(box.w).toBeGreaterThanOrEqual(MINIMAP.minW);
  });
  it('içerik kutuda ortalı', () => {
    const { box, cw, ch } = content({ w: 6000, h: 300 });
    expect(box.ox * 2 + cw).toBeCloseTo(box.w);
    expect(box.oy * 2 + ch).toBeCloseTo(box.h);
  });
});

describe('clampFrame (görünür alan çerçevesi kutunun içinde kalır)', () => {
  it('taşan çerçeve şema sınırına kesilir', () => {
    expect(clampFrame({ x: -100, y: 50, w: 500, h: 2000 }, { w: 1000, h: 800 })).toEqual({ x: 0, y: 50, w: 400, h: 750 });
  });
  it('içerideki çerçeve değişmez', () => {
    expect(clampFrame({ x: 100, y: 50, w: 200, h: 100 }, { w: 1000, h: 800 })).toEqual({ x: 100, y: 50, w: 200, h: 100 });
  });
  it('tamamen dışarıdaki çerçeve kenarda sıfır boyda', () => {
    const r = clampFrame({ x: 1200, y: 900, w: 100, h: 100 }, { w: 1000, h: 800 });
    expect(r.w).toBe(0);
    expect(r.h).toBe(0);
    expect(r.x).toBe(1000);
    expect(r.y).toBe(800);
  });
});
