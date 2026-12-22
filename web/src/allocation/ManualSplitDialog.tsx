// Elle dağıtım penceresi (2026-12-22): dağıtıcının ARGE dışı dağıtılanının hedef payları. Yönetici taslak senaryoda
// düzenler (Kaydet → setManualSplit işlemi); diğer durumlarda salt okunur ayrıntı.
import { activeManualSplit, distributionOf, type Id, type OpBody } from '@os/domain';
import { useId, useMemo, useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { Side } from '../scenario/data.ts';
import { setSplitText, splitAmounts, splitForm, splitStatus, toSplit } from './manualSplit.ts';

const EMPTY = new Map();

/**
 * Açıkken `open`; kapanınca bileşen sökülmeden `open={false}` verilir ki Dialog odağı açan düğmeye döndürsün (son inceleme).
 * Her açılışta taze form için çağıran `key` değiştirir.
 */
export function ManualSplitDialog({ open, side, distributorId, readOnly, onSave, onClose }: {
  open: boolean;
  side: Side;
  distributorId: Id;
  readOnly: boolean;
  /** Senaryoya işlem ekler; başarılıysa true. Salt okunurda verilmez. */
  onSave?: (body: OpBody) => Promise<boolean>;
  onClose: () => void;
}) {
  const costs = side.costs ?? EMPTY;
  const hospital = side.state.hospitals.find((h) => h.id === distributorId);
  const [initial] = useState(() => splitForm(side.state, costs, distributorId));
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const rd = useMemo(() => distributionOf(side.state, costs, distributorId).rd, [side.state, costs, distributorId]);
  const hasRule = activeManualSplit(side.state, distributorId) !== null;
  const status = splitStatus(rows);
  const amounts = splitAmounts(rows, initial);
  const shown = readOnly ? rows.map((r, i) => ({ r, a: amounts[i]! })).filter(({ r }) => (r.bp ?? 0) > 0) : rows.map((r, i) => ({ r, a: amounts[i]! }));
  const pct = (bp: number) => fmt.pct(Math.abs(bp)).replace(/^%/, '');

  const save = async (body: OpBody) => {
    if (!onSave || busy) return;
    setBusy(true);
    const ok = await onSave(body);
    setBusy(false);
    if (ok) onClose();
  };

  const actions = readOnly ? (
    <button type="button" className="button button--ghost" onClick={onClose}>{t('action.close')}</button>
  ) : (
    <>
      {hasRule && (
        <button type="button" className="button button--ghost split-dialog__auto" disabled={busy} onClick={() => void save({ kind: 'setManualSplit', hospitalId: distributorId, split: null })}>
          {t('split.auto')}
        </button>
      )}
      <button type="button" className="button button--ghost" onClick={onClose}>{t('split.cancel')}</button>
      <button type="submit" form={formId} className="button button--primary" disabled={!status.valid || busy}>{t('split.save')}</button>
    </>
  );

  return (
    <Dialog open={open} onClose={onClose} title={t('split.dialogTitle', { name: hospital?.name ?? '' })} actions={actions} size="md">
      <form
        id={formId}
        className="split-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (status.valid) void save({ kind: 'setManualSplit', hospitalId: distributorId, split: toSplit(rows) });
        }}
      >
        {rd > 0 && <p className="split-dialog__note">{t('split.rdIncluded', { amount: fmt.moneyWhole(rd) })}</p>}
        <div className="table-scroll">
          <table className="table density-compact split-dialog__table">
            <thead>
              <tr>
                <th scope="col">{t('split.colHospital')}</th>
                <th scope="col" className="num">{t('split.colAmount')}</th>
                <th scope="col" className="num">{t('split.colShare')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ r, a }) => (
                <tr key={r.hospital.id}>
                  <th scope="row">{r.hospital.name}</th>
                  <td className="num" title={fmt.money(a)}>{fmt.moneyWhole(a)}</td>
                  <td className="num">
                    {readOnly ? fmt.pct(r.bp ?? 0) : (
                      <input
                        className="input input--sm num split-dialog__input"
                        inputMode="decimal"
                        aria-label={t('split.shareLabel', { name: r.hospital.name })}
                        aria-invalid={r.bp === null || undefined}
                        value={r.text}
                        onChange={(e) => setRows((x) => setSplitText(x, r.hospital.id, e.target.value))}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!readOnly && (
          <p className={status.valid ? 'split-dialog__total' : 'split-dialog__total is-off'} role="status" aria-live="polite">
            {t('split.total', { pct: pct(status.sumBp) })}
            {status.diffBp < 0 && <> · {t('split.missing', { pct: pct(status.diffBp) })}</>}
            {status.diffBp > 0 && <> · {t('split.over', { pct: pct(status.diffBp) })}</>}
          </p>
        )}
      </form>
    </Dialog>
  );
}
