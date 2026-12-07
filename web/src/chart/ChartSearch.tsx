// "Kişi ara" birleşik kutusu (ARIA 1.2 combobox + listbox). Yazdıkça şemada eşleşmeyen dallar soluklaşır;
// listeden seçilen kişiye gidilir (ata dalları açılır, kişi ortalanır, bilgi kartı açılır). Sorgu yalnız bellekte.
import type { Id, OrgState } from '@os/domain';
import { useId, useMemo, useState, type Ref } from 'react';
import { Icon } from '../components/Icon.tsx';
import { t } from '../i18n/tr.ts';
import { personMatcher, searchPeople } from './search.ts';

const LIMIT = 8;

export function ChartSearch({ state, query, onQueryChange, onPick, inputRef }: {
  state: OrgState;
  query: string;
  onQueryChange: (q: string) => void;
  onPick: (personId: Id) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchPeople(state, query, LIMIT), [state, query]);
  const total = useMemo(() => {
    const m = personMatcher(query);
    return m ? state.people.filter((p) => p.active && m(p)).length : 0;
  }, [state, query]);
  const deptName = useMemo(() => new Map(state.departments.map((d) => [d.id, d.name])), [state.departments]);
  const unitName = useMemo(() => new Map(state.units.map((u) => [u.id, u.name])), [state.units]);
  const hasQuery = query.trim() !== '';
  const expanded = open && hasQuery;
  const listId = `${id}-list`;
  const optId = (i: number) => `${id}-opt-${i}`;
  const status = !hasQuery ? '' : total === 0 ? t('chart.searchNone')
    : total > results.length ? t('chart.searchMore', { n: total, shown: results.length }) : t('chart.searchCount', { n: total });

  const pick = (i: number) => {
    const p = results[i];
    if (!p) return;
    setOpen(false);
    onPick(p.id);
  };

  return (
    <div className="chart-search">
      <Icon name="search" size={16} className="chart-search__icon" />
      <input
        ref={inputRef}
        className="chart-search__input"
        type="search"
        role="combobox"
        aria-label={t('chart.search')}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && results[active] ? optId(active) : undefined}
        placeholder={t('chart.searchPlaceholder')}
        title={t('chart.searchTitle')}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          onQueryChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (results.length ? (a + 1) % results.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (results.length ? (a - 1 + results.length) % results.length : 0));
          } else if (e.key === 'Enter') {
            if (expanded && results.length) {
              e.preventDefault();
              pick(active);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            if (expanded) setOpen(false);
            else onQueryChange('');
          }
        }}
      />
      {hasQuery && (
        <button
          type="button"
          className="icon-button icon-button--sm chart-search__clear"
          aria-label={t('chart.searchClear')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { onQueryChange(''); setActive(0); }}
        >
          <Icon name="close" size={14} />
        </button>
      )}
      <ul id={listId} role="listbox" aria-label={t('chart.searchResults')} className="chart-search__list" hidden={!expanded}>
        {results.map((p, i) => (
          <li
            key={p.id}
            id={optId(i)}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'chart-search__option is-active' : 'chart-search__option'}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(i)}
          >
            <span className="chart-search__name">{p.firstName} {p.lastName}</span>
            <span className="chart-search__meta">
              {p.title} · {deptName.get(p.departmentId) ?? ''}{p.unitId && unitName.get(p.unitId) ? ` · ${unitName.get(p.unitId)}` : ''}
            </span>
          </li>
        ))}
        {expanded && results.length === 0 && <li className="chart-search__none" role="presentation">{t('chart.searchNone')}</li>}
      </ul>
      <span className="sr-only" role="status" aria-live="polite">{status}</span>
    </div>
  );
}
