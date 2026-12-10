// Bütçe sekme çubuğu: role="tablist", seçili sekme aria-selected ve tek sekme duraklı (tabIndex 0); ok tuşları, Home ve
// End komşu sekmeye geçer ve etkinleştirir (otomatik etkinleştirme). Panel kimliği `budgetPanelId`.
import { useRef, type KeyboardEvent } from 'react';
import { t } from '../i18n/tr.ts';
import { nextTab } from './tabNav.ts';
import { BUDGET_TABS, type BudgetTab } from './urlState.ts';

export const budgetTabId = (tab: BudgetTab) => `budget-tab-${tab}`;
export const budgetPanelId = 'budget-panel';

export function TabBar({ tab, onChange }: { tab: BudgetTab; onChange: (tab: BudgetTab) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const next = nextTab(tab, e.key);
    if (!next) return;
    e.preventDefault();
    onChange(next);
    list.current?.querySelector<HTMLElement>(`#${budgetTabId(next)}`)?.focus();
  };
  return (
    <div ref={list} className="budget-tabs" role="tablist" aria-label={t('budget.tabs')} onKeyDown={onKeyDown}>
      {BUDGET_TABS.map((k) => (
        <button
          key={k}
          id={budgetTabId(k)}
          type="button"
          role="tab"
          className="budget-tab"
          aria-selected={k === tab}
          aria-controls={budgetPanelId}
          tabIndex={k === tab ? 0 : -1}
          onClick={() => onChange(k)}
        >
          {t(`budget.tab.${k}`)}
        </button>
      ))}
    </div>
  );
}
