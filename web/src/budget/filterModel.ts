// Bütçe süzgeci: yalnız tür ve boş değer (Task 8). Süzgeç işlevleri Task 9'da bu dosyaya eklenir.
import type { Currency } from '@os/domain';

/** Kalem bayrakları süzgeci (Task 9 anlamlarını verir). */
export type BudgetFlag = 'allocated' | 'saving' | 'noVendor' | 'excluded';

export interface BudgetFilter {
  tip1: string[];
  tip2: string[];
  vendor: string[];
  priority: string[];
  currency: Currency[];
  runGrow: string[];
  flags: BudgetFlag[];
  q: string;
}

export function emptyFilter(): BudgetFilter {
  return { tip1: [], tip2: [], vendor: [], priority: [], currency: [], runGrow: [], flags: [], q: '' };
}
