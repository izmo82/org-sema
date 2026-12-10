import { mulRate } from '@os/cost';
import { splitByBp } from '../costs.ts';
import type { AmountSource, Currency, FxTable, ManualAmount, SourceRow } from './types.ts';

const MONTHS = 12;
const ZEROS = (): number[] => Array.from({ length: MONTHS }, () => 0);

/** Fiyat × adet → sent/kuruş; ikili kayan nokta artığı 15 anlamlı basamakla yutulur. */
export function toCents(price: number, qty: number): number {
  return Math.round(Number((price * qty * 100).toPrecision(15)));
}

/** Para biriminin 12 aylık kurunun hepsi var mı (TRY her zaman; diğerleri yalnız 12 kur da > 0 ise). */
export function hasRate(fx: FxTable, cur: Currency): boolean {
  if (cur === 'TRY') return true;
  const r = fx[cur];
  return r.length === MONTHS && r.every((x) => x > 0);
}

export function annual(m: readonly number[]): number {
  return m.reduce((a, b) => a + b, 0);
}

function toTl(orig: readonly number[], currency: Currency, fx: FxTable): number[] {
  const rates = fx[currency];
  return orig.map((o, i) => {
    const rate = rates[i] ?? 0;
    // Kur yok (sıfır nöbetçi): tutar sessizce 0 TL olmasın.
    if (o !== 0 && rate <= 0) throw new Error('noFx');
    return mulRate(o, rate);
  });
}

/** Satırın hesaplanan aylık tutarı: orijinal para biriminde (sent) ve o ayın kuruyla TL (kuruş). */
export function computeMonthly(row: SourceRow, fx: FxTable): { orig: number[]; tl: number[] } {
  const orig = Array.from({ length: MONTHS }, (_, i) => toCents(row.price[i] ?? 0, row.qty[i] ?? 0));
  return { orig, tl: toTl(orig, row.currency, fx) };
}

/** Elle girilen yıllık tutar: tek ay ya da 12 aya eşit bölünmüş. */
export function manualMonthly(m: ManualAmount, fx: FxTable): { orig: number[]; tl: number[] } {
  let orig: number[];
  if (m.month === 'even') {
    orig = splitByBp(m.annualOrig, Array.from({ length: MONTHS }, () => 1));
  } else {
    orig = ZEROS();
    orig[m.month - 1] = m.annualOrig;
  }
  return { orig, tl: toTl(orig, m.currency, fx) };
}

/** Kararın kaynağına göre geçerli aylık TL; excluded 12 sıfır. Kaynak değeri yoksa (null) sıfır. */
export function effectiveMonthly(
  src: AmountSource, computed: number[], excel: number[] | null, manual: number[] | null,
): number[] {
  switch (src) {
    case 'computed': return [...computed];
    case 'excel': return excel ? [...excel] : ZEROS();
    case 'manual': return manual ? [...manual] : ZEROS();
    case 'excluded': return ZEROS();
  }
}

const DISCREPANCY_PCT_DEN = 100; // %1
const DISCREPANCY_FLOOR = 100_000; // 1.000 ₺ (kuruş)

/** Hesap ile Excel yıllık TL farkı: |fark| > excel × %1 VE > 1.000 ₺ ise sorulur. */
export function discrepancy(computedAnnual: number, excelAnnual: number | null): 'none' | 'excelEmpty' | 'ask' {
  if (excelAnnual === null) return 'excelEmpty';
  const diff = Math.abs(computedAnnual - excelAnnual);
  return diff * DISCREPANCY_PCT_DEN > Math.abs(excelAnnual) && diff > DISCREPANCY_FLOOR ? 'ask' : 'none';
}

/** Kaynak imzası: para birimi, fiyat ve adet. Kur ve firma yok (planlama kararı 12). */
export function sourceSignature(row: SourceRow): string {
  return `${row.currency}|${row.price.join(',')}|${row.qty.join(',')}`;
}

/** Para birimi metni → kod; boş/TL/TRY → TRY, yaygın yazım hatası GPB → GBP, tanınmayan → null. */
export function normalizeCurrency(raw: string | null): Currency | null {
  const s = (raw ?? '').trim().toUpperCase();
  if (s === '' || s === 'TL' || s === 'TRY') return 'TRY';
  if (s === 'USD') return 'USD';
  if (s === 'EUR') return 'EUR';
  if (s === 'GBP' || s === 'GPB') return 'GBP';
  return null;
}
