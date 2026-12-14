// /cikislar: çıkışı planlananlar özeti (2026-12-14). Bütün açık taslaklarda "Maliyeti sıfırla (çıkış)" ile işaretlenen
// kişiler fotoğraflarıyla; tek taslağa daraltılabilir. Salt okunur, iki rol; departman yetkisinde sunucu taslağı süzer.
import { useQueries } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { describeError } from '../api.ts';
import { PersonAvatar } from '../chart/ChartNode.tsx';
import { departmentTones } from '../chart/tones.ts';
import { Empty, Select, Skeleton, Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { BarScope } from '../components/Shell.tsx';
import { buildExitView, type ExitCard, type ExitSource } from '../exits/model.ts';
import { fmt, formatPercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { fetchScenario, keys, liveSide, scenarioSide, useLiveOrg, usePayrollParams, useScenarioList } from '../scenario/data.ts';
import { SCENARIO_PARAM, ScenarioProvider } from '../scenario/ScenarioContext.tsx';

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.money(v));

// Bordro parametresi şeridi (ParamsBand) senaryo bağlamını okur; bu ekran hep canlı bağlamdadır (senaryo parametresi yok).
export function ExitsPage() {
  return (
    <ScenarioProvider>
      <Exits />
    </ScenarioProvider>
  );
}

function Exits() {
  const list = useScenarioList();
  const org = useLiveOrg();
  const params = usePayrollParams();
  const [selected, setSelected] = useState<string | null>(null);

  // İşlemsiz taslakta çıkış olamaz: ayrıntısı istenmez
  const drafts = (list.data ?? []).filter((s) => s.status === 'draft' && s.opCount > 0);
  const details = useQueries({
    queries: drafts.map((s) => ({ queryKey: keys.scenario(s.id), queryFn: () => fetchScenario(s.id) })),
  });
  const detailsKey = details.map((q) => q.dataUpdatedAt).join(',');
  const detailsPending = details.some((q) => q.isPending);
  const detailError = details.find((q) => q.error)?.error ?? null;

  const view = useMemo(() => {
    if (!org.data) return null;
    const sources: ExitSource[] = [];
    for (const q of details) {
      const d = q.data;
      if (!d || d.status !== 'draft') continue;
      const side = scenarioSide(org.data, params.data, d, d.ops);
      sources.push({ id: d.id, name: d.name, raisePct: d.raisePct, side: { state: side.state, zeroed: side.zeroed } });
    }
    return buildExitView({ live: org.data, liveCosts: liveSide(org.data, params.data).costs, sources, selected });
    // details dizisi her çizimde yeni; içerik değişimi detailsKey ile izlenir
  }, [org.data, params.data, detailsKey, selected]);

  const tones = useMemo(() => (org.data ? departmentTones(org.data.departments) : new Map()), [org.data]);
  const error = list.error ?? org.error ?? detailError;
  const pending = list.isPending || org.isPending || detailsPending;

  return (
    <div className="page exits-page">
      <ParamsBand />
      <header className="page-head">
        <h1 className="page-title">{t('page.cikislar')}</h1>
      </header>
      <BarScope>{view ? t('exits.scope', { n: fmt.count(view.count) }) : t('page.cikislar')}</BarScope>

      {error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{describeError(error)}</p>
          </div>
          <button type="button" className="button button--secondary" onClick={() => { void list.refetch(); void org.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : pending || !view ? (
        <Skeleton rows={4} />
      ) : view.scenarios.length === 0 ? (
        <Empty title={t('exits.emptyTitle')}>
          <p>{t('exits.emptyBody')}</p>
        </Empty>
      ) : (
        <>
          <p className="exits-page__lead">
            {view.selected
              ? t(view.selected.raisePct ? 'exits.leadScenarioRaise' : 'exits.leadScenario', { name: view.selected.name, pct: formatPercentTR(view.selected.raisePct) })
              : t('exits.leadAll', { n: fmt.count(view.scenarios.length) })}
          </p>

          <section className="exits-summary" aria-label={t('exits.summary')}>
            <dl className="exits-figures">
              <div className="exits-fig">
                <dt>{t('exits.figPeople')}</dt>
                <dd className="num">{t('exits.people', { n: fmt.count(view.count) })}</dd>
              </div>
              <div className="exits-fig exits-fig--total">
                <dt>{t('exits.figAnnual')}</dt>
                <dd className="num">{money(view.annual)}</dd>
                <dd className="exits-fig__hint">{t(view.basis === 'live' ? 'exits.basisLive' : 'exits.basisScenario')}</dd>
              </div>
              <div className="exits-fig">
                <dt>{t('exits.figScenarios')}</dt>
                <dd className="num">{fmt.count(view.selected ? 1 : view.scenarios.length)}</dd>
              </div>
            </dl>

            <div className="exits-breakdown">
              <h2 className="exits-breakdown__title">{t('exits.byHospital')}</h2>
              <ul className="exits-rows">
                {view.byHospital.map((h) => (
                  <li key={h.hospital.id} className="exits-row">
                    <span className="exits-row__name">{h.hospital.name}</span>
                    <span className="exits-row__count">{t('exits.people', { n: fmt.count(h.count) })}</span>
                    <span className="exits-row__amount num">{money(h.annual)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="exits-breakdown">
              <h2 className="exits-breakdown__title">{t('exits.byScenario')}</h2>
              <ul className="exits-rows">
                {view.scenarios.map((s) => {
                  const on = view.selected?.id === s.id;
                  return (
                    <li key={s.id} className={on ? 'exits-row is-on' : 'exits-row'}>
                      <button type="button" className="exits-row__name exits-row__pick" aria-pressed={on} onClick={() => setSelected(on ? null : s.id)}>
                        {s.name}
                      </button>
                      <span className="exits-row__count">{t('exits.people', { n: fmt.count(s.count) })}</span>
                      <span className="exits-row__amount num">{money(s.annual)}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="exits-breakdown__note">{t('exits.byScenarioNote')}</p>
            </div>
          </section>

          <div className="exits-filter">
            <label htmlFor="exits-filter" className="exits-filter__label">{t('exits.filter')}</label>
            <Select id="exits-filter" value={view.selected?.id ?? ''} onChange={(e) => setSelected(e.target.value || null)}>
                <option value="">{t('exits.filterAll')}</option>
                {view.scenarios.map((s) => (
                  <option key={s.id} value={s.id}>{t('exits.filterOption', { name: s.name, n: fmt.count(s.count) })}</option>
                ))}
            </Select>
          </div>

          {view.groups.map((g) => (
            <section key={g.department.id} className="exits-group" aria-labelledby={`exits-g-${g.department.id}`}>
              <h2 className="exits-group__head" id={`exits-g-${g.department.id}`}>
                <Tag tone={tones.get(g.department.id)}>{g.department.name}</Tag>
                <span className="exits-group__meta">
                  {t('exits.people', { n: fmt.count(g.count) })}<span aria-hidden="true"> · </span><span className="sr-only">, </span>
                  <span className="num">{money(g.annual)}</span>
                </span>
              </h2>
              <ul className="exits-cards">
                {g.people.map((c) => <ExitPersonCard key={c.person.id} card={c} tone={tones.get(g.department.id) ?? null} showScenarios={!view.selected} />)}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function ExitPersonCard({ card, tone, showScenarios }: { card: ExitCard; tone: Parameters<typeof PersonAvatar>[0]['tone']; showScenarios: boolean }) {
  const p = card.person;
  const name = `${p.firstName} ${p.lastName}`;
  return (
    <li className="exit-card">
      <PersonAvatar personId={p.id} firstName={p.firstName} lastName={p.lastName} hasPhoto={p.hasPhoto} tone={tone} size="lg" />
      <div className="exit-card__body">
        <h3 className="exit-card__name">{name}</h3>
        {p.title && <p className="exit-card__title">{p.title}</p>}
        <p className="exit-card__meta">{card.unit?.name ?? t('list.noUnit')}</p>
        {card.hospital && <p className="exit-card__meta">{t('exits.payroll', { name: card.hospital.name })}</p>}
        <p className="exit-card__amount">
          <span className="exit-card__amount-label">{t('exits.cardAnnual')}</span>
          <span className="num">{money(card.annual)}</span>
        </p>
        {showScenarios && (
          <p className="exit-card__scenarios">
            <span className="sr-only">{t('exits.inScenarios')} </span>
            {card.scenarios.map((s) => (
              <Link key={s.id} className="exit-card__scenario" to={`/hastaneler?${SCENARIO_PARAM}=${encodeURIComponent(s.id)}`} title={t('exits.openScenario', { name: s.name })}>
                {s.name}
              </Link>
            ))}
          </p>
        )}
      </div>
    </li>
  );
}
