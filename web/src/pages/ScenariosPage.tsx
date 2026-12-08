// /senaryolar: senaryo listesi. Her iki rol açar ve karşılaştırır; yönetici oluşturur ve arşivler.
// Taslakların yıllık farkı istemcide (canlı + işlemler, senaryonun bordro yılı ve artışıyla) hesaplanır; onaylanan ve
// arşivlenen senaryonun farkı hesaplanmaz (canlı yapı artık başka).
import { diffSummaries } from '@os/domain';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, describeError } from '../api.ts';
import { Empty, Skeleton, SortHeader, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { BarActions, BarScope } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import type { SortState } from '../components/sort.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { fetchScenario, keys, liveSide, scenarioSide, useLiveOrg, usePayrollParams, useScenarioList, type ScenarioListItem, type ScenarioMeta } from '../scenario/data.ts';
import { DeltaValue } from '../scenario/DiffStrip.tsx';
import { CreateScenarioDialog } from '../scenario/ScenarioBar.tsx';
import { ArchiveDialog } from '../scenario/ScenarioDialogs.tsx';
import { SCENARIO_PARAM } from '../scenario/ScenarioContext.tsx';
import { COMPARE_LIVE } from './ComparePage.tsx';

const collator = new Intl.Collator('tr');
const STATUS_ORDER = { draft: 0, approved: 1, archived: 2 } as const;
const dateOf = (s: ScenarioMeta) => s.approvedAt ?? s.createdAt;

export function ScenariosPage() {
  const { isAdmin } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const list = useScenarioList();
  const org = useLiveOrg();
  const params = usePayrollParams();
  const [sort, setSort] = useState<SortState | null>({ key: 'date', dir: 'desc' });
  const [creating, setCreating] = useState(false);
  const [archiving, setArchiving] = useState<ScenarioListItem | null>(null);
  const [busy, setBusy] = useState(false);

  const items = list.data ?? [];
  const drafts = items.filter((s) => s.status === 'draft');
  const details = useQueries({
    queries: drafts.map((s) => ({ queryKey: keys.scenario(s.id), queryFn: () => fetchScenario(s.id) })),
  });
  const liveSummary = useMemo(() => (org.data ? liveSide(org.data, params.data).summary : null), [org.data, params.data]);
  const detailsKey = details.map((q) => q.dataUpdatedAt).join(',');
  const diffs = useMemo(() => {
    const out = new Map<string, number>();
    if (!org.data || !liveSummary) return out;
    for (const q of details) {
      const d = q.data;
      if (!d) continue;
      const side = scenarioSide(org.data, params.data, d, d.ops);
      if (side.summary) out.set(d.id, diffSummaries(liveSummary, side.summary).total.diff);
    }
    return out;
    // details dizisi her çizimde yeni; içerik değişimi detailsKey ile izlenir
  }, [org.data, params.data, liveSummary, detailsKey]);

  const rows = useMemo(() => {
    const r = [...items];
    if (!sort) return r;
    const k = sort.dir === 'asc' ? 1 : -1;
    const val = (s: ScenarioListItem): number | string => {
      switch (sort.key) {
        case 'name': return s.name;
        case 'status': return STATUS_ORDER[s.status];
        case 'revision': return s.revision;
        case 'ops': return s.opCount;
        case 'diff': return diffs.get(s.id) ?? Number.NEGATIVE_INFINITY;
        default: return dateOf(s);
      }
    };
    return r.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'string' && typeof y === 'string' ? collator.compare(x, y) : (x as number) - (y as number);
      return c * k;
    });
  }, [items, sort, diffs]);

  const create = async (b: { name: string; raisePct: number; paramsYear: number }) => {
    try {
      const meta = await api.send<ScenarioMeta>('POST', '/api/scenarios', b);
      qc.setQueryData(keys.scenario(meta.id), { ...meta, ops: [] });
      void qc.invalidateQueries({ queryKey: keys.scenarios });
      toast.show(t('scenario.created', { name: meta.name }), 'success');
      void navigate(`/sema?${SCENARIO_PARAM}=${encodeURIComponent(meta.id)}`);
      return true;
    } catch (e) {
      toast.show(describeError(e), 'error');
      return false;
    }
  };
  const archive = async () => {
    if (!archiving) return;
    setBusy(true);
    try {
      await api.send<ScenarioMeta>('POST', `/api/scenarios/${encodeURIComponent(archiving.id)}/archive`);
      void qc.invalidateQueries({ queryKey: keys.scenarios });
      void qc.invalidateQueries({ queryKey: keys.scenario(archiving.id) });
      toast.show(t('archive.done', { name: archiving.name }), 'success');
      setArchiving(null);
    } catch (e) {
      toast.show(describeError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t('page.senaryolar')}</h1>
      </header>
      <BarScope>{t('scenarios.scope', { n: items.length })}</BarScope>
      {isAdmin && (
        <BarActions>
          <button type="button" className="button button--primary button--sm" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} />{t('scenario.new')}
          </button>
        </BarActions>
      )}

      {list.error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{describeError(list.error)}</p>
          </div>
          <button type="button" className="button button--secondary" onClick={() => { void list.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : list.isPending ? (
        <Skeleton rows={4} />
      ) : items.length === 0 ? (
        <Empty
          title={t('scenarios.emptyTitle')}
          action={isAdmin ? (
            <button type="button" className="button button--primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} />{t('scenario.new')}
            </button>
          ) : undefined}
        >
          <p>{isAdmin ? t('scenarios.emptyBody') : t('scenarios.emptyBodyUser')}</p>
        </Empty>
      ) : (
        <TableWrap label={t('scenarios.tableLabel')} stickyEnd>
          <table className="table scenarios-table" aria-label={t('scenarios.tableLabel')}>
            <thead>
              <tr>
                <SortHeader label={t('scenarios.col.name')} sortKey="name" sort={sort} onSort={setSort} />
                <SortHeader label={t('scenarios.col.status')} sortKey="status" sort={sort} onSort={setSort} />
                <SortHeader label={t('scenarios.col.revision')} sortKey="revision" sort={sort} onSort={setSort} align="end" first="desc" />
                <SortHeader label={t('scenarios.col.ops')} sortKey="ops" sort={sort} onSort={setSort} align="end" first="desc" />
                <SortHeader label={t('scenarios.col.diff')} sortKey="diff" sort={sort} onSort={setSort} align="end" first="desc" />
                <SortHeader label={t('scenarios.col.date')} sortKey="date" sort={sort} onSort={setSort} first="desc" />
                <th scope="col"><span className="sr-only">{t('scenarios.col.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const d = diffs.get(s.id);
                const openTo = `/sema?${SCENARIO_PARAM}=${encodeURIComponent(s.id)}`;
                return (
                  <tr key={s.id}>
                    <td><Link to={openTo} className="scenarios-table__name">{s.name}</Link></td>
                    <td><span className={`status status--${s.status}`}>{t(`scenario.status.${s.status}`)}</span></td>
                    <td className="num">{s.revision}</td>
                    <td className="num">{s.opCount}</td>
                    <td className="num">
                      {s.status !== 'draft' ? (
                        <span title={t('scenarios.diffClosed')}>{t('fmt.empty')}<span className="sr-only">{t('scenarios.diffClosed')}</span></span>
                      ) : d === undefined ? t('fmt.empty') : <DeltaValue value={d} />}
                    </td>
                    {/* etiket + tarih ayrı: tablette iki satıra sarar (tablo yatay kaymadan sığar) */}
                    <td className="scenarios-table__date">
                      <span>{t(s.approvedAt ? 'scenarios.approvedLabel' : 'scenarios.createdLabel')}</span>{' '}
                      <span>{fmt.date(s.approvedAt ?? s.createdAt)}</span>
                    </td>
                    <td className="scenarios-table__actions">
                      <Link className="button button--secondary button--sm" to={openTo} aria-label={t('scenarios.openLabel', { name: s.name })}>{t('scenarios.open')}</Link>
                      {/* sabit yuvalar: satırlar arasında düğmeler kaymaz (kapalı senaryoda boş yuva kalır) */}
                      <span className="action-slot action-slot--compare">
                        {s.status === 'draft' && (
                          <Link
                            className="button button--ghost button--sm"
                            to={`/senaryolar/karsilastir?a=${COMPARE_LIVE}&b=${encodeURIComponent(s.id)}`}
                            aria-label={t('scenarios.compareLabel', { name: s.name })}
                          >
                            {t('scenarios.compare')}
                          </Link>
                        )}
                      </span>
                      {isAdmin && (
                        <span className="action-slot action-slot--archive">
                          {s.status === 'draft' && (
                            <button type="button" className="button button--ghost button--sm" aria-label={t('scenarios.archiveLabel', { name: s.name })} onClick={() => setArchiving(s)}>
                              {t('scenario.archive')}
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      {isAdmin && (
        <>
          <CreateScenarioDialog open={creating} onClose={() => setCreating(false)} paramsRows={params.data} create={create} />
          <ArchiveDialog open={archiving !== null} onClose={() => setArchiving(null)} name={archiving?.name ?? ''} busy={busy} onConfirm={() => { void archive(); }} />
        </>
      )}
    </div>
  );
}
