import { roundKurus } from '@os/cost';
import type { Summary } from './rollup.ts';

/** CEO cümlesi verisi: "çalışanların ortalama %X'i ARGE; Y kişi-yıl; yıllık Z ₺". */
export interface RdHeadline {
  /** Ortalama zaman payı (bp): toplam rdBp / kişi sayısı, yuvarlanmış. */
  shareBp: number;
  /** Tam zamanlı eşdeğer (bp; 10000 = 1 kişi-yıl). */
  fteBp: number;
  /** ARGE yıllık maliyeti (kuruş). */
  annual: number;
}

/** Kişi yoksa ya da hiç ARGE payı girilmemişse null (cümle gösterilmez). */
export function rdHeadline(summary: Summary): RdHeadline | null {
  const t = summary.total;
  if (t.headcount === 0 || t.rdBp === 0) return null;
  return { shareBp: roundKurus(t.rdBp / t.headcount), fteBp: t.rdBp, annual: t.rdAnnual };
}
