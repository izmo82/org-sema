// /dagitim: maliyet dağıtıcı. Kaynak hastaneler (birden çok; varsayılan bütün dağıtıcılar) ve kapsam (departman/birim):
// kaynakların kadrosundaki kişilerin yıllık maliyeti (12 ay) eforlarına göre hizmet verdikleri hastanelere bölünür.
// Çok kaynakta kaynaklar ayrı hesaplanıp toplanır, aralarındaki paylar dağıtılan sayılır (2026-12-14). "Dağıt" düğmesi
// yok: seçim, kapsam ya da senaryo değişince sonuç kendiliğinden güncellenir; özet kısa gecikmeyle ekran okuyucuya söylenir.
// Hesap istemcide alan modelinin `allocate`'iyle, ekranın gösterdiği tarafta yapılır (canlı, canlıda artışlı görünüm ya
// da açık senaryo — senaryonun ücret artışı dahil); "Excel'e aktar" aynı kapsamı sunucudan ister (/api/excel/allocation:
// kaynaklar, departman, birim, senaryo). Sunucunun hesaplayamadığı tek fark canlı artışlı görünümdür: etiket, görünür not
// ve bildirim söyler (Task 12 deseni). Sonuç ilk görünüşte hareketle açılır; sonra kaynak/kapsam/senaryo değişince
// sakin güncellenir (yeniden oynamaz). Dağıtıcı işareti (yönetici) canlı ana veridir: onayla kaydedilir.
// Tutarlar kuruş tamsayıdan fmt ile; hiçbir tutar URL'ye, depoya ya da günlüğe yazılmaz (URL'de yalnız kimlikler).
import type { Id } from '@os/domain';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, describeError } from '../api.ts';
import { Empty, Skeleton } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { BarActions, BarScope, ScenarioMode } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import { pickPayrollParams } from '../chart/payrollYear.ts';
import { departmentTones } from '../chart/tones.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { paramsForYear } from '../scenario/data.ts';
import { ScenarioSwitcher, useScenarioPhoneCommands } from '../scenario/ScenarioBar.tsx';
import { ScenarioProvider, useScenario } from '../scenario/ScenarioContext.tsx';
import { AllocationFigures } from '../allocation/AllocationFigures.tsx';
import { AllocationFlow } from '../allocation/AllocationFlow.tsx';
import { AllocationMatrix } from '../allocation/AllocationMatrix.tsx';
import { AllocationSetup } from '../allocation/AllocationSetup.tsx';
import { useDistributorToggle } from '../allocation/DistributorToggle.tsx';
import { allocationExport, allocationExportQuery } from '../allocation/exportScope.ts';
import { exportNoteVisible } from '../exportDisclosure.ts';
import { ALL_SCOPE, buildAllocationView, defaultSources, sanitizeScope, sourceOptions, sourcesLabel, type AllocationScope, type AllocationView } from '../allocation/model.ts';
import { closedNotice } from '../scenario/closedNotice.ts';

export function AllocationPage() {
  return (
    <ScenarioProvider>
      <AllocationScreen />
    </ScenarioProvider>
  );
}

/**
 * Sonuç: ilk görünüşte bir kez açılır. Açılış yalnız ilk veriyle: rakamlar hemen sayar, şeritler ve matris satırları
 * görünür alana girince (whileInView, bir kez) büyür/belirir. Sonra kaynak/kapsam/senaryo değişince açılış biter: yeni
 * değerlere sakin geçilir, hiçbir şey yeniden oynamaz (henüz görünmemiş şerit/satır o an yerine oturur). Azaltılmış
 * harekette hiç açılış yok.
 */
function AllocationResult({ view, tones, reduce }: { view: AllocationView; tones: ReadonlyMap<string, number>; reduce: boolean }) {
  const [reveal, setReveal] = useState(!reduce);
  const firstView = useRef(view);
  if (reveal && view !== firstView.current) setReveal(false);
  return (
    <div className="alloc-result">
      <h2 className="sr-only">{t('allocation.resultTitle')}</h2>
      <AllocationFigures view={view} reveal={reveal} />
      <AllocationFlow view={view} reveal={reveal} />
      <AllocationMatrix view={view} reveal={reveal} tones={tones} />
    </div>
  );
}

function AllocationScreen() {
  const { isAdmin, allDepartments } = useSession();
  const toast = useToast();
  const sc = useScenario();
  const reduce = useReducedMotion() ?? false;
  const phoneCmds = useScenarioPhoneCommands();
  const distributor = useDistributorToggle();
  const liveRef = useRef<HTMLParagraphElement>(null);
  const noteId = useId();
  const [rawSelected, setSelected] = useState<Id[] | null>(null);
  const [rawScope, setScope] = useState<AllocationScope>(ALL_SCOPE);
  const [exporting, setExporting] = useState(false);

  const { live, paramsRows, scenario, shown, liveRaise } = sc;
  const state = shown?.state ?? live;
  const costs = shown?.costs ?? null;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const tones = useMemo(() => (state ? departmentTones(state.departments) : new Map<string, number>()), [state]);
  // Kaynak sırası oturum boyunca sabit (ilk yüklemedeki dağıtıcılar önce): işaret değişince kartlar yer değiştirmez
  const order = useRef<Id[] | null>(null);
  const options = useMemo(() => {
    if (!state) return [];
    const list = sourceOptions(state);
    if (order.current === null && list.length > 0) order.current = list.map((o) => o.hospital.id);
    const at = new Map((order.current ?? []).map((id, i) => [id, i]));
    return [...list].sort((a, b) => (at.get(a.hospital.id) ?? Infinity) - (at.get(b.hospital.id) ?? Infinity));
  }, [state]);
  // Varsayılan seçim ilk yüklemede sabitlenir (bütün dağıtıcılar; yoksa ilk hastane); sonra işaret değişse de seçim
  // kendiliğinden kaymaz
  if (rawSelected === null && options.length > 0) setSelected(defaultSources(options));
  const selectedIds = useMemo(
    () => (rawSelected ?? []).filter((id) => state?.hospitals.some((h) => h.id === id)),
    [rawSelected, state],
  );
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const toggle = useCallback((id: Id) => {
    setSelected((cur) => {
      const list = cur ?? [];
      return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    });
  }, []);
  const scope = useMemo(() => (state ? sanitizeScope(state, rawScope) : ALL_SCOPE), [state, rawScope]);
  const view = useMemo(
    () => (state && costs && selectedIds.length > 0 ? buildAllocationView(state, costs, selectedIds, scope) : null),
    [state, costs, selectedIds, scope],
  );
  // Üst çubukta kısa ad (dar ekranda çubuk kırılmasın): tek kaynakta adı, çokta "N hastane"; adların tamamı akış panelinde
  const sourceNames = useMemo(
    () => (view && view.sources.length > 1 ? t('allocation.sourcesMany', { n: fmt.count(view.sources.length) }) : sourcesLabel(view?.sources.map((h) => h.name) ?? [])),
    [view],
  );

  // Sonuç her değişiklikte kendiliğinden güncellenir; ekran okuyucuya özet, art arda seçimlerde tek kez (kısa gecikme)
  // (ilk hesap sayfanın kendisidir, söylenmez)
  const firstShown = useRef(true);
  useEffect(() => {
    if (!view) return;
    if (firstShown.current) {
      firstShown.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      const el = liveRef.current;
      if (!el) return;
      el.textContent = '';
      requestAnimationFrame(() => {
        el.textContent = t('allocation.announce', {
          total: fmt.money(view.total), distributed: fmt.money(view.distributed), retained: fmt.money(view.retained), undistributable: fmt.money(view.undistributable),
        });
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [view]);

  const exp = allocationExport({ liveRaise: !scenario && liveRaise.on && liveRaise.pct !== 0, scenario: scenario?.status ?? 'none' });
  const exportNotes = exp.notes.map((k) => t(k)).join(' ');
  // Not görünür: ekran dosyadan farklıysa (canlı artışlı görünüm) ya da dosya alınamıyorsa (ortak kural)
  const showNote = exportNoteVisible({ differs: exp.differs, disabled: exp.disabled });
  const exportLabel = exporting ? t('list.exporting') : t(exp.label);
  const runExport = useCallback(async () => {
    if (selectedIds.length === 0) return;
    if (exp.disabled) {
      toast.show(t('list.exportArchived'), 'error');
      return;
    }
    setExporting(true);
    try {
      const { blob, filename } = await api.download(`/api/excel/allocation?${allocationExportQuery(selectedIds, scope, scenario?.id ?? null)}`);
      const name = filename ?? 'dagitim.xlsx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.show(t(exp.differs ? 'allocation.exportedNoRaise' : 'list.exported', { file: name }), 'success');
    } catch (e) {
      toast.show(describeError(e), 'error');
    } finally {
      setExporting(false);
    }
  }, [selectedIds, scope, scenario, exp.disabled, exp.differs, toast]);

  const menuItems: MenuItem[] = [
    ...(view && allDepartments ? [{ key: 'export', label: exportLabel, note: exportNotes || undefined, disabled: exp.disabled, icon: 'download' as const, onSelect: () => { if (!exporting) void runExport(); } }] : []),
    ...phoneCmds.items,
  ];
  const noCosts = state !== undefined && costs === null;
  const loading = sc.loading || (sc.requestedId && !scenario && !sc.notFound);

  return (
    <div className="page page--allocation">
      <ParamsBand />
      <header className="alloc-head">
        <h1 className="page-title">{t('page.dagitim')}</h1>
        {live && <ScenarioSwitcher />}
      </header>
      {picked === null && paramsRows !== undefined && !scenario && (
        <div className="notice notice--warning alloc-notice" role="status"><Icon name="alert" className="notice__icon" /><p>{t('err.noPayrollParams')}</p></div>
      )}
      {scenario && paramsRows !== undefined && scenarioParams === null && (
        <div className="notice notice--warning alloc-notice" role="status"><Icon name="alert" className="notice__icon" /><p>{t('scenario.paramsMissing', { year: scenario.paramsYear })}</p></div>
      )}
      {sc.notFound && (
        <div className="notice notice--warning alloc-notice" role="status"><Icon name="info" className="notice__icon" /><p>{t('scenario.notFound')}</p></div>
      )}
      {scenario && scenario.status !== 'draft' && (
        <div className="notice alloc-notice" role="status"><Icon name="info" className="notice__icon" /><p>{closedNotice(scenario, sc.paramsRows, 'readOnly')}</p></div>
      )}
      {scenario && <ScenarioMode name={scenario.name} revision={scenario.revision} status={scenario.status} />}

      {state && options.length > 0 && (
        <>
          <BarScope>{view ? t('allocation.barScope', { source: sourceNames, n: fmt.count(view.people.inScope) }) : t('allocation.sources')}</BarScope>
          {((view && allDepartments) || menuItems.length > 0) && (
            <BarActions>
              <span className="list-actions">
                {view && allDepartments && (
                  <button
                    type="button"
                    className="button button--secondary button--sm phone-fold"
                    onClick={() => { void runExport(); }}
                    disabled={exporting}
                    aria-disabled={exp.disabled || undefined}
                    aria-describedby={exportNotes ? noteId : undefined}
                    title={exportNotes || undefined}
                  >
                    <Icon name="download" size={16} />
                    {exportLabel}
                  </button>
                )}
                {view && allDepartments && !showNote && exportNotes && <span id={noteId} className="sr-only">{exportNotes}</span>}
                {menuItems.length > 0 && <MenuButton className="phone-only" align="start" label={t('list.actions')} items={menuItems} />}
              </span>
            </BarActions>
          )}
        </>
      )}

      {sc.error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(sc.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={sc.retry}>{t('action.retry')}</button>
        </div>
      ) : loading || !state ? (
        <Skeleton rows={6} />
      ) : options.length === 0 ? (
        <Empty title={t('list.noPeopleTitle')}><p>{t('list.noPeopleBody')}</p></Empty>
      ) : (
        <>
          <AllocationSetup
            options={options}
            state={state}
            selected={selected}
            scope={scope}
            onToggle={toggle}
            onScope={setScope}
            note={noCosts ? t('allocation.noCosts') : null}
            distributor={isAdmin ? { request: distributor.request, pendingId: distributor.pendingId } : null}
          />
          {view && allDepartments && showNote && (
            <p id={noteId} className={exp.disabled ? 'list-export-note alloc-export-note is-disabled' : 'list-export-note alloc-export-note'}>
              <Icon name="download" size={16} />
              <span>{exportNotes}</span>
            </p>
          )}
          <div className="alloc-result-anchor">
            {view ? (
              <AllocationResult view={view} tones={tones} reduce={reduce} />
            ) : selectedIds.length === 0 ? (
              <Empty title={t('allocation.noSourceTitle')}><p>{t('allocation.noSourceBody')}</p></Empty>
            ) : null}
          </div>
        </>
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />
      {distributor.dialog}
      {phoneCmds.dialogs}
    </div>
  );
}
