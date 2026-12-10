// Bütçe kalem tablosu (tasarım 12.2): kalem adı, hastane (+ alt etiket), Tip 1, Tip 2, firma, öncelik, (OPEX) Run/Grow,
// para birimi, yıllık TL ve durum rozetleri (dağıtım, dağıtımdan gelen, tasarruf, fark kararı). Başlıklar sıralanabilir
// (aria-sort). Satır tıklayınca ya da Enter/Boşluk ile ayrıntı panelini açar. Yönetici için ilk sütunda onay kutusu.
// Tutar, `ViewRow.monthly` toplamıdır (seçimde dağıtım payı); çıkarılan kalemde tutar yerine "Çıkarıldı" rozeti.
// Alttaki toplam tablonun gösterdiği satırların toplamıdır (filteredTotal).
import { annual, type BudgetKind, type Id, type ViewRow } from '@os/domain';
import type { KeyboardEvent } from 'react';
import { Checkbox, SortHeader, TableWrap } from '../components/Data.tsx';
import type { SortState } from '../components/sort.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { BudgetSortKey } from './filterModel.ts';

const dash = '—';

/** Satırın durum rozetleri (liste ve panel aynı metni kullanır). */
export function ItemBadges({ row }: { row: ViewRow }) {
  const i = row.item;
  return (
    <span className="budget-badges">
      {i.amountSource === 'excluded' && <span className="budget-badge budget-badge--excluded">{t('budget.badge.excluded')}</span>}
      {row.incoming && (
        <span className="budget-badge budget-badge--incoming" title={row.shareBp !== null ? t('budget.badge.shareTitle', { pct: fmt.pct(row.shareBp) }) : undefined}>
          {t('budget.badge.incoming')}
        </span>
      )}
      {i.allocation && !row.incoming && (
        <span className="budget-badge" title={t('budget.badge.allocatedTitle', { n: fmt.count(i.allocation.length) })}>
          {t('budget.badge.allocated', { n: fmt.count(i.allocation.length) })}
        </span>
      )}
      {i.saving && i.amountSource !== 'excluded' && (
        <span className="budget-badge budget-badge--saving" title={fmt.money(row.saving)}>
          {row.saving > 0 ? t('budget.badge.saving', { amount: fmt.moneyWhole(row.saving) }) : t('budget.badge.savingSet')}
        </span>
      )}
      {i.amountSource === 'excel' && <span className="budget-badge">{t('budget.badge.excel')}</span>}
      {i.amountSource === 'manual' && <span className="budget-badge">{t('budget.badge.manual')}</span>}
    </span>
  );
}

export function ItemTable({ rows, kind, hospitalName, selected, onToggle, onToggleAll, isAdmin, sort, onSort, openId, onOpen, total, excludedMode }: {
  rows: readonly ViewRow[];
  kind: BudgetKind;
  hospitalName: (id: Id) => string;
  selected: ReadonlySet<Id>;
  onToggle: (id: Id) => void;
  onToggleAll: () => void;
  isAdmin: boolean;
  sort: SortState;
  onSort: (s: SortState) => void;
  openId: Id | null;
  onOpen: (id: Id) => void;
  total: { count: number; annual: number };
  /** Yalnız çıkarılanlar listeleniyor: seçim kutusu ve tutar yok. */
  excludedMode: boolean;
}) {
  const withRunGrow = kind === 'opex';
  const selectable = isAdmin && !excludedMode;
  const cols = 9 + (withRunGrow ? 1 : 0) + (selectable ? 1 : 0);
  const all = rows.length > 0 && rows.every((r) => selected.has(r.item.id));
  const key = (k: BudgetSortKey) => k;
  const label = t('budget.table.label', { kind: t(`budget.tab.${kind}`) });
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, id: Id) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(id);
    }
  };
  return (
    <TableWrap label={label}>
      <table className="table budget-table" aria-label={label}>
        <thead>
          <tr>
            {selectable && (
              <th scope="col" className="budget-table__check">
                <Checkbox
                  checked={all}
                  onChange={onToggleAll}
                  aria-label={t('budget.table.selectAll')}
                  label={<span className="sr-only">{t('budget.table.selectAll')}</span>}
                />
              </th>
            )}
            <SortHeader label={t('budget.col.name')} sortKey={key('name')} sort={sort} onSort={onSort} />
            <SortHeader label={t('budget.col.hospital')} sortKey={key('hospital')} sort={sort} onSort={onSort} />
            <SortHeader label={t('budget.col.tip1')} sortKey={key('tip1')} sort={sort} onSort={onSort} />
            <SortHeader label={t('budget.col.tip2')} sortKey={key('tip2')} sort={sort} onSort={onSort} />
            <SortHeader label={t('budget.col.vendor')} sortKey={key('vendor')} sort={sort} onSort={onSort} />
            <SortHeader label={t('budget.col.priority')} sortKey={key('priority')} sort={sort} onSort={onSort} />
            {withRunGrow && <SortHeader label={t('budget.col.runGrow')} sortKey={key('runGrow')} sort={sort} onSort={onSort} />}
            <SortHeader label={t('budget.col.currency')} sortKey={key('currency')} sort={sort} onSort={onSort} />
            <SortHeader label={t('fmt.annualCost')} sortKey={key('annual')} sort={sort} onSort={onSort} align="end" first="desc" />
            <th scope="col">{t('budget.col.status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const i = r.item;
            const excluded = i.amountSource === 'excluded';
            const sum = annual(r.monthly);
            return (
              <tr
                key={i.id}
                tabIndex={0}
                aria-selected={openId === i.id}
                className="budget-row"
                onClick={() => onOpen(i.id)}
                onKeyDown={(e) => onRowKey(e, i.id)}
              >
                {selectable && (
                  <td className="budget-table__check" onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected.has(i.id)}
                      onChange={() => onToggle(i.id)}
                      aria-label={t('budget.table.select', { name: i.name })}
                      label={<span className="sr-only">{t('budget.table.select', { name: i.name })}</span>}
                    />
                  </td>
                )}
                <th scope="row" className="budget-table__name">{i.name}</th>
                <td className="list-wrap">
                  {hospitalName(i.hospitalId)}
                  {i.subLabel && <span className="budget-sub">{i.subLabel}</span>}
                </td>
                <td className="list-wrap">{i.tip1 || dash}</td>
                <td className="list-wrap">{i.tip2 || dash}</td>
                <td className="list-wrap">{i.vendor ?? <span className="budget-muted">{t('budget.unknownVendor')}</span>}</td>
                <td>{i.priority ?? dash}</td>
                {withRunGrow && <td>{i.runGrow ?? dash}</td>}
                <td>{i.currency}</td>
                <td className="num">
                  {excluded ? dash : <span title={fmt.money(sum)}>{fmt.moneyWhole(sum)}</span>}
                  {r.shareBp !== null && (r.incoming || r.shareBp < 10000) && <span className="budget-sub">{t('budget.share', { pct: fmt.pct(r.shareBp) })}</span>}
                </td>
                <td><ItemBadges row={r} /></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="list-total">
            <th scope="row" colSpan={cols - 2}>
              <span className="list-sticky-label">
                {t('budget.total')}
                <span className="list-group__count">{t('budget.count', { n: fmt.count(total.count) })}</span>
              </span>
            </th>
            <td className="num">{excludedMode ? dash : <span title={fmt.money(total.annual)}>{fmt.moneyWhole(total.annual)}</span>}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}
