// /hastane-ozeti: hastane özeti. Üstte bütün hastanelerin filtresiz matrisi (kadro yeri × hizmet verilen hastane, yıllık
// maliyet 12 ay), altında kişi × hastane efor tablosu. Canlı yapı ya da açık senaryo (`?senaryo=<id>`); senaryoda farklar
// canlıya göre gösterilir. Yazma yalnız senaryo taslağında ve yöneticide (canEdit). Başlık düzeni Hastaneler sayfasıyla
// aynı (parametre bandı, senaryo seçici, fark şeridi, değişiklik listesi, onay/arşiv). Tutarlar kuruş tamsayıdan fmt ile;
// hiçbir tutar URL'ye, depoya ya da günlüğe yazılmaz. Başlığın altında CEO cümlesi (ARGE payı; `rdHeadline`): gösterilen
// tarafın özetinden (senaryo açıksa senaryonun); ARGE girilmemişse ya da maliyet yoksa çizilmez.
import { applyOps, rdHeadline, type EffortShare, type Id, type Person, type ScenarioOp } from '@os/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Link, useLocation, useNavigate } from 'react-router';
import { describeError } from '../api.ts';
import { Empty, Skeleton } from '../components/Data.tsx';
import { CHANGES_ICON, Icon } from '../components/Icon.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { BarScope, ScenarioMode, useGuarded } from '../components/Shell.tsx';
import { carriedSearch } from '../components/shellModel.ts';
import { pickPayrollParams } from '../chart/payrollYear.ts';
import { fmt, fte, rdPct } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { ChangeList } from '../scenario/ChangeList.tsx';
import { closedNotice } from '../scenario/closedNotice.ts';
import { useCostZeroToggle } from '../scenario/CostZero.tsx';
import { costZeroPending } from '../scenario/costZero.ts';
import { paramsForYear } from '../scenario/data.ts';
import { DistributionCell } from '../allocation/DistributionCell.tsx';
import { DiffStrip } from '../scenario/DiffStrip.tsx';
import { ScenarioSwitcher, useScenarioPhoneCommands } from '../scenario/ScenarioBar.tsx';
import { ScenarioProvider, useScenario } from '../scenario/ScenarioContext.tsx';
import { ApproveDialog, ArchiveDialog } from '../scenario/ScenarioDialogs.tsx';
import { DEFAULT_QUERY, type GridQuery } from '../hospitals/effortGrid.ts';
import { EffortGrid } from '../hospitals/EffortGrid.tsx';
import { buildOverview, overviewDelta, type OverviewPick } from '../hospitals/overview.ts';
import { OverviewMatrix } from '../hospitals/OverviewMatrix.tsx';

type DialogName = 'approve' | 'archive' | null;

export function HospitalSummaryPage() {
  return (
    <ScenarioProvider>
      <SummaryScreen />
    </ScenarioProvider>
  );
}

function SummaryScreen() {
  const { isAdmin } = useSession();
  const sc = useScenario();
  const { pathname, search } = useLocation();
  const phoneCmds = useScenarioPhoneCommands();
  const reduce = useReducedMotion() ?? false;
  const [query, setQuery] = useState<GridQuery>(DEFAULT_QUERY);
  const gridRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  // Kaydedilmemiş yüzde taslağı varken ekran içi bağlantı ve onay önce sorar (raydaki korumayla aynı pencere)
  const guarded = useGuarded();
  const [reveal, setReveal] = useState<string | null>(null);
  useEffect(() => {
    if (reveal === null) return;
    setReveal(null);
    const row = document.querySelector<HTMLElement>(`.sum-grid__table tr[data-person="${CSS.escape(reveal)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: 'instant' });
    (row.querySelector<HTMLElement>('select, input') ?? row.querySelector<HTMLElement>('th'))?.focus({ preventScroll: true });
  }, [reveal]);
  const liveRef = useRef<HTMLParagraphElement>(null);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [busy, setBusy] = useState(false);
  const [approveStale, setApproveStale] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);

  const { live, paramsRows, scenario, shown, view, canEdit, diff, liveBase } = sc;
  const state = shown?.state ?? live;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const headline = useMemo(() => (shown?.summary ? rdHeadline(shown.summary) : null), [shown]);
  const matrix = useMemo(() => (state ? buildOverview(state, shown?.costs ?? null, shown?.zeroed ?? null) : null), [state, shown]);
  const liveMatrix = useMemo(
    () => (scenario && liveBase ? buildOverview(liveBase.state, liveBase.costs) : null),
    [scenario, liveBase],
  );
  const delta = useMemo(() => (matrix && liveMatrix ? overviewDelta(liveMatrix, matrix) : null), [matrix, liveMatrix]);
  const onPick = useCallback((pick: OverviewPick) => {
    setQuery((q) => ({ ...q, pick }));
    if (pick) gridRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'instant' : 'smooth' });
  }, [reduce]);
  const announce = useCallback((msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }, []);
  const editable = Boolean(scenario) && canEdit && Boolean(view);
  const onPayroll = useCallback((personId: Id, hospitalId: Id) => {
    if (!view) return;
    const body = { kind: 'setPayrollHospital' as const, personIds: [personId], hospitalId };
    const op: ScenarioOp = { id: 'preview', createdAt: '', createdBy: '', body };
    const res = applyOps(view, [op]).results[0];
    const p = view.people.find((x) => x.id === personId);
    const h = view.hospitals.find((x) => x.id === hospitalId);
    void sc.addOp(body).then((ok) => {
      if (!ok || !p || !h) return;
      const name = `${p.firstName} ${p.lastName}`;
      announce(res?.ok && res.warning === 'effortKept'
        ? t('summary.payrollKept', { name, to: h.code, warning: t('opWarn.effortKept') })
        : t('summary.payrollMoved', { name, to: h.code }));
    });
  }, [view, sc, announce]);
  // Efor tablosu satırı (Kural A): ARGE değişmediyse işlem gövdesi eskisi gibi (rdBp yok); değiştiyse aynı işlemde
  const onEffort = useCallback((personId: Id, effort: EffortShare[], rdBp?: number) =>
    sc.addOp(rdBp === undefined ? { kind: 'setEffort', personId, effort } : { kind: 'setEffort', personId, effort, rdBp }), [sc]);
  const toggleCostZero = useCostZeroToggle();
  const costZeroBusy = useMemo(() => costZeroPending(sc.ops, sc.pending), [sc.ops, sc.pending]);
  const onCostZero = useCallback((p: Person, on: boolean) => {
    const name = `${p.firstName} ${p.lastName}`;
    void toggleCostZero(p, on).then((ok) => { if (ok) announce(t(on ? 'costZero.on' : 'costZero.off', { name })); });
  }, [toggleCostZero, announce]);
  const activePeople = useMemo(() => state?.people.filter((p) => p.active).length ?? 0, [state]);

  const approve = async () => {
    setBusy(true);
    const r = await sc.approve();
    setBusy(false);
    if (r === 'stale') { setApproveStale(true); return; }
    setApproveStale(false);
    setDialog(null);
    if (r === 'conflicts') setChangesOpen(true);
  };
  const archive = async () => {
    setBusy(true);
    await sc.archive();
    setBusy(false);
    setDialog(null);
  };

  const loading = sc.loading || (sc.requestedId && !scenario && !sc.notFound);
  const editItems: MenuItem[] = [...phoneCmds.items];
  if (canEdit) editItems.push({ key: 'archive', label: t('scenario.archive'), onSelect: () => setDialog('archive') });
  const boardLink = { pathname: '/hastaneler', search: carriedSearch('/hastaneler', pathname, search) };
  /** Değişiklik listesindeki "Şemada göster": süzgeç temizlenir (sıralama kalır), kişinin satırı gösterilir ve odaklanır. */
  const onShowChange = (nodeId: string) => {
    const pid = nodeId.startsWith('per:') ? nodeId.slice(4) : null;
    if (!pid) return;
    setQuery((q) => ({ ...DEFAULT_QUERY, sort: q.sort, dir: q.dir }));
    setReveal(pid);
  };

  return (
    <div className="page page--summary">
      <ParamsBand />
      <header className="sum-head-bar">
        <h1 className="page-title">{t('summary.title')}</h1>
        {live && <ScenarioSwitcher />}
        <Link
          className="button button--ghost button--sm sum-head-bar__link"
          to={boardLink}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            guarded(() => { void navigate(boardLink); });
          }}
        >
          <Icon name="hospital" size={16} />{t('summary.toBoard')}
        </Link>
      </header>
      {headline && (
        <p className="sum-rd-headline" title={fmt.money(headline.annual)}>
          {t('rd.headline', { pct: rdPct(headline.shareBp), fte: fte(headline.fteBp), cost: fmt.moneyCompact(headline.annual) })}
        </p>
      )}
      {picked === null && paramsRows !== undefined && (
        <div className="notice notice--warning sum-notice" role="status"><Icon name="alert" className="notice__icon" /><p>{t('err.noPayrollParams')}</p></div>
      )}
      {scenario && paramsRows !== undefined && scenarioParams === null && (
        <div className="notice notice--warning sum-notice" role="status"><Icon name="alert" className="notice__icon" /><p>{t('scenario.paramsMissing', { year: scenario.paramsYear })}</p></div>
      )}
      {sc.notFound && (
        <div className="notice notice--warning sum-notice" role="status"><Icon name="info" className="notice__icon" /><p>{t('scenario.notFound')}</p></div>
      )}
      {scenario && scenario.status !== 'draft' && (
        <div className="notice sum-notice" role="status"><Icon name="info" className="notice__icon" /><p>{closedNotice(scenario, sc.paramsRows, 'history')}</p></div>
      )}
      {!scenario && live && !loading && (
        <div className="notice notice--neutral sum-notice" role="note"><Icon name="info" className="notice__icon" /><p>{isAdmin ? t('summary.liveHintAdmin') : t('summary.liveHintUser')}</p></div>
      )}
      {(diff || scenario) && live && (
        <div className="scenario-head">
          {diff && (
            <DiffStrip
              diff={diff}
              live={live}
              view={view ?? shown?.state ?? live}
              raisePct={scenario ? scenario.raisePct : sc.liveRaise.pct}
              label={scenario ? t('diff.scenario') : t('scenario.raiseView')}
              extra={<DistributionCell />}
            />
          )}
          {scenario && (
            <div className="scenario-cmds" role="group" aria-label={scenario.name}>
              {editItems.length > 0 && <MenuButton className="phone-only" label={t('scenario.editMenu')} items={editItems} align="start" />}
              <button type="button" className="button button--ghost button--sm" aria-expanded={changesOpen} onClick={() => setChangesOpen((v) => !v)}>
                <Icon name={CHANGES_ICON} size={16} />
                <span className="scenario-cmds__label">{t('scenario.changesCount', { n: sc.ops.length })}</span>
              </button>
              {canEdit && (
                <>
                  <button type="button" className="button button--ghost button--sm phone-fold" onClick={() => setDialog('archive')}>{t('scenario.archive')}</button>
                  <button type="button" className="button button--primary button--sm" onClick={() => { guarded(() => setDialog('approve')); }}>
                    <Icon name="check" size={16} />{t('scenario.approve')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {scenario && <ScenarioMode name={scenario.name} revision={scenario.revision} status={scenario.status} />}
      {state && <BarScope>{t('scenarioBar.scopeCount', { hospitals: fmt.count(state.hospitals.length), people: fmt.count(activePeople) })}</BarScope>}

      {sc.error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(sc.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={sc.retry}>{t('action.retry')}</button>
        </div>
      ) : loading || !state || !matrix ? (
        <Skeleton rows={6} />
      ) : state.hospitals.length === 0 ? (
        <Empty title={t('hospitals.noHospitalsTitle')}><p>{t(isAdmin ? 'hospitals.noHospitalsBodyAdmin' : 'hospitals.noHospitalsBodyUser')}</p></Empty>
      ) : (
        <div className={changesOpen && scenario ? 'sum-body with-panel' : 'sum-body'}>
          <div className="sum-main">
            <section className="sum-panel" aria-labelledby="sum-matrix-title">
              <header className="sum-panel__head">
                <h2 id="sum-matrix-title" className="sum-panel__title">{t('summary.matrixRegion')}</h2>
                <p className="sum-panel__caption">{t('fmt.annualCost')}</p>
              </header>
              <OverviewMatrix m={matrix} delta={delta} pick={query.pick} onPick={onPick} />
            </section>
            <section ref={gridRef} className="sum-panel sum-panel--grid" aria-labelledby="sum-grid-title">
              <header className="sum-panel__head">
                <h2 id="sum-grid-title" className="sum-panel__title">{t('summary.gridTitle')}</h2>
                <p className="sum-panel__caption">{t('fmt.annualCost')}</p>
              </header>
              <EffortGrid
                state={state}
                live={scenario ? liveBase?.state : undefined}
                costs={shown?.costs ?? null}
                liveCosts={scenario ? liveBase?.costs ?? null : null}
                zeroed={shown?.zeroed ?? null}
                costZeroPending={costZeroBusy}
                hospitals={matrix.hospitals}
                query={query}
                onQuery={setQuery}
                editable={editable}
                onPayroll={onPayroll}
                onEffort={onEffort}
                onCostZero={onCostZero}
              />
            </section>
          </div>
          {changesOpen && live && scenario && (
            <ChangeList
              live={live}
              ops={sc.ops}
              results={sc.results}
              conflicts={sc.conflicts}
              pending={sc.pending}
              canEdit={canEdit}
              onUndo={(id) => { void sc.removeOp(id); }}
              onShow={onShowChange}
              onClose={() => setChangesOpen(false)}
            />
          )}
        </div>
      )}

      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />
      {phoneCmds.dialogs}
      {canEdit && scenario && (
        <>
          <ApproveDialog
            open={dialog === 'approve'}
            onClose={() => { setApproveStale(false); setDialog(null); }}
            name={scenario.name}
            summary={sc.approveSum}
            stale={approveStale}
            pending={sc.pending.size > 0}
            opCount={sc.ops.length}
            failing={sc.results.filter((r) => !r.ok).length}
            busy={busy}
            onConfirm={() => { void approve(); }}
          />
          <ArchiveDialog open={dialog === 'archive'} onClose={() => setDialog(null)} name={scenario.name} busy={busy} onConfirm={() => { void archive(); }} />
        </>
      )}
    </div>
  );
}
