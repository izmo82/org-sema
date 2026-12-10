// Sekme çubuğunun ok tuşu gezinmesi (WAI-ARIA tablist, otomatik etkinleştirme): saf mantık.
import { BUDGET_TABS, type BudgetTab } from './urlState.ts';

/** Tuşa göre hedef sekme; tuş gezinme tuşu değilse null. Sağ/sol ve baş/son; uçlarda sarar. */
export function nextTab(current: BudgetTab, key: string, tabs: readonly BudgetTab[] = BUDGET_TABS): BudgetTab | null {
  const i = tabs.indexOf(current);
  if (i < 0) return null;
  switch (key) {
    case 'ArrowRight': return tabs[(i + 1) % tabs.length]!;
    case 'ArrowLeft': return tabs[(i - 1 + tabs.length) % tabs.length]!;
    case 'Home': return tabs[0]!;
    case 'End': return tabs[tabs.length - 1]!;
    default: return null;
  }
}
