// Bütçe kalem yazmaları (yalnız Task 7 uçları; CSRF `api.send` içinde). Her başarılı yazmadan sonra ['budget', yıl]
// önbelleği geçersiz kılınır (liste, pano, sürümler yeniden çekilir). Hata metni `err.<kod>` sözlüğünden gelir
// (describeError); tutar hiçbir iletiye yazılmaz. Her bileşen kendi örneğini kullanır: meşgul durumu ve hata ayrı kalır.
import type { Id } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api, describeError } from '../api.ts';
import { useToast } from '../components/Toast.tsx';
import { t, type TrKey } from '../i18n/tr.ts';
import { budgetKeys } from './data.ts';
import { amountBody, savingBody, type AmountChoice, type SavingValue } from './itemModel.ts';
import type { ManualAmount } from '@os/domain';

/** null = Excel değerine dön; undefined = dokunma. */
export interface OverrideFields { tip1?: string | null; tip2?: string | null; vendor?: string | null }

export function useBudgetWrites(year: number) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (call: () => Promise<unknown>, done: TrKey): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await call();
      await qc.invalidateQueries({ queryKey: budgetKeys.year(year) });
      toast.show(t(done), 'success');
      return true;
    } catch (e) {
      setError(describeError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [qc, toast, year]);

  return {
    busy,
    error,
    clearError: useCallback(() => setError(null), []),
    patchItem: (id: Id, body: OverrideFields) => run(() => api.send('PATCH', `/api/budget/items/${id}`, body), 'budget.saved'),
    bulk: (ids: readonly Id[], body: OverrideFields & { saving?: SavingValue }) =>
      run(() => api.send('POST', '/api/budget/items/bulk', { ids, ...body, ...(body.saving ? { saving: savingBody(body.saving) } : {}) }), 'budget.saved'),
    setSaving: (id: Id, v: SavingValue) => run(() => api.send('PUT', `/api/budget/items/${id}/saving`, savingBody(v)), 'budget.saved'),
    clearSaving: (id: Id) => run(() => api.send('DELETE', `/api/budget/items/${id}/saving`), 'budget.saved'),
    setAmount: (id: Id, choice: AmountChoice, manual?: ManualAmount) =>
      run(() => api.send('PUT', `/api/budget/items/${id}/amount`, amountBody(choice, manual)), 'budget.saved'),
    /** PUT /api/budget/items/:id/allocation: hastane payları (bp; toplam tam 10000). Sunucu sürüm istemez. */
    setAllocation: (id: Id, shares: readonly { hospitalId: Id; bp: number }[]) =>
      run(() => api.send('PUT', `/api/budget/items/${id}/allocation`, { shares }), 'budget.saved'),
    clearAllocation: (id: Id) => run(() => api.send('DELETE', `/api/budget/items/${id}/allocation`), 'budget.saved'),
    /** POST /api/budget/:yıl/savings/clear (yalnız yönetici): yılın bütün tasarruf hedefleri. */
    clearAllSavings: () => run(() => api.send('POST', `/api/budget/${year}/savings/clear`), 'budget.saved'),
    /** PUT /api/budget/:yıl/settings (yalnız yönetici): personel tahmininde kullanılan maaş artışı (yüzde, iki ondalık). */
    setRaisePct: (raisePct: number) => run(() => api.send('PUT', `/api/budget/${year}/settings`, { raisePct }), 'budget.saved'),
    alias: (from: readonly string[], to: string) =>
      run(() => api.send('PUT', `/api/budget/${year}/vendors/alias`, { from, to }), 'budget.saved'),
  };
}
