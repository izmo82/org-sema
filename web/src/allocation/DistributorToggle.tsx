// Dağıtıcı işareti (yalnız yönetici): /dagitim'deki anahtar ve /hastaneler sütun başlığındaki menü aynı akışı kullanır.
// Canlı ana veridir (PATCH /api/hospitals/:id { isDistributor }; sunucuda oturum + admin + CSRF + Zod + denetim).
// Senaryo görünümü canlı yapı + işlemlerdir ve hiçbir işlem hastaneye dokunmaz: kaydedilen işaret canlıda da açık
// senaryoda da hemen görünür. Önce onay istenir; ekrandaki rozet yalnız kaydedilmiş değeri gösterir (iyimser çizim yok):
// kayıt sonrası canlı yapı yeniden çekilir, sonra bildirim çıkar. Hata olursa hiçbir şey değişmemiş olur (önceki
// hâl yerinde kalır), canlı yapı yine de yeniden çekilir ve neden bildirilir.
import type { Hospital, Id } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState, type ReactNode } from 'react';
import { api, describeError } from '../api.ts';
import { Dialog } from '../components/Dialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { useToast } from '../components/Toast.tsx';
import { t } from '../i18n/tr.ts';
import { useSession } from '../session.tsx';
import { keys } from '../scenario/data.ts';

export interface DistributorToggle {
  /** Onay kutusunu açar (yönetici değilse hiçbir şey yapmaz). */
  request: (h: Hospital) => void;
  /** Kaydı süren hastane (anahtar ve menü bu sırada kapalı). */
  pendingId: Id | null;
  dialog: ReactNode;
}

export function useDistributorToggle(): DistributorToggle {
  const { isAdmin } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<{ hospital: Hospital; next: boolean } | null>(null);
  const [pendingId, setPendingId] = useState<Id | null>(null);

  const request = useCallback((h: Hospital) => {
    if (isAdmin) setTarget({ hospital: h, next: !h.isDistributor });
  }, [isAdmin]);

  const confirm = async () => {
    if (!target) return;
    const { hospital, next } = target;
    setPendingId(hospital.id);
    try {
      await api.send('PATCH', `/api/hospitals/${encodeURIComponent(hospital.id)}`, { isDistributor: next });
      // rozet kaydedilen değerle güncellensin diye bildirimden önce canlı yapı yeniden çekilir
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t(next ? 'distributor.marked' : 'distributor.unmarked', { name: hospital.name }), 'success');
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      toast.show(describeError(e), 'error');
    } finally {
      setPendingId(null);
      setTarget(null);
    }
  };

  const busy = target !== null && pendingId === target.hospital.id;
  const close = () => { if (!busy) setTarget(null); };
  const dialog = isAdmin ? (
    <Dialog
      open={target !== null}
      onClose={close}
      size="sm"
      title={t(target?.next === false ? 'distributor.unmarkTitle' : 'distributor.markTitle')}
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={close} disabled={busy}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" onClick={() => { void confirm(); }} disabled={busy} aria-busy={busy || undefined}>
            {busy ? t('distributor.saving') : t(target?.next === false ? 'distributor.confirmUnmark' : 'distributor.confirmMark')}
          </button>
        </>
      )}
    >
      {target && (
        <div className="distributor-confirm">
          <p className="distributor-confirm__q">{t(target.next ? 'distributor.markBody' : 'distributor.unmarkBody', { name: target.hospital.name })}</p>
          <p className="distributor-confirm__note"><Icon name="info" size={16} /><span>{t('distributor.liveNote')}</span></p>
          <p className="distributor-confirm__note"><Icon name="distribute" size={16} /><span>{t('distributor.effectNote')}</span></p>
        </div>
      )}
    </Dialog>
  ) : null;

  return { request, pendingId, dialog };
}
