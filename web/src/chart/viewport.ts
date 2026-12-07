// Kamera hesabı (saf): ekran = (x + s·dünyaX, y + s·dünyaY). useViewport bu fonksiyonları Motion değerleriyle sürer.
import { DETAIL_K, DETAIL_THRESHOLDS, detailForScale, type Detail } from './layout.ts';

export interface View { x: number; y: number; s: number }
export interface Size { w: number; h: number }
export interface Pad { top: number; right: number; bottom: number; left: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

export const MAX_SCALE = 2;
/** Kişi ayrıntısındaki şema bu ölçekte ya da üstünde sığıyorsa anlamsal yakınlaştırma gerekmez: kişilere kilitlenir. */
export const PEOPLE_LOCK_MIN = 0.4;
const EPS = 1e-4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** `p` ekran noktası sabit kalacak biçimde ölçeği `factor` ile çarpar. */
export function zoomAt(v: View, factor: number, p: Point, limits: { min: number; max: number }): View {
  const s = clamp(v.s * factor, limits.min, limits.max);
  const r = s / v.s;
  return { s, x: p.x - (p.x - v.x) * r, y: p.y - (p.y - v.y) * r };
}

/** Dolgu içinde sığan en büyük ölçek (en çok maxScale). */
export function fitScale(bounds: Size, size: Size, pad: Pad, maxScale = 1): number {
  const aw = Math.max(1, size.w - pad.left - pad.right);
  const ah = Math.max(1, size.h - pad.top - pad.bottom);
  return Math.min(aw / Math.max(1, bounds.w), ah / Math.max(1, bounds.h), maxScale);
}

/** Sınırları dolgu içinde ortalayarak sığdırır; `scale` verilirse o ölçekte ortalar. */
export function fitView(bounds: Size, size: Size, pad: Pad, maxScale = 1, scale?: number): View {
  const s = scale ?? fitScale(bounds, size, pad, maxScale);
  const aw = size.w - pad.left - pad.right;
  const ah = size.h - pad.top - pad.bottom;
  return { s, x: pad.left + (aw - bounds.w * s) / 2, y: pad.top + Math.max(0, (ah - bounds.h * s) / 2) };
}

export interface FitChoice { detail: Detail; view: View; locked: boolean }

/**
 * Anlamsal "ekrana sığdır": kişi ayrıntısı rahat sığıyorsa (≥ PEOPLE_LOCK_MIN; `lockBounds` verilirse ona göre, ör.
 * daraltma uygulanmamış tam şema) kişilere kilitlenir; yoksa ölçeği
 * kendi bandına düşen en ayrıntılı düzey seçilir (ölçek bandın üst eşiğinin altında tutulur).
 */
export function chooseFit(bounds: Record<Detail, Size>, size: Size, pad: Pad, lockBounds: Size = bounds.people): FitChoice {
  if (fitScale(lockBounds, size, pad, 1) >= PEOPLE_LOCK_MIN) return { detail: 'people', view: fitView(bounds.people, size, pad, 1), locked: true };
  const su = fitScale(bounds.units, size, pad, MAX_SCALE);
  if (su >= DETAIL_THRESHOLDS.units) {
    return { detail: 'units', view: fitView(bounds.units, size, pad, 1, Math.min(su, DETAIL_THRESHOLDS.people - EPS)), locked: false };
  }
  const sd = fitScale(bounds.departments, size, pad, MAX_SCALE);
  return { detail: 'departments', view: fitView(bounds.departments, size, pad, 1, Math.min(sd, DETAIL_THRESHOLDS.units - EPS)), locked: false };
}

/**
 * Kamera ölçeği bir eşiği geçince yeni ayrıntı düzeyi ve onun dünya biriminde eşdeğer kamera ölçeği.
 * Kartın ekrandaki boyu korunur (s·K sabit); yeni ölçek yeni bandın içinde kalır, bu yüzden eşikte titreme olmaz.
 */
export function resolveDetail(detail: Detail, scale: number, locked: boolean): { detail: Detail; scale: number } {
  if (locked) return { detail: 'people', scale };
  let d = detail;
  let s = scale;
  for (let i = 0; i < 3; i++) {
    const next = detailForScale(s);
    if (next === d) break;
    s = (s * DETAIL_K[d]) / DETAIL_K[next];
    d = next;
  }
  return { detail: d, scale: s };
}

/** Çapanın ekrandaki yeri korunarak yeni ölçek ve yeni dünya konumu için kamera. */
export function rebaseView(v: View, anchorOld: Point, anchorNew: Point, s: number): View {
  return { s, x: v.x + v.s * anchorOld.x - s * anchorNew.x, y: v.y + v.s * anchorOld.y - s * anchorNew.y };
}

/** Eski kamerada ekranda bir yerde duran dünya noktasının, yeni kamerada aynı ekran yerine düşen dünya karşılığı. */
export function rebasePoint(p: Point, from: View, to: View): Point {
  return { x: (from.x + from.s * p.x - to.x) / to.s, y: (from.y + from.s * p.y - to.y) / to.s };
}

export function screenRect(v: View, r: Rect): Rect {
  return { x: v.x + v.s * r.x, y: v.y + v.s * r.y, w: r.w * v.s, h: r.h * v.s };
}

/** Dikdörtgen ekranda (kenar payıyla) görünmüyorsa en az kaydırmayla görünür yapar; görünürse aynı nesneyi döner. */
export function ensureVisible(v: View, r: Rect, size: Size, margin: number): View {
  const sr = screenRect(v, r);
  const shift = (start: number, len: number, avail: number) => {
    if (len > avail - 2 * margin || start < margin) return margin - start;
    if (start + len > avail - margin) return avail - margin - (start + len);
    return 0;
  };
  const dx = shift(sr.x, sr.w, size.w);
  const dy = shift(sr.y, sr.h, size.h);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return v;
  return { s: v.s, x: v.x + dx, y: v.y + dy };
}

/** Dikdörtgeni ekranın ortasına getirir (ölçek verilirse o ölçekte). */
export function centerOn(v: View, r: Rect, size: Size, s = v.s): View {
  return { s, x: size.w / 2 - s * (r.x + r.w / 2), y: size.h / 2 - s * (r.y + r.h / 2) };
}

/** Ekranda (± pay) görünen dünya dikdörtgeni. */
export function visibleWorld(v: View, size: Size, marginPx: number): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: (-marginPx - v.x) / v.s,
    y0: (-marginPx - v.y) / v.s,
    x1: (size.w + marginPx - v.x) / v.s,
    y1: (size.h + marginPx - v.y) / v.s,
  };
}

export function intersects(r: Rect, w: { x0: number; y0: number; x1: number; y1: number }): boolean {
  return r.x < w.x1 && r.x + r.w > w.x0 && r.y < w.y1 && r.y + r.h > w.y0;
}

/** Tuval kenarındaki katmanlar (gösterge sol altta; tuval düğmeleri ve mini harita sağ altta üst üste). */
export const OVERLAY = { edge: 16, gap: 8, legendH: 28 } as const;

/**
 * Sığdırma ve odak için kenar payı: başlık üstte, gösterge/mini harita/tuval düğmeleri altta. Düğüm hiçbir zaman bu
 * katmanların altına getirilmez (kaydırma sırasında altına girebilir, odak ve sığdırma payı korur).
 */
export function chartPad(size: Size, overlays: { minimapH: number; controlsH: number }): Pad {
  const phone = size.w > 0 && size.w <= 720;
  const base: Pad = phone ? { top: 64, right: 16, bottom: 56, left: 16 } : { top: 88, right: 40, bottom: 64, left: 40 };
  const { controlsH, minimapH } = overlays;
  const right = controlsH + (minimapH > 0 ? (controlsH > 0 ? OVERLAY.gap : 0) + minimapH : 0);
  const bottom = Math.max(base.bottom, OVERLAY.edge + Math.max(OVERLAY.legendH, right) + OVERLAY.edge);
  return { ...base, bottom };
}

/**
 * Alt düzeye inince ya da dal açılınca: açılan alt ağaç (düğüm dahil) görünür alana alınır. Sığıyorsa en az
 * kaydırmayla; dikeyde sığmıyorsa düğüm üst paya çıkar (çocuklar altında); yatayda sığmıyorsa düğüm ortalanır.
 * Ölçek değişmez. Değişiklik gerekmiyorsa aynı nesne döner.
 */
export function revealView(v: View, node: Rect, sub: Rect, size: Size, pad: Pad): View {
  const s = v.s;
  const axis = (pos: number, nodeStart: number, nodeLen: number, subStart: number, subLen: number, lo: number, hi: number, centerIfWide: boolean) => {
    const a = pos + s * subStart;
    const len = s * subLen;
    if (len <= hi - lo) {
      if (a < lo) return lo - a;
      if (a + len > hi) return hi - (a + len);
      return 0;
    }
    if (centerIfWide) return (lo + hi) / 2 - (pos + s * (nodeStart + nodeLen / 2));
    return lo - (pos + s * nodeStart);
  };
  const dx = axis(v.x, node.x, node.w, sub.x, sub.w, pad.left, size.w - pad.right, true);
  const dy = axis(v.y, node.y, node.h, sub.y, sub.h, pad.top, size.h - pad.bottom, false);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return v;
  return { s, x: v.x + dx, y: v.y + dy };
}
