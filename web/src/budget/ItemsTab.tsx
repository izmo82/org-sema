// OPEX ve CAPEX sekmesi (tasarım 12.2/12.3): süzgeç çubuğu, süzülmüş toplam, kalem tablosu ve ayrıntı paneli; yöneticide
// toplu işlem çubuğu ve firma yönetimi. Satırlar `listRows` (hastane seçimi + dağıtım payı + çıkarılanlar) → `matchItem`
// → `sortRows`; toplam tam olarak tablonun gösterdiği satırların toplamıdır. Süzgeç, sekme ve açık kalem URL'dedir
// (tutar yok); sıralama ve seçim ekran durumudur. Süzgeç değerleri ertelenir (useDeferredValue): yazarken tablo takılmaz.
import { annual, type BudgetItem, type BudgetKind, type Hospital, type Id } from '@os/domain';
import { useDeferredValue, useMemo, useState } from 'react';
import { Empty } from '../components/Data.tsx';
import type { SortState } from '../components/sort.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { BudgetFilterBar } from './BudgetFilterBar.tsx';
import { BulkBar } from './BulkBar.tsx';
import {
  DEFAULT_SORT, activeFilterCount, emptyFilter, facetOptions, filteredTotal, listRows, matchItem, sortRows, vendorCounts,
  visibleSelection, type BudgetFilter,
} from './filterModel.ts';
import { ItemPanel } from './ItemPanel.tsx';
import { ItemTable } from './ItemTable.tsx';
import { VendorDialog } from './VendorDialog.tsx';

export function ItemsTab({ kind, year, items, hospitals, hospitalIds, filter, itemId, onFilter, onOpen, onAllocate }: {
  kind: BudgetKind;
  year: number;
  /** Yılın bütün kalemleri (iki tür; firma eşanlamı ve önerilerde kullanılır). */
  items: readonly BudgetItem[];
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  hospitalIds: readonly Id[];
  filter: BudgetFilter;
  itemId: Id | null;
  onFilter: (f: BudgetFilter) => void;
  onOpen: (id: Id | null) => void;
  onAllocate: (id: Id) => void;
}) {
  const { isAdmin } = useSession();
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [selected, setSelected] = useState<ReadonlySet<Id>>(() => new Set());
  const [vendorOpen, setVendorOpen] = useState(false);

  const rows = useMemo(() => listRows(items, kind, hospitalIds), [items, kind, hospitalIds]);
  const shownFilter = useDeferredValue(filter);
  const names = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals]);
  const hospitalName = (id: Id) => names.get(id) ?? t('budget.panel.unknownHospital');
  const unknown = t('budget.unknownVendor');
  const shown = useMemo(
    () => sortRows(rows.filter((r) => matchItem(shownFilter, r)), sort, { hospital: (id) => names.get(id) ?? '', vendor: unknown }),
    [rows, shownFilter, sort, names, unknown],
  );
  const total = useMemo(() => filteredTotal(shown), [shown]);
  const excludedMode = shownFilter.flags.includes('excluded');
  const filtered = activeFilterCount(filter) > 0;

  // Seçim yalnız görünen satırlardandır: süzgeç değişince görünmeyen kalem toplu işleme girmez
  const selectedIds = useMemo(() => visibleSelection(selected, shown), [selected, shown]);
  const minAnnual = useMemo(() => {
    const sel = new Set(selectedIds);
    return shown.filter((r) => sel.has(r.item.id)).reduce((m, r) => Math.min(m, annual(r.item.monthly)), Number.MAX_SAFE_INTEGER);
  }, [shown, selectedIds]);
  const toggle = (id: Id) => setSelected((cur) => {
    const n = new Set(cur);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const selectable = shown.filter((r) => r.item.amountSource !== 'excluded');
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.item.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.item.id)));

  // Öneriler: bu türün değerleri (Tip 1/Tip 2), yılın firmaları
  const suggestions = useMemo(() => ({
    tip1: facetOptions(rows, 'tip1').map((o) => o.value),
    tip2: facetOptions(rows, 'tip2').map((o) => o.value),
    vendor: vendorCounts(items).map((o) => o.value),
  }), [rows, items]);

  const open = itemId ? items.find((i) => i.id === itemId && i.kind === kind) ?? null : null;
  const openRow = open ? rows.find((r) => r.item.id === open.id) ?? null : null;

  if (rows.length === 0) {
    return <Empty title={t('budget.list.none', { kind: t(`budget.tab.${kind}`) })} />;
  }

  return (
    <div className={open ? 'budget-items with-panel' : 'budget-items'}>
      <div className="budget-items__main">
        <div className="budget-items__top">
          <BudgetFilterBar rows={rows} filter={filter} onChange={onFilter} shown={shown.length} withRunGrow={kind === 'opex'} />
          {isAdmin && (
            <button type="button" className="button button--secondary button--sm" onClick={() => setVendorOpen(true)}>{t('budget.vendor.open')}</button>
          )}
        </div>

        <p className="budget-summary" role="status">
          <span>{t('budget.count', { n: fmt.count(total.count) })}</span>
          {!excludedMode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="budget-summary__money">
                <span className="budget-summary__label">{t('fmt.annualCost')}</span>
                <strong title={fmt.money(total.annual)}>{fmt.moneyWhole(total.annual)}</strong>
              </span>
            </>
          )}
          {excludedMode && <span className="budget-muted">{t('budget.excludedNote')}</span>}
          {!excludedMode && shown.some((r) => r.incoming) && <span className="budget-muted">{t('budget.incomingNote')}</span>}
        </p>

        {isAdmin && selectedIds.length > 0 && (
          <BulkBar
            ids={selectedIds}
            year={year}
            minAnnual={minAnnual}
            suggestions={suggestions}
            onDone={() => setSelected(new Set())}
            onClear={() => setSelected(new Set())}
          />
        )}

        {shown.length === 0 ? (
          <Empty
            title={t('budget.list.noMatch')}
            action={filtered ? <button type="button" className="button button--secondary" onClick={() => onFilter(emptyFilter())}>{t('filter.clear')}</button> : undefined}
          />
        ) : (
          <ItemTable
            rows={shown}
            kind={kind}
            hospitalName={hospitalName}
            selected={selected}
            onToggle={toggle}
            onToggleAll={toggleAll}
            isAdmin={isAdmin}
            sort={sort}
            onSort={setSort}
            openId={open?.id ?? null}
            onOpen={(id) => onOpen(id)}
            total={total}
            excludedMode={excludedMode}
          />
        )}
      </div>

      {open && (
        <ItemPanel
          item={open}
          row={openRow}
          year={year}
          hospitals={hospitals}
          admin={isAdmin}
          suggestions={suggestions}
          onClose={() => onOpen(null)}
          onAllocate={onAllocate}
        />
      )}

      {isAdmin && (
        <VendorDialog open={vendorOpen} onClose={() => setVendorOpen(false)} year={year} vendors={vendorCounts(items)} />
      )}
    </div>
  );
}
