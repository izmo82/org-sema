// Hastane panosunda sürükle-bırak (senaryo + yönetici). Şemanın (Task 11) sözleşmesi ve parçaları ortak: DRAG_SENSORS /
// DRAG_PLUGINS, DragCard kopyası (burada sabit katmanda, ekran pikseli), data-over etiketi, tiltFromVelocity,
// --lift-scale, dnd.* duyuruları. Hedef işaretçinin altındaki sütun (başta ölçülür, pano kayınca yeniden); kare başına
// React çizimi yok (DOM öznitelikleri + Motion değerleri). Kopya işaretçinin sağ üstünde, sütun üstündeyken o sütunun
// başlığının altında; pano kenarında yatay otomatik kaydırma. Klavye: Boşluk kaldırır, oklar sütun değiştirir,
// Boşluk/Enter bırakır, Esc/Tab vazgeçer; odak taşınan öğeye döner. Geçerli bırakmada işlem gönderilir, öğe hedefte
// gizli doğar ve kopya ona springs.gentle ile oturur (`afterCommit`); hedef görünmüyorsa o yöne süzülüp solar.
// "Başka hastaneye taşı…" aynı uçuşu kullanır (`flyMove`). Azaltılmış harekette eğim/büyüme yok, geçişler ≤120 ms.
import type { BeforeDragStartEvent, DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/react';
import type { Id, OpBody, OrgState } from '@os/domain';
import { animate, motionValue } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { tiltFromVelocity } from '../canvasMotion.ts';
import { COPY_EDGE_PAD, COPY_OFFSET, KEY_COPY_CHIP, type DragMV, type DragOverlayState } from '../chart/useChartDrag.ts';
import { t } from '../i18n/tr.ts';
import { reducedTransition, springs } from '../motion.ts';
import { cloneOf, esc, markDragEnd } from './dragDom.ts';
import {
  columnAt, dragId, hospitalChipText, hospitalDropToOp, keyboardCopySpot, nextColumn, parseDragId, pointerCopySpot, sourceHospital,
  type ColumnRect, type HospitalDrag, type ScreenRect,
} from './hospitalDnd.ts';

const EDGE = 56;
const EDGE_SPEED = 14;
const TILT_IDLE_MS = 80;
const POINTER_ANNOUNCE_MS = 450;
/** Geçerli bırakmadan sonra yeni çizim bu sürede gelmezse kopya kaynağa döner. */
const SETTLE_WAIT_MS = 900;

export interface HospitalDragDeps {
  enabled: boolean;
  view: OrgState | null;
  boardRef: RefObject<HTMLDivElement | null>;
  /** Sütunların pano sırası. */
  order: readonly Id[];
  reduce: boolean;
  hospitalName: (id: Id) => string;
  sourceName: (src: HospitalDrag) => string;
  /** Duyuru metni (işlemin anlatımı; efor korunuyorsa uyarıyla). */
  describe: (body: OpBody) => string;
  announce: (msg: string) => void;
  /** İşlemi gönderir (ekran hedef grubu önce açar). */
  commit: (body: OpBody, src: HospitalDrag, target: Id) => void;
  /** Sütunu görünür alana getirir (telefonda o sütuna geçer). */
  showColumn: (id: Id, instant: boolean) => void;
}

export interface HospitalDragSession { key: string; hospitalId: Id }

interface Active {
  src: HospitalDrag;
  key: string;
  srcHospital: Id;
  mode: 'pointer' | 'keyboard';
  overId: Id | null;
  client: { x: number; y: number };
  offset: { x: number; y: number };
  size: { w: number; h: number };
  cols: (ColumnRect & { headerBottom: number })[];
  bounds: ScreenRect;
  vx: number;
  lastMove: { x: number; t: number };
}

interface Settle { key: string; target: Id; refocus: boolean; timer: number }

type Over = 'valid' | 'noop' | null;

export function useHospitalDrag(d: HospitalDragDeps) {
  const deps = useRef(d);
  deps.current = d;
  const [session, setSession] = useState<HospitalDragSession | null>(null);
  const [overlay, setOverlay] = useState<DragOverlayState | null>(null);
  const [mv] = useState<DragMV>(() => ({
    x: motionValue(0), y: motionValue(0), k: motionValue(1), o: motionValue(1), tilt: motionValue(0), ox: motionValue(0), oy: motionValue(0),
    cx: motionValue(0), cy: motionValue(0), sx: motionValue(0), sy: motionValue(0), sw: motionValue(0),
  }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const active = useRef<Active | null>(null);
  const settle = useRef<Settle | null>(null);
  const chip = useRef(0);
  const raf = useRef(0);
  const tiltIdle = useRef<number | undefined>(undefined);
  const overAnnounce = useRef<number | undefined>(undefined);
  const keyHandler = useRef<((e: KeyboardEvent) => void) | null>(null);
  const scrollHandler = useRef<(() => void) | null>(null);
  const refocusKey = useRef<string | null>(null);

  const tr = () => (deps.current.reduce ? reducedTransition : springs.snappy);
  const gentle = () => (deps.current.reduce ? reducedTransition : springs.gentle);

  const columnEl = (id: Id) => deps.current.boardRef.current?.querySelector<HTMLElement>(`[data-column-id="${esc(id)}"]`) ?? null;
  const itemEl = (key: string, col?: Id) => {
    const root = col ? columnEl(col) : deps.current.boardRef.current;
    return root?.querySelector<HTMLElement>(`[data-drag-id="${esc(key)}"]`) ?? null;
  };

  /** Sütun dikdörtgenleri ve görünür pano alanı (yapışkan antedin altı, pencere içi). */
  const measure = useCallback((a: Active) => {
    const board = deps.current.boardRef.current;
    if (!board) return;
    const stickyTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top')) || 0;
    const br = board.getBoundingClientRect();
    a.bounds = { left: Math.max(br.left, 0), top: Math.max(br.top, stickyTop), right: Math.min(br.right, window.innerWidth), bottom: Math.min(br.bottom, window.innerHeight) };
    a.cols = [...board.querySelectorAll<HTMLElement>('[data-column-id]')].map((el) => {
      const r = el.getBoundingClientRect();
      const head = el.querySelector('.hosp-col__head')?.getBoundingClientRect();
      // görünür kısmı: pano dışında kalan sütun parçası hedef sayılmaz
      return {
        id: el.dataset.columnId!, left: Math.max(r.left, a.bounds.left), right: Math.min(r.right, a.bounds.right),
        top: Math.max(r.top, a.bounds.top), bottom: Math.min(r.bottom, a.bounds.bottom), headerBottom: head?.bottom ?? r.top,
      };
    }).filter((c) => c.right > c.left);
  }, []);

  const verdict = (a: Active, id: Id): { over: Over; body: OpBody | null } => {
    if (id === a.srcHospital) return { over: 'noop', body: null };
    const view = deps.current.view;
    const body = view ? hospitalDropToOp(view, a.src, id) : null;
    return { over: body ? 'valid' : null, body };
  };

  const markOver = useCallback((prev: Id | null, next: Id | null, over: Over) => {
    if (prev) columnEl(prev)?.removeAttribute('data-drop-over');
    if (next && over) columnEl(next)?.setAttribute('data-drop-over', over);
    const root = document.documentElement;
    if (next && over) root.dataset.dropOver = over;
    else delete root.dataset.dropOver;
    const card = cardRef.current;
    if (!card) return;
    const text = card.querySelector('.drag-card__chip-text');
    if (next && over) {
      card.dataset.over = over;
      const label = hospitalChipText(over === 'valid', deps.current.hospitalName(next));
      if (text) text.textContent = label;
      card.style.setProperty('--chip-chars', String(label.length));
      const r = card.querySelector('.drag-card__chip')?.getBoundingClientRect();
      chip.current = r ? r.height + 8 : 0;
    } else {
      delete card.dataset.over;
      card.style.removeProperty('--chip-chars');
      if (text) text.textContent = '';
      chip.current = 0;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const announceOver = useCallback((id: Id | null, over: Over) => {
    if (!id || !over) return;
    const target = deps.current.hospitalName(id);
    deps.current.announce(over === 'valid' ? t('dnd.overValid', { target }) : t('dnd.overNoop', { target }));
  }, []);

  /** Üzerindeki sütun değişince: işaret, etiket, duyuru (işaretçide bir an durunca). */
  const setOver = useCallback((id: Id | null, immediate: boolean) => {
    const a = active.current;
    if (!a || a.overId === id) return false;
    const { over } = id ? verdict(a, id) : { over: null as Over };
    markOver(a.overId, id, over);
    a.overId = id;
    window.clearTimeout(overAnnounce.current);
    if (immediate) announceOver(id, over);
    else if (id) overAnnounce.current = window.setTimeout(() => { if (active.current?.overId === id) announceOver(id, over); }, POINTER_ANNOUNCE_MS);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markOver, announceOver]);

  const spotFor = (a: Active) => {
    const col = a.overId ? a.cols.find((c) => c.id === a.overId) : undefined;
    const ch = Math.max(chip.current, a.overId ? KEY_COPY_CHIP : 0);
    return pointerCopySpot(a.client, a.offset, a.size, ch, col ? { headerBottom: col.headerBottom } : null, a.bounds, COPY_EDGE_PAD);
  };

  /** İşaretçi modunda kopya işaretçiyi izler; sütun değişince yer sıçramaz, kayma yayla söner. */
  const follow = useCallback(() => {
    const a = active.current;
    if (!a || a.mode !== 'pointer') return;
    const before = spotFor(a);
    const changed = setOver(columnAt(a.cols, a.client), false);
    const at = changed ? spotFor(a) : before;
    if (changed && (at.x !== before.x || at.y !== before.y)) {
      mv.ox.jump(mv.ox.get() + before.x - at.x);
      mv.oy.jump(mv.oy.get() + before.y - at.y);
      animate(mv.ox, 0, tr());
      animate(mv.oy, 0, tr());
    }
    mv.x.set(at.x);
    mv.y.set(at.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mv, setOver]);

  // Pano kenarına yakın işaretçi: pano o yöne kayar (kare başına; sütunlar yeniden ölçülür)
  const edgeLoop = useCallback(() => {
    const a = active.current;
    const board = deps.current.boardRef.current;
    if (!a || a.mode !== 'pointer' || !board) { raf.current = 0; return; }
    const speed = (dist: number) => (dist < EDGE ? Math.min(1, (EDGE - dist) / EDGE) * EDGE_SPEED : 0);
    const dx = speed(a.client.x - a.bounds.left) - speed(a.bounds.right - a.client.x);
    if (dx) {
      const before = board.scrollLeft;
      board.scrollLeft += -dx;
      if (board.scrollLeft !== before) { measure(a); follow(); }
    }
    raf.current = requestAnimationFrame(edgeLoop);
  }, [measure, follow]);

  const cleanup = useCallback(() => {
    const a = active.current;
    if (a) markDragEnd();
    markOver(a?.overId ?? null, null, null);
    active.current = null;
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    window.clearTimeout(tiltIdle.current);
    window.clearTimeout(overAnnounce.current);
    if (keyHandler.current) {
      document.removeEventListener('keydown', keyHandler.current, true);
      keyHandler.current = null;
    }
    if (scrollHandler.current) {
      deps.current.boardRef.current?.removeEventListener('scroll', scrollHandler.current, true);
      scrollHandler.current = null;
    }
    delete document.documentElement.dataset.dragging;
    const board = deps.current.boardRef.current;
    if (board) delete board.dataset.dragging;
  }, [markOver]);

  const finish = useCallback(() => {
    if (settle.current) window.clearTimeout(settle.current.timer);
    settle.current = null;
    setOverlay(null);
    setSession(null);
    const key = refocusKey.current;
    refocusKey.current = null;
    if (key) requestAnimationFrame(() => itemEl(key)?.focus({ preventScroll: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Kopyayı ekran noktasına yayla götür (kaldırma ve eğim söner); bitince `done`. */
  const flyTo = useCallback((to: { x: number; y: number; o?: number }, done: () => void) => {
    const g = gentle();
    animate(mv.tilt, 0, tr());
    const cs = [animate(mv.x, to.x, g), animate(mv.y, to.y, g), animate(mv.ox, 0, g), animate(mv.oy, 0, g)];
    if (to.o !== undefined) cs.push(animate(mv.o, to.o, deps.current.reduce ? reducedTransition : { duration: 0.24, ease: 'easeOut' }));
    void Promise.all(cs.map((c) => c.finished)).then(done, done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mv]);

  /** Kopyanın şu anki yerini taban konuma topla (kayma sıfır): sonraki uçuş buradan başlar. */
  const freeze = useCallback(() => {
    mv.x.jump(mv.x.get() + mv.ox.get());
    mv.y.jump(mv.y.get() + mv.oy.get());
    mv.ox.jump(0);
    mv.oy.jump(0);
  }, [mv]);

  const springBack = useCallback((key: string) => {
    setOverlay((o) => (o ? { ...o, phase: 'settling' } : o));
    setSession((s) => (s ? { ...s } : s));
    const el = itemEl(key);
    freeze();
    if (!el) { flyTo({ x: mv.x.get(), y: mv.y.get(), o: 0 }, finish); return; }
    const r = el.getBoundingClientRect();
    flyTo({ x: r.left, y: r.top }, finish);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyTo, finish, freeze, mv]);

  /** Bırakılan öğenin yeni yeri bekleniyor: yeni çizimden sonra (`afterCommit`) kopya oraya oturur. */
  const awaitLanding = useCallback((key: string, target: Id, refocus: boolean, srcKey: string) => {
    if (settle.current) window.clearTimeout(settle.current.timer);
    settle.current = {
      key, target, refocus,
      timer: window.setTimeout(() => {
        if (settle.current?.key !== key) return;
        settle.current = null;
        refocusKey.current = refocus ? srcKey : null;
        springBack(srcKey);
      }, SETTLE_WAIT_MS),
    };
  }, [springBack]);

  /** Sayfanın düzen etkisinden her çizimde çağrılır: bekleyen iniş varsa yeni öğe gizli doğar, kopya ona oturur. */
  const afterCommit = useCallback(() => {
    const s = settle.current;
    if (!s) return;
    const el = itemEl(s.key, s.target);
    if (!el) return;
    window.clearTimeout(s.timer);
    settle.current = null;
    refocusKey.current = s.refocus ? s.key : null;
    // sütunun içinde görünür kıl (yalnız sütun gövdesi kayar; sayfa ve pano yerinde kalır)
    const body = el.closest<HTMLElement>('.hosp-col__body');
    if (body) {
      const er = el.getBoundingClientRect();
      const br = body.getBoundingClientRect();
      if (er.top < br.top || er.bottom > br.bottom) body.scrollTop += er.top - br.top - (br.height - er.height) / 2;
    }
    const r = el.getBoundingClientRect();
    const board = deps.current.boardRef.current?.getBoundingClientRect();
    freeze();
    if (board && (r.right <= board.left + 8 || r.left >= board.right - 8)) {
      // hedef sütun görünmüyor (telefon): o yöne süzülüp solar
      const toRight = r.left >= board.right - 8;
      flyTo({ x: toRight ? board.right - r.width / 3 : board.left - (r.width * 2) / 3, y: mv.y.get(), o: 0 }, finish);
      return;
    }
    el.dataset.landing = '1';
    flyTo({ x: r.left, y: r.top }, () => {
      delete el.dataset.landing;
      finish();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyTo, finish, freeze, mv]);

  // ---- Klavye: oklarla sütunlar arasında ----
  const keyMove = useCallback((key: string) => {
    const a = active.current;
    if (!a) return;
    const next = nextColumn(deps.current.order, a.overId ?? a.srcHospital, key, a.srcHospital);
    if (!next) {
      deps.current.announce(t('dnd.noTargetDir'));
      return;
    }
    deps.current.showColumn(next, true);
    requestAnimationFrame(() => {
      const b = active.current;
      if (!b || b !== a) return;
      measure(b);
      setOver(next, true);
      const col = b.cols.find((c) => c.id === next);
      if (!col) return;
      const at = keyboardCopySpot(col, col.headerBottom, b.size, Math.max(chip.current, KEY_COPY_CHIP), b.bounds, COPY_EDGE_PAD);
      freeze();
      animate(mv.x, at.x, tr());
      animate(mv.y, at.y, tr());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, setOver, freeze, mv]);

  const onBeforeDragStart = useCallback((e: BeforeDragStartEvent) => {
    const id = String(e.operation.source?.id ?? '');
    const dd = deps.current;
    if (!dd.enabled || !dd.view || !parseDragId(id) || settle.current) e.preventDefault();
  }, []);

  /** Kopyayı kaynağın üstünde başlat (ortak: sürükleme ve seçiciyle taşıma). */
  const startOverlay = useCallback((src: HospitalDrag, el: HTMLElement, phase: 'lifted' | 'settling', grab: { x: number; y: number }) => {
    const r = el.getBoundingClientRect();
    mv.x.jump(r.left);
    mv.y.jump(r.top);
    mv.k.jump(1);
    mv.o.jump(1);
    mv.tilt.jump(0);
    for (const m of [mv.ox, mv.oy, mv.cx, mv.cy, mv.sx, mv.sy, mv.sw]) m.jump(0);
    setOverlay({ srcId: dragId(src), kind: src.kind === 'person' ? 'person' : 'unit', clone: cloneOf(el, r.width), phase, grab, cam: 1 });
    return r;
  }, [mv]);

  const onDragStart = useCallback((e: DragStartEvent) => {
    const dd = deps.current;
    const key = String(e.operation.source?.id ?? '');
    const src = parseDragId(key);
    const view = dd.view;
    const el = itemEl(key);
    const srcHospital = src && view ? sourceHospital(view, src) : null;
    if (!src || !view || !el || !srcHospital) return;
    el.removeAttribute('data-pressing');
    const keyboard = e.operation.activatorEvent instanceof KeyboardEvent;
    const pos = e.operation.position.current;
    const client = { x: pos.x, y: pos.y };
    const r0 = el.getBoundingClientRect();
    const grab = keyboard ? { x: r0.width / 2, y: r0.height / 2 } : { x: client.x - r0.left, y: client.y - r0.top };
    const r = startOverlay(src, el, 'lifted', grab);
    const ev = e.operation.activatorEvent;
    const offset = ev instanceof PointerEvent && ev.pointerType === 'touch' ? COPY_OFFSET.touch : COPY_OFFSET.mouse;
    const a: Active = {
      src, key, srcHospital, mode: keyboard ? 'keyboard' : 'pointer', overId: null, client, offset, size: { w: r.width, h: r.height },
      cols: [], bounds: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }, vx: 0, lastMove: { x: client.x, t: performance.now() },
    };
    active.current = a;
    measure(a);
    if (!keyboard) {
      // kopya kaynağın üstünden işaretçinin sağ üstüne kısa yayla geçer
      const at = spotFor(a);
      mv.x.jump(at.x);
      mv.y.jump(at.y);
      mv.ox.jump(r.left - at.x);
      mv.oy.jump(r.top - at.y);
      animate(mv.ox, 0, tr());
      animate(mv.oy, 0, tr());
      // kopya kart bir sonraki çizimde bağlanır; etiket ve işaret ondan sonra yazılır
      requestAnimationFrame(() => { if (active.current === a && a.overId === null) { setOver(columnAt(a.cols, a.client), false); follow(); } });
    }
    setSession({ key, hospitalId: srcHospital });
    document.documentElement.dataset.dragging = '1';
    const board = dd.boardRef.current;
    if (board) {
      board.dataset.dragging = '1';
      const onScroll = () => { const b = active.current; if (b) { measure(b); follow(); } };
      scrollHandler.current = onScroll;
      board.addEventListener('scroll', onScroll, true);
    }
    const name = dd.sourceName(src);
    dd.announce(keyboard ? t('dnd.lifted', { name }) : t('dnd.liftedPointer', { name }));
    if (keyboard) {
      const onKey = (ev2: KeyboardEvent) => {
        if (!ev2.key.startsWith('Arrow') || ev2.altKey || ev2.ctrlKey || ev2.metaKey) return;
        ev2.preventDefault();
        ev2.stopPropagation();
        keyMove(ev2.key);
      };
      keyHandler.current = onKey;
      document.addEventListener('keydown', onKey, true);
    } else {
      raf.current = requestAnimationFrame(edgeLoop);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mv, measure, setOver, follow, keyMove, edgeLoop, startOverlay]);

  const onDragMove = useCallback((e: DragMoveEvent) => {
    const a = active.current;
    if (!a || a.mode !== 'pointer') return;
    const p = e.to ?? e.operation.position.current;
    a.client = { x: p.x, y: p.y };
    follow();
    const now = performance.now();
    const dt = Math.max(1, now - a.lastMove.t);
    a.vx = a.vx * 0.7 + (((p.x - a.lastMove.x) / dt) * 1000) * 0.3;
    a.lastMove = { x: p.x, t: now };
    animate(mv.tilt, tiltFromVelocity(a.vx, deps.current.reduce), tr());
    window.clearTimeout(tiltIdle.current);
    tiltIdle.current = window.setTimeout(() => {
      if (active.current) active.current.vx = 0;
      animate(mv.tilt, 0, tr());
    }, TILT_IDLE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mv, follow]);

  const onDragEnd = useCallback((e: DragEndEvent) => {
    const a = active.current;
    if (!a) return;
    const dd = deps.current;
    const { key, src, overId, mode } = a;
    const v = overId ? verdict(a, overId) : null;
    cleanup();
    const name = dd.sourceName(src);
    refocusKey.current = mode === 'keyboard' ? key : null;
    if (e.canceled || !overId || !v || !v.body) {
      dd.announce(e.canceled || v?.over === 'noop' ? t('dnd.canceled', { name }) : t('dnd.noTarget', { name }));
      springBack(key);
      return;
    }
    // geçerli: yeni çizimde öğe hedef sütunda gizli doğar, kopya oraya oturur (afterCommit)
    setOverlay((o) => (o ? { ...o, phase: 'settling' } : o));
    const landKey = src.kind === 'person' ? key : dragId({ ...src, hospitalId: overId });
    awaitLanding(landKey, overId, mode === 'keyboard', key);
    dd.announce(t('dnd.dropped', { text: dd.describe(v.body) }));
    dd.commit(v.body, src, overId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanup, springBack, awaitLanding]);

  /**
   * Sürüklemesiz taşıma ("Başka hastaneye taşı…"): satır (ya da birim başlığı) yerinden kalkar, işlem gönderilir, yeni
   * yerine akar. Odak bitince taşınan satıra gider. Kaynak bulunamazsa yalnız işlem gönderilir.
   */
  const flyMove = useCallback((src: HospitalDrag, target: Id): OpBody | null => {
    const dd = deps.current;
    const view = dd.view;
    const body = view ? hospitalDropToOp(view, src, target) : null;
    if (!body || !view) return null;
    const key = dragId(src);
    const el = itemEl(key);
    const from = sourceHospital(view, src);
    if (el && from && !settle.current && !active.current) {
      startOverlay(src, el, 'settling', { x: 0, y: 0 });
      setSession({ key, hospitalId: from });
      const landKey = src.kind === 'person' ? key : dragId({ ...src, hospitalId: target });
      awaitLanding(landKey, target, true, key);
    }
    dd.commit(body, src, target);
    return body;
  }, [startOverlay, awaitLanding]);

  useEffect(() => () => { cleanup(); if (settle.current) window.clearTimeout(settle.current.timer); }, [cleanup]);
  // Düzenleme kapanınca (ör. senaryo değişti) süren sürükleme iptal
  useEffect(() => {
    if (!d.enabled && active.current) {
      const key = active.current.key;
      cleanup();
      springBack(key);
    }
  }, [d.enabled, cleanup, springBack]);

  const handlers = useMemo(() => ({ onBeforeDragStart, onDragStart, onDragMove, onDragEnd }), [onBeforeDragStart, onDragStart, onDragMove, onDragEnd]);
  return { session, overlay, mv, cardRef, handlers, afterCommit, flyMove };
}
