// Menü düğmesi (WAI-ARIA menu button): düğme aria-haspopup/aria-expanded, açılır liste role="menu", öğeler
// role="menuitem". Klavye modeli menuModel.ts'te (testli): Enter/Boşluk/Aşağı ilk öğe, Yukarı son öğe, oklar sarmalı,
// Home/End, Esc kapatıp odağı düğmeye döndürür, Tab kapatır. Dışarı basmak kapatır. Metin çağırandan (tr.ts).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';
import { menuKey } from './menuModel.ts';

export interface MenuItem {
  key: string;
  label: string;
  icon?: IconName;
  onSelect: () => void;
}

export function MenuButton({ label, icon, items, className, align = 'end' }: {
  label: ReactNode;
  icon?: IconName;
  items: readonly MenuItem[];
  className?: string;
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const itemEls = useRef<(HTMLButtonElement | null)[]>([]);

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
        className="button button--secondary button--sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => { if (open) close(false); else { setOpen(true); setIndex(0); } }}
        // Enter/Boşluk düğmenin kendi tıklamasıyla açar (ilk öğe odaklanır); oklar burada
        onKeyDown={open ? undefined : (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') onKey(e); }}
      >
        {icon && <Icon name={icon} size={16} />}
        {label}
        <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
      </button>
      {open && (
        <div id={id} role="menu" className={`menu__list menu__list--${align}`} onKeyDown={onKey}>
          {items.map((it, i) => (
            <button
              key={it.key}
              ref={(el) => { itemEls.current[i] = el; }}
              type="button"
              role="menuitem"
              tabIndex={i === index ? 0 : -1}
              className="menu__item"
              // odak önce düğmeye döner: açılan iletişim kutusu kapanınca odak oraya geri gelir
              onClick={() => { close(true); it.onSelect(); }}
            >
              {it.icon && <Icon name={it.icon} size={16} />}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
