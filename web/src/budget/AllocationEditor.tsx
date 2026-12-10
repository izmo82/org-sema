// Dağıtım editörü (tasarım 12.4): bir kalemi hastanelere yüzdeyle paylaştırır. Hastane başına dahil kutusu ve yüzde alanı
// (en çok iki ondalık; parsePercentTR → baz puan); her yazışta hastane payı TL (splitByBp, kuruş tam) ve kaydetmeden
// önce → sonra hastane toplamları (hospitalFlows). Kaydet yalnız toplam tam %100 ve her alan geçerliyken açık (neden
// yazılı). "Eşit böl" dahil edilen hastaneler arasında. Kaynak hastane de pay alabilir. Yönetici "Dağıtımı kaldır" der.
// Kullanıcı rolü salt okunur görünüm alır: alan, Kaydet, Eşit böl ve Kaldır çizilmez. Yazma: useBudgetWrites (CSRF,
// `err.<kod>`, ['budget', yıl] geçersiz kılma); tutar URL'ye, depoya ya da iletiye yazılmaz. Dialog: odak hapsi ve Esc.
import { annual, type BudgetItem, type Hospital, type Id } from '@os/domain';
import { useId, useMemo, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { Checkbox, TableWrap, Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { bpText, draftShares, evenShares, previewFlows, sameShares, shareAmounts, type Share } from './allocationModel.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

type HospitalRef = Pick<Hospital, 'id' | 'name'>;

/** Düzenleyicinin ilk taslağı: kayıtlı dağıtım; yoksa kaynak hastane %100 (kayıtlıyla aynı olduğundan Kaydet kapalı). */
function initialDraft(item: BudgetItem): { picked: Set<Id>; text: Record<Id, string> } {
  const shares: Share[] = item.allocation ?? [{ hospitalId: item.hospitalId, bp: 10000 }];
  return {
    picked: new Set(shares.map((s) => s.hospitalId)),
    text: Object.fromEntries(shares.map((s) => [s.hospitalId, bpText(s.bp)])),
  };
}

function Body({ item, items, year, hospitals, admin, onClose }: {
  item: BudgetItem;
  items: readonly BudgetItem[];
  year: number;
  hospitals: readonly HospitalRef[];
  admin: boolean;
  onClose: () => void;
}) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const init = useMemo(() => initialDraft(item), [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<ReadonlySet<Id>>(init.picked);
  const [text, setText] = useState<Record<Id, string>>(init.text);

  // Sunulan hastaneler: kurum listesi (Teknopark dahil); kayıtlı hedef ya da kaynak listede yoksa sona eklenir
  const rows = useMemo<HospitalRef[]>(() => {
    const known = new Set(hospitals.map((h) => h.id));
    const extra = [item.hospitalId, ...(item.allocation ?? []).map((a) => a.hospitalId)]
      .filter((id, i, a) => !known.has(id) && a.indexOf(id) === i)
      .map((id) => ({ id, name: t('budget.panel.unknownHospital') }));
    return [...hospitals, ...extra];
  }, [hospitals, item.hospitalId, item.allocation]);
  const nameOf = (id: Id) => rows.find((h) => h.id === id)?.name ?? t('budget.panel.unknownHospital');

  const total = annual(item.monthly);
  const current: Share[] = item.allocation ?? [];
  const input = useMemo(() => Object.fromEntries(rows.filter((h) => picked.has(h.id)).map((h) => [h.id, text[h.id] ?? ''])), [rows, picked, text]);
  const draft = useMemo(() => draftShares(input), [input]);
  const amounts = useMemo(() => shareAmounts(item.monthly, draft.shares), [item.monthly, draft.shares]);
  const hospitalIds = useMemo(() => rows.map((h) => h.id), [rows]);
  const preview = useMemo(
    () => (draft.valid ? previewFlows(items, item.id, draft.shares, hospitalIds) : null),
    [draft.valid, draft.shares, items, item.id, hospitalIds],
  );

  // "Kayıtlı dağıtımla aynı": dağıtımsız kalemde yalnız kaynak %100 de değişiklik sayılmaz
  const baseline: Share[] = item.allocation ?? [{ hospitalId: item.hospitalId, bp: 10000 }];
  const same = draft.valid && sameShares(draft.shares, baseline);
  const reason = Object.keys(draft.errors).length > 0 ? t('budget.alloc.editor.blockedInvalid')
    : draft.sumBp !== 10000 ? t('budget.alloc.editor.blockedSum', { total: fmt.pct(draft.sumBp) })
      : same ? t('budget.alloc.editor.blockedSame') : null;
  const diffBp = draft.sumBp - 10000;
  const status = draft.sumBp === 10000 ? t('budget.alloc.editor.ok')
    : diffBp < 0 ? t('budget.alloc.editor.under', { pct: fmt.pct(-diffBp) }) : t('budget.alloc.editor.over', { pct: fmt.pct(diffBp) });
  const statusTone = draft.sumBp === 10000 ? 'ok' : diffBp < 0 ? 'under' : 'over';

  const pickedIds = rows.filter((h) => picked.has(h.id)).map((h) => h.id);
  const canSplit = pickedIds.length >= 2;
  const toggle = (id: Id, on: boolean) => {
    setPicked((cur) => {
      const n = new Set(cur);
      if (on) n.add(id); else n.delete(id);
      return n;
    });
    if (!on) setText((cur) => ({ ...cur, [id]: '' }));
  };
  const split = () => {
    if (!canSplit) return;
    setText((cur) => ({ ...cur, ...Object.fromEntries(evenShares(pickedIds).map((s) => [s.hospitalId, bpText(s.bp)])) }));
  };
  const save = async () => {
    if (reason || w.busy) return;
    if (await w.setAllocation(item.id, draft.shares)) onClose();
  };
  const remove = async () => {
    if (w.busy) return;
    if (await w.clearAllocation(item.id)) onClose();
  };

  // ---- salt okunur görünüm (kullanıcı rolü) ----
  if (!admin) {
    return (
      <div className="alloc-ed">
        <p className="alloc-ed__amount">{t('budget.alloc.editor.amount', { amount: fmt.money(total) })}</p>
        {current.length === 0 ? (
          <p className="field-hint">{t('budget.alloc.editor.noShares')}</p>
        ) : (() => {
          const view = shareAmounts(item.monthly, current);
          return (
            <TableWrap label={t('budget.alloc.editor.sharesLabel')}>
              <table className="table" aria-label={t('budget.alloc.editor.sharesLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('budget.alloc.editor.col.hospital')}</th>
                    <th scope="col" className="num">{t('budget.alloc.editor.col.pct')}</th>
                    <th scope="col" className="num">{t('budget.alloc.editor.col.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {current.map((s) => (
                    <tr key={s.hospitalId}>
                      <th scope="row">{nameOf(s.hospitalId)}</th>
                      <td className="num">{fmt.pct(s.bp)}</td>
                      <td className="num">{fmt.money(view.amounts.get(s.hospitalId) ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          );
        })()}
      </div>
    );
  }

  // ---- önizleme satırları: payı olan, kaynak ya da toplamı değişen hastaneler ----
  const previewRows = preview
    ? rows
      .map((h) => ({ id: h.id, name: h.name, before: preview.before.get(h.id) ?? 0, after: preview.after.get(h.id) ?? 0 }))
      .filter((r) => r.before !== r.after || r.id === item.hospitalId || draft.shares.some((s) => s.hospitalId === r.id))
    : [];
  const reasonId = `${uid}-reason`;

  return (
    <form className="alloc-ed" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="field-hint">{t('budget.alloc.editor.intro')}</p>
      <p className="alloc-ed__amount">{t('budget.alloc.editor.amount', { amount: fmt.money(total) })}</p>

      <ul className="alloc-ed__rows">
        {rows.map((h) => {
          const on = picked.has(h.id);
          const fieldId = `${uid}-${h.id}`;
          const errId = `${fieldId}-err`;
          const invalid = on && draft.errors[h.id] === 'invalid';
          const share = amounts.amounts.get(h.id);
          return (
            <li key={h.id} className="alloc-ed__row">
              <Checkbox
                checked={on}
                onChange={(e) => toggle(h.id, e.target.checked)}
                aria-label={t('budget.alloc.editor.include', { hospital: h.name })}
                label={(
                  <span className="alloc-ed__name">
                    {h.name}
                    {h.id === item.hospitalId && <Tag>{t('budget.alloc.editor.source')}</Tag>}
                  </span>
                )}
              />
              <span className="alloc-ed__field">
                <input
                  id={fieldId}
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={!on}
                  value={on ? text[h.id] ?? '' : ''}
                  aria-label={t('budget.alloc.editor.field', { hospital: h.name })}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? errId : undefined}
                  onChange={(e) => setText((cur) => ({ ...cur, [h.id]: e.target.value }))}
                />
                <span className="alloc-ed__unit" aria-hidden="true">%</span>
              </span>
              <span className="alloc-ed__share num" aria-live="off">
                {on && share !== undefined ? fmt.money(share) : '—'}
              </span>
              {invalid && <p id={errId} className="field-error alloc-ed__error">{t('budget.alloc.editor.invalid')}</p>}
            </li>
          );
        })}
      </ul>

      <div className={`alloc-ed__total alloc-ed__total--${statusTone}`}>
        <span className="alloc-ed__total-label">{t('budget.alloc.editor.total')}</span>
        <span className="alloc-ed__total-value num">{fmt.pct(draft.sumBp)}</span>
        <span className="alloc-ed__status" role="status">
          <Icon name={statusTone === 'ok' ? 'check' : 'alert'} size={14} />
          {status}
        </span>
        {amounts.rest !== null && amounts.rest > 0 && (
          <span className="alloc-ed__rest">{t('budget.alloc.editor.rest')}: <span className="num">{fmt.money(amounts.rest)}</span></span>
        )}
      </div>

      <div className="alloc-ed__split">
        <button type="button" className="button button--secondary button--sm" aria-disabled={canSplit ? undefined : true} aria-describedby={`${uid}-split`} onClick={split}>
          {t('budget.alloc.editor.split')}
        </button>
        <p id={`${uid}-split`} className="field-hint">{canSplit ? t('budget.alloc.editor.splitHint') : t('budget.alloc.editor.splitBlocked')}</p>
      </div>

      <section className="alloc-ed__preview" aria-labelledby={`${uid}-pv`}>
        <h3 id={`${uid}-pv`} className="budget-panel-section__title">{t('budget.alloc.editor.preview')}</h3>
        {preview ? (
          <TableWrap label={t('budget.alloc.editor.previewLabel')}>
            <table className="table" aria-label={t('budget.alloc.editor.previewLabel')}>
              <thead>
                <tr>
                  <th scope="col">{t('budget.alloc.editor.col.hospital')}</th>
                  <th scope="col" className="num">{t('budget.alloc.editor.col.before')}</th>
                  <th scope="col" className="num">{t('budget.alloc.editor.col.after')}</th>
                  <th scope="col" className="num">{t('budget.alloc.editor.col.diff')}</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.name}</th>
                    <td className="num">{fmt.money(r.before)}</td>
                    <td className="num">{fmt.money(r.after)}</td>
                    <td className="num">{r.after - r.before > 0 ? '+' : ''}{fmt.money(r.after - r.before)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <p className="field-hint">{t('budget.alloc.editor.previewWait')}</p>
        )}
      </section>

      {w.error && <p className="field-error" role="alert">{w.error}</p>}

      <div className="alloc-ed__actions">
        {item.allocation && (
          <div className="alloc-ed__remove">
            <button type="button" className="button button--ghost button--sm" disabled={w.busy} onClick={() => { void remove(); }}>
              <Icon name="trash" size={16} />{t('budget.alloc.editor.remove')}
            </button>
            <p className="field-hint">{t('budget.alloc.editor.removeNote')}</p>
          </div>
        )}
        <div className="alloc-ed__buttons">
          {reason && <p id={reasonId} className="effort__reason">{reason}</p>}
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button
            type="submit"
            className="button button--primary"
            disabled={w.busy}
            aria-disabled={reason ? true : undefined}
            aria-describedby={reason ? reasonId : undefined}
          >
            {w.busy ? t('budget.alloc.editor.saving') : t('action.save')}
          </button>
        </div>
      </div>
    </form>
  );
}

export function AllocationEditor({ item, items, year, hospitals, admin, onClose }: {
  /** Düzenlenen kalem; null iken kapalı. */
  item: BudgetItem | null;
  /** Yılın bütün kalemleri (önizleme hastane toplamları için). */
  items: readonly BudgetItem[];
  year: number;
  hospitals: readonly HospitalRef[];
  admin: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      size="lg"
      title={item ? t(admin ? 'budget.alloc.editor.title' : 'budget.alloc.editor.viewTitle', { name: item.name }) : ''}
    >
      {item && <Body key={item.id} item={item} items={items} year={year} hospitals={hospitals} admin={admin} onClose={onClose} />}
    </Dialog>
  );
}
