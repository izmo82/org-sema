// Bütçe hastane seçici (çoklu). FilterBar'ın açılır seçim görünümüyle aynı sınıflar (list.css: filter-menu, filter-options)
// ve ortak <Checkbox>; FilterBar.tsx'in FilterMenu'sü dışa açık olmadığı için davranış (düğme aria-expanded, Esc kapatıp
// odağı düğmeye döndürür, dışarı basmak ya da odak çıkınca kapanır) burada aynen yinelenir. Seçim yoksa "Tüm hastaneler".
import type { Hospital, Id } from '@os/domain';
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Checkbox } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { useViewportClamp } from '../components/Menu.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';

export function HospitalPicker({ hospitals, selected, onChange }: {
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  selected: readonly Id[];
  onChange: (ids: Id[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useViewportClamp(pop, open);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    button.current?.focus();
  };
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
  };
  const known = new Set(hospitals.map((h) => h.id));
  const chosen = selected.filter((s) => known.has(s));
  const toggle = (hid: Id) => onChange(chosen.includes(hid) ? chosen.filter((x) => x !== hid) : [...chosen, hid]);
  const text = chosen.length === 0 ? t('budget.allHospitals') : t('budget.hospitalCount', { n: fmt.count(chosen.length) });
  return (
    <div ref={root} className="filter-menu budget-hospitals" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={button}
        type="button"
        className={chosen.length > 0 ? 'button button--secondary filter-menu__button is-active' : 'button button--secondary filter-menu__button'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${t('budget.hospitalPicker')}: ${text}`}
        onClick={() => setOpen((v) => !v)}
      >
        {text}
        <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
      </button>
      {open && (
        <div ref={pop} id={id} className="filter-menu__pop" role="group" aria-label={t('budget.hospitalPicker')} tabIndex={-1}>
          <div className="filter-menu__body">
            <ul className="filter-options">
              <li><Checkbox checked={chosen.length === 0} onChange={() => onChange([])} label={t('budget.allHospitals')} /></li>
              {hospitals.map((h) => (
                <li key={h.id}>
                  <Checkbox checked={chosen.includes(h.id)} onChange={() => toggle(h.id)} label={h.name} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
