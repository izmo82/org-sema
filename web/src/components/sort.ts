// Tablo sıralama durumu (saf). Sıralanabilir başlık `aria-sort` taşır; düğme sırayı değiştirir.
export type SortDir = 'asc' | 'desc';
export interface SortState { key: string; dir: SortDir }

/** Başlığa basınca yeni sıra: aynı sütun yön değiştirir; yeni sütun `first` yönle başlar. */
export function nextSort(current: SortState | null, key: string, first: SortDir = 'asc'): SortState {
  if (current?.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: first };
}

export function ariaSort(current: SortState | null, key: string): 'ascending' | 'descending' | 'none' {
  if (current?.key !== key) return 'none';
  return current.dir === 'asc' ? 'ascending' : 'descending';
}
