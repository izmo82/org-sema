// "Maliyeti sıfırla" parçaları (Hastane özeti efor tablosu ve Hastane kadroları kartı ortak): onay kutusu (yalnız yönetici +
// açık senaryo; çağıran karar verir), "Çıkış (senaryo)" rozeti (kutu olmayan kullanıcı da görür) ve özgün tutar notu.
// Tutar yalnız ekranda, fmt ile; URL'ye, depoya ya da günlüğe yazılmaz.
import type { Person } from '@os/domain';
import { useCallback } from 'react';
import { Checkbox } from '../components/Data.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { costZeroEdit } from './costZero.ts';
import { useScenario } from './ScenarioContext.tsx';

export function CostZeroBox({ name, checked, onChange, disabled }: { name: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <Checkbox
      className="costzero-box"
      label={t('costZero.label')}
      checked={checked}
      disabled={disabled}
      aria-label={t('costZero.labelFor', { name })}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

export function CostZeroBadge() {
  return <span className="costzero-badge" title={t('costZero.badgeHint')}>{t('costZero.badge')}</span>;
}

/** Özgün tutar notu ("₺1.234 sıfırlandı"); kişinin maliyet hücresi/satırı 0 gösterir. */
export function CostZeroWas({ annual }: { annual: number }) {
  return <span className="costzero-was">{t('costZero.was', { amount: fmt.moneyWhole(annual) })}</span>;
}

/** Kutudan senaryo işlemi: işaretle -> setCostZero; işareti kaldır -> yalnız bayraklıysa (bkz. costZeroEdit). */
export function useCostZeroToggle(): (person: Person, want: boolean) => Promise<boolean> {
  const sc = useScenario();
  const { ops, addOp, removeOp } = sc;
  return useCallback(async (person, want) => {
    const edit = costZeroEdit(ops, person.id, Boolean(person.costZeroed), want);
    if (!edit) return false;
    return edit.kind === 'add' ? addOp(edit.body) : removeOp(edit.opId);
  }, [ops, addOp, removeOp]);
}
