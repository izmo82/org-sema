// Senaryo bağlamı (/sema): açık senaryo URL'de `?senaryo=<id>` (yalnız kimlik). Görünüm = canlı + işlemler (applyOps,
// istemcide); maliyet ve fark her işlemde anında yeniden hesaplanır.
//
// İyimser düzenleme: addOp/removeOp önce ekranda uygulanır (reducer), sonra sunucuya gider; 409 staleRevision gelirse
// senaryo yeniden çekilir ve işlem yeni sürümle bir kez daha denenir; yine olmazsa ekrandaki değişiklik geri alınır
// (şema yayla eski yerine akar) ve bildirim gösterilir. Yazmalar sırayla gider (sürüm yarışı yok).
//
// Canlıdayken "artışlı görünüm" anahtarı ve yüzdesi yalnız bellekte (URL'ye, depoya yazılmaz).
import type { OpBody, OpError, OpResult, OrgState, ScenarioOp, Summary, SummaryDiff } from '@os/domain';
import { diffSummaries } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { api, ApiError, describeError } from '../api.ts';
import { useToast } from '../components/Toast.tsx';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import {
  fetchScenario, keys, liveSide, scenarioSide, useLiveOrg, usePayrollParams, useScenarioDetail, useScenarioList,
  type ScenarioDetail, type ScenarioListItem, type ScenarioMeta, type Side,
} from './data.ts';
import { approveSummary, type ApproveSummary } from './data.ts';
import { commitOnce, commitWithRetry, displayState, editReducer, effectiveOps, initialEdit, isNotFound, loadErrorOf, type DisplayState } from './model.ts';

export const SCENARIO_PARAM = 'senaryo';

/** `stale`: kutu açıkken senaryo başka oturumda değişti; onay uygulanmadı, senaryo yenilendi (yeni liste gösterilir). */
export type ApproveOutcome = 'approved' | 'conflicts' | 'stale' | 'failed';

export interface ScenarioCtx {
  /** Yükleme durumu (canlı yapı ve parametreler). */
  live: OrgState | undefined;
  paramsRows: ParamsRow[] | undefined;
  loading: boolean;
  error: unknown;
  retry: () => void;
  /** URL'deki senaryo kimliği (bulunamadıysa notFound). */
  requestedId: string | null;
  notFound: boolean;
  scenario: ScenarioMeta | null;
  scenarios: ScenarioListItem[];
  ops: ScenarioOp[];
  results: OpResult[];
  /** Görev sözleşmesi adları: senaryo görünümü (canlı + işlemler) ve iki tarafın özeti. */
  view: OrgState | null;
  liveSummary: Summary | null;
  viewSummary: Summary | null;
  /** Şemanın gösterdiği taraf: senaryo (varsa) ya da canlı (artışlı görünüm açıksa artışlı). */
  shown: Side | null;
  liveBase: Side | null;
  diff: SummaryDiff | null;
  /** Onay iletişim kutusu: canlıya yazılacak (artışsız) fark ve canlıya yazılmayan artış öngörüsü ayrı (F1). */
  approveSum: ApproveSummary | null;
  display: DisplayState | null;
  canEdit: boolean;
  /** Sunucuya gitmekte olan işlemler (geçici ekleme kimlikleri ve geri alınanlar). */
  pending: ReadonlySet<string>;
  conflicts: Readonly<Record<string, OpError>>;
  liveRaise: { on: boolean; pct: number };
  setLiveRaise: (v: { on: boolean; pct: number }) => void;
  open: (id: string | null) => void;
  addOp: (body: OpBody) => Promise<boolean>;
  removeOp: (opId: string) => Promise<boolean>;
  setRaise: (pct: number) => Promise<boolean>;
  approve: () => Promise<ApproveOutcome>;
  archive: () => Promise<boolean>;
  create: (b: { name: string; raisePct: number; paramsYear: number }) => Promise<boolean>;
}

const Ctx = createContext<ScenarioCtx | null>(null);

export function useScenario(): ScenarioCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('ScenarioProvider yok');
  return c;
}

export function ScenarioProvider({ children }: { children: ReactNode }) {
  const { isAdmin } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const requestedId = params.get(SCENARIO_PARAM) || null;

  const org = useLiveOrg();
  const payroll = usePayrollParams();
  const list = useScenarioList();
  const detail = useScenarioDetail(requestedId);
  const notFound = isNotFound(detail.error);
  const data: ScenarioDetail | null = requestedId && detail.data && detail.data.id === requestedId ? detail.data : null;

  // ---- İyimser düzenleme durumu (sunucudan yüklenen hal + bekleyenler) ----
  const [edit, dispatch] = useReducer(editReducer, initialEdit);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = data ? `${data.id}@${detail.dataUpdatedAt}` : null;
  if (key !== loadedKey) {
    // render sırasında eşitleme: ilk çizimde canlının bir anlık görünmesi yok
    if (!loadedKey || !key || loadedKey.split('@')[0] !== key.split('@')[0]) dispatch({ type: 'reset' });
    if (data) dispatch({ type: 'loaded', ops: data.ops, revision: data.revision });
    setLoadedKey(key);
  }
  const editRef = useRef(edit);
  editRef.current = edit;
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const p = queue.current.then(task, task);
    queue.current = p.catch(() => {});
    return p;
  }, []);

  const scenario: ScenarioMeta | null = data;
  const canEdit = isAdmin && scenario?.status === 'draft';
  const id = scenario?.id ?? null;

  const refetch = useCallback(async (): Promise<number> => {
    if (!id) throw new Error('senaryo yok');
    const fresh = await qc.fetchQuery({ queryKey: keys.scenario(id), queryFn: () => fetchScenario(id), staleTime: 0 });
    dispatch({ type: 'loaded', ops: fresh.ops, revision: fresh.revision });
    return fresh.revision;
  }, [qc, id]);

  const patchCache = useCallback((fn: (d: ScenarioDetail) => ScenarioDetail) => {
    if (!id) return;
    qc.setQueryData<ScenarioDetail>(keys.scenario(id), (old) => (old ? fn(old) : old));
  }, [qc, id]);

  const open = useCallback((next: string | null) => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (next) n.set(SCENARIO_PARAM, next);
      else n.delete(SCENARIO_PARAM);
      return n;
    });
  }, [setParams]);

  const fail = useCallback((e: unknown) => {
    toast.show(t('dnd.rollback', { reason: describeError(e) }), 'error');
  }, [toast]);

  const addOp = useCallback((body: OpBody): Promise<boolean> => {
    if (!id || !canEdit) return Promise.resolve(false);
    const tempId = crypto.randomUUID();
    dispatch({ type: 'addStart', tempId, body });
    return enqueue(async () => {
      const r = await commitWithRetry({
        send: (rev) => api.send<{ op: ScenarioOp; revision: number }>('POST', `/api/scenarios/${encodeURIComponent(id)}/ops`, { body, revision: rev }),
        revision: () => editRef.current.revision,
        refetch,
      });
      if (r.ok) {
        dispatch({ type: 'addDone', tempId, op: r.value.op, revision: r.value.revision });
        patchCache((d) => ({ ...d, revision: r.value.revision, ops: [...d.ops.filter((o) => o.id !== r.value.op.id), r.value.op] }));
        void qc.invalidateQueries({ queryKey: keys.scenarios });
        return true;
      }
      dispatch({ type: 'addFailed', tempId });
      fail(r.error);
      return false;
    });
  }, [id, canEdit, enqueue, refetch, patchCache, qc, fail]);

  const removeOp = useCallback((opId: string): Promise<boolean> => {
    if (!id || !canEdit) return Promise.resolve(false);
    if (!editRef.current.serverOps.some((o) => o.id === opId)) return Promise.resolve(false);
    dispatch({ type: 'removeStart', opId });
    return enqueue(async () => {
      const r = await commitWithRetry({
        send: (rev) => api.send<{ revision: number }>('DELETE', `/api/scenarios/${encodeURIComponent(id)}/ops/${encodeURIComponent(opId)}`, { revision: rev }),
        revision: () => editRef.current.revision,
        refetch,
      });
      if (r.ok) {
        dispatch({ type: 'removeDone', opId, revision: r.value.revision });
        patchCache((d) => ({ ...d, revision: r.value.revision, ops: d.ops.filter((o) => o.id !== opId) }));
        void qc.invalidateQueries({ queryKey: keys.scenarios });
        return true;
      }
      dispatch({ type: 'removeFailed', opId });
      fail(r.error);
      return false;
    });
  }, [id, canEdit, enqueue, refetch, patchCache, qc, fail]);

  const setRaise = useCallback((pct: number): Promise<boolean> => {
    if (!id || !canEdit) return Promise.resolve(false);
    return enqueue(async () => {
      const r = await commitWithRetry({
        send: (rev) => api.send<ScenarioMeta>('PATCH', `/api/scenarios/${encodeURIComponent(id)}`, { raisePct: pct, revision: rev }),
        revision: () => editRef.current.revision,
        refetch,
      });
      if (!r.ok) {
        toast.show(describeError(r.error), 'error');
        return false;
      }
      const meta = r.value;
      dispatch({ type: 'loaded', ops: editRef.current.serverOps, revision: meta.revision });
      patchCache((d) => ({ ...d, ...meta }));
      void qc.invalidateQueries({ queryKey: keys.scenarios });
      return true;
    });
  }, [id, canEdit, enqueue, refetch, patchCache, qc, toast]);

  const approve = useCallback((): Promise<ApproveOutcome> => {
    if (!id || !canEdit || !scenario) return Promise.resolve('failed');
    const name = scenario.name;
    return enqueue(async () => {
      // Onaylanan liste = kutuda gösterilen liste: eski sürümde yeniden denenmez (F-B1).
      const r = await commitOnce({
        send: (rev) => api.send<{ applied: number; version: number }>('POST', `/api/scenarios/${encodeURIComponent(id)}/approve`, { revision: rev }),
        revision: () => editRef.current.revision,
        refetch,
      });
      if (!r.ok && r.stale) return 'stale';
      if (r.ok) {
        await qc.invalidateQueries({ queryKey: keys.org });
        void qc.invalidateQueries({ queryKey: keys.scenarios });
        qc.removeQueries({ queryKey: keys.scenario(id) });
        open(null);
        toast.show(t('approve.done', { name }), 'success');
        return 'approved';
      }
      const e = r.error;
      if (e instanceof ApiError && e.status === 409 && e.code === 'conflicts' && Array.isArray(e.extra.conflicts)) {
        dispatch({ type: 'conflicts', results: e.extra.conflicts as OpResult[] });
        return 'conflicts';
      }
      toast.show(describeError(e), 'error');
      return 'failed';
    });
  }, [id, canEdit, scenario, enqueue, refetch, qc, open, toast]);

  const archive = useCallback((): Promise<boolean> => {
    if (!id || !canEdit || !scenario) return Promise.resolve(false);
    const name = scenario.name;
    return enqueue(async () => {
      try {
        const meta = await api.send<ScenarioMeta>('POST', `/api/scenarios/${encodeURIComponent(id)}/archive`);
        patchCache((d) => ({ ...d, ...meta }));
        void qc.invalidateQueries({ queryKey: keys.scenarios });
        toast.show(t('archive.done', { name }), 'success');
        return true;
      } catch (e) {
        toast.show(describeError(e), 'error');
        return false;
      }
    });
  }, [id, canEdit, scenario, enqueue, patchCache, qc, toast]);

  const create = useCallback(async (b: { name: string; raisePct: number; paramsYear: number }): Promise<boolean> => {
    if (!isAdmin) return false;
    try {
      const meta = await api.send<ScenarioMeta>('POST', '/api/scenarios', b);
      qc.setQueryData<ScenarioDetail>(keys.scenario(meta.id), { ...meta, ops: [] });
      void qc.invalidateQueries({ queryKey: keys.scenarios });
      open(meta.id);
      toast.show(t('scenario.created', { name: meta.name }), 'success');
      return true;
    } catch (e) {
      toast.show(describeError(e), 'error');
      return false;
    }
  }, [isAdmin, qc, open, toast]);

  // ---- Türetilmiş: görünüm, maliyet, fark ----
  const [liveRaise, setLiveRaise] = useState({ on: false, pct: 0 });
  const live = org.data;
  const rows = payroll.data;
  const ops = useMemo(() => (scenario ? effectiveOps(edit) : []), [scenario, edit]);
  const liveBase = useMemo(() => (live ? liveSide(live, rows) : null), [live, rows]);
  const scenarioView = useMemo(
    () => (live && scenario ? scenarioSide(live, rows, scenario, ops) : null),
    [live, rows, scenario, ops],
  );
  const raisedLive = useMemo(
    () => (live && !scenario && liveRaise.on && liveRaise.pct !== 0 ? liveSide(live, rows, liveRaise.pct) : null),
    [live, rows, scenario, liveRaise],
  );
  const shown = scenarioView ?? raisedLive ?? liveBase;
  const compareTo = scenarioView ?? raisedLive;
  const diff = useMemo(() => {
    const a: Summary | null | undefined = liveBase?.summary;
    const b = compareTo?.summary;
    return a && b ? diffSummaries(a, b) : null;
  }, [liveBase, compareTo]);
  const approveSum = useMemo(
    () => (live && scenario && scenario.status === 'draft' ? approveSummary(live, rows, scenario, ops) : null),
    [live, rows, scenario, ops],
  );
  const display = useMemo(() => (live && scenarioView ? displayState(live, scenarioView.state) : null), [live, scenarioView]);
  const pending = useMemo(() => new Set([...edit.pendingAdds.map((p) => p.tempId), ...edit.pendingRemovals]), [edit]);

  const value: ScenarioCtx = {
    live,
    paramsRows: rows,
    loading: org.isPending || payroll.isPending,
    // senaryo ayrıntısının 404 dışı hatası da sayfa hatasıdır (yoksa iskelet sonsuza dek döner); yeniden dene onu da çeker
    error: loadErrorOf([org.error, payroll.error], requestedId ? detail.error : null),
    retry: () => {
      if (org.error) void org.refetch();
      if (payroll.error) void payroll.refetch();
      if (requestedId && detail.error) void detail.refetch();
    },
    requestedId,
    notFound,
    scenario,
    scenarios: list.data ?? [],
    ops,
    results: scenarioView?.results ?? [],
    view: scenarioView?.state ?? null,
    liveSummary: liveBase?.summary ?? null,
    viewSummary: scenarioView?.summary ?? null,
    shown,
    liveBase,
    diff,
    approveSum,
    display,
    canEdit,
    pending,
    conflicts: edit.conflicts,
    liveRaise,
    setLiveRaise,
    open,
    addOp,
    removeOp,
    setRaise,
    approve,
    archive,
    create,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
