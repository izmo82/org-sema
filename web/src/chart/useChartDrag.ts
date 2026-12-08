// Şemada sürükle-bırak (senaryo düzenleme). dnd-kit algılayıcıları (işaretçi + klavye) sürüklemeyi başlatır/bitirir;
// hedef, geçerlilik ve hareket burada.
//
// - Hedef: işaretçinin dünya koordinatındaki düğüm (yerleşim dikdörtgenleri üzerinde isabet testi; dnd-kit
//   droppable'ı kullanılmaz, çünkü kartlar dönüştürülmüş tuvalde ve ayıklanıyor).
// - Geçerlilik sürükleme başına bir kez: createDropJudge (kaynağın astları önceden çıkarılır) → düğüm başına karar;
//   ChartNode'a bir kez prop olarak gider. Kare başına React çizimi yok: üzerindeki hedef DOM özniteliğiyle işaretlenir.
// - Kopya kart (DragCard) dünya katmanında: işaretçiyi doğrudan izler ama işaretçinin sağ üstüne kayar (dokunmada daha
//   çok; parmak ve kopya hedefi örtmez, hedefin çerçevesi görünür). Kopyanın üstünde küçük etiket nereye ineceğini
//   ("<ad> altına") ya da hangi kartın neden reddettiğini ("<ad>: <neden>") söyler; geçersiz hedefte kopya soluklaşır
//   ve kesik kırmızı çerçeve alır, reddeden kart soluk kalmaz ve kendi kesik kırmızı halkasını alır (data-over /
//   data-drop-over, DOM'a doğrudan yazılır; kare başına React çizimi yok). Kaldırınca --lift-scale ve gölge, yatay hıza
//   göre --tilt (Motion yayıyla sönümlü, CSSOM ile yazılır). Geçerli bırakmada kopya, yeniden yerleşimdeki yeni
//   yerine springs.gentle ile oturur (gerçek düğüm o sırada gizli), sonra yer değiştirir. Geçersiz bırakma ya da
//   iptalde kaynağa yaylanarak döner; neden aria-live ile duyurulur.
// - Klavye: Boşluk kaldırır, oklar geçerli hedefler arasında gezer (kamera izler), Boşluk/Enter bırakır, Esc/Tab iptal.
// - Kenara yaklaşan işaretçi tuvali kaydırır (otomatik kaydırma).
import { KeyboardSensor, PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom';
import type { BeforeDragStartEvent, DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/react';
import type { OpBody, OrgState } from '@os/domain';
import { animate, motionValue, type MotionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { liftScale, tiltFromVelocity } from '../canvasMotion.ts';
import { t } from '../i18n/tr.ts';
import { reducedTransition, springs } from '../motion.ts';
import type { NodeMV } from './ChartNode.tsx';
import { chipOffset, clampCopy, createDropJudge, dragChipText, hitTest, keyboardCopySpot, nextTarget, sourceOfNode, targetOfNode, type CopySpot, type DropReason, type DropVerdict } from './dnd.ts';
import { BASE, type ChartLayout, type ChartStructure, type LaidOutNode } from './layout.ts';
import type { Viewport } from './useViewport.ts';

/** Fare/kalem: 6 px hareketle başlar (tıklama ve çift tıklama aynen çalışır). Dokunma: 350 ms uzun basış. */
export const LONG_PRESS_MS = 350;
const MOUSE_DISTANCE = 6;
const TOUCH_TOLERANCE = 6;

export const DRAG_SENSORS = [
  PointerSensor.configure({
    activationConstraints: (e: PointerEvent) => (e.pointerType === 'touch'
      ? [new PointerActivationConstraints.Delay({ value: LONG_PRESS_MS, tolerance: TOUCH_TOLERANCE })]
      : [new PointerActivationConstraints.Distance({ value: MOUSE_DISTANCE })]),
  }),
  KeyboardSensor.configure({
    keyboardCodes: { start: ['Space'], end: ['Space', 'Enter'], cancel: ['Escape', 'Tab'], up: [], down: [], left: [], right: [] },
  }),
];
/**
 * dnd-kit eklentileri kapalı: Accessibility düğüme role/tabindex yazar (ağacın treeitem/dolaşan tabindex düzenini
 * bozar), Feedback dönüştürülmüş tuvali izleyemez, Cursor/PreventSelection satır içi <style> enjekte eder (CSP
 * style-src 'self'). İmleç ve seçim engeli `html[data-dragging]` CSS kuralıyla, duyurular kendi aria-live alanımızla.
 */
export const DRAG_PLUGINS: never[] = [];

const EDGE = 56;
const EDGE_SPEED = 16;
const TILT_IDLE_MS = 80;
/** İşaretçi bir hedefte bu kadar durunca hedef duyurulur. */
const POINTER_ANNOUNCE_MS = 450;
/** Kopyanın işaretçiye göre kayması (ekran pikseli): sol alt köşesi işaretçinin bu kadar sağ üstünde. */
export const COPY_OFFSET = { mouse: { x: 14, y: 14 }, touch: { x: 22, y: 48 } } as const;
/** Klavye sürüklemesinde kopya ile hedef arası boşluk ve kopyanın üstündeki etiketin payı (ekran pikseli). */
export const KEY_COPY_GAP = 16;
export const KEY_COPY_CHIP = 32;
/** Kopya ve etiketin görünür tuval kenarından uzaklığı (ekran pikseli). */
export const COPY_EDGE_PAD = 8;

export interface DragOverlayState {
  srcId: string;
  kind: LaidOutNode['kind'];
  /** Kaynağın DOM kopyası (aria/odak öznitelikleri temizlenmiş). */
  clone: HTMLElement | null;
  phase: 'lifted' | 'settling';
  grab: { x: number; y: number };
  /** Kamera ölçeği (sürükleme başında): etiket ekranda sabit boyutta kalsın diye ters ölçek. */
  cam: number;
}

export interface DragSession {
  srcId: string;
  validity: ReadonlyMap<string, 'valid' | 'invalid'>;
  role: 'source' | 'hidden';
}

interface Active {
  srcId: string;
  mode: 'pointer' | 'keyboard';
  verdict: (nodeId: string) => DropVerdict | null;
  overId: string | null;
  client: { x: number; y: number };
  /** Kart sol üstüne göre tutma noktası (dünya birimi). */
  grab: { x: number; y: number };
  vx: number;
  lastMove: { x: number; t: number };
}

export interface ChartDragDeps {
  enabled: boolean;
  view: OrgState | null;
  onDrop: ((body: OpBody) => void) | null;
  layoutRef: RefObject<ChartLayout>;
  mvs: RefObject<Map<string, NodeMV>>;
  els: RefObject<Map<string, HTMLElement>>;
  chartEl: RefObject<HTMLDivElement | null>;
  vp: Viewport;
  structure: ChartStructure;
  reduce: boolean;
  detailK: () => number;
  nameOf: (id: string) => string;
  describe: (body: OpBody) => string;
  onStart: () => void;
  expand: (id: string) => void;
  announce: (msg: string) => void;
}

export type DragMV = {
  x: MotionValue<number>; y: MotionValue<number>; k: MotionValue<number>; o: MotionValue<number>; tilt: MotionValue<number>;
  /** İşaretçiye göre kayma (dünya birimi; klavyede 0). */
  ox: MotionValue<number>; oy: MotionValue<number>;
  /** Görünür tuvale sığdırma kayması (dünya birimi; kare başına yazılır, bırakınca söner). */
  cx: MotionValue<number>; cy: MotionValue<number>;
  /** Üzerinde durulan kartın yanındaki yer (dünya) ve ona geçiş oranı (0: parmağı izler, 1: kartın yanında). */
  sx: MotionValue<number>; sy: MotionValue<number>; sw: MotionValue<number>;
};

export interface ChartDrag {
  session: DragSession | null;
  overlay: DragOverlayState | null;
  mv: DragMV;
  /** Kopya kartın kökü: hedef durumu (data-over) ve etiket metni buraya yazılır. */
  cardRef: RefObject<HTMLDivElement | null>;
  handlers: {
    onBeforeDragStart: (e: BeforeDragStartEvent) => void;
    onDragStart: (e: DragStartEvent) => void;
    onDragMove: (e: DragMoveEvent) => void;
    onDragEnd: (e: DragEndEvent) => void;
  };
  /** Yerleşim efekti hedefleri verdikten sonra çağrılır: bırakınca oturma burada başlar. */
  afterLayout: (layout: ChartLayout, byId: ReadonlyMap<string, LaidOutNode>) => void;
  isDragging: () => boolean;
}

const reasonText = (r: DropReason) => t(`dnd.reason.${r}`);
const overState = (v: DropVerdict | null): 'valid' | 'invalid' | 'noop' | null => {
  if (!v) return null;
  if (v.ok) return 'valid';
  return v.reason === 'noop' ? 'noop' : 'invalid';
};
const NO_VALIDITY: ReadonlyMap<string, 'valid' | 'invalid'> = new Map();

export function useChartDrag(d: ChartDragDeps): ChartDrag {
  const deps = useRef(d);
  deps.current = d;
  const [session, setSession] = useState<DragSession | null>(null);
  const [overlay, setOverlay] = useState<DragOverlayState | null>(null);
  const [mv] = useState<DragMV>(() => ({ x: motionValue(0), y: motionValue(0), k: motionValue(1), o: motionValue(1), tilt: motionValue(0), ox: motionValue(0), oy: motionValue(0),
    cx: motionValue(0), cy: motionValue(0), sx: motionValue(0), sy: motionValue(0), sw: motionValue(0) }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const active = useRef<Active | null>(null);
  /** Etiketin ekrandaki boyutu (px; hedef değişince ölçülür) ve görünür tuval (ekran px; sürükleme başında). */
  const chipBox = useRef({ w: 0, h: 0 });
  const screenBox = useRef({ left: 0, top: 0, right: 0, bottom: 0 });
  /** Kopyanın yanına oturduğu kart (işaretçi modunda). */
  const snapId = useRef<string | null>(null);
  /** Kopyanın hedefe göre yanı: etiket hedefe bakan kenarla hizalanır (data-side; solda sağ kenarlar hizalı). */
  const side = useRef<CopySpot['side'] | null>(null);
  const setSide = useCallback((next: CopySpot['side'] | null) => {
    side.current = next;
    const card = cardRef.current;
    if (!card) return;
    if (next) card.dataset.side = next;
    else delete card.dataset.side;
  }, []);
  /** Geçerli bırakmadan sonra yeni yerleşimi bekleyen oturma. */
  const settling = useRef<{ srcId: string; timer: number } | null>(null);
  const raf = useRef(0);
  const tiltIdle = useRef<number | undefined>(undefined);
  const keyHandler = useRef<((e: KeyboardEvent) => void) | null>(null);
  /** Klavyeyle başlayan sürüklemede, bitince odak taşınan karta geri döner (gizlenen kart odağı düşürür). */
  const refocus = useRef<string | null>(null);

  const transition = () => (deps.current.reduce ? reducedTransition : springs.gentle);

  const toWorld = useCallback((c: { x: number; y: number }) => {
    const el = deps.current.chartEl.current;
    const r = el?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const v = deps.current.vp.get();
    return { x: (c.x - r.left - v.x) / v.s, y: (c.y - r.top - v.y) / v.s };
  }, []);

  const markOver = useCallback((prev: string | null, next: string | null, v: DropVerdict | null) => {
    const state = overState(v);
    const els = deps.current.els.current;
    if (prev) els?.get(prev)?.removeAttribute('data-drop-over');
    if (next && state) els?.get(next)?.setAttribute('data-drop-over', state);
    // imleç: geçersiz hedefin üstünde "bırakılamaz" (html[data-drop-over='invalid'], canvas.css)
    const root = document.documentElement;
    if (next && state) root.dataset.dropOver = state;
    else delete root.dataset.dropOver;
    // kopya: durum + iniş/neden etiketi
    const card = cardRef.current;
    if (!card) return;
    const text = card.querySelector('.drag-card__chip-text');
    if (next && v && state) {
      card.dataset.over = state;
      const label = dragChipText(v, deps.current.nameOf(next));
      if (text) text.textContent = label;
      // etiket en çok iki satır: uzun metinde genişlik harf sayısıyla büyür (canvas.css, --chip-chars; CSSOM ile yazılır)
      card.style.setProperty('--chip-chars', String(label.length));
      // etiket ekranda sabit boyutlu: tuvale sığdırma için bir kez ölçülür (yalnız hedef değişince; kare başına değil)
      const r = card.querySelector('.drag-card__chip')?.getBoundingClientRect();
      chipBox.current = r ? { w: r.width, h: r.height + 8 } : { w: 0, h: 0 };
    } else {
      delete card.dataset.over;
      card.style.removeProperty('--chip-chars');
      if (text) text.textContent = '';
      chipBox.current = { w: 0, h: 0 };
    }
  }, []);

  const announceOver = useCallback((id: string | null, v: DropVerdict | null) => {
    if (!id || !v) return;
    const target = deps.current.nameOf(id);
    if (v.ok) deps.current.announce(t('dnd.overValid', { target }));
    else if (v.reason === 'noop') deps.current.announce(t('dnd.overNoop', { target }));
    else deps.current.announce(t('dnd.overInvalid', { target, reason: reasonText(v.reason) }));
  }, []);

  /** İşaretçide hedef duyurusu, imleç hedefte bir an durunca (her geçişte okunmasın). */
  const overAnnounce = useRef(0);
  const setOver = useCallback((id: string | null, immediate: boolean) => {
    const a = active.current;
    if (!a || a.overId === id) return;
    const v = id ? a.verdict(id) : null;
    markOver(a.overId, id, v);
    a.overId = id;
    window.clearTimeout(overAnnounce.current);
    if (immediate) announceOver(id, v);
    else if (id) overAnnounce.current = window.setTimeout(() => { if (active.current?.overId === id) announceOver(id, v); }, POINTER_ANNOUNCE_MS);
  }, [markOver, announceOver]);

  /**
   * İşaretçi modunda kopya parmağı/işaretçiyi izler; hedef isabet testiyle bulunur. Bir kartın üstündeyken kopya o kartın
   * yanına oturur (keyboardCopySpot; kısa yay, azaltılmış harekette anlık): kart ve adı açık kalır. Kopya ve etiketi her
   * durumda görünür tuvalin içinde tutulur (clampCopy).
   */
  const follow = useCallback(() => {
    const a = active.current;
    if (!a || a.mode !== 'pointer') return;
    const dd = deps.current;
    const w = toWorld(a.client);
    mv.x.set(w.x - a.grab.x);
    mv.y.set(w.y - a.grab.y);
    const nodes = dd.layoutRef.current?.nodes ?? [];
    const hit = hitTest(nodes, w, (id) => id !== a.srcId && targetOfNode(id) !== null);
    setOver(hit, false);

    const v = dd.vp.get();
    const s = v.s || 1;
    const el = dd.chartEl.current;
    const cr = el?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const sb = screenBox.current;
    const bounds = { x: (sb.left - cr.left - v.x) / s, y: (sb.top - cr.top - v.y) / s, w: (sb.right - sb.left) / s, h: (sb.bottom - sb.top) / s };
    const src = nodes.find((n) => n.id === a.srcId);
    const lift = liftScale(dd.reduce);
    const k = mv.k.get() * lift; // kaldırma büyümesi payı
    const cw = (src ? BASE[src.kind].w : 216) * k;
    const size = { w: cw, h: (src ? BASE[src.kind].h : 64) * k, chipW: chipBox.current.w / s, chipH: chipBox.current.h / s, chipDx: chipOffset(side.current, cw, chipBox.current.w / s) };
    const pad = COPY_EDGE_PAD / s;
    const px = mv.x.get() + mv.ox.get();
    const py = mv.y.get() + mv.oy.get();
    const c = clampCopy({ x: px, y: py }, size, bounds, pad);
    mv.cx.set(c.x - px);
    mv.cy.set(c.y - py);

    if (a.overId === snapId.current) return;
    snapId.current = a.overId;
    const tr = dd.reduce ? reducedTransition : springs.snappy;
    const n = a.overId ? nodes.find((x) => x.id === a.overId) : undefined;
    if (!n) { setSide(null); animate(mv.sw, 0, tr); return; }
    const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;
    const spot = keyboardCopySpot(n, size, nodes, { gap: KEY_COPY_GAP / s, chip: Math.max(size.chipH, KEY_COPY_CHIP / s), chipW: size.chipW, phone, bounds, pad });
    setSide(spot.side);
    const to = clampCopy(spot, { ...size, chipDx: chipOffset(spot.side, size.w, size.chipW) }, bounds, pad);
    // kopya tutma noktasından büyür: görünen kutu konumun (lift − 1) × tutma noktası kadar solunda/üstünde başlar
    const gx = to.x + a.grab.x * (lift - 1);
    const gy = to.y + a.grab.y * (lift - 1);
    if (mv.sw.get() > 0.5) {
      // karttan karta: yer yayla kayar
      animate(mv.sx, gx, tr);
      animate(mv.sy, gy, tr);
    } else {
      mv.sx.jump(gx);
      mv.sy.jump(gy);
    }
    animate(mv.sw, 1, tr);
  }, [mv, toWorld, setOver, setSide]);

  // Kenara yakın işaretçi: tuval o yöne kayar (kare başına; kopya ve hedef yeniden hesaplanır)
  const edgeLoop = useCallback(() => {
    const a = active.current;
    const el = deps.current.chartEl.current;
    if (!a || a.mode !== 'pointer' || !el) { raf.current = 0; return; }
    const r = el.getBoundingClientRect();
    const speed = (dist: number) => (dist < EDGE ? Math.min(1, (EDGE - dist) / EDGE) * EDGE_SPEED : 0);
    const dx = speed(a.client.x - r.left) - speed(r.right - a.client.x);
    const dy = speed(a.client.y - r.top) - speed(r.bottom - a.client.y);
    if (dx || dy) {
      const v = deps.current.vp.get();
      deps.current.vp.set({ ...v, x: v.x + dx, y: v.y + dy });
      follow();
    }
    raf.current = requestAnimationFrame(edgeLoop);
  }, [follow]);

  const cleanup = useCallback(() => {
    const a = active.current;
    if (a) markOver(a.overId, null, null);
    else markOver(null, null, null);
    setSide(null);
    active.current = null;
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    window.clearTimeout(tiltIdle.current);
    window.clearTimeout(overAnnounce.current);
    if (keyHandler.current) {
      document.removeEventListener('keydown', keyHandler.current, true);
      keyHandler.current = null;
    }
    delete document.documentElement.dataset.dragging;
    delete deps.current.chartEl.current?.dataset.dragging;
  }, [markOver, setSide]);

  const finish = useCallback(() => {
    if (settling.current) window.clearTimeout(settling.current.timer);
    settling.current = null;
    setOverlay(null);
    setSession(null);
    const id = refocus.current;
    refocus.current = null;
    if (id) requestAnimationFrame(() => deps.current.els.current?.get(id)?.focus({ preventScroll: true }));
  }, []);

  /** Kopyayı dünya noktasına yayla götür; bitince `done`. */
  const flyTo = useCallback((to: { x: number; y: number; k: number; o?: number }, done: () => void) => {
    const tr = transition();
    animate(mv.tilt, 0, deps.current.reduce ? reducedTransition : springs.snappy);
    // kopya işaretçinin sağ üstünden hedef yerine iner: kayma da aynı yayla söner
    const cs = [animate(mv.x, to.x, tr), animate(mv.y, to.y, tr), animate(mv.k, to.k, tr), animate(mv.ox, 0, tr), animate(mv.oy, 0, tr),
      animate(mv.cx, 0, tr), animate(mv.cy, 0, tr), animate(mv.sw, 0, tr)];
    snapId.current = null;
    if (to.o !== undefined) cs.push(animate(mv.o, to.o, deps.current.reduce ? reducedTransition : { duration: 0.24, ease: 'easeOut' }));
    void Promise.all(cs.map((c) => c.finished)).then(done, done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mv]);

  const springBack = useCallback((srcId: string) => {
    const m = deps.current.mvs.current?.get(srcId);
    setOverlay((o) => (o ? { ...o, phase: 'settling' } : o));
    if (!m) { finish(); return; }
    flyTo({ x: m.x.get(), y: m.y.get(), k: m.k.get() }, finish);
  }, [flyTo, finish]);

  // ---- Klavye: oklarla geçerli hedefler arasında ----
  const keyMove = useCallback((key: string) => {
    const a = active.current;
    if (!a) return;
    const L = deps.current.layoutRef.current;
    if (!L) return;
    const center = (n: LaidOutNode) => ({ id: n.id, cx: n.x + n.w / 2, cy: n.y + n.h / 2 });
    const pts = L.nodes.filter((n) => n.id !== a.srcId && a.verdict(n.id)?.ok).map(center);
    const fromNode = L.nodes.find((n) => n.id === (a.overId ?? a.srcId));
    const from = fromNode ? center(fromNode) : { cx: 0, cy: 0 };
    const next = nextTarget(pts, from, key, a.overId);
    if (!next) {
      deps.current.announce(t('dnd.noTargetDir'));
      return;
    }
    const n = L.nodes.find((x) => x.id === next)!;
    setOver(next, true);
    const k = deps.current.detailK();
    const src = L.nodes.find((x) => x.id === a.srcId);
    // kopya ortasından büyür (klavyede tutma noktası kartın ortası): yer, görünen (büyümüş) kutuya göre seçilir
    const lift = liftScale(deps.current.reduce);
    const w0 = (src ? BASE[src.kind].w : n.w) * k;
    const h0 = (src ? BASE[src.kind].h : n.h) * k;
    const w = w0 * lift;
    const h = h0 * lift;
    // kopya hedefin kutusunun yanına oturur (sağ, yer yoksa sol; telefonda alt): hedef, adı ve çerçevesi açık kalır,
    // iniş etiketi kopyanın üstünde. Kaynağın izi ("eski yer") de engel sayılır, örtülmez. Boşluk ve etiket payı
    // ekranda sabit (kamera ölçeğine bölünür); etiketin ölçüsü setOver'da ölçüldü (iki satıra sarabilir).
    const cam = deps.current.vp.get().s || 1;
    const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;
    const chip = Math.max(chipBox.current.h, KEY_COPY_CHIP) / cam;
    const chipW = chipBox.current.w / cam;
    const to = keyboardCopySpot(n, { w, h }, L.nodes, { gap: KEY_COPY_GAP / cam, chip, chipW, phone });
    setSide(to.side);
    const tr = deps.current.reduce ? reducedTransition : springs.snappy;
    animate(mv.x, to.x + (w - w0) / 2, tr);
    animate(mv.y, to.y + (h - h0) / 2, tr);
    animate(mv.k, k, tr);
    const cx = to.x + chipOffset(to.side, w, chipW);
    const x0 = Math.min(n.x, to.x, cx);
    const y0 = Math.min(n.y, to.y - chip);
    void deps.current.vp.focus({ x: x0, y: y0, w: Math.max(n.x + n.w, to.x + w, cx + chipW) - x0, h: Math.max(n.y + n.h, to.y + h) - y0 });
  }, [mv, setOver, setSide]);

  const onBeforeDragStart = useCallback((e: BeforeDragStartEvent) => {
    const id = String(e.operation.source?.id ?? '');
    const dd = deps.current;
    if (!dd.enabled || !dd.view || !sourceOfNode(id) || dd.vp.pointerCount() > 1 || settling.current) e.preventDefault();
  }, []);

  const onDragStart = useCallback((e: DragStartEvent) => {
    const dd = deps.current;
    const srcId = String(e.operation.source?.id ?? '');
    const src = sourceOfNode(srcId);
    const view = dd.view;
    const m = dd.mvs.current?.get(srcId);
    const el = dd.els.current?.get(srcId);
    const L = dd.layoutRef.current;
    const srcNode = L?.nodes.find((n) => n.id === srcId);
    if (!src || !view || !m || !srcNode) return;
    dd.vp.cancelGesture();
    dd.onStart();
    // klavye algılayıcısı kaynağı görünür alana kaydırmaya çalışır: tuval kaydırılmaz (kamera dönüşümle)
    const chart = dd.chartEl.current;
    if (chart) { chart.scrollTop = 0; chart.scrollLeft = 0; }
    el?.removeAttribute('data-pressing');

    const judge = createDropJudge(view, src);
    const cache = new Map<string, DropVerdict | null>();
    const verdict = (id: string): DropVerdict | null => {
      if (cache.has(id)) return cache.get(id)!;
      const target = targetOfNode(id);
      const v = target ? judge(target) : null;
      cache.set(id, v);
      return v;
    };
    // geçerlilik sürükleme başına bir kez (tüm ağaç; ayrıntı düzeyi sürükleme sırasında değişse de hazır)
    const validity = new Map<string, 'valid' | 'invalid'>();
    for (const id of dd.structure.byId.keys()) {
      if (id === srcId) continue;
      const v = verdict(id);
      if (!v) continue;
      if (v.ok) validity.set(id, 'valid');
      else if (v.reason !== 'noop') validity.set(id, 'invalid');
    }
    const keyboard = e.operation.activatorEvent instanceof KeyboardEvent;
    const pos = e.operation.position.current;
    const client = { x: pos.x, y: pos.y };
    const k = m.k.get();
    const start = { x: m.x.get(), y: m.y.get() };
    const w = keyboard ? { x: start.x + BASE[srcNode.kind].w * k / 2, y: start.y + BASE[srcNode.kind].h * k / 2 } : toWorld(client);
    const grab = { x: w.x - start.x, y: w.y - start.y };
    active.current = { srcId, mode: keyboard ? 'keyboard' : 'pointer', verdict, overId: null, client, grab, vx: 0, lastMove: { x: client.x, t: performance.now() } };

    mv.x.jump(start.x);
    mv.y.jump(start.y);
    mv.k.jump(k);
    mv.o.jump(1);
    mv.tilt.jump(0);
    mv.ox.jump(0);
    mv.oy.jump(0);
    mv.cx.jump(0);
    mv.cy.jump(0);
    mv.sw.jump(0);
    snapId.current = null;
    setSide(null);
    chipBox.current = { w: 0, h: 0 };
    // görünür tuval: tuval kutusu ∩ pencere, yapışkan antedin altı (telefonda sayfa kayabilir)
    if (chart) {
      const r = chart.getBoundingClientRect();
      const stickyTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top')) || 0;
      screenBox.current = { left: Math.max(r.left, 0), top: Math.max(r.top, stickyTop), right: Math.min(r.right, window.innerWidth), bottom: Math.min(r.bottom, window.innerHeight) };
    }
    const cam = dd.vp.get().s;
    if (!keyboard) {
      // kopya işaretçinin sağ üstüne kayar (dokunmada daha çok): işaretçinin altındaki hedef ve çerçevesi görünür kalır
      const ev = e.operation.activatorEvent;
      const off = ev instanceof PointerEvent && ev.pointerType === 'touch' ? COPY_OFFSET.touch : COPY_OFFSET.mouse;
      const tr = dd.reduce ? reducedTransition : springs.snappy;
      animate(mv.ox, grab.x + off.x / cam, tr);
      animate(mv.oy, grab.y - off.y / cam - BASE[srcNode.kind].h * k, tr);
    }
    let clone: HTMLElement | null = null;
    if (el) {
      clone = el.cloneNode(true) as HTMLElement;
      for (const a of ['style', 'role', 'tabindex', 'aria-label', 'aria-level', 'aria-setsize', 'aria-posinset', 'aria-expanded', 'aria-selected', 'data-node-id', 'data-draggable', 'data-pressing', 'data-drop-over']) clone.removeAttribute(a);
      // kopyada seçim/hedef halkası olmaz (yalnız kartın kendisi taşınır)
      clone.classList.remove('is-drag-source', 'is-drag-hidden', 'is-selected', 'is-drop-valid', 'is-drop-invalid');
      for (const n of clone.querySelectorAll('.is-selected')) n.classList.remove('is-selected');
      clone.setAttribute('aria-hidden', 'true');
    }
    setOverlay({ srcId, kind: srcNode.kind, clone, phase: 'lifted', grab: { x: grab.x / k, y: grab.y / k }, cam });
    setSession({ srcId, validity, role: 'source' });
    document.documentElement.dataset.dragging = '1';
    if (chart) chart.dataset.dragging = '1';

    const name = dd.nameOf(srcId);
    dd.announce(keyboard ? t('dnd.lifted', { name }) : t('dnd.liftedPointer', { name }));
    if (keyboard) {
      const onKey = (ev: KeyboardEvent) => {
        if (!ev.key.startsWith('Arrow') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        ev.preventDefault();
        ev.stopPropagation();
        keyMove(ev.key);
      };
      keyHandler.current = onKey;
      document.addEventListener('keydown', onKey, true);
    } else {
      raf.current = requestAnimationFrame(edgeLoop);
    }
  }, [mv, toWorld, keyMove, edgeLoop, setSide]);

  const onDragMove = useCallback((e: DragMoveEvent) => {
    const a = active.current;
    if (!a || a.mode !== 'pointer') return;
    const p = e.to ?? e.operation.position.current;
    a.client = { x: p.x, y: p.y };
    follow();
    // eğim: yatay hızın üstel ortalaması → tiltFromVelocity → yay (yarıda kesilen yay hızını korur)
    const now = performance.now();
    const dt = Math.max(1, now - a.lastMove.t);
    const inst = ((p.x - a.lastMove.x) / dt) * 1000;
    a.vx = a.vx * 0.7 + inst * 0.3;
    a.lastMove = { x: p.x, t: now };
    const tr = deps.current.reduce ? reducedTransition : springs.snappy;
    animate(mv.tilt, tiltFromVelocity(a.vx, deps.current.reduce), tr);
    window.clearTimeout(tiltIdle.current);
    tiltIdle.current = window.setTimeout(() => {
      if (active.current) active.current.vx = 0;
      animate(mv.tilt, 0, tr);
    }, TILT_IDLE_MS);
  }, [mv, follow]);

  const onDragEnd = useCallback((e: DragEndEvent) => {
    const a = active.current;
    if (!a) return;
    const dd = deps.current;
    const { srcId, overId } = a;
    const v = overId ? a.verdict(overId) : null;
    refocus.current = a.mode === 'keyboard' ? srcId : null;
    cleanup();
    // hedef işaretleri hemen söner (kopya oturur ya da döner)
    setSession((s) => (s ? { ...s, validity: NO_VALIDITY } : s));
    const name = dd.nameOf(srcId);
    if (e.canceled) {
      dd.announce(t('dnd.canceled', { name }));
      springBack(srcId);
      return;
    }
    if (!overId || !v) {
      dd.announce(t('dnd.noTarget', { name }));
      springBack(srcId);
      return;
    }
    if (!v.ok) {
      dd.announce(v.reason === 'noop' ? t('dnd.canceled', { name }) : t('dnd.invalidDrop', { reason: reasonText(v.reason), name }));
      springBack(srcId);
      return;
    }
    // geçerli: yeni yerleşim gelince kopya yeni yere oturur (afterLayout); gelmezse kaynağa döner
    setSession((s) => (s ? { ...s, role: 'hidden' } : s));
    setOverlay((o) => (o ? { ...o, phase: 'settling' } : o));
    settling.current = {
      srcId,
      timer: window.setTimeout(() => {
        if (settling.current?.srcId !== srcId) return;
        settling.current = null;
        springBack(srcId);
      }, 900),
    };
    dd.expand(overId);
    dd.announce(t('dnd.dropped', { text: dd.describe(v.body) }));
    dd.onDrop?.(v.body);
  }, [cleanup, springBack]);

  const afterLayout = useCallback((layout: ChartLayout, byId: ReadonlyMap<string, LaidOutNode>) => {
    const s = settling.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    settling.current = null;
    const dd = deps.current;
    const k = dd.detailK();
    const n = byId.get(s.srcId);
    const m = dd.mvs.current?.get(s.srcId);
    if (n && m) {
      // gerçek düğüm hedefine atlar ve gizli kalır; kopya oraya oturunca yer değiştirir
      m.x.jump(n.x); m.y.jump(n.y); m.k.jump(k); m.o.jump(1);
      flyTo({ x: n.x, y: n.y, k }, finish);
      return;
    }
    // yeni yerinde çizilmiyor (kapalı dal ya da üst ayrıntı düzeyi): en yakın görünen atasına süzülüp solar
    let a = dd.structure.parentOf.get(s.srcId) ?? null;
    while (a && !byId.has(a)) a = dd.structure.parentOf.get(a) ?? null;
    const target = a ? byId.get(a) : layout.nodes[0];
    if (!target) { finish(); return; }
    flyTo({ x: target.x, y: target.y, k, o: 0 }, finish);
  }, [flyTo, finish]);

  // Eğim değeri CSSOM ile yazılır (satır içi stil özniteliği yok)
  useEffect(() => () => { cleanup(); if (settling.current) window.clearTimeout(settling.current.timer); }, [cleanup]);
  // Düzenleme kapanınca (ör. salt okunur senaryo) süren sürükleme iptal
  useEffect(() => {
    if (!d.enabled && active.current) {
      const id = active.current.srcId;
      cleanup();
      springBack(id);
    }
  }, [d.enabled, cleanup, springBack]);

  const handlers = useMemo(() => ({ onBeforeDragStart, onDragStart, onDragMove, onDragEnd }), [onBeforeDragStart, onDragStart, onDragMove, onDragEnd]);
  const isDragging = useCallback(() => active.current !== null || settling.current !== null, []);

  return { session, overlay, mv, cardRef, handlers, afterLayout, isDragging };
}
