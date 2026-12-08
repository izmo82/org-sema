// /senaryolar/karsilastir?a=<canli|id>&b=<canli|id>: iki görünümün (canlı ya da herhangi bir senaryo) özet karşılaştırması.
// Toplam yıllık maliyet (12 ay), kişi sayısı, departman ve kadro hastanesi satırları; iki sütun ve fark (karşılaştırılan −
// temel). Yön renkle birlikte ok simgesi ve metinle de söylenir. URL'de yalnız kimlik; tutar yok.
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { describeError } from '../api.ts';
import { Select, Skeleton } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { BarActions, BarScope } from '../components/Shell.tsx';
import { fmt, formatPercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { liveSide, scenarioSide, useLiveOrg, usePayrollParams, useScenarioDetail, useScenarioList, type ScenarioListItem, type Side } from '../scenario/data.ts';
import { DeltaValue } from '../scenario/DiffStrip.tsx';
import { compareRows, type CompareRow } from '../scenario/model.ts';

export const COMPARE_LIVE = 'canli';

function optionLabel(s: ScenarioListItem): string {
  return s.status === 'draft'
    ? t('scenario.option', { name: s.name, n: s.revision })
    : t('scenario.optionClosed', { name: s.name, status: t(`scenario.status.${s.status}`) });
}

/** Bir taraf: canlı ya da senaryo (ayrıntı çekilir; işlemler canlıya istemcide uygulanır). */
function useSide(sel: string) {
  const org = useLiveOrg();
  const params = usePayrollParams();
  const id = sel === COMPARE_LIVE ? null : sel;
  const detail = useScenarioDetail(id);
  const side = useMemo((): Side | null => {
    if (!org.data || !params.data) return null;
    if (id === null) return liveSide(org.data, params.data);
    if (!detail.data || detail.data.id !== id) return null;
    return scenarioSide(org.data, params.data, detail.data, detail.data.ops);
  }, [org.data, params.data, id, detail.data]);
  const error = org.error ?? params.error ?? detail.error;
  return { side, error, meta: id ? detail.data ?? null : null, pending: !side && !error };
}

function Row({ row, money, head }: { row: CompareRow; money: boolean; head?: boolean }) {
  const f = money ? fmt.money : String;
  return (
    <tr className={head ? 'compare__total' : undefined}>
      <th scope="row">{row.name}</th>
      <td className="num">{f(row.a)}</td>
      <td className="num">{f(row.b)}</td>
      <td className="num"><DeltaValue value={row.diff} money={money} /></td>
    </tr>
  );
}

export function ComparePage() {
  const [params, setParams] = useSearchParams();
  const list = useScenarioList();
  const scenarios = list.data ?? [];
  const firstDraft = scenarios.find((s) => s.status === 'draft')?.id;
  const a = params.get('a') || COMPARE_LIVE;
  const b = params.get('b') || firstDraft || COMPARE_LIVE;
  const A = useSide(a);
  const B = useSide(b);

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
  const options = (
    <>
      <option value={COMPARE_LIVE}>{t('scenario.live')}</option>
      {scenarios.map((s) => <option key={s.id} value={s.id}>{optionLabel(s)}</option>)}
    </>
  );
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
          <Select value={a} onChange={(e) => set('a', e.target.value)}>{options}</Select>
        </label>
        <button type="button" className="icon-button compare__swap" aria-label={t('compare.swap')} title={t('compare.swap')} onClick={swap}>
          <Icon name="sort" size={18} />
        </button>
        <label className="field">
          <span className="field__label">{t('compare.b')}</span>
          <Select value={b} onChange={(e) => set('b', e.target.value)}>{options}</Select>
        </label>
      </div>

      {error ? (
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
          <div className="table-wrap">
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
                <tr className="compare__section"><th scope="rowgroup" colSpan={4}>{t('compare.departments')}</th></tr>
                {table.departments.map((r) => <Row key={r.id} row={r} money />)}
              </tbody>
              <tbody>
                <tr className="compare__section"><th scope="rowgroup" colSpan={4}>{t('compare.hospitals')}</th></tr>
                {table.hospitals.map((r) => <Row key={r.id} row={r} money />)}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
