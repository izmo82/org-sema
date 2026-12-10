// Kalem paneli ve toplu işlem girişlerinin saf modeli: karar notu, tasarruf ve elle tutar girişi (Türkçe sayı → sunucu
// gövdesi). Hata değeri tr.ts anahtarıdır; girilen değer iletiye yazılmaz.
import type { BudgetItem, Currency, ManualAmount } from '@os/domain';
import { parseMoneyTR, parsePercentTR } from '../format.ts';
import type { TrKey } from '../i18n/tr.ts';

export type AmountChoice = 'computed' | 'excel' | 'exclude' | 'restore' | 'manual';
export type SavingValue = { mode: 'amount' | 'percent'; value: number };
type Parsed<T> = { ok: true; value: T } | { ok: false; error: TrKey };

/**
 * Tutar kararının izi (ayrı geçmiş tablosu yok): karar içe aktarma önizlemesinde verildiyse `decidedVersionId` doludur;
 * panelden elle verilince null olur. Hesaplanan ve izsiz kalemde (fark çıkmadı) not yok.
 */
export function decisionNote(i: Pick<BudgetItem, 'amountSource' | 'decidedVersionId'>): 'budget.decision.import' | 'budget.decision.later' | null {
  if (i.decidedVersionId !== null) return 'budget.decision.import';
  return i.amountSource === 'computed' ? null : 'budget.decision.later';
}

/**
 * Tasarruf girişi. Tutar: Türkçe TL → kuruş, ≥ 1 (ve `annualKurus` verilmişse onu aşamaz; toplu işlemde sunucu kalem kalem
 * denetler). Yüzde: 0,01–100 → baz puan 1–10000.
 */
export function parseSavingInput(mode: 'amount' | 'percent', text: string, annualKurus: number | null): Parsed<SavingValue> {
  if (mode === 'amount') {
    const v = parseMoneyTR(text);
    if (v === null || v < 1) return { ok: false, error: 'budget.err.number' };
    if (annualKurus !== null && v > annualKurus) return { ok: false, error: 'err.savingTooLarge' };
    return { ok: true, value: { mode, value: v } };
  }
  const p = parsePercentTR(text);
  if (p === null || p <= 0 || p > 100) return { ok: false, error: 'budget.err.percent' };
  return { ok: true, value: { mode, value: Math.round(p * 100) } };
}

/** Elle tutar girişi: para birimi, yıllık orijinal tutar (sent ≥ 0) ve ay ('even' ya da '1'..'12'). */
export function parseManualInput(currency: Currency, amountText: string, month: string): Parsed<ManualAmount> {
  const annualOrig = parseMoneyTR(amountText);
  if (annualOrig === null) return { ok: false, error: 'budget.err.number' };
  if (month === 'even') return { ok: true, value: { currency, annualOrig, month: 'even' } };
  const m = Number(month);
  if (!/^\d{1,2}$/.test(month) || m < 1 || m > 12) return { ok: false, error: 'budget.err.month' };
  return { ok: true, value: { currency, annualOrig, month: m } };
}

/** `PUT /api/budget/items/:id/amount` gövdesi. */
export function amountBody(choice: AmountChoice, manual?: ManualAmount): { choice: AmountChoice; manual?: ManualAmount } {
  return choice === 'manual' && manual ? { choice, manual } : { choice };
}

/** `PUT /api/budget/items/:id/saving` gövdesi. */
export function savingBody(v: SavingValue): SavingValue {
  return { mode: v.mode, value: v.value };
}

export interface DecisionTrace {
  key: 'budget.decision.importAt' | 'budget.decision.import' | 'budget.decision.later' | 'budget.decision.auto';
  version: { label: string; committedAt: string } | null;
}

/**
 * Kararın izi (planlama kararı 13): içe aktarmada verildiyse verildiği sürümün etiketi ve tarihi (sürüm listede yoksa
 * yalnız "içe aktarmada"); izi yoksa kaynak hesaplananken "otomatik", diğer kaynaklarda panelden sonradan verilmiştir.
 */
export function decisionTrace(
  i: Pick<BudgetItem, 'amountSource' | 'decidedVersionId'>,
  versions: readonly { id: string; label: string; committedAt: string }[],
): DecisionTrace {
  if (i.decidedVersionId !== null) {
    const v = versions.find((x) => x.id === i.decidedVersionId);
    return v ? { key: 'budget.decision.importAt', version: { label: v.label, committedAt: v.committedAt } } : { key: 'budget.decision.import', version: null };
  }
  return { key: i.amountSource === 'computed' ? 'budget.decision.auto' : 'budget.decision.later', version: null };
}

/**
 * Seçilen karar geçerli kararla aynıysa uygulanacak bir şey yok. Elle: yalnız girilen değerler kayıtlı elle tutardan
 * farklıysa uygulanır (`next` null = girdi geçersiz, uygulanabilir sayılır ki hata görünsün).
 */
export function isNoopDecision(
  i: Pick<BudgetItem, 'amountSource' | 'manual'>, choice: AmountChoice, next: ManualAmount | null,
): boolean {
  if (choice !== 'manual') return choice === i.amountSource;
  if (i.amountSource !== 'manual' || i.manual === null || next === null) return false;
  return i.manual.currency === next.currency && i.manual.annualOrig === next.annualOrig && i.manual.month === next.month;
}
