// Bütçe ekranlarının veri katmanı. Tutarlar yalnız bellekte (react-query önbelleği); URL'ye, depoya, günlüğe yazılmaz.
// Anahtar ['budget', yıl]: yazmalardan sonra bu anahtar geçersiz kılınır (alt anahtarlar — sürüm listesi — dahil).
import type { BudgetItem, BudgetKind, FxTable, Id } from '@os/domain';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '../api.ts';
import { istanbulYear } from '../chart/payrollYear.ts';
import { candidateYears, offeredYears } from './years.ts';

export interface BudgetVersionMeta {
  id: string;
  kind: BudgetKind;
  label: string;
  sourceFilename: string;
  committedAt: string;
  isCurrent: boolean;
}

export interface BudgetHospitalMapEntry { sheetPrefix: string; hospitalId: Id; subLabel: string | null }

/** GET /api/budget/:year. Sürümü olmayan yılda boş listelerle 200. */
export interface BudgetResponse {
  year: number;
  versions: { opex: BudgetVersionMeta | null; capex: BudgetVersionMeta | null };
  fx: { opex: FxTable | null; capex: FxTable | null };
  items: BudgetItem[];
  settings: { raisePct: number };
  hospitalMap: BudgetHospitalMapEntry[];
}

/** GET /api/budget/:year/versions satırı. */
export interface BudgetVersionRow {
  id: string;
  kind: BudgetKind;
  label: string;
  committedAt: string;
  isCurrent: boolean;
  total: number;
}

export const budgetKeys = {
  all: ['budget'] as const,
  year: (year: number) => ['budget', year] as const,
  versions: (year: number) => ['budget', year, 'versions'] as const,
};

export function useBudget(year: number) {
  return useQuery({ queryKey: budgetKeys.year(year), queryFn: () => api.get<BudgetResponse>(`/api/budget/${year}`) });
}

export function useBudgetVersions(year: number) {
  return useQuery({ queryKey: budgetKeys.versions(year), queryFn: () => api.get<BudgetVersionRow[]>(`/api/budget/${year}/versions`) });
}

/**
 * Yıl seçicideki yıllar. Yıllık sürüm listesi ucundan, taranan pencerenin her yılı için okunur (yeni uç yok);
 * sürümü olan yıllar + bu yıl + 1 + 2027 sunulur, seçili yıl hep bulunur.
 */
export function useBudgetYears(selected: number): number[] {
  const current = istanbulYear();
  const years = candidateYears(current);
  const results = useQueries({
    queries: years.map((y) => ({ queryKey: budgetKeys.versions(y), queryFn: () => api.get<BudgetVersionRow[]>(`/api/budget/${y}/versions`) })),
  });
  const withVersions = years.filter((_, i) => (results[i]?.data?.length ?? 0) > 0);
  return offeredYears(current, withVersions, selected);
}
