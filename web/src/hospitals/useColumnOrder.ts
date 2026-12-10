// Hastane sütun sırasının kaydı (yönetici; canlı ana veri, dağıtıcı işareti gibi: senaryo açıkken de). İyimser: yeni
// sıra hemen `pending` olur (pano onunla çizilir), sonra `PUT /api/hospitals/order { ids }` gider (sunucuda oturum +
// admin + CSRF + Zod + tek transaction + denetim `hospital.reorder`). Peş peşe taşımalar sırayla gönderilir; hepsi
// bitince canlı yapı yeniden çekilir ve iyimser sıra bırakılır (bütün ekranlar sunucudaki sırayı görür). Biri başarısız
// olursa kuyruktaki sonrakiler gönderilmez, iyimser sıra bırakılır (sunucudaki sıraya döner) ve neden bildirilir.
import type { Id } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { api, describeError } from '../api.ts';
import { useToast } from '../components/Toast.tsx';
import { t } from '../i18n/tr.ts';
import { keys } from '../scenario/data.ts';

export function useColumnOrder(): { pending: readonly Id[] | null; save: (ids: readonly Id[]) => void } {
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<readonly Id[] | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const failed = useRef(false);

  const save = useCallback((ids: readonly Id[]) => {
    setPending(ids);
    inflight.current += 1;
    queue.current = queue.current
      .then(async () => {
        if (failed.current) return;
        try {
          await api.send('PUT', '/api/hospitals/order', { ids });
        } catch (e) {
          failed.current = true;
          toast.show(t('hospitals.orderFailed', { reason: describeError(e) }), 'error');
        }
      })
      .then(async () => {
        inflight.current -= 1;
        if (inflight.current > 0) return;
        await qc.invalidateQueries({ queryKey: keys.org }).catch(() => undefined);
        failed.current = false;
        // Bu arada yeni bir taşıma başladıysa onun iyimser sırası korunur
        if (inflight.current === 0) setPending(null);
      });
  }, [qc, toast]);

  return { pending, save };
}
