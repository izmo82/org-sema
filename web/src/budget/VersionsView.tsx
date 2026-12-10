// Sürümler: yılın sürüm listesi ve aynı türden iki sürümün farkı (eklenen / çıkan / değişen kalem, eski ve yeni yıllık).
// Her yükleme yeni sürüm üretir; eski sürümler silinmez. Her rol görür (user salt okunur). Tutarlar tam `fmt.money` ile.
import type { BudgetKind, Id } from '@os/domain';
import { useQuery } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { api, describeError } from '../api.ts';
import { Empty, Select, Skeleton, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { budgetKeys, useBudgetVersions, type BudgetVersionRow } from './data.ts';
import { orderDiffPair } from './importModel.ts';

/** GET /api/budget/versions/:a/diff/:b (a eski, b yeni). */
interface DiffResponse {
  totalA: number;
  totalB: number;
  added: { id: Id; name: string; hospitalId: Id; annual: number }[];
  removed: { id: Id; name: string; hospitalId: Id; annual: number }[];
  changed: { id: Id; name: string; hospitalId: Id; annualA: number; annualB: number; prevName: string; prevHospitalId: Id }[];
}

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? t('fmt.empty')
    : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' }).format(d);
};

export function VersionsView({ year, hospitals }: { year: number; hospitals: readonly { id: Id; name: string }[] }) {
  const uid = useId();
  const versions = useBudgetVersions(year);
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const list = useMemo(() => versions.data ?? [], [versions.data]);
  const pair = useMemo(() => orderDiffPair(list, x, y), [list, x, y]);
  const kindOf = (id: string): BudgetKind | null => list.find((v) => v.id === id)?.kind ?? null;
  // ikinci listede yalnız birinciyle aynı türden sürümler sunulur
  const firstKind = kindOf(x);
  const second = firstKind ? list.filter((v) => v.kind === firstKind && v.id !== x) : list;
  const label = (id: string) => list.find((v) => v.id === id)?.label ?? '';

  return (
    <section className="budget-panel-section" aria-labelledby={`${uid}-t`}>
      <h3 id={`${uid}-t`} className="budget-panel-section__title">{t('budget.ver.title')}</h3>
      {versions.error ? (
        <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(versions.error)}</p></div>
      ) : versions.isPending ? (
        <Skeleton rows={2} />
      ) : list.length === 0 ? (
        <Empty compact title={t('budget.ver.none')} />
      ) : (
        <>
          <TableWrap label={t('budget.ver.list')}>
            <table className="table budget-table" aria-label={t('budget.ver.list')}>
              <thead>
                <tr>
                  <th scope="col">{t('budget.ver.col.kind')}</th>
                  <th scope="col">{t('budget.ver.col.label')}</th>
                  <th scope="col">{t('budget.ver.col.at')}</th>
                  <th scope="col" className="num">{t('budget.ver.col.total')}</th>
                  <th scope="col">{t('budget.ver.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((v) => (
                  <tr key={v.id}>
                    <td>{t(`budget.tab.${v.kind}`)}</td>
                    <td className="budget-table__name">{v.label}</td>
                    <td>{when(v.committedAt)}</td>
                    <td className="num">{fmt.money(v.total)}</td>
                    <td>{v.isCurrent ? <span className="budget-badge budget-badge--saving">{t('budget.ver.current')}</span> : <span className="budget-muted">{t('budget.ver.old')}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>

          {list.length >= 2 && (
            <div className="budget-form">
              <h4 className="budget-group__title">{t('budget.ver.compare')}</h4>
              <p className="field-hint">{t('budget.ver.compareHint')}</p>
              <div className="budget-form__grid">
                <div className="field">
                  <label htmlFor={`${uid}-a`}>{t('budget.ver.pickA')}</label>
                  <Select id={`${uid}-a`} value={x} onChange={(e) => { setX(e.target.value); setY(''); }}>
                    <option value="">{t('budget.ver.pick')}</option>
                    {list.map((v) => <option key={v.id} value={v.id}>{versionOption(v)}</option>)}
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor={`${uid}-b`}>{t('budget.ver.pickB')}</label>
                  <Select id={`${uid}-b`} value={y} onChange={(e) => setY(e.target.value)}>
                    <option value="">{t('budget.ver.pick')}</option>
                    {second.map((v) => <option key={v.id} value={v.id}>{versionOption(v)}</option>)}
                  </Select>
                </div>
              </div>
              {x !== '' && y !== '' && !pair && <p className="field-hint" role="status">{t('budget.ver.sameKind')}</p>}
              {pair && <Diff year={year} a={pair.a} b={pair.b} labelA={label(pair.a)} labelB={label(pair.b)} hospitals={hospitals} />}
            </div>
          )}
        </>
      )}
    </section>
  );
}

const versionOption = (v: Pick<BudgetVersionRow, 'kind' | 'label'>): string => `${t(`budget.tab.${v.kind}`)}: ${v.label}`;

function Diff({ year, a, b, labelA, labelB, hospitals }: {
  year: number; a: string; b: string; labelA: string; labelB: string; hospitals: readonly { id: Id; name: string }[];
}) {
  // Anahtar yıl önbelleğinin altında: yeni yükleme ['budget', yıl]'ı geçersiz kılınca fark da yenilenir.
  const q = useQuery({
    queryKey: [...budgetKeys.year(year), 'diff', a, b],
    queryFn: () => api.get<DiffResponse>(`/api/budget/versions/${encodeURIComponent(a)}/diff/${encodeURIComponent(b)}`),
  });
  const hn = (id: Id) => hospitals.find((h) => h.id === id)?.name ?? t('budget.panel.unknownHospital');
  if (q.error) return <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(q.error)}</p></div>;
  if (q.isPending) return <Skeleton rows={3} />;
  const d = q.data;
  const none = d.added.length + d.removed.length + d.changed.length === 0;
  return (
    <div className="budget-diff" aria-live="polite">
      <h4 className="budget-group__title">{t('budget.ver.diffTitle', { a: labelA, b: labelB })}</h4>
      <p className="budget-summary">
        <span>{t('budget.ver.diffTotal', { a: fmt.money(d.totalA), b: fmt.money(d.totalB) })}</span>
      </p>
      {none && <p className="field-hint">{t('budget.ver.noDiff')}</p>}
      {d.added.length > 0 && (
        <DiffTable title={t('budget.ver.added', { n: fmt.count(d.added.length) })} head={[t('budget.ver.col.name'), t('budget.ver.col.hospital'), t('budget.ver.col.annual')]}
          rows={d.added.map((i) => ({ key: i.id, cells: [i.name, hn(i.hospitalId), <span className="num">{fmt.money(i.annual)}</span>] }))} />
      )}
      {d.removed.length > 0 && (
        <DiffTable title={t('budget.ver.removed', { n: fmt.count(d.removed.length) })} head={[t('budget.ver.col.name'), t('budget.ver.col.hospital'), t('budget.ver.col.annual')]}
          rows={d.removed.map((i) => ({ key: i.id, cells: [i.name, hn(i.hospitalId), <span className="num">{fmt.money(i.annual)}</span>] }))} />
      )}
      {d.changed.length > 0 && (
        <DiffTable title={t('budget.ver.changed', { n: fmt.count(d.changed.length) })}
          head={[t('budget.ver.col.name'), t('budget.ver.col.hospital'), t('budget.ver.col.old'), t('budget.ver.col.new')]}
          rows={d.changed.map((i) => ({
            key: i.id,
            cells: [
              <>{i.name}{i.prevName !== i.name && <span className="budget-sub">{t('budget.ver.prevName', { name: i.prevName })}</span>}</>,
              <>{hn(i.hospitalId)}{i.prevHospitalId !== i.hospitalId && <span className="budget-sub">{t('budget.ver.prevHospital', { name: hn(i.prevHospitalId) })}</span>}</>,
              <span className="num">{fmt.money(i.annualA)}</span>,
              <span className="num">{fmt.money(i.annualB)}</span>,
            ],
          }))} />
      )}
    </div>
  );
}

function DiffTable({ title, head, rows }: { title: string; head: string[]; rows: { key: string; cells: React.ReactNode[] }[] }) {
  return (
    <div className="budget-group">
      <h5 className="budget-group__title">{title}</h5>
      <TableWrap label={title}>
        <table className="table budget-table" aria-label={title}>
          <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}>{r.cells.map((c, i) => <td key={i} className={i === 0 ? 'budget-table__name' : undefined}>{c}</td>)}</tr>)}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
