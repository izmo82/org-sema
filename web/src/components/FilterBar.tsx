// Birim/hastane filtresi (şema ve liste). Filtre URL'dedir (yalnız kimlikler ve arama metni; useUrlFilter): seçim
// değişikliği geçmişe yazılır (geri/ileri filtreyi geri getirir), arama metni yazılırken geçerli kayıt güncellenir.
//
// Geniş ekranda (>720) her kategori bir açılır seçim kutusu listesidir (düğme aria-expanded; Esc kapatıp odağı düğmeye
// döndürür, dışarı basmak ya da odak çıkınca kapanır), altında kaldırılabilir seçim etiketleri. Telefonda (≤720)
// tek "Filtre (n)" düğmesi ortak <Panel>'i tam ekran sayfa olarak açar (odak, Esc ve odak dönüşü panelin kendi kuralı).
// Seçenekler verilen durumdan (canlı ya da senaryo) gelir; yanında etkin kişi sayısı.
import type { PayType } from '@os/cost';
import type { Id, OrgState } from '@os/domain';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { activeFilterCount, EMPTY_FILTER, filterToSearch, inlineChips, isEmptyFilter, PAY_TYPES, searchToFilter, withFilter, type OrgFilter } from '../filter.ts';
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import { Checkbox, Panel } from './Data.tsx';
import { Icon } from './Icon.tsx';
import { useViewportClamp } from './Menu.tsx';

/** Yeni filtre ya da geçerli filtreden yenisini üreten işlev. */
export type FilterUpdate = OrgFilter | ((current: OrgFilter) => OrgFilter);
type SetFilter = (next: FilterUpdate, opts?: { replace?: boolean }) => void;

/**
 * URL'deki filtre ve yazıcısı. Diğer parametreler (senaryo) korunur. `replace`: geçmişe yeni kayıt eklemez.
 * Yazıcı geçerli adresi window.location'dan okur: react-router'ın işlevli güncellemesi son çizimdeki parametreleri
 * verir; art arda iki değişiklik (ör. "Filtreyi temizle"nin hemen ardından yazmak) eski filtreyi geri yazmasın.
 */
export function useUrlFilter(): [OrgFilter, SetFilter] {
  const [params, setParams] = useSearchParams();
  const key = filterToSearch(searchToFilter(params));
  const filter = useMemo(() => searchToFilter(key), [key]);
  const set = useCallback<SetFilter>((next, opts) => {
    const current = new URLSearchParams(window.location.search);
    const f = typeof next === 'function' ? next(searchToFilter(current)) : next;
    setParams(withFilter(current, f), { replace: opts?.replace ?? false });
  }, [setParams]);
  return [filter, set];
}

type ListKey = 'departmentIds' | 'unitIds' | 'hospitalIds' | 'servesHospitalIds' | 'payTypes';
interface Option { id: string; name: string; n: number }
interface Section { key: ListKey; label: string; options: Option[]; groups?: { name: string; options: Option[] }[] }

const LABEL: Record<ListKey, TrKey> = {
  departmentIds: 'filter.department',
  unitIds: 'filter.unit',
  hospitalIds: 'filter.payrollHospital',
  servesHospitalIds: 'filter.servesHospital',
  payTypes: 'filter.payType',
};

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

function sections(s: OrgState, f: OrgFilter): Section[] {
  const dep = new Map<string, number>();
  const unit = new Map<string, number>();
  const payroll = new Map<string, number>();
  const serves = new Map<string, number>();
  const pay = new Map<string, number>();
  for (const p of s.people) {
    if (!p.active) continue;
    bump(dep, p.departmentId);
    if (p.unitId) bump(unit, p.unitId);
    bump(payroll, p.payrollHospitalId);
    for (const e of p.effort) if (e.bp > 0) bump(serves, e.hospitalId);
    bump(pay, p.payType);
  }
  const collator = new Intl.Collator('tr');
  // birimler departmana göre gruplu; departman seçiliyse yalnız onların birimleri (seçili birim her zaman görünür)
  const deps = f.departmentIds.length ? s.departments.filter((d) => f.departmentIds.includes(d.id)) : s.departments;
  const unitGroups = s.departments
    .map((d) => ({
      name: d.name,
      options: s.units
        .filter((u) => u.departmentId === d.id && (deps.includes(d) || f.unitIds.includes(u.id)))
        .sort((a, b) => collator.compare(a.name, b.name))
        .map((u) => ({ id: u.id, name: u.name, n: unit.get(u.id) ?? 0 })),
    }))
    .filter((g) => g.options.length > 0);
  const hospitals = (m: Map<string, number>) => s.hospitals.map((h) => ({ id: h.id, name: h.name, n: m.get(h.id) ?? 0 }));
  return [
    { key: 'departmentIds', label: t(LABEL.departmentIds), options: s.departments.map((d) => ({ id: d.id, name: d.name, n: dep.get(d.id) ?? 0 })) },
    { key: 'unitIds', label: t(LABEL.unitIds), options: unitGroups.flatMap((g) => g.options), groups: unitGroups },
    { key: 'hospitalIds', label: t(LABEL.hospitalIds), options: hospitals(payroll) },
    { key: 'servesHospitalIds', label: t(LABEL.servesHospitalIds), options: hospitals(serves) },
    {
      key: 'payTypes',
      label: t(LABEL.payTypes),
      options: PAY_TYPES
        .filter((k) => (pay.get(k) ?? 0) > 0 || f.payTypes.includes(k))
        .map((k) => ({ id: k, name: t(`person.payType.${k}`), n: pay.get(k) ?? 0 })),
    },
  ];
}

function OptionList({ options, selected, onToggle }: { options: Option[]; selected: readonly string[]; onToggle: (id: string) => void }) {
  return (
    <ul className="filter-options">
      {options.map((o) => (
        <li key={o.id}>
          <Checkbox
            checked={selected.includes(o.id)}
            onChange={() => onToggle(o.id)}
            label={<span className="filter-options__label"><span>{o.name}</span><span className="filter-options__n">{fmt.count(o.n)}</span></span>}
          />
        </li>
      ))}
    </ul>
  );
}

function SectionBody({ section, selected, onToggle }: { section: Section; selected: readonly string[]; onToggle: (id: string) => void }) {
  if (section.groups) {
    if (section.groups.length === 0) return <p className="filter-options__none">{t('filter.noUnits')}</p>;
    return (
      <>
        {section.groups.map((g) => (
          <div key={g.name} className="filter-options__group" role="group" aria-label={g.name}>
            <p className="filter-options__heading" aria-hidden="true">{g.name}</p>
            <OptionList options={g.options} selected={selected} onToggle={onToggle} />
          </div>
        ))}
      </>
    );
  }
  return <OptionList options={section.options} selected={selected} onToggle={onToggle} />;
}

/** Açılır seçim listesi (açıklama düğmesi deseni): odak düğmede kalır, Sekme listeye geçer. */
function FilterMenu({ label, buttonText, count, onClear, clearLabel, className, children }: {
  /** Erişilebilir ad (düğme ve açılır kutu). */
  label: string;
  /** Düğmede görünen metin (verilmezse `label`). */
  buttonText?: string;
  count: number;
  onClear: () => void;
  clearLabel?: string;
  className?: string;
  children: ReactNode;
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
  return (
    <div ref={root} className={className ? `filter-menu ${className}` : 'filter-menu'} onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={button}
        type="button"
        className={count > 0 ? 'button button--secondary button--sm filter-menu__button is-active' : 'button button--secondary button--sm filter-menu__button'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={buttonText ? label : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {buttonText ?? label}
        {count > 0 && (
          <>
            <span className="filter-count" aria-hidden="true">{fmt.count(count)}</span>
            <span className="sr-only">{`, ${t('filter.selected', { n: fmt.count(count) })}`}</span>
          </>
        )}
        <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
      </button>
      {open && (
        // tabIndex -1: etikete tıklayınca odak açılır içinde kalır (yoksa <main tabindex=-1> alır ve liste kapanır)
        <div ref={pop} id={id} className="filter-menu__pop" role="group" aria-label={label} tabIndex={-1}>
          <div className="filter-menu__body">{children}</div>
          {(count > 0 || clearLabel) && (
            <div className="filter-menu__foot">
              <button type="button" className="button button--ghost button--sm" onClick={onClear}>{clearLabel ?? t('filter.clearCategory')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function QueryField({ value, onChange, id }: { value: string; onChange: (q: string) => void; id: string }) {
  // Yazılan metin yerelde; URL dışarıdan değişince (geri/ileri, etiket kaldırma) alan güncellenir
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== text.trim() && value !== text) setText(value);
  }
  return (
    <span className="filter-q">
      <label htmlFor={id} className="sr-only">{t('filter.q')}</label>
      <Icon name="search" size={16} className="filter-q__icon" />
      <input
        id={id}
        type="search"
        className="input filter-q__input"
        placeholder={t('filter.qPlaceholder')}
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

function ChipButton({ chip }: { chip: Chip }) {
  return (
    <button type="button" className="filter-chip" onClick={chip.remove} aria-label={t('filter.remove', { name: chip.label })}>
      <span className="filter-chip__text">{chip.label}</span>
      <Icon name="close" size={14} />
    </button>
  );
}

/** "+n" düğmesinin ayrılan genişliği (rem). */
const MORE_REM = 3.75;
const CLEAR_KEY = '__clear';

/**
 * Şemada tek satır etiketler: sığanlar satırda, kalanlar "+n" açılır kutusunda (orada bütün etkin seçimler
 * kaldırılabilir, altta "Filtreyi temizle"). "Filtreyi temizle" satıra ancak bütün etiketlerle birlikte sığarsa
 * satırdadır. Genişlikler etiket kümesi değişince (boyamadan önce) bir kez ölçülür; satır daralıp genişleyince
 * ölçülmüş genişliklerden yeniden hesaplanır (inlineChips, filter.ts, testli).
 */
function InlineChips({ chips, onClear }: { chips: Chip[]; onClear: () => void }) {
  const ul = useRef<HTMLUListElement>(null);
  const widths = useRef(new Map<string, number>());
  const sig = chips.map((c) => `${c.key}=${c.label}`).join('|');
  const [fit, setFit] = useState<{ sig: string; shown: number; clear: boolean } | null>(null);
  const measuring = !fit || fit.sig !== sig;
  const shown = measuring ? chips.length : fit.shown;
  const showClear = measuring || fit.clear;
  useLayoutEffect(() => {
    const el = ul.current;
    if (!el) return undefined;
    const compute = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const r = inlineChips(chips.map((c) => widths.current.get(c.key) ?? 0), el.clientWidth, gap, MORE_REM * rem, widths.current.get(CLEAR_KEY) ?? 0);
      setFit((p) => (p && p.sig === sig && p.shown === r.shown && p.clear === r.clear ? p : { sig, ...r }));
    };
    if (measuring) {
      for (const li of el.querySelectorAll<HTMLElement>('[data-chip]')) widths.current.set(li.dataset.chip ?? '', li.getBoundingClientRect().width);
      compute();
    }
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, measuring]);
  const rest = chips.length - shown;
  return (
    <ul ref={ul} className="filter-chips filter-chips--inline" aria-label={t('filter.active')}>
      {chips.map((c, i) => (
        <li key={c.key} data-chip={c.key} hidden={i >= shown}><ChipButton chip={c} /></li>
      ))}
      {!measuring && !showClear && (
        <li className="filter-chips__more">
          <FilterMenu
            label={t('filter.moreLabel', { n: fmt.count(rest) })}
            buttonText={t('filter.more', { n: fmt.count(rest) })}
            count={0}
            onClear={onClear}
            clearLabel={t('filter.clear')}
            className="filter-menu--more"
          >
            <ul className="filter-more">
              {chips.map((c) => <li key={c.key}><ChipButton chip={c} /></li>)}
            </ul>
          </FilterMenu>
        </li>
      )}
      <li data-chip={CLEAR_KEY} hidden={!showClear}>
        <button type="button" className="button button--ghost button--sm" onClick={onClear}>{t('filter.clear')}</button>
      </li>
    </ul>
  );
}

/** Sonuç metni ("n kişi eşleşiyor" / "Filtreye uyan kişi yok"); filtre yoksa hiçbir şey. */
export function FilterStatus({ active, resultCount, className }: { active: boolean; resultCount: number; className?: string }) {
  if (!active) return null;
  return (
    <p className={className ? `filter-bar__status ${className}` : 'filter-bar__status'} role="status">
      {resultCount === 0 ? t('filter.noMatches') : t('filter.matches', { n: fmt.count(resultCount) })}
    </p>
  );
}

export function FilterBar({ state, filter, onChange, resultCount, showQuery = true, variant = 'page', phoneStatus = true }: {
  /** Seçeneklerin geldiği durum (canlı ya da senaryo görünümü). */
  state: OrgState;
  filter: OrgFilter;
  onChange: SetFilter;
  /** Filtreye uyan etkin kişi sayısı. */
  resultCount: number;
  /** Arama kutusu (liste). Şemada "Kişi ara" zaten var: arama metni orada yalnız kaldırılabilir etiket olarak görünür. */
  showQuery?: boolean;
  /**
   * 'chart': şemada ≥1025 px tek satır (kategoriler, sonuç, etiketler, taşanlar "+n"); ≤1024 px tek "Filtre (n)"
   * düğmesi ve sayfa. 'page' (liste): kategoriler bir satır, etiketler altında; telefonda düğme ve sayfa.
   */
  variant?: 'page' | 'chart';
  /**
   * Telefon düzeninde (≤1024 şema, ≤720 liste) "Filtre (n)" düğmesinin yanındaki sonuç metni. false: sayfa onu
   * başka yerde gösterir (telefonda senaryo: başlık satırında, düğme senaryo komutları satırında).
   */
  phoneStatus?: boolean;
}) {
  const [sheet, setSheet] = useState(false);
  const qId = useId();
  const sheetQId = useId();
  const secs = useMemo(() => sections(state, filter), [state, filter]);
  const active = !isEmptyFilter(filter);
  const count = activeFilterCount(filter);
  // Güncellemeler geçerli URL filtresinden hesaplanır (bu çizimin `filter`ından değil)
  const toggle = (key: ListKey, id: string) => onChange((cur) => {
    const list = cur[key] as string[];
    return { ...cur, [key]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] } as OrgFilter;
  });
  const setQ = (q: string) => onChange((cur) => ({ ...cur, q }), { replace: true });
  const clearQ = () => onChange((cur) => ({ ...cur, q: '' }));
  const clear = () => onChange(EMPTY_FILTER);

  // Seçim etiketleri: kimlik → ad (seçenek listesinde olmayan, ör. senaryoda kaldırılmış kimlik de kaldırılabilir)
  const names = useMemo(() => {
    const m = new Map<string, string>();
    const put = (key: ListKey, id: string, name: string) => m.set(`${key}:${id}`, t('filter.chip', { category: t(LABEL[key]), name }));
    for (const d of state.departments) put('departmentIds', d.id, d.name);
    for (const u of state.units) put('unitIds', u.id, u.name);
    for (const h of state.hospitals) {
      put('hospitalIds', h.id, h.name);
      put('servesHospitalIds', h.id, h.name);
    }
    for (const k of PAY_TYPES) put('payTypes', k, t(`person.payType.${k}`));
    return m;
  }, [state]);
  const chips: Chip[] = [];
  for (const s of secs) {
    for (const id of filter[s.key] as (Id | PayType)[]) {
      chips.push({ key: `${s.key}:${id}`, label: names.get(`${s.key}:${id}`) ?? t('change.unknown'), remove: () => toggle(s.key, id) });
    }
  }
  if (filter.q.trim() && !showQuery) chips.push({ key: 'q', label: t('filter.qChip', { q: filter.q.trim() }), remove: clearQ });

  const status = <FilterStatus active={active} resultCount={resultCount} />;

  return (
    <div className={variant === 'chart' ? 'filter-bar filter-bar--chart' : 'filter-bar'} role="search" aria-label={t('filter.label')}>
      <div className="filter-bar__wide">
        <div className="filter-bar__row">
          {showQuery && <QueryField id={qId} value={filter.q} onChange={setQ} />}
          {secs.map((s) => (
            <FilterMenu key={s.key} label={s.label} count={filter[s.key].length} onClear={() => onChange((cur) => ({ ...cur, [s.key]: [] }))}>
              <SectionBody section={s} selected={filter[s.key]} onToggle={(id) => toggle(s.key, id)} />
            </FilterMenu>
          ))}
          {status}
          {variant === 'chart' && chips.length > 0 && <InlineChips chips={chips} onClear={clear} />}
        </div>
        {variant === 'page' && chips.length > 0 && (
          <ul className="filter-chips" aria-label={t('filter.active')}>
            {chips.map((c) => <li key={c.key}><ChipButton chip={c} /></li>)}
            <li>
              <button type="button" className="button button--ghost button--sm" onClick={clear}>{t('filter.clear')}</button>
            </li>
          </ul>
        )}
      </div>

      <div className="filter-bar__phone">
        <button
          type="button"
          className={count > 0 ? 'button button--secondary button--sm filter-menu__button is-active' : 'button button--secondary button--sm filter-menu__button'}
          aria-haspopup="dialog"
          aria-expanded={sheet}
          onClick={() => setSheet(true)}
        >
          <Icon name="filter" size={16} />
          {t('filter.button')}
          {count > 0 && (
            <>
              <span className="filter-count" aria-hidden="true">{fmt.count(count)}</span>
              <span className="sr-only">{`, ${t('filter.selected', { n: fmt.count(count) })}`}</span>
            </>
          )}
        </button>
        {phoneStatus && status}
      </div>

      {sheet && createPortal(
        <Panel
          title={t('filter.label')}
          className="panel--filter"
          onClose={() => setSheet(false)}
          actions={(
            <>
              <button type="button" className="button button--ghost" onClick={clear} disabled={!active}>{t('filter.clear')}</button>
              <button type="button" className="button button--primary" onClick={() => setSheet(false)}>
                {t('filter.showResults', { n: fmt.count(resultCount) })}
              </button>
            </>
          )}
        >
          {showQuery ? (
            <div className="filter-sheet__q"><QueryField id={sheetQId} value={filter.q} onChange={setQ} /></div>
          ) : filter.q.trim() ? (
            <button type="button" className="filter-chip" onClick={clearQ} aria-label={t('filter.remove', { name: t('filter.qChip', { q: filter.q.trim() }) })}>
              <span className="filter-chip__text">{t('filter.qChip', { q: filter.q.trim() })}</span>
              <Icon name="close" size={14} />
            </button>
          ) : null}
          {secs.map((s) => (
            <fieldset key={s.key} className="filter-fieldset">
              <legend>{s.label}</legend>
              <SectionBody section={s} selected={filter[s.key]} onToggle={(id) => toggle(s.key, id)} />
            </fieldset>
          ))}
        </Panel>,
        document.body,
      )}
    </div>
  );
}
