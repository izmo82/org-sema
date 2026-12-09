// Hastane özeti efor tablosu: kişi başına satır; kadro yeri, her hastane için efor yüzdesi, toplam ve "Yıllık maliyet
// (12 ay)". Süzgeç satırı (ad, birim, kadro yeri, matris seçimi), başlıkta sıralama (ilk yön → ters → varsayılan),
// yapışkan alt satır (hastane başına maliyet payı; senaryoda canlıya göre fark). Kişi sütunu sola yapışır, tablo kabı
// yatay kayar. Tutarlar kuruş tamsayıdan fmt ile; hiçbiri URL'ye ya da depoya yazılmaz.
import type { CostMap, Hospital, Id, OrgState } from '@os/domain';
import { useId, useMemo } from 'react';
import { Avatar } from '../components/Avatar.tsx';
import { Select } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { signedCompact } from '../scenario/DiffStrip.tsx';
import { gridFooter, gridRows, hasFilter, nextGridSort, DEFAULT_QUERY, type GridQuery, type GridSortKey } from './effortGrid.ts';
import type { OverviewPick } from './overview.ts';

type SortKey = Exclude<GridSortKey, 'default'>;

function SortTh({ label, k, q, onQuery, end }: { label: string; k: SortKey; q: GridQuery; onQuery: (q: GridQuery) => void; end?: boolean }) {
  const state = q.sort !== k ? 'none' : q.dir === 'asc' ? 'ascending' : 'descending';
  const icon = state === 'ascending' ? 'sortAsc' : state === 'descending' ? 'sortDesc' : 'sort';
  return (
    <th scope="col" aria-sort={state} className={end ? 'num' : undefined}>
      <button type="button" className="sort-button" onClick={() => onQuery(nextGridSort(q, k))}>
        {label}
        <Icon name={icon} size={16} className="sort-button__icon" />
      </button>
    </th>
  );
}

export function pickLabel(pick: OverviewPick, byId: ReadonlyMap<Id, Hospital>): string {
  if (!pick) return '';
  const name = (id: Id) => byId.get(id)?.code ?? id;
  if (pick.kind === 'row') return t('summary.pickRow', { name: name(pick.payrollId) });
  if (pick.kind === 'col') return t('summary.pickCol', { name: name(pick.servedId) });
  return t('summary.pickChip', { row: name(pick.payrollId), col: name(pick.servedId) });
}

export function EffortGrid({ state, live, costs, liveCosts, hospitals, query, onQuery }: {
  state: OrgState;
  /** Senaryo açıkken canlı yapı (alt satır farkı için); canlıda undefined. */
  live: OrgState | undefined;
  costs: CostMap | null;
  liveCosts: CostMap | null;
  hospitals: Hospital[];
  query: GridQuery;
  onQuery: (q: GridQuery) => void;
}) {
  const id = useId();
  const rows = useMemo(() => gridRows(state, costs, query), [state, costs, query]);
  const footer = useMemo(() => gridFooter(rows, hospitals), [rows, hospitals]);
  const liveFooter = useMemo(() => {
    if (!live || !liveCosts) return null;
    return gridFooter(gridRows(live, liveCosts, { ...query, sort: 'default', dir: 'asc' }), hospitals);
  }, [live, liveCosts, query, hospitals]);
  const total = rows.every((r) => r.annual !== null) ? rows.reduce((a, r) => a + (r.annual ?? 0), 0) : null;
  const liveTotal = liveFooter ? [...liveFooter.values()].reduce<number | null>((a, v) => (a === null || v === null ? null : a + v), 0) : null;
  const byId = useMemo(() => new Map(hospitals.map((h) => [h.id, h])), [hospitals]);
  const units = useMemo(
    () => [...state.units].sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [state.units],
  );
  const filtered = hasFilter(query);
  const activeCount = state.people.filter((p) => p.active).length;

  const footDelta = (now: number | null, before: number | null | undefined) => {
    if (now === null || before === null || before === undefined || now === before) return null;
    const d = now - before;
    return <span className={d > 0 ? 'delta delta--up sum-cell__delta' : 'delta delta--down sum-cell__delta'}>{signedCompact(d)}</span>;
  };

  return (
    <div className="sum-grid">
      <div className="sum-filters" role="search" aria-label={t('summary.filters')}>
        <label className="sum-filters__field">
          <span className="sr-only">{t('summary.search')}</span>
          <input
            className="input sum-filters__search"
            type="search"
            placeholder={t('summary.search')}
            value={query.text}
            onChange={(e) => onQuery({ ...query, text: e.target.value })}
          />
        </label>
        <label className="sum-filters__field">
          <span className="sum-filters__label">{t('list.col.unit')}</span>
          <Select value={query.unitId} onChange={(e) => onQuery({ ...query, unitId: e.target.value })}>
            <option value="all">{t('summary.allUnits')}</option>
            <option value="none">{t('list.noUnit')}</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </label>
        <label className="sum-filters__field">
          <span className="sum-filters__label">{t('summary.rowHead')}</span>
          <Select value={query.payrollId} onChange={(e) => onQuery({ ...query, payrollId: e.target.value })}>
            <option value="all">{t('summary.allHospitals')}</option>
            {hospitals.map((h) => <option key={h.id} value={h.id}>{h.code === h.name ? h.code : `${h.code} · ${h.name}`}</option>)}
          </Select>
        </label>
        {query.pick && (
          <button type="button" className="filter-chip" onClick={() => onQuery({ ...query, pick: null })} aria-label={`${pickLabel(query.pick, byId)}. ${t('summary.clearPick')}`}>
            <span className="filter-chip__text">{pickLabel(query.pick, byId)}</span>
            <Icon name="close" size={14} />
          </button>
        )}
        {filtered && (
          <button type="button" className="button button--ghost button--sm" onClick={() => onQuery({ ...DEFAULT_QUERY, sort: query.sort, dir: query.dir })}>
            {t('summary.clearFilters')}
          </button>
        )}
        <p className="sum-filters__count" aria-live="polite" aria-atomic="true">
          {filtered ? t('summary.countFiltered', { n: fmt.count(rows.length), total: fmt.count(activeCount) }) : t('summary.count', { n: fmt.count(rows.length) })}
        </p>
      </div>

      <div className="table-scroll sum-grid-scroll" role="region" aria-labelledby={`${id}-cap`} tabIndex={0}>
        <table className="table sum-grid__table">
          <caption id={`${id}-cap`} className="sr-only">{t('summary.gridCaption')}</caption>
          <thead>
            <tr>
              <SortTh label={t('list.col.person')} k="name" q={query} onQuery={onQuery} />
              <SortTh label={t('list.col.unit')} k="unit" q={query} onQuery={onQuery} />
              <SortTh label={t('summary.payrollShort')} k="payroll" q={query} onQuery={onQuery} />
              {hospitals.map((h) => (
                <th key={h.id} scope="col" className="num sum-grid__hosp" title={h.name}>{h.code}</th>
              ))}
              <th scope="col" className="num">{t('summary.totalPct')}</th>
              <SortTh label={t('fmt.annualCost')} k="annual" q={query} onQuery={onQuery} end />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={hospitals.length + 5} className="sum-grid__empty">{t('summary.noRows')}</td></tr>
            )}
            {rows.map((r) => {
              const p = r.person;
              const sum = [...r.bp.values()].reduce((a, b) => a + b, 0);
              return (
                <tr key={p.id} data-person={p.id}>
                  <th scope="row" className="sum-grid__person">
                    <span className="sum-grid__who">
                      <Avatar person={p} size="sm" />
                      <span className="sum-grid__names">
                        <span className="sum-grid__name">{p.firstName} {p.lastName}</span>
                        <span className="sum-grid__title">{p.title}</span>
                      </span>
                    </span>
                  </th>
                  <td className="sum-grid__unit">{r.unitName ?? t('list.noUnit')}</td>
                  <td title={byId.get(p.payrollHospitalId)?.name}>{byId.get(p.payrollHospitalId)?.code ?? '—'}</td>
                  {hospitals.map((h) => {
                    const bp = r.bp.get(h.id) ?? 0;
                    const part = r.split.get(h.id);
                    return (
                      <td key={h.id} className="num sum-grid__pct" title={part !== undefined && bp > 0 ? fmt.money(part) : undefined}>
                        {bp > 0 ? fmt.pct(bp) : <span className="sum-cell__value is-zero">{t('fmt.empty')}</span>}
                      </td>
                    );
                  })}
                  <td className={sum === 10000 ? 'num' : 'num sum-grid__bad'}>{fmt.pct(sum)}</td>
                  <td className="num" title={r.annual === null ? undefined : fmt.money(r.annual)}>
                    {r.annual === null ? t('fmt.empty') : fmt.moneyWhole(r.annual)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3} className="sum-grid__foot-label">
                {filtered ? t('summary.footerFiltered', { n: fmt.count(rows.length) }) : t('summary.footerAll')}
              </th>
              {hospitals.map((h) => {
                const v = footer.get(h.id) ?? null;
                return (
                  <td key={h.id} className="num" title={v === null ? undefined : fmt.money(v)}>
                    <span className="sum-cell__value">{v === null ? t('fmt.empty') : fmt.moneyCompact(v)}</span>
                    {footDelta(v, liveFooter?.get(h.id))}
                  </td>
                );
              })}
              <td />
              <td className="num" title={total === null ? undefined : fmt.money(total)}>
                <span className="sum-cell__value">{total === null ? t('fmt.empty') : fmt.moneyWhole(total)}</span>
                {footDelta(total, liveTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
