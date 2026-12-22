// "Manuel dağıtım uygulandı" etiketi (2026-12-22): gösterilen durumda etkin elle dağıtım kuralı varsa görünür; tıklayınca
// kuralın salt okunur ayrıntısı açılır (birden çok dağıtıcıda kuralı olan ilk dağıtıcı).
import { activeManualSplit } from '@os/domain';
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { t } from '../i18n/tr.ts';
import type { Side } from '../scenario/data.ts';
import { ManualSplitDialog } from './ManualSplitDialog.tsx';

export function ManualSplitBadge({ side }: { side: Side | null }) {
  // Kapanınca pencere sökülmez (odak etikete dönsün); her açılış yeni anahtarla taze içerik
  const [dlg, setDlg] = useState({ n: 0, open: false });
  const target = side?.state.hospitals.find((h) => activeManualSplit(side.state, h.id) !== null);
  if (!side || !target) return null;
  return (
    <>
      <button type="button" className="tag split-badge" title={t('split.manualBadgeHint')} onClick={() => setDlg((d) => ({ n: d.n + 1, open: true }))}>
        <Icon name="info" size={14} />
        {t('split.manualBadge')}
      </button>
      {dlg.n > 0 && (
        <ManualSplitDialog key={dlg.n} open={dlg.open} side={side} distributorId={target.id} readOnly onClose={() => setDlg((d) => ({ ...d, open: false }))} />
      )}
    </>
  );
}
