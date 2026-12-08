// Dağıtım dosyası (/api/excel/allocation) ekranla aynı kapsamı ister: kaynak, departman, birim, senaryo (yalnız kimlikler;
// tutar asla). Dosyanın hesaplayamadığı tek fark canlıdaki "Artışlı görünüm"dür (sunucu canlıyı onaylanmış maliyetle
// yazar): o zaman Task 12 deseni — etiket "(artışsız)", görünür not, bildirim eki. Arşivlenmiş senaryo dışa aktarılamaz.
import type { TrKey } from '../i18n/tr.ts';
import type { AllocationScope } from './model.ts';

export function allocationExportQuery(sourceId: string, scope: AllocationScope, scenarioId: string | null): string {
  const q = new URLSearchParams({ hospitalId: sourceId });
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

export function allocationExport(o: { liveRaise: boolean; scenario: 'none' | 'draft' | 'approved' | 'archived' }): AllocationExport {
  if (o.scenario === 'archived') return { label: 'allocation.export', notes: ['list.exportArchived'], differs: false, disabled: true };
  if (o.scenario !== 'none') return { label: 'allocation.export', notes: ['list.exportScenario'], differs: false, disabled: false };
  if (o.liveRaise) return { label: 'allocation.exportNoRaiseLabel', notes: ['list.exportNoRaise'], differs: true, disabled: false };
  return { label: 'allocation.export', notes: [], differs: false, disabled: false };
}
