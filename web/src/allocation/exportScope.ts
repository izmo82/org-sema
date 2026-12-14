// Dağıtım dosyası (/api/excel/allocation) ekranla aynı kapsamı ister: kaynak, departman, birim, senaryo (yalnız kimlikler;
// tutar asla). Notlar personel listesiyle ortak (exportDisclosure): canlıda artışlı görünüm — etiket "(artışsız)",
// görünür not, bildirim eki; onaylanmış senaryo — ekran = dosya (canlı durum, senaryonun yılı ve artışı), not yalnız
// açıklamada (anlamı sayfa bildirimi taşır); arşivlenmiş — kapalı.
import { exportDisclosure, type ExportSide } from '../exportDisclosure.ts';
import type { TrKey } from '../i18n/tr.ts';
import type { AllocationScope } from './model.ts';

/** Kaynak bir kimlik ya da liste (çoklu kaynak, 2026-12-14: hospitalId tekrarlanır). */
export function allocationExportQuery(sourceIds: string | readonly string[], scope: AllocationScope, scenarioId: string | null): string {
  const q = new URLSearchParams();
  for (const id of typeof sourceIds === 'string' ? [sourceIds] : sourceIds) q.append('hospitalId', id);
  if (scope.departmentId !== null) q.set('departmentId', scope.departmentId);
  if (scope.unitId !== null) q.set('unitId', scope.unitId);
  if (scenarioId !== null) q.set('scenarioId', scenarioId);
  return q.toString();
}

export interface AllocationExport {
  label: TrKey;
  notes: TrKey[];
  /** Ekrandaki tutarlar dosyadakinden farklı (canlı artışlı görünüm): not görünür, bildirim söyler. */
  differs: boolean;
  disabled: boolean;
}

export function allocationExport(o: { liveRaise: boolean; scenario: ExportSide }): AllocationExport {
  const d = exportDisclosure(o);
  return { label: d.raiseDiffers ? 'allocation.exportNoRaiseLabel' : 'allocation.export', notes: d.notes, differs: d.raiseDiffers, disabled: d.disabled };
}
