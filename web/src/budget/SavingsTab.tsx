// Tasarruf sekmesi (tasarım 12.5, "nasıl azaltabiliriz"): tasarruf hedefi olan kalemler, toplam hedef, mevcut → tasarruflu
// ve tür / kategori / hastane kırılımı (hastane: dağıtım sonrası görünüm). Her kırılımın toplamı genel hedefe eşittir
// (savingsModel). Kalem satırı, ilgili OPEX/CAPEX sekmesinde Task 9 kalem panelini açar (hedef orada girilir; burada ikinci
// bir düzenleyici yok). Yönetici "Tasarrufları temizle" der (onay penceresi, bekleme ve hata durumlu). Kullanıcı rolü salt
// okunur. Sayfanın hastane seçimi kalemleri kaynak ya da hedef hastaneye göre süzer. Tutar URL'ye, depoya, günlüğe girmez.
import { annual, type BudgetItem, type Hospital, type Id } from '@os/domain';
import { useMemo, useState, type ReactNode } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Empty, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { touchesHospitals } from './allocationModel.ts';
import { savingsRows, savingsSummary } from './savingsModel.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

type HospitalRef = Pick<Hospital, 'id' | 'name'>;

/** Kırılım tablosu: etiket, tutar, hedefteki payı; altta toplam (= genel hedef). */
function Breakdown({ title, rows, total }: {
  title: string;
  rows: { key: string; label: ReactNode; name: string; value: number }[];
  total: number;
}) {
  return (
    <section className="save-break" aria-label={title}>
      <h3 className="budget-panel-section__title">{title}</h3>
      <table className="table save-break__table" aria-label={title}>
        <tbody>
          {rows.map((r) => {
            const share = total > 0 ? Math.round((r.value * 10000) / total) : 0;
            return (
              <tr key={r.key} aria-label={t('budget.save.bar', { name: r.name, amount: fmt.money(r.value) })}>
                <th scope="row">
                  {r.label}
                  <span className="save-break__bar" aria-hidden="true"><span style={{ width: `${share / 100}%` }} /></span>
                </th>
                <td className="num" title={fmt.money(r.value)}>{fmt.money(r.value)}</td>
                <td className="num budget-muted">{fmt.pct(share)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="list-total">
            <th scope="row">{t('budget.alloc.total')}</th>
            <td className="num">{fmt.money(rows.reduce((s, r) => s + r.value, 0))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

export function SavingsTab({ year, items, hospitals, hospitalIds, onOpenItem }: {
  year: number;
  items: readonly BudgetItem[];
  hospitals: readonly HospitalRef[];
  hospitalIds: readonly Id[];
  /** Kalem panelini kalemin tür sekmesinde aç (adres: sekme + `kalem`). */
  onOpenItem: (item: BudgetItem) => void;
}) {
  const { isAdmin } = useSession();
  const w = useBudgetWrites(year);
  const [confirm, setConfirm] = useState(false);
  const names = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals]);
  const hospitalName = (id: Id) => names.get(id) ?? t('budget.panel.unknownHospital');

  const scoped = useMemo(() => items.filter((i) => touchesHospitals(i, hospitalIds)), [items, hospitalIds]);
  const rows = useMemo(() => savingsRows(scoped), [scoped]);
  const summary = useMemo(() => savingsSummary(scoped, hospitals), [scoped, hospitals]);
  const anyTarget = useMemo(() => items.some((i) => i.saving !== null), [items]);

  const closeConfirm = () => { if (!w.busy) { setConfirm(false); w.clearError(); } };
  const clearAll = async () => {
    if (await w.clearAllSavings()) setConfirm(false);
  };

  const clearButton = isAdmin && anyTarget ? (
    <button type="button" className="button button--secondary button--sm" onClick={() => { w.clearError(); setConfirm(true); }}>
      <Icon name="trash" size={16} />{t('budget.save.clear')}
    </button>
  ) : null;

  const dialog = isAdmin && (
    <Dialog
      open={confirm}
      onClose={closeConfirm}
      size="sm"
      title={t('budget.save.clearTitle')}
      actions={(
        <>
          <button type="button" className="button button--ghost" disabled={w.busy} onClick={closeConfirm}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" disabled={w.busy} onClick={() => { void clearAll(); }}>
            {w.busy ? t('budget.save.clearing') : t('budget.save.clearConfirm')}
          </button>
        </>
      )}
    >
      <p>{t('budget.save.clearBody')}</p>
      {w.error && <p className="field-error" role="alert">{w.error}</p>}
    </Dialog>
  );

  if (rows.length === 0) {
    return (
      <div className="save-tab">
        <div className="alloc-tab__head">
          <h2 className="alloc-tab__title">{t('budget.save.title')}</h2>
          {clearButton}
        </div>
        <Empty title={anyTarget ? t('budget.save.noMatch') : t('budget.save.none')} />
        {dialog}
      </div>
    );
  }

  const kindName = (k: 'opex' | 'capex') => t(`budget.tab.${k}`);
  return (
    <div className="save-tab">
      <div className="alloc-tab__head">
        <h2 className="alloc-tab__title">{t('budget.save.title')}</h2>
        {clearButton}
      </div>

      <div className="save-tab__figs">
        <div className="budget-card">
          <span className="budget-card__title">{t('budget.save.target')}</span>
          <strong className="budget-card__value" title={fmt.money(summary.target)}>{fmt.money(summary.target)}</strong>
        </div>
        <div className="budget-card">
          <span className="budget-card__title">{t('budget.save.currentAfter')}</span>
          <strong className="save-tab__ca" title={fmt.money(summary.current)}>
            {t('budget.save.currentAfterValue', { current: fmt.moneyWhole(summary.current), after: fmt.moneyWhole(summary.after) })}
          </strong>
          <span className="budget-muted">{t('budget.save.currentAfterNote')}</span>
          <span className="sr-only">{fmt.money(summary.current)} → {fmt.money(summary.after)}</span>
        </div>
      </div>

      <div className="save-tab__breaks">
        <Breakdown
          title={t('budget.save.byKind')}
          total={summary.target}
          rows={(['opex', 'capex'] as const).filter((k) => summary.byKind[k] > 0).map((k) => ({
            key: k, label: kindName(k), name: kindName(k), value: summary.byKind[k],
          }))}
        />
        <Breakdown
          title={t('budget.save.byCategory')}
          total={summary.target}
          rows={summary.byCategory.map((c) => {
            const label = c.key || t('budget.uncategorized');
            return { key: `${c.kind}:${c.key}`, label: `${label} · ${kindName(c.kind)}`, name: `${label} · ${kindName(c.kind)}`, value: c.value };
          })}
        />
        <Breakdown
          title={t('budget.save.byHospital')}
          total={summary.target}
          rows={summary.byHospital.map((h) => ({ key: h.id, label: h.name || hospitalName(h.id), name: h.name || hospitalName(h.id), value: h.value }))}
        />
      </div>

      <TableWrap label={t('budget.save.listLabel')}>
        <table className="table budget-table" aria-label={t('budget.save.listLabel')}>
          <thead>
            <tr>
              <th scope="col">{t('budget.save.col.name')}</th>
              <th scope="col">{t('budget.save.col.kind')}</th>
              <th scope="col">{t('budget.save.col.category')}</th>
              <th scope="col">{t('budget.save.col.hospital')}</th>
              <th scope="col" className="num">{t('budget.save.col.current')}</th>
              <th scope="col" className="num">{t('budget.save.col.target')}</th>
              <th scope="col" className="num">{t('budget.save.col.saved')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const i = r.item;
              const s = i.saving!;
              const category = (i.kind === 'opex' ? i.tip1 : i.tip2) || t('budget.uncategorized');
              return (
                <tr key={i.id} className="budget-row" onClick={() => onOpenItem(i)}>
                  <th scope="row" className="budget-table__name">
                    <button type="button" className="pano-link" aria-label={t('budget.save.open', { name: i.name })} onClick={(e) => { e.stopPropagation(); onOpenItem(i); }}>
                      {i.name}
                    </button>
                  </th>
                  <td>{kindName(i.kind)}</td>
                  <td className="list-wrap">{category}</td>
                  <td className="list-wrap">{hospitalName(i.hospitalId)}</td>
                  <td className="num"><span title={fmt.money(annual(i.monthly))}>{fmt.money(r.annual)}</span></td>
                  <td className="num">{s.mode === 'amount' ? fmt.money(s.value) : fmt.pct(s.value)}</td>
                  <td className="num"><strong>{fmt.money(r.saved)}</strong><span className="budget-sub">{fmt.money(r.after)}</span></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="list-total">
              <th scope="row" colSpan={4}>{t('budget.alloc.total')}</th>
              <td className="num">{fmt.money(rows.reduce((s, r) => s + r.annual, 0))}</td>
              <td />
              <td className="num">{fmt.money(summary.target)}</td>
            </tr>
          </tfoot>
        </table>
      </TableWrap>
      {dialog}
    </div>
  );
}
