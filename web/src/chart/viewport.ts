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
export function chooseFit(
  bounds: Record<Detail, Size>, size: Size, pad: Pad, lockBounds: Size = bounds.people,
  opts: { departmentsFloor?: number } = {},
): FitChoice {
  if (fitScale(lockBounds, size, pad, 1) >= PEOPLE_LOCK_MIN) return { detail: 'people', view: fitView(bounds.people, size, pad, 1), locked: true };
  const su = fitScale(bounds.units, size, pad, MAX_SCALE);
  if (su >= DETAIL_THRESHOLDS.units) {
    return { detail: 'units', view: fitView(bounds.units, size, pad, 1, Math.min(su, DETAIL_THRESHOLDS.people - EPS)), locked: false };
  }
  const sd = fitScale(bounds.departments, size, pad, MAX_SCALE);
  let s = Math.min(sd, DETAIL_THRESHOLDS.units - EPS);
  // telefonda departman kartları tam boyda okunur: kart ölçeği (s·K) alt sınırın altına inmez; sığmayan dikey yığın
  // üste yaslanır ve kaydırılır. Kamera bandın biraz üstünde kalabilir; ilk yakınlaştırmada birimlere geçer.
  if (opts.departmentsFloor) s = Math.max(s, opts.departmentsFloor / DETAIL_K.departments);
  return { detail: 'departments', view: fitView(bounds.departments, size, pad, 1, s), locked: false };
}

/** Filtre odağında en üstteki kartın üstünde bırakılan en az boşluk (px). */
export const FOCUS_CLEAR = 24;
/**
 * Kişi eşiğinde küme görünür tuvali en çok bu oranda aşıyorsa kaydırmak yerine biraz küçültülür (düzey kişi kalır;
 * ölçek eşiğin biraz altına inebilir).
 */
export const FOCUS_FIT_SLACK = 1.05;

/**
 * Filtre odağı (Task 12): eşleşenlerin her ayrıntı düzeyindeki dünya dikdörtgeninden kamera. Kişi düzeyinin
 * kutusu eşleşen kişiler ve üst birim kartlarıdır (çağıran birleştirir). Kişi düzeyinde okunur ölçekte (kişi bandı;
 * kilitliyse her ölçek; görünür tuvali en çok %5 aşan küme biraz küçültülerek, düzey kişi kalır) sığıyorsa kişi;
 * sığmıyor ama tablet/telefonda (`compact`) küme küçükse (bandın alt ucunda alanı en çok iki ekran) yine kişi, ilk
 * eşleşmeye (`first`) bakarak ve kaydırılarak; değilse birim bandında sığıyorsa birim, yoksa departman.
 * Kişi düzeyinde dikey yer: görünür tuvalin (tuval üstü → alt katman bandının üstü, `size.h - pad.bottom + OVERLAY.edge`)
 * ortası, en üst kartın üstünde en az FOCUS_CLEAR; sığmayan küme üstten başlar. Birim/departman düzeyi dolgu içinde
 * ortalanır. Ölçek en çok 1 (tek eşleşme kartı büyütülmez). Eşleşme yoksa null.
 *
 * Eşiğin biraz altında kişi düzeyi kararlıdır: düzey yalnız yönlü yakınlaştırmada yeniden çözülür
 * (`resolveDetail`); uzaklaşma ilk adımda birime geçer, yakınlaşma kişide kalır (histerezis kuralıyla aynı).
 */
export function chooseFocus(
  rects: Record<Detail, Rect | null> & { first?: Rect | null }, size: Size, pad: Pad, locked: boolean,
  opts: { compact?: boolean } = {},
): FitChoice | null {
  const people = rects.people;
  if (!people) return null;
  const aw = size.w - pad.left - pad.right;
  const ah = size.h - pad.top - pad.bottom;
  const at = (r: Rect, s: number): View => ({ s, x: pad.left + (aw - r.w * s) / 2 - r.x * s, y: pad.top + Math.max(0, (ah - r.h * s) / 2) - r.y * s });
  // Kişi düzeyi: kutu [FOCUS_CLEAR, alt pay] arasına sığdırılır; dikeyde tuval üstü ile alt katman bandının üstü
  // (alt pay, bandın üstündeki OVERLAY.edge nefes payını içerir) arasında ortalanır
  const clear = Math.max(pad.top, FOCUS_CLEAR);
  const bandTop = size.h - pad.bottom + OVERLAY.edge;
  const fp: Pad = { ...pad, top: clear };
  const peopleY = (s: number) => Math.max(clear, (bandTop - people.h * s) / 2) - people.y * s;
  const centreX = (s: number) => pad.left + (aw - people.w * s) / 2 - people.x * s;
  const sp = fitScale(people, size, fp, 1);
  const P = DETAIL_THRESHOLDS.people;
  // eşikte görünür tuvali (genişlik; bant üstüne kadar yükseklik) en çok %5 aşan küme kaydırılmaz, sığdırılır
  const nearFit = people.w * P <= FOCUS_FIT_SLACK * size.w && people.h * P <= FOCUS_FIT_SLACK * bandTop;
  if (locked || sp >= P || nearFit) return { detail: 'people', view: { s: sp, x: centreX(sp), y: peopleY(sp) }, locked };
  // Tablet/telefon (`compact`), küçük küme (kişi bandının alt ucunda alanı en çok iki ekran, hiçbir yönde üç ekrandan uzun değil): kişiler okunur
  // ölçekte açılır; ilk eşleşme yatayda ortada (küme kenarı ekran kenarını geçmez, ilk eşleşme kartı bütün),
  // sığmayan küme üstten başlar; kalanına kaydırılır. Telefonda birim ağacı ekrandan geniş olduğu için genişlik değil alan ölçülür.
  const s = P;
  const fah = size.h - pad.bottom - clear;
  const cw = people.w * s;
  const chh = people.h * s;
  if (opts.compact && cw * chh <= 2 * aw * fah && cw <= 3 * aw && chh <= 3 * fah) {
    const first = rects.first ?? people;
    let x = pad.left + aw / 2 - (first.x + first.w / 2) * s;
    if (cw <= aw) x = centreX(s);
    else x = clamp(x, pad.left + aw - (people.x + people.w) * s, pad.left - people.x * s);
    return { detail: 'people', view: { s, x, y: peopleY(s) }, locked };
  }
  const units = rects.units;
  if (units) {
    const su = fitScale(units, size, pad, 1);
    if (su >= DETAIL_THRESHOLDS.units) return { detail: 'units', view: at(units, Math.min(su, DETAIL_THRESHOLDS.people - EPS)), locked };
  }
  const deps = rects.departments ?? units ?? people;
  return { detail: 'departments', view: at(deps, Math.min(fitScale(deps, size, pad, 1), DETAIL_THRESHOLDS.units - EPS)), locked };
}

/**
 * Yakınlaşırken bir alt düzeye geçiş eşiği (histerezis): uzaklaşırken düzey DETAIL_THRESHOLDS'ın altında kabalaşır,
 * yakınlaşırken ancak bu değerlerin üstünde incelir. Birim bandı, telefon genel bakış tabanını (departman, ölçek
 * 1/2,4 ≈ 0,42) içine alır; tabandan küçük bir yakınlaşma adımı birime atlamaz. Kişi eşiği de yukarı alınır ki
 * yakınlaşırken birim görünümü kısa bir ara adım olarak kalmasın (birime 0,675'te girilir, kişiye 0,85'te geçilir;
 * ekranda birim kartı %108 → %136, sonra kişi kartı %136'dan).
 */
export const DETAIL_ENTER = { units: 0.45, people: 0.85 } as const;

const FINER: Readonly<Record<Detail, 'units' | 'people' | null>> = { departments: 'units', units: 'people', people: null };
const COARSER: Readonly<Record<Detail, Detail | null>> = { departments: null, units: 'departments', people: 'units' };

/**
 * Kamera ölçeği bir eşiği geçince yeni ayrıntı düzeyi ve onun dünya biriminde eşdeğer kamera ölçeği.
 * Kartın ekrandaki boyu korunur (s·K sabit); yeni ölçek yeni bandın içinde kalır, bu yüzden eşikte titreme olmaz.
 *
 * `dir` verilirse (kullanıcı yakınlaştırması: tekerlek, kıstırma, düğme, klavye): uzaklaşma ('out') düzeyi asla
 * inceltmez, yakınlaşma ('in') asla kabalaştırmaz; yakınlaşmada geçiş DETAIL_ENTER bandının üstünde olur. `dir`
 * verilmezse ölçeğin bandına göre (yönsüz) karar verilir.
 */
export function resolveDetail(detail: Detail, scale: number, locked: boolean, dir?: 'in' | 'out'): { detail: Detail; scale: number } {
  if (locked) return { detail: 'people', scale };
  let d = detail;
  let s = scale;
  for (let i = 0; i < 3; i++) {
    let next: Detail;
    if (dir === 'out') {
      const c = COARSER[d];
      if (!c || s >= (d === 'people' ? DETAIL_THRESHOLDS.people : DETAIL_THRESHOLDS.units)) break;
      next = c;
    } else if (dir === 'in') {
      const f = FINER[d];
      if (!f || s < DETAIL_ENTER[f]) break;
      next = f;
    } else {
      next = detailForScale(s);
      if (next === d) break;
    }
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
/**
 * Dikdörtgeni ortalar. `pad` verilirse tuvalin tamamının değil, paylı alanın (başlık, gösterge, tuval düğmeleri dışı)
 * ortasına (Task 17 fix round 2 Z4: alt bant ortalanan kartı örtmez).
 */
export function centerOn(v: View, r: Rect, size: Size, s = v.s, pad?: Pad): View {
  const cx = pad ? pad.left + (size.w - pad.left - pad.right) / 2 : size.w / 2;
  const cy = pad ? pad.top + (size.h - pad.top - pad.bottom) / 2 : size.h / 2;
  return { s, x: cx - s * (r.x + r.w / 2), y: cy - s * (r.y + r.h / 2) };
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
export function chartPad(size: Size, overlays: { minimapH: number; controlsH: number; legendH?: number }): Pad {
  const phone = size.w > 0 && size.w <= 720;
  // başlık artık tuvalin üstünde kendi satırında: üst pay yalnız nefes payı
  const base: Pad = phone ? { top: 16, right: 16, bottom: 56, left: 16 } : { top: 24, right: 40, bottom: 64, left: 40 };
  const { controlsH, minimapH } = overlays;
  const right = controlsH + (minimapH > 0 ? (controlsH > 0 ? OVERLAY.gap : 0) + minimapH : 0);
  // gösterge (sol alt) sarınca yükselir: ölçülen yükseklik verilirse o kadar pay (odak, gösterme, bırakma sonrası)
  const legend = Math.max(OVERLAY.legendH, overlays.legendH ?? 0);
  const bottom = Math.max(base.bottom, OVERLAY.edge + Math.max(legend, right) + OVERLAY.edge);
  return { ...base, bottom };
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/**
 * Alt düzeye inince ya da dal açılınca: açılan alt ağaç (düğüm dahil) görünür alana alınır. `parent` verilirse
 * hedefin üst kartı ve ondan gelen çizgi de pay içinde tutulur. Sığıyorsa en az kaydırmayla; dikeyde sığmıyorsa
 * üst kart (yoksa düğüm) üst paya çıkar, çocuklar altında; yatayda sığmıyorsa düğüm ortalanır. Ölçek değişmez.
 * Değişiklik gerekmiyorsa aynı nesne döner.
 */
/**
 * Pay içinde tutulacak üst bağlam: üst kart düğümle yatayda birlikte sığıyorsa üst kartın kendisi, sığmıyorsa (ör.
 * geniş kökün ortası) yalnız gelen çizginin dikey boşluğu (üst kartın altından düğümün üstüne).
 */
function parentContext(node: Rect, parent: Rect | null | undefined, s: number, availW: number): Rect | null {
  if (!parent) return null;
  if (union(node, parent).w * s <= availW) return parent;
  const y = Math.min(parent.y + parent.h, node.y);
  return { x: node.x, y, w: node.w, h: node.y - y };
}

export function revealView(v: View, node: Rect, subtree: Rect, size: Size, pad: Pad, parentRect?: Rect | null): View {
  const s = v.s;
  const parent = parentContext(node, parentRect, s, size.w - pad.left - pad.right);
  const sub = parent ? union(subtree, parent) : subtree;
  const head = parent ? union(node, parent) : node;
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
  const dy = axis(v.y, head.y, head.h, sub.y, sub.h, pad.top, size.h - pad.bottom, false);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return v;
  return { s, x: v.x + dx, y: v.y + dy };
}

/**
 * Telefonda bilgi kartı açılmadan önce kamera: kart düğümün altına açılır, bu yüzden düğüm üste alınır; üst kartı
 * yakınsa (düğümle birlikte kullanılabilir yüksekliğin %40'ına sığıyorsa) üst kart üst paya yaslanır, değilse düğüm
 * üst payın `stub` (ekran pikseli, gelen çizginin ucu) altına. Yatayda düğüm pay içinde değilse en az kaydırma.
 */
export function cardFocusView(v: View, node: Rect, parentRect: Rect | null, size: Size, pad: Pad, stub: number): View {
  const avail = size.h - pad.top - pad.bottom;
  const parent = parentRect && union(node, parentRect).w * v.s <= size.w - pad.left - pad.right ? parentRect : null;
  let y: number;
  if (parent && (node.y + node.h - parent.y) * v.s <= avail * 0.4) y = pad.top - v.s * parent.y;
  else y = pad.top + (parentRect ? stub : 0) - v.s * node.y;
  let x = v.x;
  const sx = v.x + v.s * node.x;
  const sw = v.s * node.w;
  if (sx < pad.left) x += pad.left - sx;
  else if (sx + sw > size.w - pad.right) x += Math.max(pad.left - sx, size.w - pad.right - (sx + sw));
  return { s: v.s, x, y };
}

/** Şemanın tamamı tuvalde görünüyor mu (1 px tolerans): mini harita yalnız görünmeyen bir yer varken gösterilir. */
export function contentFits(v: View, bounds: Size, size: Size): boolean {
  const x0 = v.x;
  const y0 = v.y;
  const x1 = v.x + v.s * bounds.w;
  const y1 = v.y + v.s * bounds.h;
  return x0 >= -1 && y0 >= -1 && x1 <= size.w + 1 && y1 <= size.h + 1;
}
