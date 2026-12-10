export type BudgetKind = 'opex' | 'capex';
export type Currency = 'TRY' | 'USD' | 'EUR' | 'GBP';
/** 12 aylık dizi (uzunluk 12). */
export type Months = readonly number[];
/**
 * Para birimi başına 12 aylık `rate_micro` (kur × 1.000.000); TRY her ay 1_000_000.
 * Nöbetçi: dosyada kuru olmayan para biriminin 12 değeri 0'dır (`hasRate` false); böyle bir kurla sıfırdan farklı tutar
 * çevirmek `Error('noFx')` atar.
 */
export type FxTable = Record<Currency, number[]>;
export type AmountSource = 'computed' | 'excel' | 'manual' | 'excluded';

export interface ManualAmount {
  currency: Currency;
  /** Orijinal para biriminde yıllık tutar, sent (× 100). */
  annualOrig: number;
  /** 1..12 tek ay; 'even' 12 aya eşit bölünür. */
  month: number | 'even';
}

export interface SourceRow {
  kind: BudgetKind;
  sheet: string;
  row: number;
  prefix: string;
  sheetGroup: string;
  costCenter: string;
  name: string;
  tip1: string;
  tip2: string;
  vendor: string | null;
  priority: string | null;
  runGrow: string | null;
  currency: Currency;
  price: number[];
  qty: number[];
  /** Excel'in TL sütunu, kuruş; null = 12 hücre de boş. */
  excelTry: number[] | null;
  details: Record<string, string>;
}
