// "Manuel dağıtım uygulandı" etiketi (2026-12-22): gösterilen durumda etkin elle dağıtım kuralı varsa görünür; tıklayınca
// kuralın salt okunur ayrıntısı açılır (birden çok dağıtıcıda kuralı olan ilk dağıtıcı).
import { activeManualSplit } from '@os/domain';
import { useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { t } from '../i18n/tr.ts';
import type { Side } from '../scenario/data.ts';
import { ManualSplitDialog } from './ManualSplitDialog.tsx';

export function ManualSplitBadge({ side }: { side: Side | null }) {
  const [open, setOpen] = useState(false);
  const target = side?.state.hospitals.find((h) => activeManualSplit(side.state, h.id) !== null);
  if (!side || !target) return null;
  return (
    <>
      <button type="button" className="tag split-badge" title={t('split.manualBadgeHint')} onClick={() => setOpen(true)}>
        <Icon name="info" size={14} />
        {t('split.manualBadge')}
      </button>
      {open && <ManualSplitDialog side={side} distributorId={target.id} readOnly onClose={() => setOpen(false)} />}
    </>
  );
}
