// Hastane panosu sürüklemesinin DOM yardımcıları: uzun basış ipucu, bırakma sonrası tıklama bekçisi, kopya kart için
// kaynak öğenin temizlenmiş kopyası, seçici kaçışı. React durumu yok.
import { LONG_PRESS_MS } from '../chart/useChartDrag.ts';

/** Sürükleme az önce bittiyse (bırakmanın ardından gelen tıklama grubu açıp kapatmasın). */
let dragEndedAt = 0;
export const markDragEnd = () => { dragEndedAt = performance.now(); };
export const justDragged = () => performance.now() - dragEndedAt < 300;

/**
 * Dokunmada uzun basış ipucu: basılı tutulan satır hafifçe kalkar (sürükleme 350 ms'de başlar); kıpırdama ya da bırakma
 * iptal. Basılıyken tarayıcının bağlam menüsü açılmaz.
 */
export function pressCue(e: { pointerType: string; target: EventTarget | null; clientX: number; clientY: number }) {
  if (e.pointerType !== 'touch') return;
  const el = (e.target as HTMLElement | null)?.closest?.('[data-draggable="true"]') as HTMLElement | null;
  if (!el || (e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
  el.dataset.pressing = '1';
  const start = { x: e.clientX, y: e.clientY };
  const noMenu = (ev: Event) => ev.preventDefault();
  const stop = () => {
    delete el.dataset.pressing;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', stop, true);
    window.removeEventListener('pointercancel', stop, true);
    window.removeEventListener('contextmenu', noMenu, true);
    window.clearTimeout(timer);
  };
  const move = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) stop(); };
  const timer = window.setTimeout(stop, LONG_PRESS_MS + 120);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
  window.addEventListener('contextmenu', noMenu, true);
}

export const esc = (s: string) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s);

/** Kaynağın DOM kopyası: kimlik, odak ve aria öznitelikleri temizlenir, etkileşimsiz (inert). */
export function cloneOf(el: HTMLElement, w: number): HTMLElement {
  const c = el.cloneNode(true) as HTMLElement;
  for (const a of ['tabindex', 'role', 'aria-label', 'aria-describedby', 'aria-roledescription', 'data-drag-id', 'data-draggable', 'data-pressing', 'data-landing', 'id']) c.removeAttribute(a);
  for (const n of c.querySelectorAll('[id]')) n.removeAttribute('id');
  c.classList.remove('is-drag-source');
  c.inert = true;
  c.style.width = `${w}px`;
  return c;
}
