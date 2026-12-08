// Bilgi kartı: bağlı öğenin üzerine gelince 120 ms sonra, klavye odağıyla hemen açılır; Esc kapatır.
// Kenara sığmazsa karşı tarafa çevrilir, çapraz eksende ekrana sıkıştırılır. İçerik düğme de taşıyabilir
// (şema kartındaki yönetici eylemleri: Düzenle, Kişi ekle); kartın içine gelinince açık kalır, içi kaydırılabilir.
// Rol hâlâ role=tooltip + bağlı öğeye aria-describedby: düğmeler ekran okuyucuda kartın açıklaması olarak gelir;
// aynı eylemler klavyeyle E kısayolundan ve /liste, /hastaneler ekranlarından da erişilir. Açıklama/iletişim kutusu
// rolüne geçiş ayrı iş olarak izlenir.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { springs } from '../motion.ts';
import { scrollMovesTrigger } from './menuModel.ts';
import { quietFocus } from './quietFocus.ts';

export type Placement = 'top' | 'bottom' | 'left' | 'right';

export const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 90;
const GAP = 8;
const MARGIN = 8;

const opposite: Record<Placement, Placement> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

interface Box { width: number; height: number }
interface Rect { top: number; left: number; right: number; bottom: number; width: number; height: number }

/**
 * Telefonda şema kartı için bir tarafta gereken en az yükseklik: başlık, ilk etiket/değer çifti ve eylem satırı bütün
 * görünür (fix round 2 N1).
 */
export const PHONE_CARD_MIN = 240;

/** Telefonda kart açılmadan önce: düğümün altında ya da üstünde en az PHONE_CARD_MIN varsa açılır, yoksa tuval kaydırılır. */
export function phoneCardPlan(space: { above: number; below: number }, min = PHONE_CARD_MIN): 'open' | 'pan' {
  return space.above >= min || space.below >= min ? 'open' : 'pan';
}

/**
 * Kartın konumu: tercih edilen taraf sığmazsa (ve karşısı sığıyorsa) çevrilir; sonra ekrana sıkıştırılır.
 * `minSpace` (telefonda şema kartı): kart yalnız bağlı öğenin altında ya da üstünde; tam sığdığı taraf, yoksa en az
 * `minSpace` olan taraf (önce alt) kısılarak, o da yoksa geniş taraf. Kart bağlı öğenin üstüne binmez.
 */
export function computePosition(anchor: Rect, card: Box, viewport: Box, preferred: Placement, opts?: { minSpace?: number }): { top: number; left: number; placement: Placement; maxHeight?: number } {
  if (opts?.minSpace !== undefined) return verticalPosition(anchor, card, viewport, opts.minSpace);
  const fits = (p: Placement): boolean => {
    switch (p) {
      case 'top': return anchor.top - GAP - card.height >= MARGIN;
      case 'bottom': return anchor.bottom + GAP + card.height <= viewport.height - MARGIN;
      case 'left': return anchor.left - GAP - card.width >= MARGIN;
      case 'right': return anchor.right + GAP + card.width <= viewport.width - MARGIN;
    }
  };
  let placement: Placement = preferred;
  if (!fits(preferred)) {
    if (fits(opposite[preferred])) placement = opposite[preferred];
    else if (preferred === 'left' || preferred === 'right') {
      // dar ekran: yan tarafa sıkıştırılan kart bağlı öğenin üstüne biner; alta/üste geçilir (sığmazsa geniş olan)
      if (fits('bottom')) placement = 'bottom';
      else if (fits('top')) placement = 'top';
      else {
        // hiçbir tarafa tam sığmıyor: geniş dikey tarafa geçilir, kart o tarafın alanına kısılır (içerik kayar) ki
        // bağlı öğenin üstüne binmesin
        placement = anchor.top > viewport.height - anchor.bottom ? 'top' : 'bottom';
        const space = placement === 'top' ? anchor.top - GAP - MARGIN : viewport.height - MARGIN - (anchor.bottom + GAP);
        if (space >= 96) {
          const top = placement === 'top' ? MARGIN : anchor.bottom + GAP;
          const left = Math.min(Math.max(anchor.left + anchor.width / 2 - card.width / 2, MARGIN), Math.max(MARGIN, viewport.width - card.width - MARGIN));
          return { top, left, placement, maxHeight: space };
        }
      }
    }
  }
  let top: number;
  let left: number;
  if (placement === 'top' || placement === 'bottom') {
    top = placement === 'top' ? anchor.top - GAP - card.height : anchor.bottom + GAP;
    left = anchor.left + anchor.width / 2 - card.width / 2;
  } else {
    left = placement === 'left' ? anchor.left - GAP - card.width : anchor.right + GAP;
    top = anchor.top + anchor.height / 2 - card.height / 2;
  }
  const clamp = (v: number, size: number, max: number) => Math.min(Math.max(v, MARGIN), Math.max(MARGIN, max - size - MARGIN));
  return { top: clamp(top, card.height, viewport.height), left: clamp(left, card.width, viewport.width), placement };
}

/**
 * Kartın konumlandığı çerçeve (pencere koordinatı): sınır öğesi verilirse onunla kesişim; insetTop verilirse üst kenar en az
 * o kadar aşağıda (telefonda üst sekme çubuğunun altı, fix round 3 M1). ox/oy çerçevenin sol üstü, vw/vh boyutu.
 */
export function cardFrame(win: Box, b: { left: number; top: number; right: number; bottom: number } | null, insetTop = 0): { ox: number; oy: number; vw: number; vh: number } {
  const ox = b ? Math.max(0, b.left) : 0;
  const oy = Math.max(b ? Math.max(0, b.top) : 0, insetTop);
  const vw = (b ? Math.min(win.width, b.right) : win.width) - ox;
  const vh = (b ? Math.min(win.height, b.bottom) : win.height) - oy;
  return { ox, oy, vw, vh };
}

function verticalPosition(anchor: Rect, card: Box, viewport: Box, minSpace: number): { top: number; left: number; placement: Placement; maxHeight?: number } {
  const below = viewport.height - MARGIN - (anchor.bottom + GAP);
  const above = anchor.top - GAP - MARGIN;
  let placement: Placement;
  let maxHeight: number | undefined;
  if (card.height <= below) placement = 'bottom';
  else if (card.height <= above) placement = 'top';
  else {
    placement = below >= minSpace ? 'bottom' : above >= minSpace ? 'top' : below >= above ? 'bottom' : 'top';
    maxHeight = Math.max(0, placement === 'bottom' ? below : above);
  }
  const h = maxHeight ?? card.height;
  const top = placement === 'bottom' ? anchor.bottom + GAP : anchor.top - GAP - h;
  const left = Math.min(Math.max(anchor.left + anchor.width / 2 - card.width / 2, MARGIN), Math.max(MARGIN, viewport.width - card.width - MARGIN));
  return maxHeight === undefined ? { top, left, placement } : { top, left, placement, maxHeight };
}

/**
 * Kartın pencere koordinatında yeri, sınır öğesinin (tuval) çerçevesinde: kart tuvalin üstündeki komut satırını ve sayfa
 * başlığını örtmez (örtseydi dokunmatikte o düğmelere ulaşmak için önce kart kapatılmalıydı). Sığmıyorsa kısılır ve içi
 * kayar; `scrolls` kartın kısıldığını söyler, görünür kaydırma ipucu (hovercard--more) yalnız o zaman ölçülür (Task 17 fix round 2,
 * F2: 768'de efor listesi ipucusuz yarıda kesiliyordu).
 */
export function placeCard(
  anchorWin: Rect,
  card: Box,
  win: Box,
  boundary: { left: number; top: number; right: number; bottom: number } | null,
  insetTop: number,
  placement: Placement,
  minSpace?: number,
): { top: number; left: number; placement: Placement; maxHeight?: number; scrolls: boolean } {
  const { ox, oy, vw, vh } = cardFrame(win, boundary, insetTop);
  const rel = { top: anchorWin.top - oy, left: anchorWin.left - ox, right: anchorWin.right - ox, bottom: anchorWin.bottom - oy, width: anchorWin.width, height: anchorWin.height };
  const pos = computePosition(rel, card, { width: vw, height: vh }, placement, minSpace === undefined ? undefined : { minSpace });
  return { ...pos, top: pos.top + oy, left: pos.left + ox, scrolls: pos.maxHeight !== undefined };
}

/** İçi kayan kartta altta görülmemiş içerik kaldı mı (görünür kaydırma ipucu; sona gelince kalkar). */
function markMore(c: HTMLElement): void {
  c.classList.toggle('hovercard--more', c.scrollHeight - c.clientHeight - c.scrollTop > 1);
}

const enterOffset: Record<Placement, { x: number; y: number }> = {
  top: { x: 0, y: 6 }, bottom: { x: 0, y: -6 }, left: { x: 6, y: 0 }, right: { x: -6, y: 0 },
};

/**
 * Bağlı öğeden odak çıkınca kart kapanır mı. Odak kartın içine geçiyorsa (dokunmatik kartta düğme) açık kalır. Safari
 * (macOS ve iOS) basılan düğmeye odak vermez: karttaki düğmeye basılırken odak gövdeye düşer (relatedTarget yok); kart o
 * anda kapanırsa düğme kaybolur ve tıklaması hiç gelmez. Kartın içine basılırken kapanmaz (Task 17 fix round 1).
 */
export function closesOnBlur(s: { intoCard: boolean; pressingCard: boolean }): boolean {
  return !s.intoCard && !s.pressingCard;
}

export function HoverCard({ anchor, open: controlled, onOpenChange, placement = 'bottom', children, className, boundary, dismissOnTap = false, minSpace, topInset }: {
  /** Kartın bağlı olduğu öğe. Olaylar (üzerine gelme, odak, Esc) bu öğeden dinlenir. */
  anchor: RefObject<HTMLElement | null>;
  /** Verilirse açık/kapalı dışarıdan yönetilir (ör. klavyeyle seçili kişi). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: Placement;
  children: ReactNode;
  className?: string;
  /** Verilirse kart bu öğenin alanı içinde konumlanır (ör. tuval; antetin üstüne binip aramayı örtmesin). */
  boundary?: RefObject<HTMLElement | null>;
  /** Karta dokununca/tıklayınca kapanır (dokunmatikte kartın altındaki öğeye ulaşmak için). */
  dismissOnTap?: boolean;
  /** Verilirse kart yalnız bağlı öğenin altında/üstünde; kısılırsa en az bu yükseklikte bir tarafta (computePosition). */
  minSpace?: number;
  /** Verilirse kartın üst kenarı en az bu y değerinin altında (pencere koordinatı; ör. telefonda sekme çubuğunun altı). Kararlı işlev olmalı. */
  topInset?: () => number;
}) {
  const id = useId();
  const reduce = useReducedMotion();
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const timer = useRef<number | undefined>(undefined);
  const card = useRef<HTMLDivElement>(null);
  /** Kartın içine basılı (işaretçi kartta indi, tıklama henüz gelmedi). */
  const pressing = useRef(false);
  const pressTimer = useRef<number | undefined>(undefined);
  const [side, setSide] = useState<Placement>(placement);

  const setOpen = useCallback((v: boolean) => {
    window.clearTimeout(timer.current);
    setInner(v);
    onOpenChange?.(v);
  }, [onOpenChange]);

  const schedule = useCallback((v: boolean, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(v), ms);
  }, [setOpen]);

  // Bağlı öğenin olayları
  useEffect(() => {
    const el = anchor.current;
    if (!el) return;
    const enter = (e: PointerEvent) => { if (e.pointerType !== 'touch') schedule(true, OPEN_DELAY_MS); };
    // dokunmatikte parmak kalkınca gelen pointerleave kartı kapatmaz (dokunuşla açılan kart açık kalır)
    const leave = (e: PointerEvent) => { if (e.pointerType !== 'touch') schedule(false, CLOSE_DELAY_MS); };
    // koddan taşınan odak (iletişim kutusu kapanışı vb.) kartı açmaz; kullanıcının klavye hareketi hemen açar
    const focus = () => { if (quietFocus().opensCard(el)) setOpen(true); };
    // odak kartın içine geçiyorsa (dokunmatik kartta düğme) kapanmaz
    const blur = (e: FocusEvent) => {
      if (closesOnBlur({ intoCard: Boolean(card.current?.contains(e.relatedTarget as Node | null)), pressingCard: pressing.current })) setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('focusin', focus);
    el.addEventListener('focusout', blur);
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('focusin', focus);
      el.removeEventListener('focusout', blur);
      el.removeEventListener('keydown', key);
      window.clearTimeout(timer.current);
    };
  }, [anchor, schedule, setOpen]);

  // Açıkken bağlı öğe kartla ilişkilendirilir; Esc her yerden kapatır
  useEffect(() => {
    const el = anchor.current;
    if (!open || !el) return;
    el.setAttribute('aria-describedby', id);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', key);
    return () => {
      el.removeAttribute('aria-describedby');
      document.removeEventListener('keydown', key);
    };
  }, [open, anchor, id, setOpen]);

  // Konum: açılışta, kaydırma ve yeniden boyutlandırmada
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current;
      const c = card.current;
      if (!a || !c) return;
      const b = boundary?.current?.getBoundingClientRect() ?? null;
      const r = a.getBoundingClientRect();
      // kısılmış (içi kayan) kartta yeniden ölçüm kaydırmayı sıfırlamasın
      const scrolled = c.scrollTop;
      c.style.maxHeight = '';
      const pos = placeCard(r, { width: c.offsetWidth, height: c.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }, b, topInset?.() ?? 0, placement, minSpace);
      c.style.top = `${pos.top}px`;
      c.style.left = `${pos.left}px`;
      c.style.maxHeight = pos.maxHeight ? `${pos.maxHeight}px` : '';
      c.style.overflowY = pos.maxHeight ? 'auto' : '';
      if (pos.maxHeight) c.scrollTop = scrolled;
      // kaydırma ipucu (hovercard--more) yalnız kısılmış kartta; ölçüm altta görünmeyen içerik var mı (fix round 3 Z14)
      if (pos.scrolls) markMore(c); else c.classList.remove('hovercard--more');
      setSide(pos.placement);
    };
    place();
    // Yalnız bağlı öğeyi yerinden oynatan kaydırma (belge ya da onu içeren kutu) yeniden konumlar. Kartın kendi içinin
    // kayması sayılmaz: sayılsaydı telefonda kısılan kartın altı (Düzenle, Dalı kapat) kaydırılınca başa sıçrardı.
    const onScroll = (e: Event) => {
      if (card.current && e.target === card.current) markMore(card.current);
      else if (scrollMovesTrigger(e.target, anchor.current)) place();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open, anchor, placement, boundary, minSpace, topInset]);

  const off = enterOffset[side];
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="card"
          ref={card}
          id={id}
          role="tooltip"
          className={className ? `hovercard ${className}` : 'hovercard'}
          data-side={side}
          onPointerEnter={() => window.clearTimeout(timer.current)}
          onPointerDownCapture={() => {
            // dokunmada uyumluluk fare olayları (ve Safari'de odak kaybı) pointerup'tan sonra gelir: tıklamaya dek ya da
            // en çok 1 sn basılı sayılır
            pressing.current = true;
            window.clearTimeout(pressTimer.current);
            pressTimer.current = window.setTimeout(() => { pressing.current = false; }, 1000);
          }}
          onClickCapture={() => { window.setTimeout(() => { pressing.current = false; }, 0); }}
          onPointerLeave={() => { if (controlled === undefined) schedule(false, CLOSE_DELAY_MS); }}
          onClick={dismissOnTap ? () => setOpen(false) : undefined}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97, x: off.x, y: off.y }}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={reduce ? { opacity: 0, transition: { duration: 0.08 } } : { opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
          transition={reduce ? { duration: 0.12 } : springs.snappy}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
