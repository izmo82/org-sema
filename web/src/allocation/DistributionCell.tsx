// Özet şeridinde dağıtıcı başına hücre (elle dağıtım, 2026-12-22): dağıtılan toplam (ARGE dahil) ve en büyük üç hedef
// payı. Yönetici taslak senaryoda "Düzenle", diğer durumlarda "Ayrıntı" (salt okunur) pencereyi açar.
import type { Id } from '@os/domain';
import { useMemo, useState } from 'react';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useScenario } from '../scenario/ScenarioContext.tsx';
import { useSession } from '../session.tsx';
import { ManualSplitDialog } from './ManualSplitDialog.tsx';
import { distributionCells } from './manualSplit.ts';

export function DistributionCell() {
  const { isAdmin, allDepartments } = useSession();
  const { shown, canEdit, addOp } = useScenario();
  // Kapanınca pencere sökülmez (odak düğmeye dönsün); her açılış yeni anahtarla taze form
  const [dlg, setDlg] = useState<{ id: Id; n: number; open: boolean } | null>(null);
  const openFor = (id: Id) => setDlg((d) => ({ id, n: (d?.n ?? 0) + 1, open: true }));
  const close = () => setDlg((d) => (d ? { ...d, open: false } : d));
  const cells = useMemo(() => (shown?.costs ? distributionCells(shown.state, shown.costs) : []), [shown]);
  if (!shown || cells.length === 0) return null;
  const editable = isAdmin && canEdit;

  return (
    <>
      {cells.map((c) => (
        <div key={c.hospital.id} className="diff-strip__cell split-cell">
          <span className="diff-strip__label">
            {t('split.cellLabel', { name: c.hospital.name })}
            {!allDepartments && <> · {t('split.scoped')}</>}
          </span>
          <span className="diff-strip__values split-cell__values">
            <span className="num diff-strip__after" title={fmt.money(c.distributed)}>{fmt.moneyCompact(c.distributed)}</span>
            <span className="split-cell__shares">
              {c.top.map((x) => (
                <span key={x.hospital.id} className="split-cell__share">
                  <span className="split-cell__name">{x.hospital.code}</span> <span className="num">{fmt.pct(x.bp)}</span>
                </span>
              ))}
              {c.more > 0 && <span className="split-cell__more">{t('split.more', { n: c.more })}</span>}
            </span>
            <button type="button" className="button button--ghost button--sm split-cell__open" onClick={() => openFor(c.hospital.id)}>
              {editable ? t('split.edit') : t('split.details')}
            </button>
          </span>
          {c.rd > 0 && <span className="diff-strip__note">{t('split.rdIncluded', { amount: fmt.moneyCompact(c.rd) })}</span>}
        </div>
      ))}
      {dlg && (
        <ManualSplitDialog
          key={dlg.n}
          open={dlg.open}
          side={shown}
          distributorId={dlg.id}
          readOnly={!editable}
          onSave={editable ? addOp : undefined}
          onClose={close}
        />
      )}
    </>
  );
}
