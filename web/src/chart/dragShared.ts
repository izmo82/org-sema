// Sürükle-bırakın iki ekranda ortak parçaları: şema (useChartDrag) ve hastane panosu (useHospitalDrag). Hedef işareti ve
// kopya etiketi DOM'a doğrudan yazılır (kare başına React çizimi yok), kopyanın inişi/dönüşü aynı yaylarla, eğim aynı
// hız ortalamasıyla, kenar kaydırması aynı eğriyle, klavye okları aynı yakalamayla, dokunmada uzun basış ipucu aynı
// işleyiciyle. Ekranlar yalnız geometriyi (dünya ya da ekran koordinatı, düğüm ya da sütun) kendileri çözer.
import { animate, type MotionValue } from 'motion/react';
import { tiltFromVelocity } from '../canvasMotion.ts';
import { reducedTransition, springs } from '../motion.ts';

/** Fare/kalem: 6 px hareketle başlar (tıklama ve çift tıklama aynen çalışır). Dokunma: 350 ms uzun basış. */
export const LONG_PRESS_MS = 350;
/** Kısa duruşta eğim söner. */
export const TILT_IDLE_MS = 80;

export type DragMV = {
  x: MotionValue<number>; y: MotionValue<number>; k: MotionValue<number>; o: MotionValue<number>; tilt: MotionValue<number>;
  /** İşaretçiye göre kayma (dünya birimi; klavyede 0). */
  ox: MotionValue<number>; oy: MotionValue<number>;
  /** Görünür tuvale sığdırma kayması (dünya birimi; kare başına yazılır, bırakınca söner). */
  cx: MotionValue<number>; cy: MotionValue<number>;
  /** Üzerinde durulan kartın yanındaki yer (dünya) ve ona geçiş oranı (0: parmağı izler, 1: kartın yanında). */
  sx: MotionValue<number>; sy: MotionValue<number>; sw: MotionValue<number>;
};

export type OverState = 'valid' | 'invalid' | 'noop';

/**
 * Hedef işareti: önceki hedeften kalkar, yenisine yazılır ([data-drop-over]). İmleç kuralı için html[data-drop-over]
 * (canvas.css): durum varken yazılır, yokken silinir.
 */
export function markDropTarget(prev: Element | null | undefined, next: Element | null | undefined, state: OverState | null) {
  prev?.removeAttribute('data-drop-over');
  if (next && state) next.setAttribute('data-drop-over', state);
  const root = document.documentElement;
  if (state) root.dataset.dropOver = state;
  else delete root.dataset.dropOver;
}

/**
 * Kopya kartın durumu (data-over) ve iniş/neden etiketi. Etiket en çok iki satır: uzun metinde genişlik harf sayısıyla
 * büyür (--chip-chars, CSSOM). Etiketin ekrandaki ölçüsü (yükseklik + 8 px pay) döner; kopya yoksa null.
 */
export function writeCopyChip(card: HTMLElement | null, state: OverState | null, label: string): { w: number; h: number } | null {
  if (!card) return null;
  const text = card.querySelector('.drag-card__chip-text');
  if (state) {
    card.dataset.over = state;
    if (text) text.textContent = label;
    card.style.setProperty('--chip-chars', String(label.length));
    const r = card.querySelector('.drag-card__chip')?.getBoundingClientRect();
    return r ? { w: r.width, h: r.height + 8 } : { w: 0, h: 0 };
  }
  delete card.dataset.over;
  card.style.removeProperty('--chip-chars');
  if (text) text.textContent = '';
  return { w: 0, h: 0 };
}

/**
 * Kopyayı hedefe götürür: konum (ve verilirse ölçek) springs.gentle, işaretçi kayması ve sığdırma payı aynı yayla söner,
 * eğim springs.snappy ile sıfıra; `o` verilirse 240 ms'de solar. Azaltılmış harekette hepsi ≤120 ms düz geçiş.
 */
export function flyCopy(mv: DragMV, to: { x: number; y: number; k?: number; o?: number }, reduce: boolean): Promise<unknown> {
  const tr = reduce ? reducedTransition : springs.gentle;
  animate(mv.tilt, 0, reduce ? reducedTransition : springs.snappy);
  const cs = [animate(mv.x, to.x, tr), animate(mv.y, to.y, tr)];
  if (to.k !== undefined) cs.push(animate(mv.k, to.k, tr));
  cs.push(animate(mv.ox, 0, tr), animate(mv.oy, 0, tr), animate(mv.cx, 0, tr), animate(mv.cy, 0, tr), animate(mv.sw, 0, tr));
  if (to.o !== undefined) cs.push(animate(mv.o, to.o, reduce ? reducedTransition : { duration: 0.24, ease: 'easeOut' }));
  return Promise.all(cs.map((c) => c.finished));
}

/**
 * Eğim: yatay hızın üstel ortalaması → tiltFromVelocity → yay (yarıda kesilen yay hızını korur). İşaretçi
 * TILT_IDLE_MS durunca hız sıfırlanır, eğim söner. `idle` zamanlayıcıyı tutar (sürükleme bitince temizlenir).
 */
export function steerTilt(s: { vx: number; lastMove: { x: number; t: number } }, x: number, tilt: MotionValue<number>, reduce: boolean, idle: { current: number | undefined }) {
  const now = performance.now();
  const dt = Math.max(1, now - s.lastMove.t);
  const inst = ((x - s.lastMove.x) / dt) * 1000;
  s.vx = s.vx * 0.7 + inst * 0.3;
  s.lastMove = { x, t: now };
  const tr = reduce ? reducedTransition : springs.snappy;
  animate(tilt, tiltFromVelocity(s.vx, reduce), tr);
  window.clearTimeout(idle.current);
  idle.current = window.setTimeout(() => {
    s.vx = 0;
    animate(tilt, 0, tr);
  }, TILT_IDLE_MS);
}

/** Kenar kaydırma hızı (piksel/kare): kenara `edge` pikselden yakınken doğrusal artar, en çok `max`. */
export const edgeSpeed = (dist: number, edge: number, max: number) => (dist < edge ? Math.min(1, (edge - dist) / edge) * max : 0);

/**
 * Klavye sürüklemesi: ok tuşları yakalama evresinde alınır (sayfa kaymaz, odaklı öğe tepki vermez); değiştirici tuşlu
 * oklar geçer. Dinleyiciyi kaldıran işlev döner.
 */
export function captureArrows(onArrow: (key: string) => void): () => void {
  const onKey = (ev: KeyboardEvent) => {
    if (!ev.key.startsWith('Arrow') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    onArrow(ev.key);
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}

/**
 * Dokunmada uzun basış ipucu: basılı tutulan sürüklenebilir öğe ([data-draggable="true"]) data-pressing alır (CSS
 * hafifçe kaldırır; sürükleme LONG_PRESS_MS'de başlar); kıpırdama (>6 px) ya da bırakma iptal eder.
 * `skipInteractive`: öğenin içindeki düğme/bağlantı/alan basışı ipucu vermez (menü düğmesi kendi işini yapar).
 * `blockMenu`: basılıyken tarayıcının bağlam menüsü açılmaz.
 */
export function pressCue(
  e: { pointerType: string; target: EventTarget | null; clientX: number; clientY: number },
  opts: { skipInteractive?: boolean; blockMenu?: boolean } = {},
) {
  if (e.pointerType !== 'touch') return;
  const target = e.target as HTMLElement | null;
  const el = target?.closest?.('[data-draggable="true"]') as HTMLElement | null;
  if (!el) return;
  if (opts.skipInteractive && target?.closest('button, a, input, select, textarea')) return;
  el.dataset.pressing = '1';
  const start = { x: e.clientX, y: e.clientY };
  const noMenu = (ev: Event) => ev.preventDefault();
  const stop = () => {
    delete el.dataset.pressing;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', stop, true);
    window.removeEventListener('pointercancel', stop, true);
    if (opts.blockMenu) window.removeEventListener('contextmenu', noMenu, true);
    window.clearTimeout(timer);
  };
  const move = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) stop(); };
  const timer = window.setTimeout(stop, LONG_PRESS_MS + 120);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
  if (opts.blockMenu) window.addEventListener('contextmenu', noMenu, true);
}
