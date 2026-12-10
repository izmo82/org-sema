// Bütçe ekranının URL durumu: sekme, hastane seçimi, süzgeç ve açık kalem. Yalnız kimlikler, etiketler ve arama metni
// yazılır; tutar hiçbir zaman URL'ye girmez. Yıl URL'de değildir (varsayılan 2027; yıl seçici ekran durumudur).
import type { Currency, Id } from '@os/domain';
import { emptyFilter, type BudgetFilter, type BudgetFlag } from './filterModel.ts';

export const BUDGET_TABS = ['pano', 'opex', 'capex', 'dagitim', 'tasarruf', 'yukleme'] as const;
export type BudgetTab = (typeof BUDGET_TABS)[number];

export interface BudgetUrlState {
  tab: BudgetTab;
  hospitalIds: Id[];
  filter: BudgetFilter;
  itemId: Id | null;
}

const CURRENCIES: readonly Currency[] = ['TRY', 'USD', 'EUR', 'GBP'];
const FLAGS: readonly BudgetFlag[] = ['allocated', 'saving', 'noVendor', 'excluded', 'noTip1', 'noTip2'];

/** Çok değerli dize anahtarları (süzgeç alanı → URL anahtarı). */
const LIST_KEYS = [
  ['tip1', 'tip1'], ['tip2', 'tip2'], ['vendor', 'firma'], ['priority', 'oncelik'], ['runGrow', 'rg'], ['subLabel', 'alt'],
] as const;

const uniq = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

function appendAll(p: URLSearchParams, key: string, values: readonly string[]): void {
  for (const v of uniq(values)) if (v !== '') p.append(key, v);
}

/**
 * Durumdan arama dizesi ('?…' ya da boşsa ''). Boş değerler yazılmaz; varsayılan sekme (pano) yazılmaz. Anahtarlar:
 * sekme, hastane, tip1, tip2, firma, oncelik, para, rg, alt, bayrak, q, kalem.
 */
export function budgetUrl(state: { tab: BudgetTab; hospitalIds: readonly Id[]; filter?: BudgetFilter; itemId?: Id | null }): string {
  const p = new URLSearchParams();
  if (state.tab !== 'pano') p.set('sekme', state.tab);
  appendAll(p, 'hastane', state.hospitalIds);
  const f = state.filter;
  if (f) {
    for (const [field, key] of LIST_KEYS) appendAll(p, key, f[field]);
    appendAll(p, 'para', f.currency);
    appendAll(p, 'bayrak', f.flags);
    if (f.q !== '') p.set('q', f.q);
  }
  if (state.itemId) p.set('kalem', state.itemId);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Arama dizesinden durum ('?' olsun olmasın). Bilinmeyen sekme pano; bilinmeyen para birimi ve bayrak düşer. */
export function parseBudgetUrl(search: string): BudgetUrlState {
  const p = new URLSearchParams(search);
  const all = (key: string) => uniq(p.getAll(key).filter((v) => v !== ''));
  const tab = p.get('sekme');
  const filter = emptyFilter();
  for (const [field, key] of LIST_KEYS) filter[field] = all(key);
  filter.currency = all('para').filter((c): c is Currency => (CURRENCIES as readonly string[]).includes(c));
  filter.flags = all('bayrak').filter((f): f is BudgetFlag => (FLAGS as readonly string[]).includes(f));
  filter.q = p.get('q') ?? '';
  return {
    tab: (BUDGET_TABS as readonly string[]).includes(tab ?? '') ? (tab as BudgetTab) : 'pano',
    hospitalIds: all('hastane'),
    filter,
    itemId: p.get('kalem') || null,
  };
}

/** Aynı sırayla aynı kimlikler ise önceki diziyi döner (başvuru sabit kalır); URL her yeniden ayrıştırıldığında yeni dizi üretir. */
export function stableIds<T>(prev: readonly T[], next: readonly T[]): readonly T[] {
  return prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next;
}
