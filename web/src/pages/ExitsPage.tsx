// /cikislar: çıkışı planlananlar özeti (2026-12-14). Bütün açık taslaklarda "Maliyeti sıfırla (çıkış)" ile işaretlenen
// kişiler fotoğraflarıyla; tek taslağa daraltılabilir. Salt okunur, iki rol; departman yetkisinde sunucu taslağı süzer.
// 2026-12-15: çıkışta ödenecek yasal haklar (kıdem, ihbar, izin ücreti) ve kadro hastanesine göre maliyet–fayda tablosu;
// kurallar /yonetim/cikis-haklari parametrelerinden (exits/entitlements.ts). Çıkış tarihi bellekte (URL'ye yazılmaz).
import { useQueries } from '@tanstack/react-query';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { describeError } from '../api.ts';
import { PersonAvatar } from '../chart/ChartNode.tsx';
import { departmentTones } from '../chart/tones.ts';
import { DayInput, Empty, Select, Skeleton, TableWrap, Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { BarScope } from '../components/Shell.tsx';
import { buildExitPay, type ExitPayView, type PayReason, type PayRow, type PersonPay } from '../exits/entitlements.ts';
import { buildExitView, type ExitCard, type ExitSource } from '../exits/model.ts';
import { fmt, formatPercentTR } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import { fetchScenario, keys, liveSide, scenarioSide, useExitParams, useLeaveBalances, useLiveOrg, usePayrollParams, useScenarioList } from '../scenario/data.ts';
import { SCENARIO_PARAM, ScenarioProvider } from '../scenario/ScenarioContext.tsx';

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.money(v));
const oneDecimal = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const todayIstanbul = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const reasonText = (r: PayReason) => t(`exits.pay.reason.${r}` as TrKey);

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
  const exitParams = useExitParams();
  // Yönetim > İzinler'de girilen kalan günler (2026-12-15); hata verirse haklar bölümü "yüklenemedi" yoluna düşer.
  const leave = useLeaveBalances();
  const [selected, setSelected] = useState<string | null>(null);
  const [exitDate, setExitDate] = useState(todayIstanbul);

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

  // Haklar bölümü kendi yüklenme / hata durumunu taşır: parametre ucu gecikse ya da hata verse de çıkış özetinin geri
  // kalanı (rakamlar, listeler, kartlar) eskisi gibi görünür (sıfır gerileme; inceleme düzeltmesi 2026-12-15).
  const pay = useMemo(
    () => (view && exitParams.data && leave.data
      ? buildExitPay({ view, exitDate, payrollRows: params.data, exitRows: exitParams.data, raisePct: view.selected?.raisePct, leaveRows: leave.data })
      : null),
    [view, exitDate, params.data, exitParams.data, leave.data],
  );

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

          {pay ? (
            <ExitPaySection pay={pay} exitDate={exitDate} onDate={setExitDate} />
          ) : exitParams.error || leave.error ? (
            <section className="exits-pay" aria-labelledby="exits-pay-title">
              <h2 className="exits-pay__title" id="exits-pay-title">{t('exits.pay.title')}</h2>
              <div className="notice notice--danger" role="alert">
                <Icon name="alert" className="notice__icon" />
                <p>{t('exits.pay.loadError')}</p>
              </div>
              <button type="button" className="button button--secondary" onClick={() => { if (exitParams.error) void exitParams.refetch(); if (leave.error) void leave.refetch(); }}>{t('action.retry')}</button>
            </section>
          ) : (
            <Skeleton rows={3} />
          )}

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
                {g.people.map((c) => <ExitPersonCard key={c.person.id} card={c} pay={pay?.byPerson.get(c.person.id) ?? null} leaveStale={pay?.staleLeave.has(c.person.id) ?? false} tone={tones.get(g.department.id) ?? null} showScenarios={!view.selected} />)}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function ExitPersonCard({ card, pay, leaveStale, tone, showScenarios }: { card: ExitCard; pay: PersonPay | null; leaveStale: boolean; tone: Parameters<typeof PersonAvatar>[0]['tone']; showScenarios: boolean }) {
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
        {pay && <CardRights pay={pay} leaveStale={leaveStale} />}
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

/** Kişi kartında yasal haklar: hizmet süresi, kıdem / ihbar / izin / toplam ya da hesaplanamama nedeni. */
function CardRights({ pay, leaveStale }: { pay: PersonPay; leaveStale: boolean }) {
  if (!pay.ok) return <p className="exit-card__rights-missing">{t('exits.card.missing', { reason: reasonText(pay.reason) })}</p>;
  const line = (label: string, v: number, strong = false) => (
    <div className={strong ? 'exit-card__right exit-card__right--total' : 'exit-card__right'}>
      <dt>{label}</dt><dd className="num">{fmt.money(v)}</dd>
    </div>
  );
  return (
    <div className="exit-card__rights">
      <p className="exit-card__amount-label">
        {t('exits.card.rights')}<span aria-hidden="true"> · </span><span className="sr-only">, </span>
        {t('exits.card.service', { y: pay.years, m: pay.months % 12 })}
      </p>
      <dl className="exit-card__rights-list">
        {line(t(pay.ceilingApplied ? 'exits.card.severanceCeiling' : 'exits.card.severance'), pay.severance)}
        {line(t('exits.card.notice', { w: pay.noticeWeeks }), pay.notice)}
        {line(t(pay.leaveSource === 'entered' ? 'exits.card.leaveEntered' : 'exits.card.leaveAssumed', { d: oneDecimal.format(pay.leaveDays) }), pay.leave)}
        {line(t('exits.card.total'), pay.total, true)}
      </dl>
      {leaveStale && <p className="exit-card__leave-stale">{t('exits.card.leaveStale')}</p>}
    </div>
  );
}

/** Çıkış tarihi, parametre uyarısı, kadro hastanesine göre maliyet–fayda tablosu, uygulanan kurallar, eksikler. */
function ExitPaySection({ pay, exitDate, onDate }: { pay: ExitPayView; exitDate: string; onDate: (iso: string) => void }) {
  // Alanın kendi değeri: geçersiz yazımda '' (alan yazılanı korur); hesap son geçerli tarihle sürer. Hata alan
  // bırakılınca gösterilir (yazarken her tuşta uyarı okunmaz).
  const [text, setText] = useState(exitDate);
  const [blurred, setBlurred] = useState(false);
  const invalid = text === '' && blurred;
  const p = pay.params;
  const row = (head: ReactNode, r: PayRow, total = false) => {
    // kimse hesaplanamadıysa ödeme sütunları "—" (₺0,00 yanlış bir "ödeme yok" izlenimi verir)
    const none = r.count > 0 && r.missing === r.count;
    const cell = (v: number) => <td className="num">{none ? t('fmt.empty') : fmt.money(v)}</td>;
    return (
    <tr className={total ? 'exits-pay__total' : undefined}>
      <th scope="row">{head}</th>
      <td className="num">{fmt.count(r.count)}</td>
      <td className="num">{r.missing ? fmt.count(r.missing) : t('fmt.empty')}</td>
      <td className="num">{money(r.annual)}</td>
      {cell(r.severance)}
      {cell(r.notice)}
      {cell(r.leave)}
      {cell(r.total)}
      <td className="num">{none ? t('fmt.empty') : money(r.net)}</td>
      <td className="num">{none || r.paybackMonths === null ? t('fmt.empty') : t('exits.pay.months', { n: oneDecimal.format(r.paybackMonths) })}</td>
    </tr>
    );
  };
  const ceiling = p && pay.year !== null ? p.severanceCeilings.filter((c) => c.from <= exitDate).at(-1) ?? null : null;
  return (
    <section className="exits-pay" aria-labelledby="exits-pay-title">
      <h2 className="exits-pay__title" id="exits-pay-title">{t('exits.pay.title')}</h2>
      <div className="field exits-pay__date">
        <label htmlFor="exits-pay-date" className="field__label">{t('exits.pay.date')}</label>
        <DayInput
          id="exits-pay-date"
          className="input num"
          value={text}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? 'exits-pay-date-hint exits-pay-date-err' : 'exits-pay-date-hint'}
          onChange={(iso) => { setText(iso); if (iso) { onDate(iso); setBlurred(false); } }}
          onBlur={() => setBlurred(true)}
        />
        <p id="exits-pay-date-hint" className="field-hint">{t('exits.pay.dateHint')}</p>
        {invalid && <p id="exits-pay-date-err" className="field-error" role="alert">{t('exits.pay.dateInvalid')}</p>}
      </div>

      {pay.year !== null && (!p || !p.verified) && (
        <div className={p ? 'notice notice--warning' : 'notice notice--danger'} role="status">
          <Icon name="alert" className="notice__icon" />
          <p>
            {t(p ? 'exits.pay.unverified' : 'exits.pay.noParams', { year: pay.year })}{' '}
            <Link to={`/yonetim/cikis-haklari?yil=${pay.year}`}>{t('exits.pay.paramsLink')}</Link>
          </p>
        </div>
      )}

      {pay.total.missing > 0 && (
        <div className="notice notice--warning" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{t('exits.pay.partial', { n: fmt.count(pay.total.missing) })}</p>
        </div>
      )}
      {pay.staleLeaveCount > 0 && (
        <div className="notice notice--neutral" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{t('exits.pay.leaveStaleNote', { n: fmt.count(pay.staleLeaveCount) })}</p>
        </div>
      )}

      <TableWrap label={t('exits.pay.table')}>
        <table className="table exits-pay__table" aria-label={t('exits.pay.table')}>
          <thead>
            <tr>
              <th scope="col">{t('exits.pay.col.hospital')}</th>
              <th scope="col" className="num">{t('exits.pay.col.people')}</th>
              <th scope="col" className="num">{t('exits.pay.col.missing')}</th>
              <th scope="col" className="num">{t('exits.pay.col.saving')}</th>
              <th scope="col" className="num">{t('exits.pay.col.severance')}</th>
              <th scope="col" className="num">{t('exits.pay.col.notice')}</th>
              <th scope="col" className="num">{t('exits.pay.col.leave')}</th>
              <th scope="col" className="num">{t('exits.pay.col.total')}</th>
              <th scope="col" className="num">{t('exits.pay.col.net')}</th>
              <th scope="col" className="num">{t('exits.pay.col.payback')}</th>
            </tr>
          </thead>
          <tbody>
            {pay.rows.map((r) => <Fragment key={r.hospital.id}>{row(r.hospital.name, r)}</Fragment>)}
          </tbody>
          <tfoot>{row(t('exits.pay.totalRow'), pay.total, true)}</tfoot>
        </table>
      </TableWrap>
      <p className="exits-pay__note">{t('exits.pay.note')}</p>

      {p && (
        <div className="exits-pay__rules">
          <h3 className="exits-pay__subtitle">{t('exits.pay.rules', { year: p.year })}</h3>
          <ul>
            <li>{t('exits.pay.ruleSeverance', { min: p.severanceMinYears, days: p.severanceDaysPerYear, ceiling: ceiling ? fmt.money(ceiling.amount) : t('exits.pay.noCeiling') })}</li>
            <li>{t('exits.pay.ruleNotice', { list: p.noticeTiers.map((x) => t('exits.pay.ruleNoticeItem', { m: x.minMonths, w: x.weeks })).join('; ') })}</li>
            <li>{t('exits.pay.ruleLeave', { list: p.leaveTiers.map((x) => t('exits.pay.ruleLeaveItem', { y: x.minYears, d: x.days })).join('; '), x: oneDecimal.format(p.unusedLeaveYears) })}</li>
            <li>{t('exits.rules.leaveEntered')}</li>
          </ul>
        </div>
      )}

      {pay.missing.length > 0 && (
        <div className="exits-pay__missing">
          <h3 className="exits-pay__subtitle">{t('exits.pay.missingTitle')}</h3>
          <ul>
            {pay.missing.map((m) => (
              <li key={m.card.person.id}>{t('exits.pay.missingItem', { name: `${m.card.person.firstName} ${m.card.person.lastName}`, reason: reasonText(m.reason) })}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
