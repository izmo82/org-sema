// Mini harita geometrisi (saf). Kutu şemanın en-boy oranında: olağan oranda içerik kutuya tam oturur; çok geniş
// şemada (kişi düzeyi) kutu en çok maxW'ye genişler ve yükseklik minH'nin altına inmez, çok uzun şemada yükseklik maxH'de
// kesilir ve genişlik minW'nin altına inmez. Görünür alan çerçevesi şema sınırına kesilir (kutudan taşmaz).
import type { Rect, Size } from './viewport.ts';

export const MINIMAP = { baseW: 208, minW: 96, maxW: 288, minH: 40, maxH: 136 } as const;

export interface MinimapBox {
  /** Kutu boyu (CSS pikseli). */
  w: number;
  h: number;
  /** Dünya → kutu ölçeği. */
  m: number;
  /** İçeriğin kutudaki sol üst kayması. */
  ox: number;
  oy: number;
}

export function minimapBox(bounds: Size): MinimapBox {
  const bw = Math.max(1, bounds.w);
  const bh = Math.max(1, bounds.h);
  const aspect = bh / bw;
  let w: number = MINIMAP.baseW;
  let h = w * aspect;
  if (h > MINIMAP.maxH) {
    h = MINIMAP.maxH;
    w = Math.max(MINIMAP.minW, h / aspect);
  } else if (h < MINIMAP.minH) {
    w = Math.min(MINIMAP.maxW, MINIMAP.minH / aspect);
    h = Math.max(MINIMAP.minH, w * aspect);
  }
  const m = Math.min(w / bw, h / bh);
  return { w, h, m, ox: (w - bw * m) / 2, oy: (h - bh * m) / 2 };
}

/** Görünür alan çerçevesi (dünya birimi) şema sınırları içine kesilir; tamamen dışarıdaysa kenarda sıfır boyda. */
export function clampFrame(f: Rect, bounds: Size): Rect {
  const x0 = Math.min(bounds.w, Math.max(0, f.x));
  const y0 = Math.min(bounds.h, Math.max(0, f.y));
  const x1 = Math.min(bounds.w, Math.max(0, f.x + f.w));
  const y1 = Math.min(bounds.h, Math.max(0, f.y + f.h));
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}
