// Bütçe liste süzgeci: arama kutusu, kategori açılır listeleri (Tip 1, Tip 2, firma, öncelik, para birimi, OPEX'te Run/Grow),
// durum anahtarları (dağıtılan, tasarruf hedefi olan, firma belirtilmemiş, çıkarılanlar) ve kaldırılabilir seçim etiketleri.
// FilterBar.tsx'e dokunulmaz: aynı CSS sınıfları (list.css: filter-menu, filter-options, filter-q, filter-chip) ve ortak
// <Checkbox>; açılır liste davranışı HospitalPicker ile aynı (Esc kapatıp odağı düğmeye döndürür, dışarı basmak kapatır).
// Seçenek adetleri diğer süzgeçlere göre sayılır (bir seçeneğe basınca kaç kalem kalacağı görünür). Telefonda satırlar sarar.
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { ViewRow } from '@os/domain';
import { Checkbox } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { useViewportClamp } from '../components/Menu.tsx';
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import {
  activeFilterCount, emptyFilter, facetOptions, matchItem, type BudgetFilter, type BudgetFlag, type FacetKey,
} from './filterModel.ts';

const FACET_LABEL: Record<FacetKey, TrKey> = {
  tip1: 'budget.col.tip1', tip2: 'budget.col.tip2', vendor: 'budget.col.vendor', priority: 'budget.col.priority',
  currency: 'budget.col.currency', runGrow: 'budget.col.runGrow', subLabel: 'budget.col.subLabel',
};
const FLAGS: readonly BudgetFlag[] = ['allocated', 'saving', 'noVendor', 'excluded'];
const FLAG_LABEL: Record<BudgetFlag, TrKey> = {
  allocated: 'budget.flag.allocated', saving: 'budget.flag.saving', noVendor: 'budget.flag.noVendor', excluded: 'budget.flag.excluded',
  noTip1: 'budget.flag.noTip1', noTip2: 'budget.flag.noTip2',
};

function FilterMenu({ label, count, onClear, children }: { label: string; count: number; onClear: () => void; children: ReactNode }) {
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
  return (
    <div ref={root} className="filter-menu" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={button}
        type="button"
        className={count > 0 ? 'button button--secondary button--sm filter-menu__button is-active' : 'button button--secondary button--sm filter-menu__button'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
        {count > 0 && (
          <>
            <span className="filter-count" aria-hidden="true">{fmt.count(count)}</span>
            <span className="sr-only">{`, ${t('filter.selected', { n: fmt.count(count) })}`}</span>
          </>
        )}
        <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
      </button>
      {open && (
        <div ref={pop} id={id} className="filter-menu__pop" role="group" aria-label={label} tabIndex={-1}>
          <div className="filter-menu__body">{children}</div>
          {count > 0 && (
            <div className="filter-menu__foot">
              <button type="button" className="button button--ghost button--sm" onClick={onClear}>{t('filter.clearCategory')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Bir kategorinin seçenekleri: yalnız açılır liste açıkken çizilir; sayım ertelenmiş süzgece göre bir kez hesaplanır. */
function FacetList({ rows, facet, filter, selected, onToggle }: { rows: readonly ViewRow[]; facet: FacetKey; filter: BudgetFilter; selected: readonly string[]; onToggle: (v: string) => void }) {
  const options = useMemo(() => facetOptions(rows, facet, filter), [rows, facet, filter]);
  return (
    <ul className="filter-options">
      {options.map((o) => (
        <li key={o.value}>
          <Checkbox
            checked={selected.includes(o.value)}
            onChange={() => onToggle(o.value)}
            label={<span className="filter-options__label"><span>{o.value}</span><span className="filter-options__n">{fmt.count(o.n)}</span></span>}
          />
        </li>
      ))}
    </ul>
  );
}

function QueryField({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const id = useId();
  // Yazılan metin yerelde; URL dışarıdan değişince (geri/ileri, etiket kaldırma) alan güncellenir
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== text.trim() && value !== text) setText(value);
  }
  return (
    <span className="filter-q">
      <label htmlFor={id} className="sr-only">{t('budget.filter.q')}</label>
      <Icon name="search" size={16} className="filter-q__icon" />
      <input
        id={id}
        type="search"
        className="input filter-q__input"
        placeholder={t('budget.filter.qPlaceholder')}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => { setText(e.target.value); onChange(e.target.value); }}
      />
      {text && (
        <button
          type="button"
          className="icon-button icon-button--sm filter-q__clear"
          aria-label={t('filter.qClear')}
          onClick={() => { setText(''); onChange(''); document.getElementById(id)?.focus(); }}
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </span>
  );
}

interface Chip { key: string; label: string; remove: () => void }

export function BudgetFilterBar({ rows, filter, onChange, shown, withRunGrow }: {
  /** Sekmenin bütün satırları (hastane seçimi uygulanmış, süzgeç uygulanmamış). */
  rows: readonly ViewRow[];
  filter: BudgetFilter;
  onChange: (f: BudgetFilter) => void;
  /** Süzgece uyan satır sayısı. */
  shown: number;
  /** OPEX'te Run/Grow süzgeci var; CAPEX'te yok. */
  withRunGrow: boolean;
}) {
  // Sayımlar ertelenmiş süzgece göre (yazarken alan takılmaz) ve yalnız [satırlar, süzgeç] değişince hesaplanır
  const counted = useDeferredValue(filter);
  const hasSub = useMemo(() => rows.some((r) => r.item.subLabel !== null), [rows]);
  const facets: FacetKey[] = ['tip1', 'tip2', 'vendor', 'priority', 'currency', ...(withRunGrow ? ['runGrow' as const] : []), ...(hasSub ? ['subLabel' as const] : [])];
  const flagCounts = useMemo(() => {
    const out = {} as Record<BudgetFlag, number>;
    for (const flag of FLAGS) {
      const next: BudgetFilter = { ...counted, flags: [...counted.flags.filter((x) => x !== flag), flag] };
      out[flag] = rows.filter((r) => matchItem(next, r)).length;
    }
    return out;
  }, [rows, counted]);
  const active = activeFilterCount(filter) > 0;
  const toggleValue = (key: FacetKey, v: string) => {
    const cur = filter[key] as string[];
    onChange({ ...filter, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const toggleFlag = (flag: BudgetFlag) => onChange({
    ...filter, flags: filter.flags.includes(flag) ? filter.flags.filter((x) => x !== flag) : [...filter.flags, flag],
  });
  const chips: Chip[] = [];
  // etiketli satır kalmasa da seçili alt birim etiketi kaldırılabilsin
  const chipKeys: FacetKey[] = !hasSub && filter.subLabel.length > 0 ? [...facets, 'subLabel'] : facets;
  for (const key of chipKeys) {
    for (const v of filter[key] as string[]) chips.push({ key: `${key}:${v}`, label: `${t(FACET_LABEL[key])}: ${v}`, remove: () => toggleValue(key, v) });
  }
  for (const flag of filter.flags) chips.push({ key: `flag:${flag}`, label: t(FLAG_LABEL[flag]), remove: () => toggleFlag(flag) });

  return (
    <div className="filter-bar budget-filter" role="search" aria-label={t('budget.filter.label')}>
      <div className="filter-bar__row">
        <QueryField value={filter.q} onChange={(q) => onChange({ ...filter, q })} />
        {facets.map((key) => (
          <FilterMenu key={key} label={t(FACET_LABEL[key])} count={filter[key].length} onClear={() => onChange({ ...filter, [key]: [] })}>
            <FacetList rows={rows} facet={key} filter={counted} selected={filter[key] as string[]} onToggle={(v) => toggleValue(key, v)} />
          </FilterMenu>
        ))}
        {FLAGS.map((flag) => (
          <button
            key={flag}
            type="button"
            className={filter.flags.includes(flag) ? 'button button--secondary button--sm filter-menu__button is-active' : 'button button--secondary button--sm filter-menu__button'}
            aria-pressed={filter.flags.includes(flag)}
            onClick={() => toggleFlag(flag)}
          >
            {t(FLAG_LABEL[flag])}
            <span className="filter-options__n" aria-hidden="true">{fmt.count(flagCounts[flag])}</span>
            <span className="sr-only">{`, ${t('budget.flag.count', { n: fmt.count(flagCounts[flag]) })}`}</span>
          </button>
        ))}
        {active && (
          <p className="filter-bar__status" role="status">
            {shown === 0 ? t('budget.filter.noMatches') : t('budget.filter.matches', { n: fmt.count(shown) })}
          </p>
        )}
      </div>
      {(chips.length > 0 || filter.q.trim() !== '') && (
        <ul className="filter-chips" aria-label={t('filter.active')}>
          {chips.map((c) => (
            <li key={c.key}>
              <button type="button" className="filter-chip" onClick={c.remove} aria-label={t('filter.remove', { name: c.label })}>
                <span className="filter-chip__text">{c.label}</span>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="button button--ghost button--sm" onClick={() => onChange(emptyFilter())}>{t('filter.clear')}</button>
          </li>
        </ul>
      )}
    </div>
  );
}
