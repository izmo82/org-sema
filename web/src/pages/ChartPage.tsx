// /sema: canlı yapının organizasyon şeması. Veriyi bu ekran alır (canlı yapı + bordro parametreleri), maliyeti
// istemcide hesaplar (costPeople → summarize; liste ve tablolarla aynı kaynak) ve şemaya prop olarak verir.
// Kapsam antetin "Kapsam" hücresinde, düğmeler "Ekran eylemleri" hücresinde (≤1024 px'te yakınlaştırma, sığdırma ve mini
// harita düğmeleri tuvalin sağ altındaki gruba geçer). Kısayollar: 0 sığdır, / ara, + / − yakınlaştır.
import { costPeople, summarize, type Id, type OrgState } from '@os/domain';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, describeError } from '../api.ts';
import { Empty, Skeleton } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { BarActions, BarScope } from '../components/Shell.tsx';
import { t } from '../i18n/tr.ts';
import { ChartSearch } from '../chart/ChartSearch.tsx';
import { OrgChart, type OrgChartHandle } from '../chart/OrgChart.tsx';
import { istanbulYear, pickPayrollParams, type ParamsRow } from '../chart/payrollYear.ts';
import { personMatcher } from '../chart/search.ts';
import { useSession } from '../session.tsx';

/** Tuval, antetin altından ekranın sonuna kadar: üst kenar ölçülür (antet telefonda iki satıra sarar). */
function useFillHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty('--chart-top', `${Math.max(0, Math.round(top))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    const bar = document.querySelector('.title-block');
    if (bar) ro.observe(bar);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return ref;
}

const isTyping = (el: EventTarget | null) => el instanceof HTMLElement
  && Boolean(el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"]'));

export function ChartPage() {
  const { isAdmin } = useSession();
  const org = useQuery({ queryKey: ['org'], queryFn: () => api.get<OrgState>('/api/org') });
  const params = useQuery({ queryKey: ['payroll-params'], queryFn: () => api.get<ParamsRow[]>('/api/payroll-params') });
  const chart = useRef<OrgChartHandle>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [showMinimap, setShowMinimap] = useState(true);
  const fillRef = useFillHeight();

  const picked = useMemo(() => (params.data ? pickPayrollParams(params.data) : null), [params.data]);
  const money = useMemo(() => {
    if (!org.data || !picked) return { costs: null, summary: null, failed: false };
    try {
      const costs = costPeople(org.data, picked.params);
      return { costs, summary: summarize(org.data, costs), failed: false };
    } catch {
      // tutar ya da kişi bilgisi hata metnine/günlüğe yazılmaz
      return { costs: null, summary: null, failed: true };
    }
  }, [org.data, picked]);
  const match = useMemo(() => personMatcher(deferredQuery), [deferredQuery]);
  const thisYear = istanbulYear();

  const activePeople = useMemo(() => org.data?.people.filter((p) => p.active).length ?? 0, [org.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (e.key === '/') {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === '0') {
        e.preventDefault();
        chart.current?.fit();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        chart.current?.zoomBy(1.25);
      } else if (e.key === '-') {
        e.preventDefault();
        chart.current?.zoomBy(0.8);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goTo = useCallback((id: Id) => chart.current?.goTo(id), []);
  const toggleMinimap = useCallback(() => setShowMinimap((v) => !v), []);

  const s = org.data;
  const loadError = org.error ?? params.error;

  return (
    <div className="page page--canvas page--chart" ref={fillRef}>
      <div className="chart-page__head">
        <h1 className="chart-page__title">{t('page.sema')}</h1>
        {picked === null && params.isSuccess && (
          <div className="notice notice--warning" role="status">
            <Icon name="alert" className="notice__icon" />
            <p>{t('err.noPayrollParams')}</p>
          </div>
        )}
        {picked !== null && picked.year !== thisYear && (
          <div className="notice notice--warning" role="status">
            <Icon name="info" className="notice__icon" />
            <p>{t('chart.paramsFallback', { year: thisYear, used: picked.year })}</p>
          </div>
        )}
        {money.failed && (
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{t('err.generic')}</p>
          </div>
        )}
      </div>

      {s && (
        <>
          <BarScope>{t('chart.scope', { departments: s.departments.length, people: activePeople })}</BarScope>
          {s.departments.length > 0 && (
            <BarActions>
              <ChartSearch state={s} query={query} onQueryChange={setQuery} onPick={goTo} inputRef={search} />
              <span className="chart-actions">
                <button type="button" className="icon-button chart-action--wide" aria-label={t('chart.zoomOut')} title={`${t('chart.zoomOut')} (−)`} onClick={() => chart.current?.zoomBy(0.8)}>
                  <Icon name="minus" size={18} />
                </button>
                <button type="button" className="icon-button chart-action--wide" aria-label={t('chart.zoomIn')} title={`${t('chart.zoomIn')} (+)`} onClick={() => chart.current?.zoomBy(1.25)}>
                  <Icon name="plus" size={18} />
                </button>
                <button type="button" className="icon-button chart-action--wide" aria-label={t('chart.fit')} title={t('chart.fitTitle')} onClick={() => chart.current?.fit()}>
                  <Icon name="fit" size={18} />
                </button>
                <button
                  type="button"
                  className="icon-button chart-action--wide"
                  aria-label={showMinimap ? t('chart.minimapHide') : t('chart.minimapShow')}
                  title={showMinimap ? t('chart.minimapHide') : t('chart.minimapShow')}
                  onClick={toggleMinimap}
                >
                  <Icon name="minimap" size={18} />
                </button>
              </span>
            </BarActions>
          )}
        </>
      )}

      {loadError ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{describeError(loadError)}</p>
          </div>
          <button type="button" className="button button--secondary" onClick={() => { void org.refetch(); void params.refetch(); }}>
            {t('action.retry')}
          </button>
        </div>
      ) : !s || params.isPending ? (
        <div className="chart-page__state"><Skeleton rows={4} /></div>
      ) : s.departments.length === 0 ? (
        <div className="chart-page__state">
          <Empty
            title={t('chart.emptyTitle')}
            action={isAdmin ? <Link className="button button--secondary" to="/yonetim/ice-aktar">{t('chart.emptyAction')}</Link> : undefined}
          >
            <p>{t('chart.emptyBody')}</p>
          </Empty>
        </div>
      ) : (
        <OrgChart
          handleRef={chart}
          state={s}
          costs={money.costs}
          summary={money.summary}
          match={match}
          showMinimap={showMinimap}
          onToggleMinimap={toggleMinimap}
        />
      )}
    </div>
  );
}
