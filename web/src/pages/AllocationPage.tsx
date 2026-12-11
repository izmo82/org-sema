// /dagitim: maliyet dağıtıcı. Kaynak hastane (dağıtıcılar önce), kapsam (departman/birim) ve tek tık "Dağıt":
// kaynağın kadrosundaki kişilerin yıllık maliyeti (12 ay) eforlarına göre hizmet verdikleri hastanelere bölünür.
// Hesap istemcide alan modelinin `allocate`'iyle, ekranın gösterdiği tarafta yapılır (canlı, canlıda artışlı görünüm ya
// da açık senaryo — senaryonun ücret artışı dahil); "Excel'e aktar" aynı kapsamı sunucudan ister (/api/excel/allocation:
// kaynak, departman, birim, senaryo). Sunucunun hesaplayamadığı tek fark canlı artışlı görünümdür: etiket, görünür not
// ve bildirim söyler (Task 12 deseni). Sonuç ilk "Dağıt"ta hareketle açılır; sonra kaynak/kapsam/senaryo değişince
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
import { ALL_SCOPE, buildAllocationView, sanitizeScope, sourceOptions, type AllocationScope, type AllocationView } from '../allocation/model.ts';
import { closedNotice } from '../scenario/closedNotice.ts';

export function AllocationPage() {
  return (
    <ScenarioProvider>
      <AllocationScreen />
    </ScenarioProvider>
  );
}

/**
 * Sonuç: "Dağıt" başına bir kez açılır (anahtar = çalıştırma sayacı). Açılış yalnız bu çalıştırmanın ilk verisiyle:
 * rakamlar hemen sayar, şeritler ve matris satırları görünür alana girince (whileInView, bir kez) büyür/belirir.
 * Sonra kaynak/kapsam/senaryo değişince açılış biter: yeni değerlere sakin geçilir, hiçbir şey yeniden oynamaz
 * (henüz görünmemiş şerit/satır o an yerine oturur). Azaltılmış harekette hiç açılış yok.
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

/** "Dağıt"tan önce: seçili kaynak ve kapsamla davet eden boş durum; yanında sonucun soluk taslağı. */
function ReadyState({ scopeText, people }: { scopeText: string; people: number | null }) {
  return (
    <div className="alloc-ready">
      <div className="alloc-ready__text">
        <p className="alloc-ready__title">{t('allocation.readyTitle')}</p>
        {people !== null && <p>{t('allocation.readyBody', { scope: scopeText, n: fmt.count(people) })}</p>}
        <p className="alloc-ready__action"><Icon name="distribute" size={16} />{t('allocation.readyAction')}</p>
      </div>
      <div className="alloc-ready__ghost" aria-hidden="true">
        <span className="alloc-ready__bar alloc-ready__bar--source" />
        <span className="alloc-ready__bar alloc-ready__bar--a" />
        <span className="alloc-ready__bar alloc-ready__bar--b" />
        <span className="alloc-ready__bar alloc-ready__bar--c" />
      </div>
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
  const resultRef = useRef<HTMLDivElement>(null);
  const noteId = useId();
  const [rawSource, setSource] = useState<Id | null>(null);
  const [rawScope, setScope] = useState<AllocationScope>(ALL_SCOPE);
  const [run, setRun] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { live, paramsRows, scenario, shown, liveRaise } = sc;
  const state = shown?.state ?? live;
  const costs = shown?.costs ?? null;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const tones = useMemo(() => (state ? departmentTones(state.departments) : new Map<string, number>()), [state]);
  // Kaynak sırası oturum boyunca sabit (ilk yüklemedeki dağıtıcılar önce): işaret değişince seçili kart yer değiştirmez
  const order = useRef<Id[] | null>(null);
  const options = useMemo(() => {
    if (!state) return [];
    const list = sourceOptions(state);
    if (order.current === null && list.length > 0) order.current = list.map((o) => o.hospital.id);
    const at = new Map((order.current ?? []).map((id, i) => [id, i]));
    return [...list].sort((a, b) => (at.get(a.hospital.id) ?? Infinity) - (at.get(b.hospital.id) ?? Infinity));
  }, [state]);
  // Varsayılan kaynak ilk yüklemede sabitlenir (ilk dağıtıcı); sonra işaret değişse de seçim kendiliğinden kaymaz
  if (rawSource === null && options[0]) setSource(options[0].hospital.id);
  const sourceId = rawSource !== null && state?.hospitals.some((h) => h.id === rawSource) ? rawSource : options[0]?.hospital.id ?? null;
  const scope = useMemo(() => (state ? sanitizeScope(state, rawScope) : ALL_SCOPE), [state, rawScope]);
  const view = useMemo(
    () => (state && costs && sourceId ? buildAllocationView(state, costs, sourceId, scope) : null),
    [state, costs, sourceId, scope],
  );
  const ran = run > 0 && view !== null;
  const source = state?.hospitals.find((h) => h.id === sourceId) ?? null;
  const scopeName = scope.unitId !== null
    ? state?.units.find((u) => u.id === scope.unitId)?.name ?? ''
    : scope.departmentId !== null ? state?.departments.find((d) => d.id === scope.departmentId)?.name ?? '' : t('allocation.scopeAll');
  const scopeText = source ? t('allocation.scopeLabel', { source: source.name, scope: scopeName }) : '';

  const announce = useCallback((msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }, []);

  const onRun = () => {
    setRun((n) => n + 1);
    if (view) {
      announce(t('allocation.announce', {
        total: fmt.money(view.total), distributed: fmt.money(view.distributed), retained: fmt.money(view.retained), undistributable: fmt.money(view.undistributable),
      }));
    }
  };
  // Sonuç ekranın altında kalıyorsa (telefon, kısa ekran) görünür alana getirilir
  useEffect(() => {
    if (run === 0) return;
    const el = resultRef.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight * 0.7) el.scrollIntoView({ block: 'start', behavior: reduce ? 'instant' : 'smooth' });
  }, [run, reduce]);

  const exp = allocationExport({ liveRaise: !scenario && liveRaise.on && liveRaise.pct !== 0, scenario: scenario?.status ?? 'none' });
  const exportNotes = exp.notes.map((k) => t(k)).join(' ');
  // Not görünür: ekran dosyadan farklıysa (canlı artışlı görünüm) ya da dosya alınamıyorsa (ortak kural)
  const showNote = exportNoteVisible({ differs: exp.differs, disabled: exp.disabled });
  const exportLabel = exporting ? t('list.exporting') : t(exp.label);
  const runExport = useCallback(async () => {
    if (!sourceId) return;
    if (exp.disabled) {
      toast.show(t('list.exportArchived'), 'error');
      return;
    }
    setExporting(true);
    try {
      const { blob, filename } = await api.download(`/api/excel/allocation?${allocationExportQuery(sourceId, scope, scenario?.id ?? null)}`);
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
  }, [sourceId, scope, scenario, exp.disabled, exp.differs, toast]);

  const menuItems: MenuItem[] = [
    ...(ran && allDepartments ? [{ key: 'export', label: exportLabel, note: exportNotes || undefined, disabled: exp.disabled, icon: 'download' as const, onSelect: () => { if (!exporting) void runExport(); } }] : []),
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

      {state && source && (
        <>
          <BarScope>{t('allocation.barScope', { source: source.name, n: fmt.count(view?.people.inScope ?? 0) })}</BarScope>
          {((ran && allDepartments) || menuItems.length > 0) && (
            <BarActions>
              <span className="list-actions">
                {ran && allDepartments && (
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
                {ran && allDepartments && !showNote && exportNotes && <span id={noteId} className="sr-only">{exportNotes}</span>}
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
      ) : !source ? (
        <Empty title={t('list.noPeopleTitle')}><p>{t('list.noPeopleBody')}</p></Empty>
      ) : (
        <>
          <AllocationSetup
            compact={ran}
            options={options}
            state={state}
            sourceId={source.id}
            scope={scope}
            onSource={setSource}
            onScope={setScope}
            onRun={onRun}
            runDisabled={noCosts}
            runNote={noCosts ? t('allocation.noCosts') : null}
            distributor={isAdmin ? { request: distributor.request, pending: distributor.pendingId === source.id } : null}
          />
          {ran && allDepartments && showNote && (
            <p id={noteId} className={exp.disabled ? 'list-export-note alloc-export-note is-disabled' : 'list-export-note alloc-export-note'}>
              <Icon name="download" size={16} />
              <span>{exportNotes}</span>
            </p>
          )}
          <div ref={resultRef} className="alloc-result-anchor">
            {ran && view ? (
              <AllocationResult key={run} view={view} tones={tones} reduce={reduce} />
            ) : (
              <ReadyState scopeText={scopeText} people={view ? view.people.inScope : null} />
            )}
          </div>
        </>
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />
      {distributor.dialog}
      {phoneCmds.dialogs}
    </div>
  );
}
