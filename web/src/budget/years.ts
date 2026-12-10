// Yıl seçicinin sunduğu yıllar: sürümü olan yıllar + içinde bulunulan yıl + 1 + 2027 (varsayılan yıl). Saf mantık.

/** Bütçenin varsayılan (ilk) yılı. */
export const DEFAULT_BUDGET_YEAR = 2027;

/** Sürümü olan yıllar için taranan pencere: [bu yıl − 1, bu yıl + 2] ve varsayılan yıl. Yeni uç yok; yıl başına sürüm listesi. */
export function candidateYears(currentYear: number): number[] {
  const out = new Set<number>([DEFAULT_BUDGET_YEAR]);
  for (let y = currentYear - 1; y <= currentYear + 2; y++) out.add(y);
  return [...out].sort((a, b) => a - b);
}

/** Seçicideki yıllar (artan): sürümü olanlar, bu yıl + 1 ve 2027; seçili yıl her zaman bulunur. */
export function offeredYears(currentYear: number, withVersions: readonly number[], selected?: number): number[] {
  const out = new Set<number>([DEFAULT_BUDGET_YEAR, currentYear + 1, ...withVersions]);
  if (selected !== undefined) out.add(selected);
  return [...out].sort((a, b) => a - b);
}
