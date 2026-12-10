// Hastane sütununu başlıktaki tutamaçtan sürükleme (yönetici). Kişi sürüklemesinden (dnd-kit, useHospitalDrag) ayrı ve
// onunla çakışmaz: yalnız tutamaçtaki basış başlatır (işaretçi tutamaca yakalanır), kişi satırları ve birim başlıkları
// dnd-kit'te kalır. Fare, kalem ve dokunma aynı yol (Pointer Events; tutamaçta `touch-action: none`).
// Sürüklerken sütun işaretçiyi yatayda izler (CSSOM özel özelliği `--col-dx`; satır içi stil özniteliği yok), altındaki
// sütun bırakma yerini gösterir (`data-col-drop="before|after"`), pano kenarında yatay kayar. Bırakınca `reorder` ile
// yeni sıra `onDrop`a gider; aynı yere bırakmak ya da Esc hiçbir şey yazmaz. Kare başına React çizimi yok (DOM
// öznitelikleri). Azaltılmış harekette de geçiş yok (sütun doğrudan işaretçiyi izler, bırakınca yerine atlar).
import type { Id } from '@os/domain';
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { esc } from './dragDom.ts';
import { columnUnder, reorder } from './hospitalOrder.ts';

const THRESHOLD = 4;
const EDGE = 48;
const EDGE_STEP = 12;

interface ColDrag {
  id: Id;
  pointerId: number;
  grip: HTMLElement;
  col: HTMLElement;
  startX: number;
  startScroll: number;
  started: boolean;
  overId: Id | null;
  stop: () => void;
}

export function useColumnDrag(d: {
  enabled: boolean;
  boardRef: RefObject<HTMLDivElement | null>;
  order: readonly Id[];
  onDrop: (ids: Id[], movedId: Id) => void;
}) {
  const deps = useRef(d);
  deps.current = d;
  const active = useRef<ColDrag | null>(null);

  const colEl = (id: Id) => deps.current.boardRef.current?.querySelector<HTMLElement>(`[data-column-id="${esc(id)}"]`) ?? null;

  const mark = (a: ColDrag, next: Id | null) => {
    if (a.overId === next) return;
    if (a.overId) delete colEl(a.overId)?.dataset.colDrop;
    a.overId = next;
    if (!next || next === a.id) return;
    const order = deps.current.order;
    const el = colEl(next);
    if (el) el.dataset.colDrop = order.indexOf(next) < order.indexOf(a.id) ? 'before' : 'after';
  };

  const end = useCallback((commit: boolean) => {
    const a = active.current;
    if (!a) return;
    active.current = null;
    const target = a.overId;
    a.stop();
    mark(a, null);
    a.col.style.removeProperty('--col-dx');
    delete a.col.dataset.colDrag;
    const board = deps.current.boardRef.current;
    if (board) delete board.dataset.dragging;
    delete document.documentElement.dataset.dragging;
    if (!commit || !a.started || !target || target === a.id) return;
    const next = reorder(deps.current.order, a.id, target);
    deps.current.onDrop(next, a.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onGripDown = useCallback((e: ReactPointerEvent<HTMLButtonElement>, hospitalId: Id) => {
    const dd = deps.current;
    if (!dd.enabled || active.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const col = colEl(hospitalId);
    const board = dd.boardRef.current;
    if (!col || !board) return;
    e.preventDefault();
    e.stopPropagation();
    const grip = e.currentTarget;
    try { grip.setPointerCapture(e.pointerId); } catch { /* yakalama desteklenmiyorsa pencere dinleyicileri yeter */ }

    const move = (ev: PointerEvent) => {
      const a = active.current;
      if (!a || ev.pointerId !== a.pointerId) return;
      const b = deps.current.boardRef.current;
      if (!b) return;
      if (!a.started) {
        if (Math.abs(ev.clientX - a.startX) < THRESHOLD) return;
        a.started = true;
        a.col.dataset.colDrag = 'true';
        b.dataset.dragging = '1';
        document.documentElement.dataset.dragging = '1';
      }
      ev.preventDefault();
      // Pano kenarında yatay kaydırma (dar ekranda öteki sütunlara ulaşılır)
      const br = b.getBoundingClientRect();
      if (ev.clientX < br.left + EDGE) b.scrollLeft -= EDGE_STEP;
      else if (ev.clientX > br.right - EDGE) b.scrollLeft += EDGE_STEP;
      const dx = ev.clientX - a.startX + (b.scrollLeft - a.startScroll);
      a.col.style.setProperty('--col-dx', `${Math.round(dx)}px`);
      const cols = [...b.querySelectorAll<HTMLElement>('[data-column-id]')]
        .filter((el) => el !== a.col)
        .map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.columnId!, left: r.left, right: r.right }; });
      // Kendi yerinin üstündeyken bırakma yeri yok (aynı yer)
      const own = a.col.getBoundingClientRect();
      const home = { left: own.left - dx, right: own.right - dx };
      const over = ev.clientX >= home.left && ev.clientX <= home.right ? a.id : columnUnder(cols, ev.clientX);
      mark(a, over);
    };
    const up = (ev: PointerEvent) => { if (active.current && ev.pointerId === active.current.pointerId) end(true); };
    const cancel = (ev: PointerEvent) => { if (active.current && ev.pointerId === active.current.pointerId) end(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); end(false); } };
    const lost = () => { if (active.current) end(false); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('keydown', key, true);
    grip.addEventListener('lostpointercapture', lost);
    const stop = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', key, true);
      grip.removeEventListener('lostpointercapture', lost);
      try { if (grip.hasPointerCapture(e.pointerId)) grip.releasePointerCapture(e.pointerId); } catch { /* yok */ }
    };
    active.current = { id: hospitalId, pointerId: e.pointerId, grip, col, startX: e.clientX, startScroll: board.scrollLeft, started: false, overId: null, stop };
  }, [end]);

  // Düzenleme kapanınca ya da ekran sökülünce süren sürükleme yazmadan biter
  useEffect(() => { if (!d.enabled) end(false); }, [d.enabled, end]);
  useEffect(() => () => end(false), [end]);

  return { onGripDown };
}
