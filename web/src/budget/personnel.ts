// Bütçedeki Personel satırı: bordrolu canlı kadro, istemcide hesaplanır (sunucuya yeni maaş yolu açılmaz). Tutarlar
// kuruş tamsayı; hiçbiri URL'ye, depoya ya da günlüğe yazılmaz.
import type { Id, OrgState, RdHeadline } from '@os/domain';
import { costPeople, rdHeadline, summarize } from '@os/domain';
import type { ParamsRow } from '../chart/payrollYear.ts';

export interface PersonnelRow {
  /** Yıllık maliyet (12 ay, kuruş). */
  annual: number;
  /** ARGE'ye ayrılan yıllık maliyet (kuruş). */
  rdAnnual: number;
  /** Hizmet verilen (efor) hastaneye göre yıllık maliyet; toplamı `annual`. */
  byHospital: Map<Id, number>;
  /** Bütçe yılının parametresi yoksa: hangi yılın parametresi ve hangi artışla tahmin edildi. */
  estimated: { fromYear: number; raisePct: number } | null;
  /** CEO cümlesi verisi (ARGE payı girilmemişse null). */
  headline: RdHeadline | null;
}

/**
 * Bütçe yılının bordro parametresi varsa artışsız hesaplanır. Yoksa bütçe yılından önceki en yakın yılın (yoksa sonraki en erken yılın) parametresi `raisePct` (yüzde)
 * artışıyla kullanılır ve `estimated` dolar. Hiç parametre yoksa null.
 */
export function personnelRow(
  org: OrgState,
  paramsRows: readonly ParamsRow[],
  budgetYear: number,
  raisePct: number,
): PersonnelRow | null {
  const exact = paramsRows.find((r) => r.year === budgetYear);
  // Tam yıl yoksa bütçe yılından önceki en yakın yıl; yalnız önceki yoksa sonraki en erken yıl.
  const earlier = paramsRows.filter((r) => r.year < budgetYear).reduce<ParamsRow | null>((b, r) => (b === null || r.year > b.year ? r : b), null);
  const later = paramsRows.filter((r) => r.year > budgetYear).reduce<ParamsRow | null>((b, r) => (b === null || r.year < b.year ? r : b), null);
  const base = exact ?? earlier ?? later;
  if (!base) return null;
  const costs = costPeople(org, base.params, exact ? undefined : raisePct || undefined);
  const summary = summarize(org, costs);
  const byHospital = new Map<Id, number>();
  for (const [id, e] of summary.byEffortHospital) byHospital.set(id, e.annual);
  return {
    annual: summary.total.annual,
    rdAnnual: summary.total.rdAnnual,
    byHospital,
    estimated: exact ? null : { fromYear: base.year, raisePct },
    headline: rdHeadline(summary),
  };
}
