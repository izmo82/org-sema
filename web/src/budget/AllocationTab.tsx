// Dağıtım sekmesi (tasarım 12.4): üstte hastane özeti (doğrudan + gelen − giden = sonra; Σ sonra = Σ doğrudan), altında
// dağıtılan kalemler (ad, kaynak hastane, yıllık tutar, hedefler ve yüzdeleri, OPEX/CAPEX). Yönetici "Kalem ekle" ile
// çıkarılmamış kalemlerde arama yapıp editörü açar. Açık kalem URL'dedir (`kalem`): adres editörü açar, kapatınca adresten
// kalkar. Bilinmeyen ya da çıkarılmış kalem için kısa not. Sayfanın hastane seçimi listeyi süzer (kaynak ya da hedef).
// Kullanıcı rolü salt okunur: Kalem ekle yok, editör salt okunur görünüm. Tutar URL'ye, depoya, günlüğe yazılmaz.
import { annual, type BudgetItem, type Hospital, type Id } from '@os/domain';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Empty, TableWrap } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { AllocationEditor } from './AllocationEditor.tsx';
import { allocatedTotal, allocationList, flowSummary, searchItems } from './allocationModel.ts';

type HospitalRef = Pick<Hospital, 'id' | 'name'>;
const PICK_LIMIT = 50;

/** "Kalem ekle": kalem araması (liste aramasıyla aynı Türkçe katlama); seçilen kalemin editörü açılır. */
function ItemPicker({ open, items, hospitalName, onClose, onPick }: {
  open: boolean;
  items: readonly BudgetItem[];
  hospitalName: (id: Id) => string;
  onClose: () => void;
  onPick: (id: Id) => void;
}) {
  const [q, setQ] = useState('');
  const shownQ = useDeferredValue(q);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    setQ('');
    const h = requestAnimationFrame(() => ref.current?.focus());
    return () => cancelAnimationFrame(h);
  }, [open]);
  const found = useMemo(() => (open ? searchItems(items, shownQ) : []), [open, items, shownQ]);
  const shown = found.slice(0, PICK_LIMIT);
  return (
    <Dialog open={open} onClose={onClose} title={t('budget.alloc.pickTitle')} size="md">
      <div className="alloc-pick">
        <input
          ref={ref}
          type="search"
          className="input"
          value={q}
          autoComplete="off"
          aria-label={t('budget.alloc.pickSearch')}
          placeholder={t('budget.alloc.pickSearch')}
          onChange={(e) => setQ(e.target.value)}
        />
        <p className="field-hint">{t('budget.alloc.pickHint')}</p>
        <p className="sr-only" role="status">{t('budget.count', { n: fmt.count(found.length) })}</p>
        {shown.length === 0 ? (
          <p className="field-hint">{t('budget.alloc.pickNone')}</p>
        ) : (
          <ul className="alloc-pick__list">
            {shown.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className="alloc-pick__item"
                  aria-label={t('budget.alloc.pickResult', { name: i.name, hospital: hospitalName(i.hospitalId), kind: t(`budget.tab.${i.kind}`) })}
                  onClick={() => onPick(i.id)}
                >
                  <span className="alloc-pick__name">{i.name}</span>
                  <span className="budget-sub">{hospitalName(i.hospitalId)} · {t(`budget.tab.${i.kind}`)}</span>
                  <span className="num">{fmt.moneyWhole(annual(i.monthly))}</span>
                  {i.allocation && <span className="budget-badge">{t('budget.badge.allocated', { n: fmt.count(i.allocation.length) })}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {found.length > PICK_LIMIT && <p className="field-hint">{t('budget.alloc.pickMore', { n: PICK_LIMIT })}</p>}
      </div>
    </Dialog>
  );
}

export function AllocationTab({ year, items, hospitals, hospitalIds, itemId, onOpen }: {
  year: number;
  /** Yılın bütün kalemleri (iki tür). */
  items: readonly BudgetItem[];
  hospitals: readonly HospitalRef[];
  hospitalIds: readonly Id[];
  /** URL'deki `kalem`: açık editör. */
  itemId: Id | null;
  /** Editörü aç (kimlik) ya da kapat (null; adresten `kalem` kalkar, geçmişe eklenmez). */
  onOpen: (id: Id | null) => void;
}) {
  const { isAdmin } = useSession();
  const [pickOpen, setPickOpen] = useState(false);
  const names = useMemo(() => new Map(hospitals.map((h) => [h.id, h.name])), [hospitals]);
  const hospitalName = (id: Id) => names.get(id) ?? t('budget.panel.unknownHospital');
  const all = useMemo(() => allocationList(items, []), [items]);
  const list = useMemo(() => allocationList(items, hospitalIds), [items, hospitalIds]);
  const allocated = useMemo(() => allocatedTotal(items, false), [items]);
  const summary = useMemo(() => flowSummary(items, hospitals), [items, hospitals]);

  const open = itemId ? items.find((i) => i.id === itemId) ?? null : null;
  const editable = open && open.amountSource !== 'excluded' ? open : null;
  const note = itemId && !editable ? (open ? t('budget.alloc.excludedItem') : t('budget.alloc.unknownItem')) : null;

  return (
    <div className="alloc-tab">
      <div className="alloc-tab__head">
        <h2 className="alloc-tab__title">{t('budget.alloc.title')}</h2>
        {isAdmin && (
          <button type="button" className="button button--primary button--sm" onClick={() => setPickOpen(true)}>
            <Icon name="plus" size={16} />{t('budget.alloc.add')}
          </button>
        )}
      </div>

      {note && (
        <div className="notice" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{note}</p>
          <button type="button" className="button button--ghost button--sm" onClick={() => onOpen(null)}>{t('budget.alloc.dismiss')}</button>
        </div>
      )}

      {all.length === 0 ? (
        <Empty
          title={isAdmin ? t('budget.alloc.none') : t('budget.alloc.noneUser')}
          action={isAdmin ? <button type="button" className="button button--primary" onClick={() => setPickOpen(true)}>{t('budget.alloc.add')}</button> : undefined}
        />
      ) : (
        <>
          <section className="alloc-tab__section" aria-labelledby="alloc-summary-title">
            <h3 id="alloc-summary-title" className="budget-panel-section__title">{t('budget.alloc.summary')}</h3>
            <p className="field-hint">{t('budget.alloc.summaryHint')}</p>
            <p className="alloc-tab__total" role="status">
              <span className="budget-summary__label">{t('budget.alloc.allocatedTotal')}</span>
              <strong title={fmt.money(allocated)}>{fmt.money(allocated)}</strong>
              <span className="budget-muted">{t('budget.alloc.allocatedTotalNote', { n: fmt.count(all.length) })}</span>
            </p>
            <TableWrap label={t('budget.alloc.summaryLabel')}>
              <table className="table" aria-label={t('budget.alloc.summaryLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('budget.col.hospital')}</th>
                    <th scope="col" className="num">{t('budget.alloc.col.direct')}</th>
                    <th scope="col" className="num">{t('budget.alloc.col.incoming')}</th>
                    <th scope="col" className="num">{t('budget.alloc.col.outgoing')}</th>
                    <th scope="col" className="num">{t('budget.alloc.col.after')}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.name || hospitalName(r.id)}</th>
                      <td className="num">{fmt.money(r.direct)}</td>
                      <td className="num">{r.incoming > 0 ? `+${fmt.money(r.incoming)}` : fmt.money(0)}</td>
                      <td className="num">{r.outgoing > 0 ? `−${fmt.money(r.outgoing)}` : fmt.money(0)}</td>
                      <td className="num"><strong>{fmt.money(r.after)}</strong></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="list-total">
                    <th scope="row">{t('budget.alloc.total')}</th>
                    <td className="num">{fmt.money(summary.total.direct)}</td>
                    <td className="num">{fmt.money(summary.total.incoming)}</td>
                    <td className="num">{fmt.money(summary.total.outgoing)}</td>
                    <td className="num">{fmt.money(summary.total.after)}</td>
                  </tr>
                </tfoot>
              </table>
            </TableWrap>
          </section>

          <section className="alloc-tab__section" aria-labelledby="alloc-list-title">
            <h3 id="alloc-list-title" className="budget-panel-section__title">
              {t('budget.alloc.listLabel')} <span className="list-group__count">{t('budget.count', { n: fmt.count(list.length) })}</span>
            </h3>
            {list.length === 0 ? (
              <Empty compact title={t('budget.alloc.noMatch')} />
            ) : (
              <TableWrap label={t('budget.alloc.listLabel')}>
                <table className="table budget-table" aria-label={t('budget.alloc.listLabel')}>
                  <thead>
                    <tr>
                      <th scope="col">{t('budget.col.name')}</th>
                      <th scope="col">{t('budget.alloc.col.source')}</th>
                      <th scope="col" className="num">{t('budget.alloc.col.annual')}</th>
                      <th scope="col">{t('budget.alloc.col.targets')}</th>
                      <th scope="col">{t('budget.alloc.col.kind')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((i) => (
                      <tr key={i.id}>
                        <th scope="row" className="budget-table__name">
                          <button type="button" className="pano-link" onClick={() => onOpen(i.id)} aria-label={t('budget.alloc.open', { name: i.name })}>
                            {i.name}
                          </button>
                        </th>
                        <td className="list-wrap">{hospitalName(i.hospitalId)}</td>
                        <td className="num"><span title={fmt.money(annual(i.monthly))}>{fmt.moneyWhole(annual(i.monthly))}</span></td>
                        <td>
                          <span className="budget-badges">
                            {(i.allocation ?? []).map((a) => (
                              <span key={a.hospitalId} className="budget-badge">
                                {t('budget.alloc.badge', { hospital: hospitalName(a.hospitalId), pct: fmt.pct(a.bp) })}
                              </span>
                            ))}
                          </span>
                        </td>
                        <td>{t(`budget.tab.${i.kind}`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </section>
        </>
      )}

      {isAdmin && (
        <ItemPicker
          open={pickOpen}
          items={items}
          hospitalName={hospitalName}
          onClose={() => setPickOpen(false)}
          onPick={(id) => { setPickOpen(false); onOpen(id); }}
        />
      )}
      <AllocationEditor item={editable} items={items} year={year} hospitals={hospitals} admin={isAdmin} onClose={() => onOpen(null)} />
    </div>
  );
}
