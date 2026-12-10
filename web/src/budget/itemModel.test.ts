import type { BudgetItem } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { amountBody, decisionNote, decisionTrace, isNoopDecision, parseManualInput, parseSavingInput, savingBody } from './itemModel.ts';

const base = { amountSource: 'computed', decidedVersionId: null } as Pick<BudgetItem, 'amountSource' | 'decidedVersionId'>;

describe('decisionNote', () => {
  it('hesaplanan ve karar izi yok: not yok', () => {
    expect(decisionNote(base)).toBeNull();
  });
  it('içe aktarmada verilen karar', () => {
    expect(decisionNote({ amountSource: 'excel', decidedVersionId: 'v1' })).toBe('budget.decision.import');
    expect(decisionNote({ amountSource: 'computed', decidedVersionId: 'v1' })).toBe('budget.decision.import');
  });
  it('karar izi yok ama kaynak hesaplanan değil: elle verildi', () => {
    expect(decisionNote({ amountSource: 'manual', decidedVersionId: null })).toBe('budget.decision.later');
    expect(decisionNote({ amountSource: 'excluded', decidedVersionId: null })).toBe('budget.decision.later');
  });
});

describe('parseSavingInput', () => {
  const annual = 120_000_00;
  it('tutar: Türkçe giriş kuruşa', () => {
    expect(parseSavingInput('amount', '1.234,56', annual)).toEqual({ ok: true, value: { mode: 'amount', value: 123_456 } });
  });
  it('tutar yıllığı aşarsa savingTooLarge', () => {
    expect(parseSavingInput('amount', '2.000.000', annual)).toEqual({ ok: false, error: 'err.savingTooLarge' });
  });
  it('yüzde: baz puana', () => {
    expect(parseSavingInput('percent', '12,5', annual)).toEqual({ ok: true, value: { mode: 'percent', value: 1250 } });
    expect(parseSavingInput('percent', '%100', annual)).toEqual({ ok: true, value: { mode: 'percent', value: 10000 } });
  });
  it('sıfır, negatif, 100 üstü ve harf geçersiz', () => {
    for (const s of ['', '0', '-5', '100,01', 'abc']) {
      expect(parseSavingInput('percent', s, annual).ok).toBe(false);
    }
    expect(parseSavingInput('amount', '0', annual).ok).toBe(false);
  });
  it('toplu: yıllık verilmezse tutar üst sınırı denetlenmez', () => {
    expect(parseSavingInput('amount', '2.000.000', null).ok).toBe(true);
  });
});

describe('parseManualInput', () => {
  it('para birimi, yıllık tutar (sent) ve ay', () => {
    expect(parseManualInput('USD', '1.000', 'even')).toEqual({ ok: true, value: { currency: 'USD', annualOrig: 100_000, month: 'even' } });
    expect(parseManualInput('TRY', '500,5', '3')).toEqual({ ok: true, value: { currency: 'TRY', annualOrig: 50_050, month: 3 } });
  });
  it('sıfır tutar kabul (sunucu 0 kabul eder); biçimsiz ve geçersiz ay reddedilir', () => {
    expect(parseManualInput('TRY', '0', 'even').ok).toBe(true);
    expect(parseManualInput('TRY', 'x', 'even').ok).toBe(false);
    expect(parseManualInput('TRY', '10', '13').ok).toBe(false);
    expect(parseManualInput('TRY', '10', '').ok).toBe(false);
  });
});

describe('gövdeler', () => {
  it('amountBody', () => {
    expect(amountBody('computed')).toEqual({ choice: 'computed' });
    expect(amountBody('manual', { currency: 'TRY', annualOrig: 1, month: 'even' })).toEqual({ choice: 'manual', manual: { currency: 'TRY', annualOrig: 1, month: 'even' } });
  });
  it('savingBody', () => {
    expect(savingBody({ mode: 'percent', value: 500 })).toEqual({ mode: 'percent', value: 500 });
  });
});

describe('decisionTrace', () => {
  const versions = [{ id: 'v1', label: '2027 OPEX v2', committedAt: '2026-12-01T10:00:00Z' }];
  it('karar içe aktarmada verildi: sürüm etiketi ve tarih', () => {
    expect(decisionTrace({ amountSource: 'excel', decidedVersionId: 'v1' }, versions)).toEqual({
      key: 'budget.decision.importAt', version: { label: '2027 OPEX v2', committedAt: '2026-12-01T10:00:00Z' },
    });
  });
  it('sürüm listede yoksa etiketsiz içe aktarma metni', () => {
    expect(decisionTrace({ amountSource: 'excel', decidedVersionId: 'v9' }, versions)).toEqual({ key: 'budget.decision.import', version: null });
  });
  it('izi yok: hesaplanan otomatik; diğer kaynaklar sonradan elle', () => {
    expect(decisionTrace({ amountSource: 'computed', decidedVersionId: null }, versions)).toEqual({ key: 'budget.decision.auto', version: null });
    expect(decisionTrace({ amountSource: 'manual', decidedVersionId: null }, versions)).toEqual({ key: 'budget.decision.later', version: null });
    expect(decisionTrace({ amountSource: 'excel', decidedVersionId: null }, versions)).toEqual({ key: 'budget.decision.later', version: null });
  });
});

describe('isNoopDecision', () => {
  const m = { currency: 'USD' as const, annualOrig: 100, month: 'even' as const };
  it('seçim geçerli kararla aynıysa (elle hariç) uygulanacak bir şey yok', () => {
    expect(isNoopDecision({ amountSource: 'computed', manual: null }, 'computed', null)).toBe(true);
    expect(isNoopDecision({ amountSource: 'computed', manual: null }, 'excel', null)).toBe(false);
    expect(isNoopDecision({ amountSource: 'computed', manual: null }, 'exclude', null)).toBe(false);
  });
  it('elle: yalnız değerler değişince uygulanır', () => {
    expect(isNoopDecision({ amountSource: 'manual', manual: m }, 'manual', { ...m })).toBe(true);
    expect(isNoopDecision({ amountSource: 'manual', manual: m }, 'manual', { ...m, annualOrig: 101 })).toBe(false);
    expect(isNoopDecision({ amountSource: 'manual', manual: m }, 'manual', null)).toBe(false);
    expect(isNoopDecision({ amountSource: 'computed', manual: null }, 'manual', m)).toBe(false);
  });
});
