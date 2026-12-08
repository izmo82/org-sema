// Menü düğmesi (WAI-ARIA menu button): düğme aria-haspopup/aria-expanded, açılır liste role="menu", öğeler
// role="menuitem". Klavye modeli menuModel.ts'te (testli): Enter/Boşluk/Aşağı ilk öğe, Yukarı son öğe, oklar sarmalı,
// Home/End, Esc kapatıp odağı düğmeye döndürür, Tab kapatır. Dışarı basmak kapatır. Metin çağırandan (tr.ts).
// Açılan liste görüntü alanında tutulur (useViewportClamp; hizalama ne olursa olsun ekran dışına taşmaz).
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import { clampShift, floatPlacement, menuKey } from './menuModel.ts';

export interface MenuItem {
  key: string;
  label: string;
  /** Öğenin altında ikinci satır (ör. dosyanın neyi içerdiği); ekran okuyucuya açıklama olarak bağlanır. */
  note?: string;
  /** Devre dışı görünen öğe (`aria-disabled`, soluk): odaklanır, notu okunur; seçilince menü kapanır ve `onSelect` nedenini bildirir. */
  disabled?: boolean;
  icon?: IconName;
  onSelect: () => void;
}

/**
 * Açık açılır kutuyu görüntü alanında tutar: ölçer, taşıyorsa `--pop-shift` ile yatay iter (CSS `translate`;
 * satır içi stil özniteliği değil, CSSOM). Pencere boyu değişince yeniden ölçer.
 */
export function useViewportClamp(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return undefined;
    const place = () => {
      el.style.setProperty('--pop-shift', '0px');
      // Yerleşim kutusu: açılış animasyonunun ölçeği (transform) ölçümü daraltmasın
      const host = el.offsetParent as HTMLElement | null;
      const left = (host?.getBoundingClientRect().left ?? 0) + (host?.clientLeft ?? 0) + el.offsetLeft;
      el.style.setProperty('--pop-shift', `${clampShift(left, left + el.offsetWidth, document.documentElement.clientWidth)}px`);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [ref, open]);
}

/**
 * Kayan bir kutunun (ör. hastane sütunu) içindeki menü: liste sabit konumla açılır, kutu onu kırpmaz (`floatPlacement`;
 * konum CSSOM özel özellikleriyle). Sayfa ya da kutu kayarsa menü kapanır (düğmeden kopmaz).
 */
function useFloatPlacement(button: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, open: boolean, enabled: boolean, align: 'start' | 'end', close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useLayoutEffect(() => {
    const el = list.current;
    const b = button.current;
    if (!enabled || !open || !el || !b) return undefined;
    const r = b.getBoundingClientRect();
    const at = floatPlacement(r, { w: el.offsetWidth, h: el.offsetHeight }, { w: document.documentElement.clientWidth, h: window.innerHeight }, align);
    el.style.setProperty('--menu-x', `${Math.round(at.x)}px`);
    el.style.setProperty('--menu-y', `${Math.round(at.y)}px`);
    el.dataset.up = at.up ? 'true' : 'false';
    const onScroll = (e: Event) => { if (!el.contains(e.target as Node)) closeRef.current(); };
    const onResize = () => closeRef.current();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [button, list, open, enabled, align]);
}

export function MenuButton({ label, icon, items, className, align = 'end', variant = 'button', float = false }: {
  /** Düğme metni; `variant="icon"` iken erişilebilir ad ve ipucu (dize olmalı). */
  label: ReactNode;
  icon?: IconName;
  items: readonly MenuItem[];
  className?: string;
  align?: 'start' | 'end';
  /** `icon`: yalnız simgeli küçük düğme (satır işlemleri); varsayılan metinli ikincil düğme. */
  variant?: 'button' | 'icon';
  /** Liste sabit konumla açılır (kayan kutuda kırpılmaz). */
  float?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const itemEls = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const noteId = useId();
  useViewportClamp(list, open && !float);
  useFloatPlacement(button, list, open, float, align, () => { setOpen(false); setIndex(-1); });
  const iconOnly = variant === 'icon';

  useEffect(() => {
    if (open && index >= 0) itemEls.current[index]?.focus();
  }, [open, index]);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);

  const close = (restore: boolean) => {
    setOpen(false);
    setIndex(-1);
    if (restore) button.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const a = menuKey({ open, index, count: items.length }, e.key);
    if (a.type === 'none') return;
    if (a.type === 'close') {
      if (a.restore) e.preventDefault();
      close(a.restore);
      return;
    }
    e.preventDefault();
    if (a.type === 'open') setOpen(true);
    setIndex(a.index);
  };

  return (
    <div ref={root} className={className ? `menu ${className}` : 'menu'}>
      <button
        ref={button}
        type="button"
        className={iconOnly ? 'icon-button icon-button--sm menu__trigger--icon' : 'button button--secondary button--sm'}
        aria-label={iconOnly ? String(label) : undefined}
        title={iconOnly ? String(label) : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => { if (open) close(false); else { setOpen(true); setIndex(0); } }}
        // Enter/Boşluk düğmenin kendi tıklamasıyla açar (ilk öğe odaklanır); oklar burada
        onKeyDown={open ? undefined : (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') onKey(e); }}
      >
        {iconOnly ? <Icon name={icon ?? 'more'} size={18} /> : (
          <>
            {icon && <Icon name={icon} size={16} />}
            {label}
            <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
          </>
        )}
      </button>
      {open && (
        <div ref={list} id={id} role="menu" className={`menu__list menu__list--${align}${float ? ' menu__list--float' : ''}`} onKeyDown={onKey}>
          {items.map((it, i) => (
            <button
              key={it.key}
              ref={(el) => { itemEls.current[i] = el; }}
              type="button"
              role="menuitem"
              tabIndex={i === index ? 0 : -1}
              className={it.note ? 'menu__item menu__item--noted' : 'menu__item'}
              aria-disabled={it.disabled || undefined}
              aria-describedby={it.note ? `${noteId}-${i}` : undefined}
              // odak önce düğmeye döner: açılan iletişim kutusu kapanınca odak oraya geri gelir.
              // Devre dışı öğe de seçilebilir: sayfadaki aria-disabled düğme gibi nedenini bildirimle söyler
              onClick={() => { close(true); it.onSelect(); }}
            >
              {it.icon && <Icon name={it.icon} size={16} />}
              <span className="menu__text">
                <span>{it.label}</span>
                {it.note && <span id={`${noteId}-${i}`} className="menu__note">{it.note}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
