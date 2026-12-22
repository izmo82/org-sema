// /sema: organizasyon şeması; canlı yapı ya da açık senaryo (`?senaryo=<id>`). Veriyi senaryo bağlamı alır (canlı yapı +
// bordro parametreleri + senaryo işlemleri), maliyeti istemcide hesaplar ve şemaya prop olarak verir.
// Kapsam antetin "Kapsam" hücresinde, düğmeler "Ekran eylemleri" hücresinde (≤1024 px'te yakınlaştırma, sığdırma ve mini
// harita düğmeleri tuvalin sağ altındaki gruba geçer). Görünüm seçici ve ücret artışı başlığın yanında.
// Senaryo açıkken: fark şeridi, komutlar (kişi/birim ekle, değişiklikler, arşivle, onayla) ve değişiklik listesi paneli;
// yönetici taslakta kartları sürükleyip bırakır. Kısayollar: 0 sığdır, / ara, + / − yakınlaştır.
// Filtre (Task 12, URL'de; listeyle ortak): eşleşmeyenler soluklaşır, kamera eşleşenlere gider; filtre kalkınca önceki
// görünüme döner. Arama metni (q) burada "Kişi ara"nın yerini almaz; listeden gelirse kaldırılabilir etiket olur.
import type { CostMap, Id, OpBody, Person } from '@os/domain';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { describeError } from '../api.ts';
import { Empty, Skeleton } from '../components/Data.tsx';
import { FilterBar, FilterStatus, useUrlFilter } from '../components/FilterBar.tsx';
import { CHANGES_ICON, Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { BarActions, BarScope, ScenarioMode } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import { filterMatcher, filterToSearch, isEmptyFilter, matchPerson } from '../filter.ts';
import { fmt, formatPercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { ChartSearch } from '../chart/ChartSearch.tsx';
import { nodeIds } from '../chart/layout.ts';
import { OrgChart, useMedia, type OrgChartHandle } from '../chart/OrgChart.tsx';
import { istanbulYear, pickPayrollParams } from '../chart/payrollYear.ts';
import { personMatcher } from '../chart/search.ts';
import { useSession } from '../session.tsx';
import { ChangeList } from '../scenario/ChangeList.tsx';
import { paramsForYear } from '../scenario/data.ts';
import { DistributionCell } from '../allocation/DistributionCell.tsx';
import { DiffStrip } from '../scenario/DiffStrip.tsx';
import { GHOST_SUFFIX } from '../scenario/model.ts';
import { CreateScenarioDialog, RaiseDialog, ScenarioSwitcher } from '../scenario/ScenarioBar.tsx';
import { ScenarioProvider, useScenario } from '../scenario/ScenarioContext.tsx';
import { AddPersonDialog, AddUnitDialog, ApproveDialog, ArchiveDialog, MoveDialog } from '../scenario/ScenarioDialogs.tsx';
import { moveSourceFor } from '../scenario/moveModel.ts';
import type { DragSource } from '../chart/dnd.ts';
import { closedNotice } from '../scenario/closedNotice.ts';
import type { CardAction } from '../chart/NodeCard.tsx';
import type { ChartNodeKind } from '../chart/layout.ts';
import { useLiveEdits } from './admin/useLiveEdits.tsx';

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
  && Boolean(el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], dialog[open]'));

/** Değişiklik listesi paneli ≥1280 px'te varsayılan açık (şemayı iter); daha darda kapalı başlar (üstüne açılır). */
const wideScreen = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches;

type DialogName = 'person' | 'unit' | 'move' | 'approve' | 'archive' | 'create' | 'raise' | null;

export function ChartPage() {
  return (
    <ScenarioProvider>
      <ChartScreen />
    </ScenarioProvider>
  );
}

function ChartScreen() {
  const { isAdmin } = useSession();
  const toast = useToast();
  const sc = useScenario();
  const chart = useRef<OrgChartHandle>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useUrlFilter();
  const filterKey = filterToSearch(filter);
  const [showMinimap, setShowMinimap] = useState(true);
  const fillRef = useFillHeight();
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogName>(null);
  /** "Taşı…" kutusunun açılış kaynağı (bilgi kartından ya da şemada seçili düğüm). */
  const [moveSource, setMoveSource] = useState<DragSource | null>(null);
  const openMove = useCallback((src: DragSource | null) => { setMoveSource(src); setDialog('move'); }, []);
  const [busy, setBusy] = useState(false);
  const [changesOpen, setChangesOpen] = useState(wideScreen);
  const changesBtn = useRef<HTMLButtonElement>(null);

  const { live, paramsRows, scenario, shown, liveBase, display, diff, canEdit } = sc;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const thisYear = istanbulYear();
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const moneyFailed = Boolean(picked && liveBase && liveBase.costs === null);

  // Çizilen durum: senaryoda hayaletler ve kaldırılanlar dahil; kaldırılanın/hayaletin maliyeti canlıdan
  const state = display?.state ?? shown?.state ?? live;
  const costs = useMemo((): CostMap | null => {
    const base = shown?.costs ?? null;
    if (!display || !base) return base;
    const liveCosts = liveBase?.costs;
    const out: CostMap = new Map(base);
    for (const p of display.state.people) {
      if (out.has(p.id)) continue;
      const src = p.id.endsWith(GHOST_SUFFIX) ? p.id.slice(0, -GHOST_SUFFIX.length) : p.id;
      const c = base.get(src) ?? liveCosts?.get(src);
      if (c) out.set(p.id, c);
    }
    return out;
  }, [shown, display, liveBase]);
  // Soluklaştırma: filtre (URL) ve "Kişi ara" birlikte; ikisi de varsa kişi ikisine de uymalı
  const match = useMemo(() => {
    const byFilter = filterMatcher(filter);
    const byQuery = personMatcher(deferredQuery);
    if (!byFilter || !byQuery) return byFilter ?? byQuery;
    return (p: Person) => byFilter(p) && byQuery(p);
  }, [filter, deferredQuery]);
  const view = sc.view;
  const scopeState = view ?? shown?.state ?? live;
  const activePeople = useMemo(() => scopeState?.people.filter((p) => p.active).length ?? 0, [scopeState]);
  const filterHits = useMemo(() => scopeState?.people.filter((p) => p.active && matchPerson(filter, p)).length ?? 0, [scopeState, filter]);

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
  const onDrop = useCallback((body: OpBody) => { void sc.addOp(body); }, [sc.addOp]);
  const edit = useMemo(() => (canEdit && view ? { view, onDrop } : null), [canEdit, view, onDrop]);
  // Canlı düzeltme (yönetici, senaryo kapalı): bilgi kartında "Düzenle" ve birim/departmanda "Kişi ekle" (işe giriş)
  const liveEdits = useLiveEdits();
  const openLive = liveEdits.open;
  // Senaryo taslağında (yönetici): kişi ve birim kartında "Taşı…" (sürüklemesiz taşıma, Task 17 fix round 1 R5b)
  const moveView = canEdit ? view ?? null : null;
  const nodeActions = useMemo(() => {
    if (!liveEdits.enabled) {
      if (!moveView) return null;
      return (n: { id: string }): CardAction[] | null => {
        const src = moveSourceFor(moveView, n.id);
        return src ? [{ key: 'move', label: t('move.action'), icon: 'moveTo', onActivate: () => openMove(src) }] : null;
      };
    }
    return (n: { id: string; kind: ChartNodeKind; refId: Id | null }): CardAction[] | null => {
      if (!n.refId || n.kind === 'root') return null;
      const id = n.refId;
      if (n.kind === 'person') return [{ key: 'edit', label: t('live.edit'), icon: 'edit', onActivate: () => openLive({ kind: 'person', id }) }];
      return [
        { key: 'edit', label: t('live.edit'), icon: 'edit', onActivate: () => openLive({ kind: n.kind === 'unit' ? 'unit' : 'department', id }) },
        { key: 'hire', label: t('live.addPerson'), icon: 'plus', onActivate: () => openLive({ kind: 'hire', nodeId: n.id }) },
      ];
    };
  }, [liveEdits.enabled, openLive, moveView, openMove]);

  /**
   * Yeni eklenen (ya da taşınan) düğüme git (iyimser işlem bir sonraki çizimde yerleşir). Odak düğüme gelir, bilgi kartı
   * açılmaz (Task 17 fix round 1 R1): telefonda kart fark şeridini ve komut satırını örtmesin.
   */
  const showSoon = useCallback((nodeId: string) => {
    requestAnimationFrame(() => requestAnimationFrame(() => chart.current?.showNode(nodeId, { card: false })));
  }, []);
  const addFromDialog = useCallback((body: OpBody, name: string) => {
    setDialog(null);
    void sc.addOp(body).then((ok) => { if (ok) toast.show(body.kind === 'addPerson' ? t('person.added', { name }) : t('unit.added', { name }), 'success'); });
    const node = body.kind === 'addPerson' ? nodeIds.person(body.person.id)
      : body.kind === 'addUnit' ? nodeIds.unit(body.unit.id)
        : body.kind === 'addDepartment' ? nodeIds.department(body.department.id) : null;
    if (node) showSoon(node);
  }, [sc.addOp, toast, showSoon]);
  const moveFromDialog = useCallback((body: OpBody, name: string) => {
    setDialog(null);
    void sc.addOp(body).then((ok) => { if (ok) toast.show(t('move.done', { name }), 'success'); });
    if (body.kind === 'movePerson') showSoon(nodeIds.person(body.personId));
    else if (body.kind === 'moveUnit') showSoon(nodeIds.unit(body.unitId));
  }, [sc.addOp, toast, showSoon]);

  const undo = useCallback((opId: string) => { void sc.removeOp(opId); }, [sc.removeOp]);
  const [approveStale, setApproveStale] = useState(false);
  const approve = async () => {
    setBusy(true);
    const r = await sc.approve();
    setBusy(false);
    // Senaryo kutu açıkken değişti: kutu yenilenmiş listeyle açık kalır, uyarı gösterir; kullanıcı yeniden onaylar (F-B1).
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

  const failing = sc.results.filter((r) => !r.ok).length;
  const s = state;
  const loadError = sc.error;
  const ready = s && !sc.loading;
  const showChanges = Boolean(scenario && changesOpen && live);
  // Telefonda (≤720) yazma komutları tek "Düzenle" menüsünde; Değişiklikler ve Onayla görünür kalır (geniş ekranda menü gizli)
  // Telefonda senaryo: başlık satırları tuvale yer açar. "Filtre (n)" senaryo komutları satırına, sonuç metni sayfa
  // başlığının yanına, "Canlıya dön" Senaryo satırına (ScenarioSwitcher CSS'i) geçer; tuval kalan ekranı doldurur.
  const phone = useMedia('(max-width: 720px)');
  const phoneScenario = phone && Boolean(scenario && live);
  const filterBar = scopeState && scopeState.departments.length > 0 && (
    <FilterBar state={scopeState} filter={filter} onChange={setFilter} resultCount={filterHits} showQuery={false} variant="chart" phoneStatus={!phoneScenario} />
  );

  const editItems: MenuItem[] = [];
  if (scenario && isAdmin) {
    editItems.push({ key: 'create', label: t('scenario.new'), icon: 'plus', onSelect: () => setDialog('create') });
    if (canEdit) {
      editItems.push(
        { key: 'raise', label: t('scenario.raiseValue', { pct: formatPercentTR(scenario.raisePct) }), onSelect: () => setDialog('raise') },
        { key: 'person', label: t('scenario.addPerson'), icon: 'plus', onSelect: () => setDialog('person') },
        { key: 'unit', label: t('scenario.addUnit'), icon: 'plus', onSelect: () => setDialog('unit') },
        { key: 'move', label: t('move.action'), icon: 'moveTo', onSelect: () => openMove(view ? moveSourceFor(view, selected) : null) },
        { key: 'archive', label: t('scenario.archive'), onSelect: () => setDialog('archive') },
      );
    }
  }

  const scenarioCmds = scenario && (
    <div className="scenario-cmds" role="group" aria-label={scenario.name}>
      {editItems.length > 0 && <MenuButton className="phone-only" label={t('scenario.editMenu')} items={editItems} align="start" />}
      {canEdit && (
        <>
          <button type="button" className="button button--secondary button--sm phone-fold" onClick={() => setDialog('person')}>
            <Icon name="plus" size={16} />{t('scenario.addPerson')}
          </button>
          <button type="button" className="button button--secondary button--sm phone-fold" onClick={() => setDialog('unit')}>
            <Icon name="plus" size={16} />{t('scenario.addUnit')}
          </button>
          <button type="button" className="button button--secondary button--sm phone-fold" onClick={() => openMove(view ? moveSourceFor(view, selected) : null)}>
            <Icon name="moveTo" size={16} />{t('move.action')}
          </button>
        </>
      )}
      <button
        ref={changesBtn}
        type="button"
        className="button button--ghost button--sm"
        aria-expanded={changesOpen}
        onClick={() => setChangesOpen((v) => !v)}
      >
        <Icon name={CHANGES_ICON} size={16} />
        <span className="scenario-cmds__label">{t('scenario.changesCount', { n: sc.ops.length })}</span>
        {/* telefonda yer açmak için yalnız sayı görünür; erişilebilir ad tam etiket olarak kalır */}
        <span className="scenario-cmds__count" aria-hidden="true">{fmt.count(sc.ops.length)}</span>
      </button>
      {canEdit && (
        <>
          <button type="button" className="button button--ghost button--sm phone-fold" onClick={() => setDialog('archive')}>{t('scenario.archive')}</button>
          <button type="button" className="button button--primary button--sm" onClick={() => setDialog('approve')}>
            <Icon name="check" size={16} />{t('scenario.approve')}
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="page page--canvas page--chart" ref={fillRef}>
      <div className="chart-page__head">
        <ParamsBand />
        {phoneScenario ? (
          <div className="chart-page__titlerow">
            <h1 className="chart-page__title">{t('page.sema')}</h1>
            {filterBar && <FilterStatus active={!isEmptyFilter(filter)} resultCount={filterHits} />}
          </div>
        ) : (
          <h1 className="chart-page__title">{t('page.sema')}</h1>
        )}
        {live && <ScenarioSwitcher />}
        {!phoneScenario && filterBar}
        {picked === null && paramsRows !== undefined && (
          <div className="notice notice--warning" role="status">
            <Icon name="alert" className="notice__icon" />
            <p>{t('err.noPayrollParams')}</p>
          </div>
        )}
        {!scenario && picked !== null && picked.year !== thisYear && (
          <div className="notice notice--warning" role="status">
            <Icon name="info" className="notice__icon" />
            <p>{t('chart.paramsFallback', { year: thisYear, used: picked.year })}</p>
          </div>
        )}
        {scenario && paramsRows !== undefined && scenarioParams === null && (
          <div className="notice notice--warning" role="status">
            <Icon name="alert" className="notice__icon" />
            <p>{t('scenario.paramsMissing', { year: scenario.paramsYear })}</p>
          </div>
        )}
        {moneyFailed && (
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{t('err.generic')}</p>
          </div>
        )}
        {sc.notFound && (
          <div className="notice notice--warning" role="status">
            <Icon name="info" className="notice__icon" />
            <p>{t('scenario.notFound')}</p>
          </div>
        )}
        {scenario && scenario.status !== 'draft' && (
          <div className="notice" role="status">
            <Icon name="info" className="notice__icon" />
            <p>{closedNotice(scenario, sc.paramsRows, 'history')}</p>
          </div>
        )}
        {(diff || scenario) && live && (
          <div className="scenario-head">
            {diff && view !== undefined && (
              <DiffStrip
                diff={diff}
                live={live}
                view={view ?? shown?.state ?? live}
                raisePct={scenario ? scenario.raisePct : sc.liveRaise.pct}
                label={scenario ? t('diff.scenario') : t('scenario.raiseView')}
                extra={<DistributionCell />}
              />
            )}
            {scenario && (phoneScenario ? (
              <div className={canEdit ? 'scenario-row scenario-row--compact' : 'scenario-row'}>
                {filterBar}
                {scenarioCmds}
              </div>
            ) : scenarioCmds)}
          </div>
        )}
      </div>

      {scenario && <ScenarioMode name={scenario.name} revision={scenario.revision} status={scenario.status} />}

      {s && (
        <>
          <BarScope>{t('chart.scope', { departments: scopeState?.departments.length ?? 0, people: activePeople })}</BarScope>
          {s.departments.length > 0 && (
            <BarActions>
              <ChartSearch state={scopeState ?? s} query={query} onQueryChange={setQuery} onPick={goTo} inputRef={search} />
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
          <button type="button" className="button button--secondary" onClick={sc.retry}>
            {t('action.retry')}
          </button>
        </div>
      ) : !ready || (sc.requestedId && !scenario && !sc.notFound) ? (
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
        <div className={showChanges ? 'chart-page__body with-panel' : 'chart-page__body'}>
          <OrgChart
            key={scenario ? `s:${scenario.id}` : 'live'}
            handleRef={chart}
            state={s}
            costs={costs}
            summary={shown?.summary ?? null}
            match={match}
            focusKey={filterKey}
            showMinimap={showMinimap}
            onToggleMinimap={toggleMinimap}
            onSelectedChange={setSelected}
            diff={display?.diff ?? null}
            edit={edit}
            nodeActions={nodeActions}
          />
          {showChanges && live && scenario && (
            <ChangeList
              live={live}
              ops={sc.ops}
              results={sc.results}
              conflicts={sc.conflicts}
              pending={sc.pending}
              canEdit={canEdit}
              onUndo={undo}
              onShow={(id) => chart.current?.showNode(id)}
              onClose={() => setChangesOpen(false)}
            />
          )}
        </div>
      )}

      {canEdit && view && live && scenario && (
        <>
          <AddPersonDialog
            open={dialog === 'person'}
            onClose={() => setDialog(null)}
            view={view}
            live={live}
            params={scenarioParams}
            raisePct={scenario.raisePct}
            selectedId={selected}
            onAdd={addFromDialog}
          />
          <AddUnitDialog open={dialog === 'unit'} onClose={() => setDialog(null)} view={view} selectedId={selected} onAdd={addFromDialog} />
          <MoveDialog open={dialog === 'move'} onClose={() => setDialog(null)} view={view} source={moveSource} onMove={moveFromDialog} />
          <ApproveDialog
            open={dialog === 'approve'}
            onClose={() => { setApproveStale(false); setDialog(null); }}
            name={scenario.name}
            summary={sc.approveSum}
            stale={approveStale}
            pending={sc.pending.size > 0}
            opCount={sc.ops.length}
            failing={failing}
            busy={busy}
            onConfirm={() => { void approve(); }}
          />
          <ArchiveDialog open={dialog === 'archive'} onClose={() => setDialog(null)} name={scenario.name} busy={busy} onConfirm={() => { void archive(); }} />
          <RaiseDialog open={dialog === 'raise'} onClose={() => setDialog(null)} value={scenario.raisePct} onSave={(v) => sc.setRaise(v)} />
        </>
      )}
      {isAdmin && scenario && (
        <CreateScenarioDialog open={dialog === 'create'} onClose={() => setDialog(null)} paramsRows={paramsRows} create={sc.create} />
      )}
      {liveEdits.dialogs}
    </div>
  );
}
