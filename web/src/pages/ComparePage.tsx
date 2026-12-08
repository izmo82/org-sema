// /senaryolar/karsilastir?a=<canli|id>&b=<canli|id>: iki görünümün (canlı ya da herhangi bir senaryo) özet karşılaştırması.
// Toplam yıllık maliyet (12 ay), kişi sayısı, departman ve kadro hastanesi satırları; iki sütun ve fark (karşılaştırılan −
// temel). Yön renkle birlikte ok simgesi ve metinle de söylenir. URL'de yalnız kimlik; tutar yok.
// Yalnız canlı ve taslak karşılaştırılır: onaylanan/arşivlenen senaryonun işlemleri bugünkü canlıya uygulanınca anlamsız
// fark çıkar; URL böyle bir senaryoyu adlandırırsa rakam yerine açıklama gösterilir.
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { describeError } from '../api.ts';
import { Select, Skeleton, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { BarActions, BarScope } from '../components/Shell.tsx';
import { fmt, formatPercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { liveSide, scenarioSide, useLiveOrg, usePayrollParams, useScenarioDetail, useScenarioList, type ScenarioListItem, type Side } from '../scenario/data.ts';
import { DeltaValue } from '../scenario/DiffStrip.tsx';
import { comparable, compareChoice, compareRows, type CompareRow } from '../scenario/model.ts';

export const COMPARE_LIVE = 'canli';

function optionLabel(s: ScenarioListItem): string {
  return s.status === 'draft'
    ? t('scenario.option', { name: s.name, n: s.revision })
    : t('scenario.optionClosed', { name: s.name, status: t(`scenario.status.${s.status}`) });
}

/** Bir taraf: canlı ya da senaryo (ayrıntı çekilir; işlemler canlıya istemcide uygulanır). */
function useSide(sel: string, usable: boolean) {
  const org = useLiveOrg();
  const params = usePayrollParams();
  const id = sel === COMPARE_LIVE || !usable ? null : sel;
  const detail = useScenarioDetail(id);
  const side = useMemo((): Side | null => {
    if (!org.data || !params.data) return null;
    if (!usable) return null;
    if (id === null) return liveSide(org.data, params.data);
    if (!detail.data || detail.data.id !== id) return null;
    return scenarioSide(org.data, params.data, detail.data, detail.data.ops);
  }, [org.data, params.data, id, detail.data, usable]);
  const error = org.error ?? params.error ?? detail.error;
  return { side, error, meta: id ? detail.data ?? null : null, pending: usable && !side && !error };
}

function Row({ row, money, head }: { row: CompareRow; money: boolean; head?: boolean }) {
  // tablo tam lira gösterir; kuruşlu tam tutar title'da
  const f = money ? fmt.moneyWhole : String;
  const full = money ? fmt.money : () => undefined;
  return (
    <tr className={head ? 'compare__total' : undefined}>
      <th scope="row">{row.name}</th>
      <td className="num" title={full(row.a)}>{f(row.a)}</td>
      <td className="num" title={full(row.b)}>{f(row.b)}</td>
      <td className="num"><DeltaValue value={row.diff} money={money} whole /></td>
    </tr>
  );
}

export function ComparePage() {
  const [params, setParams] = useSearchParams();
  const list = useScenarioList();
  const scenarios = list.data ?? [];
  const drafts = comparable(scenarios);
  const firstDraft = drafts[0]?.id;
  const a = params.get('a') || COMPARE_LIVE;
  const b = params.get('b') || firstDraft || COMPARE_LIVE;
  const choiceA = compareChoice(a, list.data, COMPARE_LIVE);
  const choiceB = compareChoice(b, list.data, COMPARE_LIVE);
  const usableA = choiceA === 'live' || choiceA === 'draft' || choiceA === 'pending';
  const usableB = choiceB === 'live' || choiceB === 'draft' || choiceB === 'pending';
  const closed = choiceA === 'closed' || choiceB === 'closed';
  const A = useSide(a, usableA);
  const B = useSide(b, usableB);

  const set = (key: 'a' | 'b', v: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.set('a', key === 'a' ? v : a);
    n.set('b', key === 'b' ? v : b);
    return n;
  }, { replace: true });
  const swap = () => setParams(new URLSearchParams({ a: b, b: a }), { replace: true });

  const table = useMemo(() => {
    const sa = A.side;
    const sb = B.side;
    if (!sa?.summary || !sb?.summary) return null;
    return compareRows({ state: sa.state, summary: sa.summary }, { state: sb.state, summary: sb.summary });
  }, [A.side, B.side]);

  const note = (sel: string, side: Side | null, name: string | undefined) => {
    if (!side) return null;
    if (sel === COMPARE_LIVE) return t('compare.liveNote', { year: side.paramsYear ?? t('fmt.empty') });
    return t('compare.sideNote', { name: name ?? '', year: side.paramsYear ?? t('fmt.empty'), pct: formatPercentTR(side.raisePct) });
  };
  // seçicide canlı + taslaklar; URL kapalı bir senaryoyu adlandırıyorsa seçici onu (seçilemez) gösterir
  const options = (sel: string) => {
    const shownClosed = scenarios.find((s) => s.id === sel && s.status !== 'draft');
    return (
      <>
        <option value={COMPARE_LIVE}>{t('scenario.live')}</option>
        {drafts.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
        {shownClosed && <option value={shownClosed.id} disabled>{optionLabel(shownClosed)}</option>}
      </>
    );
  };
  const error = A.error ?? B.error ?? list.error;

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t('page.karsilastir')}</h1>
      </header>
      <BarScope>{t('scenarios.scope', { n: scenarios.length })}</BarScope>
      <BarActions>
        <Link className="button button--ghost button--sm" to="/senaryolar">
          <Icon name="arrowLeft" size={16} />{t('page.senaryolar')}
        </Link>
      </BarActions>

      <div className="compare__pickers">
        <label className="field">
          <span className="field__label">{t('compare.a')}</span>
          <Select value={a} onChange={(e) => set('a', e.target.value)}>{options(a)}</Select>
        </label>
        <button type="button" className="icon-button compare__swap" aria-label={t('compare.swap')} title={t('compare.swap')} onClick={swap}>
          <Icon name="swap" size={18} />
        </button>
        <label className="field">
          <span className="field__label">{t('compare.b')}</span>
          <Select value={b} onChange={(e) => set('b', e.target.value)}>{options(b)}</Select>
        </label>
      </div>

      {closed ? (
        <div className="notice notice--neutral" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{t('scenarios.diffClosed')}</p>
        </div>
      ) : error ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" className="notice__icon" />
          <p>{describeError(error)}</p>
        </div>
      ) : A.pending || B.pending ? (
        <Skeleton rows={6} />
      ) : !table ? (
        <div className="notice notice--warning" role="status">
          <Icon name="alert" className="notice__icon" />
          <p>{t('err.noPayrollParams')}</p>
        </div>
      ) : (
        <>
          <ul className="compare__notes">
            <li><span className="compare__side">{t('compare.a')}</span> {note(a, A.side, A.meta?.name)}</li>
            <li><span className="compare__side">{t('compare.b')}</span> {note(b, B.side, B.meta?.name)}</li>
          </ul>
          {a === b && <p className="field-hint">{t('compare.same')}</p>}
          <TableWrap label={t('compare.tableLabel')}>
            <table className="table compare" aria-label={t('compare.tableLabel')}>
              <thead>
                <tr>
                  <th scope="col">{t('compare.item')}</th>
                  <th scope="col" className="num">{t('compare.a')}</th>
                  <th scope="col" className="num">{t('compare.b')}</th>
                  <th scope="col" className="num">{t('compare.diff')}</th>
                </tr>
              </thead>
              <tbody>
                <Row row={{ ...table.total, name: t('compare.total') }} money head />
                <Row row={{ ...table.headcount, name: t('compare.headcount') }} money={false} head />
              </tbody>
              <tbody>
                <tr className="compare__section"><th scope="rowgroup" colSpan={4}><span className="compare__section-label">{t('compare.departments')}</span></th></tr>
                {table.departments.map((r) => <Row key={r.id} row={r} money />)}
              </tbody>
              <tbody>
                <tr className="compare__section"><th scope="rowgroup" colSpan={4}><span className="compare__section-label">{t('compare.hospitals')}</span></th></tr>
                {table.hospitals.map((r) => <Row key={r.id} row={r} money />)}
              </tbody>
            </table>
          </TableWrap>
        </>
      )}
    </div>
  );
}
