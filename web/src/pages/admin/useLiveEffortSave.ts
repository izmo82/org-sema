// Canlı efor ve ARGE kaydı (Kural A, 2026-12-10): birleşik düzenleyicinin (EffortEditor, mode "live") Kaydet'i tek
// `PATCH /api/people/:id { effort, rdBp }` gönderir; başarıda canlı yapı yeniden çekilir (Liste, Hastaneler, Hastane özeti,
// şema aynı anda güncellenir) ve "{ad}: efor ve ARGE kaydedildi." bildirimi çıkar. Hata metni (tutar içermez) düzenleyicide
// gösterilsin diye döner. Hastaneler satır menüsü, Liste ve kişi düzenleme penceresi aynı yolu kullanır.
import type { EffortShare, Id, OrgState } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, describeError } from '../../api.ts';
import { useToast } from '../../components/Toast.tsx';
import { t } from '../../i18n/tr.ts';
import { keys } from '../../scenario/data.ts';

/** Kaydeder; başarıda null, hata olursa Türkçe hata metni. */
export function useLiveEffortSave(live: OrgState | null | undefined): (personId: Id, effort: EffortShare[], rdBp: number) => Promise<string | null> {
  const qc = useQueryClient();
  const toast = useToast();
  return useCallback(async (personId, effort, rdBp) => {
    const p = live?.people.find((x) => x.id === personId);
    try {
      await api.send('PATCH', `/api/people/${encodeURIComponent(personId)}`, { effort, rdBp });
      await qc.invalidateQueries({ queryKey: keys.org });
      if (p) toast.show(t('effort.savedLive', { name: `${p.firstName} ${p.lastName}`.trim() }), 'success');
      return null;
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      return describeError(e);
    }
  }, [live, qc, toast]);
}
