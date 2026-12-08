// Şema kamerası: ölçek ve kaydırma Motion değerlerinde (React yeniden çizimi olmadan katman dönüşümünü sürer).
// Tekerlek / kıstırma imleç merkezli yakınlaştırır, sürükleme kaydırır. Hesap viewport.ts'te (saf, testli).
// Hareket sürerken katmana `data-moving` yazılır: CSS yalnız o sırada will-change verir (bitince metin keskin çizilir).
import { animate, motionValue, useReducedMotion, type MotionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reducedTransition, springs } from '../motion.ts';
import { centerOn, ensureVisible, fitView, zoomAt, type Pad, type Point, type Rect, type Size, type View } from './viewport.ts';

export interface ViewportOptions {
  /**
   * Yakınlaştırma isteği: varsayılan uygular; şema ayrıntı düzeyi geçişinde araya girer. `from`: isteğin hesaplandığı
   * kamera (yön: next.s > from.s yakınlaşma).
   */
  onZoom?: (next: View, point: Point, animated: boolean, from: View) => void;
  /** Kullanıcı kamerayı oynatmaya başladı (kart kapanır). */
  onGestureStart?: () => void;
  limits: () => { min: number; max: number };
  pad: Pad;
  /**
   * Bu işaretçi kaydırma başlatabilir mi (Task 11: düzenlemede fare/kalem sürüklenebilir kartta kaydırmaz, kartı
   * sürükler; dokunmada kaydırma sürer, uzun basış sürüklemeyi başlatır). Kıstırma her zaman çalışır.
   */
  canPan?: (e: PointerEvent) => boolean;
}

export interface Viewport {
  scale: MotionValue<number>;
  x: MotionValue<number>;
  y: MotionValue<number>;
  size: Size;
  /** Kamerayı bağlanacak kap (tekerlek ve işaretçi olayları buradan). */
  bind: (el: HTMLElement | null) => void;
  get: () => View;
  /** Anında uygular (sürmekte olan kamera animasyonu durur). */
  set: (v: View) => void;
  /** Yayla ya da (azaltılmış harekette) ≤120 ms ile gider. */
  animateTo: (v: View, instant?: boolean) => Promise<void>;
  fit: (bounds: Size, instant?: boolean) => Promise<void>;
  /** Dikdörtgen dolgu içinde görünmüyorsa en az kaydırmayla görünür yapar (kamera giderken onun hedefine göre). */
  focus: (node: Rect) => Promise<void>;
  center: (node: Rect, scale?: number) => Promise<void>;
  zoomBy: (factor: number) => void;
  /** Son kullanıcı hareketinden beri kamera kendiliğinden mi duruyor (ilk sığdırma, yeniden boyutlanınca sığdır). */
  userMoved: () => boolean;
  markFitted: () => void;
  /** Süren kaydırma/kıstırmayı bırakır (sürükleme başlayınca: işaretçi artık sürüklemenin). */
  cancelGesture: () => void;
  /** Tuvalde basılı işaretçi sayısı (iki parmak = kıstırma; sürükleme başlatılmaz). */
  pointerCount: () => number;
}

const WHEEL_STEP = 0.0015;
const PINCH_STEP = 0.01;
const DRAG_THRESHOLD = 4;
const IDLE_MS = 160;

export function useViewport(opts: ViewportOptions): Viewport {
  const reduce = useReducedMotion() ?? false;
  const [mv] = useState(() => ({ scale: motionValue(1), x: motionValue(0), y: motionValue(0) }));
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  const el = useRef<HTMLElement | null>(null);
  const [node, setNode] = useState<HTMLElement | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const running = useRef<{ stop: () => void; finished: Promise<unknown> }[]>([]);
  /** Süren kamera animasyonunun hedefi ve bitiş sözü: odak/ortalama/düğme yakınlaştırması bundan hesaplanır. */
  const dest = useRef<{ view: View; done: Promise<void> } | null>(null);
  const moved = useRef(false);
  const idle = useRef<number | undefined>(undefined);
  const reduceRef = useRef(reduce);
  reduceRef.current = reduce;
  const gesture = useRef<{ cancel: () => void; count: () => number }>({ cancel: () => {}, count: () => 0 });

  const get = useCallback((): View => ({ x: mv.x.get(), y: mv.y.get(), s: mv.scale.get() }), [mv]);
  const stop = useCallback(() => {
    for (const c of running.current) c.stop();
    running.current = [];
    dest.current = null;
  }, []);
  /** Kamera bir yere gidiyorsa oranın görünümü, yoksa şimdiki. */
  const base = useCallback((): View => dest.current?.view ?? get(), [get]);
  const set = useCallback((v: View) => {
    stop();
    mv.scale.set(v.s);
    mv.x.set(v.x);
    mv.y.set(v.y);
  }, [mv, stop]);

  const markMoving = useCallback(() => {
    const e = el.current;
    if (!e) return;
    if (!e.dataset.moving) e.dataset.moving = '1';
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => { delete e.dataset.moving; }, IDLE_MS);
  }, []);

  const animateTo = useCallback((v: View, instant = false): Promise<void> => {
    stop();
    if (instant) {
      set(v);
      return Promise.resolve();
    }
    const t = reduceRef.current ? reducedTransition : springs.snappy;
    markMoving();
    const cs = [animate(mv.scale, v.s, t), animate(mv.x, v.x, t), animate(mv.y, v.y, t)];
    running.current = cs;
    const entry: { view: View; done: Promise<void> } = { view: v, done: Promise.resolve() };
    entry.done = Promise.all(cs.map((c) => c.finished)).then(() => {
      if (dest.current === entry) dest.current = null;
      if (el.current) delete el.current.dataset.moving;
    }, () => {});
    dest.current = entry;
    return entry.done;
  }, [mv, set, stop, markMoving]);

  const zoomRequest = useCallback((factor: number, p: Point, animated = false) => {
    const from = animated ? base() : get();
    const next = zoomAt(from, factor, p, optsRef.current.limits());
    if (optsRef.current.onZoom) optsRef.current.onZoom(next, p, animated, from);
    else if (animated) void animateTo(next);
    else set(next);
  }, [get, base, set, animateTo]);

  // Olaylar: tekerlek (pasif olmayan), işaretçiyle kaydırma, iki parmakla kıstırma
  useEffect(() => {
    if (!node) return;
    el.current = node;
    const pointers = new Map<number, Point>();
    let drag: { start: Point; last: Point; active: boolean; id: number } | null = null;
    let pinch: { dist: number; mid: Point } | null = null;

    const local = (e: { clientX: number; clientY: number }): Point => {
      const r = node.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const begin = () => {
      moved.current = true;
      stop();
      optsRef.current.onGestureStart?.();
      markMoving();
    };

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      begin();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      // yatay baskın kaydırma (dokunmatik yüzey) ya da Shift: kaydır; diğerleri: imleç merkezli yakınlaştır
      if (!e.ctrlKey && (e.shiftKey || Math.abs(dx) > Math.abs(dy) * 1.2)) {
        const v = get();
        set({ ...v, x: v.x - (e.shiftKey ? dy || dx : dx), y: e.shiftKey ? v.y : v.y - dy });
        return;
      }
      const factor = Math.exp(-dy * (e.ctrlKey ? PINCH_STEP : WHEEL_STEP));
      zoomRequest(factor, local(e));
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) {
        const p = local(e);
        drag = optsRef.current.canPan && !optsRef.current.canPan(e) ? null : { start: p, last: p, active: false, id: e.pointerId };
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [Point, Point];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        drag = null;
        begin();
        node.setPointerCapture(e.pointerId);
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()] as [Point, Point];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const v = get();
        set({ ...v, x: v.x + mid.x - pinch.mid.x, y: v.y + mid.y - pinch.mid.y });
        if (pinch.dist > 0) zoomRequest(dist / pinch.dist, mid);
        pinch = { dist, mid };
        markMoving();
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.active) {
        if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < DRAG_THRESHOLD) return;
        drag.active = true;
        begin();
        node.setPointerCapture(e.pointerId);
        node.dataset.panning = '1';
      }
      const v = get();
      set({ ...v, x: v.x + p.x - drag.last.x, y: v.y + p.y - drag.last.y });
      drag.last = p;
      markMoving();
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag?.id === e.pointerId) {
        if (drag.active) {
          // sürükleme sonrası tıklama düğümü seçmesin
          const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
          node.addEventListener('click', swallow, { capture: true, once: true });
          window.setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 0);
        }
        drag = null;
        delete node.dataset.panning;
      }
    };

    gesture.current = {
      cancel: () => {
        pointers.clear();
        pinch = null;
        drag = null;
        delete node.dataset.panning;
      },
      count: () => pointers.size,
    };

    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('pointerdown', down);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
    const ro = new ResizeObserver(() => {
      const s = { w: node.clientWidth, h: node.clientHeight };
      if (s.w !== sizeRef.current.w || s.h !== sizeRef.current.h) {
        sizeRef.current = s;
        setSize(s);
      }
    });
    ro.observe(node);
    return () => {
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', up);
      ro.disconnect();
      window.clearTimeout(idle.current);
    };
  }, [node, get, set, stop, zoomRequest, markMoving]);

  return useMemo<Viewport>(() => ({
    scale: mv.scale,
    x: mv.x,
    y: mv.y,
    size,
    bind: setNode,
    get,
    set,
    // Programla gidilen yer (arama, ayrıntıya inme, açılan dal, sürüklemede izleme) de "kamera oynatıldı" sayılır: tuval
    // boyutu değişince (panel, şerit) yeniden sığdırılıp kullanıcının bulduğu yer kaybolmaz. Sığdırma markFitted ile sıfırlar.
    animateTo: (v, instant) => { moved.current = true; return animateTo(v, instant); },
    fit: (bounds, instant) => animateTo(fitView(bounds, sizeRef.current, optsRef.current.pad, 1), instant),
    focus: (r) => {
      // dolgu (başlık, gösterge) dışındaki alanda görünür olsun; kamera bir yere gidiyorsa oranın görünümüne göre
      const v = base();
      const p = optsRef.current.pad;
      const sz = sizeRef.current;
      const shifted = { ...v, x: v.x - p.left, y: v.y - p.top };
      const n = ensureVisible(shifted, r, { w: sz.w - p.left - p.right, h: sz.h - p.top - p.bottom }, 12);
      if (n === shifted) return dest.current?.done ?? Promise.resolve();
      moved.current = true;
      return animateTo({ ...n, x: n.x + p.left, y: n.y + p.top });
    },
    // paylı alanın ortası: alt bant (gösterge, tuval düğmeleri) ortalanan kartı örtmez
    center: (r, s) => { moved.current = true; return animateTo(centerOn(base(), r, sizeRef.current, s, optsRef.current.pad)); },
    zoomBy: (factor) => {
      moved.current = true;
      zoomRequest(factor, { x: sizeRef.current.w / 2, y: sizeRef.current.h / 2 }, true);
    },
    userMoved: () => moved.current,
    markFitted: () => { moved.current = false; },
    cancelGesture: () => gesture.current.cancel(),
    pointerCount: () => gesture.current.count(),
  }), [mv, size, get, base, set, animateTo, zoomRequest]);
}
