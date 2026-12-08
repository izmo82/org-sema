// Hastane panosu sürüklemesinin DOM yardımcıları: bırakma sonrası tıklama bekçisi, kopya kart için kaynak öğenin
// temizlenmiş kopyası, seçici kaçışı. React durumu yok. Uzun basış ipucu şemayla ortak: chart/dragShared.ts (pressCue).

/** Sürükleme az önce bittiyse (bırakmanın ardından gelen tıklama grubu açıp kapatmasın). */
let dragEndedAt = 0;
export const markDragEnd = () => { dragEndedAt = performance.now(); };
export const justDragged = () => performance.now() - dragEndedAt < 300;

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
