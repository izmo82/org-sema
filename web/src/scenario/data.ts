// Senaryo ekranlarının ortak veri katmanı: canlı yapı, bordro parametreleri, senaryo listesi/ayrıntısı ve bir tarafın
// (canlı ya da senaryo) maliyet özeti. Maliyetler istemcide, ortak önbellekle hesaplanır; hiçbir değer tarayıcı
// deposuna, URL'ye ya da günlüğe yazılmaz (react-query önbelleği yalnız bellekte).
import type { ExitParams, PayrollParams } from '@os/cost';
import { applyOps, diffSummaries, finalizeForApproval, summarize, zeroedCosts, type CostMap, type OpResult, type OrgState, type ScenarioOp, type Summary, type SummaryDiff } from '@os/domain';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import type { LeaveBalance } from '../admin/leaveForm.ts';
import { pickPayrollParams, type ParamsRow } from '../chart/payrollYear.ts';
import { createCostCache } from './costCache.ts';

/** `revision`: satır sürümü (PUT `x-params-revision`; eskiyse 409). */
export interface ExitParamsRow { year: number; revision: number; params: ExitParams }

export type ScenarioStatus = 'draft' | 'approved' | 'archived';
export interface ScenarioMeta {
  id: string;
  name: string;
  status: ScenarioStatus;
  baseVersion: number;
  liveVersion: number;
  raisePct: number;
  paramsYear: number;
  revision: number;
  createdBy: string | null;
  createdAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
}
export interface ScenarioListItem extends ScenarioMeta { opCount: number }
/**
 * Departmanlarla sınırlı kullanıcıya sunucu senaryoyu tam canlı üzerinde hesaplayıp süzülmüş sonucu gönderir
 * (server/src/scope.ts scopeScenario): tarayıcı işlemleri yeniden uygulamaz.
 */
export interface ScopedScenario { state: OrgState; results: OpResult[] }
export interface ScenarioDetail extends ScenarioMeta { ops: ScenarioOp[]; scoped?: ScopedScenario }

export const keys = {
  org: ['org'] as const,
  params: ['payroll-params'] as const,
  exitParams: ['exit-params'] as const,
  leaveBalances: ['leave-balances'] as const,
  scenarios: ['scenarios'] as const,
  scenario: (id: string) => ['scenario', id] as const,
};

export const fetchScenario = (id: string) => api.get<ScenarioDetail>(`/api/scenarios/${encodeURIComponent(id)}`);

export function useLiveOrg() {
  return useQuery({ queryKey: keys.org, queryFn: () => api.get<OrgState>('/api/org') });
}
/** refetchOnFocus: sekmeye dönünce yenile (Parametreler ekranı; başka yöneticinin kaydı düzenleyicide uyarı olarak görünür). */
export function usePayrollParams(opts: { refetchOnFocus?: boolean } = {}) {
  return useQuery({ queryKey: keys.params, queryFn: () => api.get<ParamsRow[]>('/api/payroll-params'), refetchOnWindowFocus: opts.refetchOnFocus ?? false });
}
/** Çıkış hakları parametreleri (yıl başına; 2026-12-15). */
export function useExitParams(opts: { refetchOnFocus?: boolean } = {}) {
  return useQuery({ queryKey: keys.exitParams, queryFn: () => api.get<ExitParamsRow[]>('/api/exit-params'), refetchOnWindowFocus: opts.refetchOnFocus ?? false });
}
/** Kalan izin günleri (2026-12-15; Yönetim > İzinler, Çıkışlar). */
export function useLeaveBalances() {
  return useQuery({ queryKey: keys.leaveBalances, queryFn: () => api.get<LeaveBalance[]>('/api/leave-balances') });
}
export function useScenarioList() {
  return useQuery({ queryKey: keys.scenarios, queryFn: () => api.get<ScenarioListItem[]>('/api/scenarios') });
}
export function useScenarioDetail(id: string | null) {
  return useQuery({
    queryKey: keys.scenario(id ?? ''),
    queryFn: () => fetchScenario(id!),
    enabled: id !== null,
    retry: (n, e) => (e as { status?: number }).status !== 404 && n < 2,
  });
}

/** Uygulama boyu tek maliyet önbelleği (bellekte). */
export const costCache = createCostCache();

export function paramsForYear(rows: readonly ParamsRow[] | undefined, year: number): PayrollParams | null {
  return rows?.find((r) => r.year === year)?.params ?? null;
}

/** Bir tarafın (canlı ya da senaryo) durumu, işlem sonuçları ve maliyet özeti. Parametre yoksa maliyetler null. */
export interface Side {
  state: OrgState;
  results: OpResult[];
  costs: CostMap | null;
  summary: Summary | null;
  /** Maliyeti sıfırlanan (senaryoda çıkış) kişilerin özgün maliyeti; parametre yoksa null. */
  zeroed: CostMap | null;
  paramsYear: number | null;
  raisePct: number;
}

export function liveSide(live: OrgState, rows: readonly ParamsRow[] | undefined, raisePct = 0): Side {
  const picked = rows ? pickPayrollParams(rows) : null;
  return withCosts(live, [], picked?.params ?? null, picked?.year ?? null, raisePct);
}

/**
 * Senaryonun görünümü: canlı + işlemler. Onaylanmış senaryonun işlemleri canlıya zaten işlenmiştir: durumu güncel
 * canlıdır (işlemler yeniden uygulanmaz; çift uygulama ve sahte hata olmaz), maliyeti senaryonun kendi parametre yılı ve
 * ücret artışıyla — sunucunun dışa aktarması (excel.ts costSource) da tam olarak bunu yazar, ekran = dosya. Değişiklik
 * listesi geçmiş olarak okunur. Taslak ve arşivlenmiş: işlemler güncel canlıya uygulanır.
 */
export function scenarioSide(
  live: OrgState,
  rows: readonly ParamsRow[] | undefined,
  meta: Pick<ScenarioMeta, 'paramsYear' | 'raisePct'> & { status?: ScenarioStatus; scoped?: ScopedScenario },
  ops: ScenarioOp[],
): Side {
  const { state, results } = meta.scoped ?? (meta.status === 'approved' ? { state: live, results: [] } : applyOps(live, ops));
  return withCosts(state, results, paramsForYear(rows, meta.paramsYear), meta.paramsYear, meta.raisePct);
}

/** Onaylanmış senaryo canlı yapının maliyetini canlı görünümden farklı hesaplıyor mu (artış ya da başka parametre yılı)? */
export function approvedCostDiffers(rows: readonly ParamsRow[] | undefined, meta: Pick<ScenarioMeta, 'paramsYear' | 'raisePct'>): boolean {
  const picked = rows ? pickPayrollParams(rows) : null;
  return meta.raisePct !== 0 || (picked !== null && picked.year !== meta.paramsYear);
}

/**
 * Onay iletişim kutusunun özeti (Task 17 fix round 2, F1). Onay canlıya yalnız yapıyı yazar; canlı artışsızdır ve kendi
 * (seçili) parametre yılıyla hesaplanır. `applied`: onaydan sonraki canlı − şimdiki canlı (ikisi de canlı girdileriyle).
 * `projection`: senaryonun kendi maliyet varsayımlarının (ücret artışı, parametre yılı) ek etkisi; canlıya yazılmaz,
 * canlıda "Artışlı görünüm" ile görülür. Senaryo varsayımları canlıyla aynıysa null. Parametre yoksa özet yok.
 */
export interface ApproveSummary {
  applied: SummaryDiff;
  /** `yearDiffers`: senaryonun parametre yılı canlının seçtiğinden farklı; tutar o yılın etkisini de içerir (fix round 3 Z13). */
  projection: { diff: number; raisePct: number; paramsYear: number; yearDiffers: boolean } | null;
}
export function approveSummary(
  live: OrgState,
  rows: readonly ParamsRow[] | undefined,
  meta: Pick<ScenarioMeta, 'paramsYear' | 'raisePct'> & { status?: ScenarioStatus; scoped?: ScopedScenario },
  ops: ScenarioOp[],
): ApproveSummary | null {
  // Departmanlarla sınırlı kullanıcı (yönetici değil) onaylayamaz; kısmi veriyle onay özeti hesaplanmaz.
  if (meta.scoped) return null;
  const before = liveSide(live, rows).summary;
  // Onay bayraklı kişileri removePerson gibi çıkarır (sunucu finalizeForApproval ile aynı).
  const after = liveSide(finalizeForApproval(applyOps(live, ops).state), rows).summary;
  if (!before || !after) return null;
  const applied = diffSummaries(before, after);
  if (!approvedCostDiffers(rows, meta)) return { applied, projection: null };
  const scen = scenarioSide(live, rows, meta, ops).summary;
  const picked = rows ? pickPayrollParams(rows) : null;
  const yearDiffers = picked !== null && picked.year !== meta.paramsYear;
  return { applied, projection: scen ? { diff: scen.total.annual - after.total.annual, raisePct: meta.raisePct, paramsYear: meta.paramsYear, yearDiffers } : null };
}

export function withCosts(state: OrgState, results: OpResult[], params: PayrollParams | null, paramsYear: number | null, raisePct: number): Side {
  if (!params) return { state, results, costs: null, summary: null, zeroed: null, paramsYear, raisePct };
  try {
    const costs = costCache(state, params, raisePct || undefined);
    const zeroed = zeroedCosts(state, params, raisePct || undefined);
    return { state, results, costs, summary: summarize(state, costs, zeroed), zeroed, paramsYear, raisePct };
  } catch {
    // tutar ya da kişi bilgisi hata metnine/günlüğe yazılmaz
    return { state, results, costs: null, summary: null, zeroed: null, paramsYear, raisePct };
  }
}
