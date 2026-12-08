// Şemada kullanılan bordro yılı: İstanbul saatine göre bu yıl; yoksa bu yıldan önceki en son yıl; o da yoksa null
// (ekran uyarı gösterir, maliyetler "—").
import type { PayrollParams } from '@os/cost';

const yearFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Istanbul', year: 'numeric' });

export function istanbulYear(now: Date = new Date()): number {
  return Number(yearFmt.format(now));
}

/** `revision`: satır sürümü (sunucu her kayıtta artırır; PUT `x-params-revision` ile gönderilir, eskiyse 409). */
export interface ParamsRow { year: number; revision?: number; params: PayrollParams }

export function pickPayrollParams(rows: readonly ParamsRow[], now: Date = new Date()): ParamsRow | null {
  const y = istanbulYear(now);
  let best: ParamsRow | null = null;
  for (const r of rows) {
    if (r.year > y) continue;
    if (!best || r.year > best.year) best = r;
  }
  return best;
}
