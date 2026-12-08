// Kapalı (onaylanmış / arşivlenmiş) senaryonun sayfa bildirimi: tek bildirim, tek terim ("canlı veri"). Değişiklik
// listesi olan sayfalar (şema, hastaneler) listenin geçmiş olarak okunduğunu söyler; olmayanlar (liste, dağıtım) salt
// okunur olduğunu ve ekranın Excel ile aynı olduğunu. Onaylı senaryo artışlı ya da başka parametre yılıyla
// maliyetlendiriliyorsa bunu da söyler (görünüm ve dosya senaryonun artışı/yılıyla; data.ts scenarioSide).
import { formatPercentTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { approvedCostDiffers, type ScenarioMeta } from './data.ts';

export type NoticePage = 'history' | 'readOnly';

export function closedNotice(
  meta: Pick<ScenarioMeta, 'status' | 'paramsYear' | 'raisePct'>,
  rows: readonly ParamsRow[] | undefined,
  page: NoticePage,
): string {
  if (meta.status === 'archived') return t('scenario.closed.archived');
  if (meta.status !== 'approved') return '';
  const base = t(page === 'history' ? 'scenario.closed.approved' : 'scenario.closed.approvedReadOnly');
  if (!approvedCostDiffers(rows, meta)) return base;
  return `${base} ${t('scenario.closed.approvedCost', { pct: formatPercentTR(meta.raisePct), year: String(meta.paramsYear) })}`;
}
