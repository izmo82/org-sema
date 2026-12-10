import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasKey } from '../i18n/tr.ts';
import {
  answerBodies, autoHospitalText, mappedHospitalText, canCommit, droppedDecision, groupIssues, hospitalChoice, manualCurrencies, manualFromForm, nextQuestion, openQuestions, orderDiffPair,
  questionList, type BudgetPreview,
} from './importModel.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

function preview(over: Partial<BudgetPreview['questions']> = {}): BudgetPreview {
  return {
    year: 2027,
    kind: 'opex',
    filename: 'sentetik.xlsx',
    counts: { sheets: 2, items: 5, skippedTemplate: 0, unchanged: 0 },
    total: 0,
    excelEmpty: [],
    skipped: [],
    warnings: [],
    groups: { added: [], changed: [], removed: [], ambiguous: [] },
    questions: { hospital: [], discrepancy: [], ambiguous: [], ...over },
    fxCurrencies: [],
    answered: false,
  };
}

const disc = (ref: string, computed: number, excel: number | null, answered = false) => ({
  ref, name: `Kalem ${ref}`, hospitalPrefix: 'KUH', computed, excel,
  answer: answered ? ({ choice: 'computed' } as const) : null,
});

describe('soru sırası', () => {
  const p = preview({
    hospital: [{ prefix: 'XYZ', suggestion: null, answer: null }],
    discrepancy: [disc('S!4', 1_000_000, 900_000), disc('S!5', 5_000_000, 1_000_000), disc('S!6', 2_000_000, null)],
    ambiguous: [{ ref: 'S!9', name: 'Belirsiz', candidates: [], answer: null }],
  });

  it('hastane, sonra fark (büyükten küçüğe), sonra belirsiz', () => {
    expect(questionList(p).map((q) => `${q.kind}:${q.ref}`)).toEqual([
      'hospital:XYZ', 'discrepancy:S!5', 'discrepancy:S!6', 'discrepancy:S!4', 'ambiguous:S!9',
    ]);
    expect(nextQuestion(p)).toEqual({ kind: 'hospital', ref: 'XYZ' });
  });

  it('cevaplananlar atlanır; sıradaki ilk cevapsızdır', () => {
    const q = preview({
      hospital: [{ prefix: 'XYZ', suggestion: null, answer: 'h1' }],
      discrepancy: [disc('S!5', 5_000_000, 1_000_000, true), disc('S!4', 1_000_000, 900_000)],
      ambiguous: [{ ref: 'S!9', name: 'B', candidates: [], answer: null }],
    });
    expect(nextQuestion(q)).toEqual({ kind: 'discrepancy', ref: 'S!4' });
    expect(openQuestions(q)).toBe(2);
  });

  it('hepsi cevaplanınca sıra yok ve açık soru 0; onay açılır', () => {
    const q = preview({
      hospital: [{ prefix: 'XYZ', suggestion: 'h1', answer: 'h1' }],
      discrepancy: [disc('S!5', 5, 1, true)],
      ambiguous: [{ ref: 'S!9', name: 'B', candidates: [], answer: 'new' }],
    });
    expect(openQuestions(q)).toBe(0);
    expect(nextQuestion(q)).toBeNull();
    expect(canCommit(q, false)).toBe(true);
    expect(canCommit(q, true)).toBe(false);
    expect(canCommit(p, false)).toBe(false);
  });

  it('soru yoksa 0', () => {
    expect(openQuestions(preview())).toBe(0);
    expect(nextQuestion(preview())).toBeNull();
  });

  it('eşit farkta dosya sırası korunur', () => {
    const q = preview({ discrepancy: [disc('S!1', 200, 100), disc('S!2', 100, 200)] });
    expect(questionList(q).map((x) => x.ref)).toEqual(['S!1', 'S!2']);
  });
});

describe('hastane sorusu', () => {
  it('seçili değer yalnız cevaptır: öneri cevapsızken seçili görünmez (tek seçimle kabul edilebilsin)', () => {
    expect(hospitalChoice({ prefix: 'A', suggestion: 's', answer: 'a' })).toBe('a');
    expect(hospitalChoice({ prefix: 'A', suggestion: 's', answer: null })).toBe('');
    expect(hospitalChoice({ prefix: 'A', suggestion: null, answer: null })).toBe('');
  });
});

describe('manualCurrencies', () => {
  it('TL ve dosyada kuru olan döviz birimleri', () => {
    expect(manualCurrencies({ ...preview(), fxCurrencies: ['USD', 'EUR'] })).toEqual(['TRY', 'USD', 'EUR']);
    expect(manualCurrencies(preview())).toEqual(['TRY']);
  });
});

describe('manualFromForm', () => {
  it('"30.000" USD ay 1', () => {
    expect(manualFromForm({ currency: 'USD', amount: '30.000', month: '1' })).toEqual({ currency: 'USD', annualOrig: 3_000_000, month: 1 });
  });
  it('"13.000" TL eşit böl', () => {
    expect(manualFromForm({ currency: 'TRY', amount: '13.000', month: 'even' })).toEqual({ currency: 'TRY', annualOrig: 1_300_000, month: 'even' });
  });
  it('geçersiz girişler', () => {
    expect(manualFromForm({ currency: 'USD', amount: 'abc', month: '1' })).toBe('invalid');
    expect(manualFromForm({ currency: 'USD', amount: '', month: '1' })).toBe('invalid');
    expect(manualFromForm({ currency: 'USD', amount: '-5', month: '1' })).toBe('invalid');
    expect(manualFromForm({ currency: 'USD', amount: '10', month: '0' })).toBe('invalid');
    expect(manualFromForm({ currency: 'USD', amount: '10', month: '13' })).toBe('invalid');
    expect(manualFromForm({ currency: 'USD', amount: '10', month: '' })).toBe('invalid');
    expect(manualFromForm({ currency: 'XXX' as never, amount: '10', month: '1' })).toBe('invalid');
  });
  it('sunucu üst sınırını aşan tutar geçersiz', () => {
    expect(manualFromForm({ currency: 'TRY', amount: '999.999.999.999', month: 'even' })).toBe('invalid');
  });
});

describe('cevap gövdeleri', () => {
  it('her soru türü sunucunun biçimine çevrilir', () => {
    expect(answerBodies.hospital('XYZ', 'h1')).toEqual({ hospital: { XYZ: 'h1' } });
    expect(answerBodies.discrepancy('S!5', { choice: 'excel' })).toEqual({ discrepancy: { 'S!5': { choice: 'excel' } } });
    expect(answerBodies.discrepancy('S!5', { choice: 'manual', manual: { currency: 'USD', annualOrig: 1, month: 'even' } }))
      .toEqual({ discrepancy: { 'S!5': { choice: 'manual', manual: { currency: 'USD', annualOrig: 1, month: 'even' } } } });
    expect(answerBodies.ambiguous('S!9', 'new')).toEqual({ ambiguous: { 'S!9': 'new' } });
    expect(answerBodies.pair('S!2', 'id1')).toEqual({ pairs: { 'S!2': 'id1' } });
    expect(answerBodies.pair('S!2', null)).toEqual({ pairs: { 'S!2': null } });
  });
});

describe('düşen karar', () => {
  const changed = (signatureChanged: boolean) => ({ ref: 'S!2', id: 'i1', name: 'K', sheet: 'S', annual: 1, previousAnnual: 1, signatureChanged });
  const items = [{ id: 'i1', amountSource: 'manual' as const }, { id: 'i2', amountSource: 'computed' as const }];
  it('imza değişti ve önceki karar excel/elle/çıkarıldı: düşer', () => {
    expect(droppedDecision(changed(true), items)).toBe('manual');
    expect(droppedDecision(changed(true), [{ id: 'i1', amountSource: 'excluded' }])).toBe('excluded');
    expect(droppedDecision(changed(true), [{ id: 'i1', amountSource: 'excel' }])).toBe('excel');
  });
  it('ilk yükleme (yüklü kalem yok): düşen karar yok', () => {
    expect(droppedDecision(changed(true), [])).toBeNull();
  });
  it('imza aynıysa, önceki karar hesaplananken ya da kalem bilinmiyorsa düşmez', () => {
    expect(droppedDecision(changed(false), items)).toBeNull();
    expect(droppedDecision({ ...changed(true), id: 'i2' }, items)).toBeNull();
    expect(droppedDecision({ ...changed(true), id: 'yok' }, items)).toBeNull();
  });
});

describe('uyarı ve atlanan satır grupları', () => {
  it('neden başına sayı ve satır yerleri; sabit sırada', () => {
    const g = groupIssues(
      [{ sheet: 'A', row: 3, reason: 'noName' }, { sheet: 'A', row: 4, reason: 'negative' }, { sheet: 'B', row: 9, reason: 'noName' }],
      'skipped',
    );
    expect(g.map((x) => [x.code, x.count])).toEqual([['negative', 1], ['noName', 2]]);
    expect(g[1]!.rows).toEqual([{ sheet: 'A', row: 3 }, { sheet: 'B', row: 9 }]);
    expect(g[0]!.key).toBe('budget.import.skipped.negative');
  });
  it('uyarılar da aynı yolla', () => {
    const g = groupIssues([{ sheet: 'A', row: 3, code: 'notANumber' }], 'warning');
    expect(g[0]!.key).toBe('budget.import.warning.notANumber');
  });
});

describe('sürüm çifti', () => {
  const v = (id: string, committedAt: string, kind: 'opex' | 'capex' = 'opex') => ({ id, kind, label: id, committedAt, isCurrent: false, total: 0 });
  it('eski sürüm önce (a), yeni sonra (b)', () => {
    expect(orderDiffPair([v('x', '2027-02-01T00:00:00Z'), v('y', '2027-01-01T00:00:00Z')], 'x', 'y')).toEqual({ a: 'y', b: 'x' });
  });
  it('aynı sürüm, bilinmeyen sürüm ya da farklı tür karşılaştırılamaz', () => {
    const list = [v('x', '2027-02-01T00:00:00Z'), v('y', '2027-01-01T00:00:00Z', 'capex')];
    expect(orderDiffPair(list, 'x', 'x')).toBeNull();
    expect(orderDiffPair(list, 'x', 'zz')).toBeNull();
    expect(orderDiffPair(list, 'x', 'y')).toBeNull();
  });
});

describe('metin kapsamı: sunucunun üretebildiği her kod Türkçe metne sahip', () => {
  const src = (p: string) => readFileSync(join(ROOT, p), 'utf8');
  const parse = src('server/src/budget/parse.ts');

  /** `reason: 'a' | 'b'` ya da `code: 'a' | 'b'` tür bildiriminden kodlar. */
  const union = (re: RegExp): string[] => {
    const m = re.exec(parse);
    if (!m) throw new Error('tür bildirimi bulunamadı');
    return [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!);
  };

  it('atlanan satır nedenleri', () => {
    const codes = union(/interface BudgetSkipped \{[^}]*reason: ([^}]*?) \}/);
    expect(codes.length).toBeGreaterThanOrEqual(4);
    for (const c of codes) expect(hasKey(`budget.import.skipped.${c}`), c).toBe(true);
  });
  it('uyarı kodları', () => {
    const codes = union(/interface BudgetWarning \{[^}]*code: ([^}]*?) \}/);
    expect(codes.length).toBeGreaterThanOrEqual(3);
    for (const c of codes) expect(hasKey(`budget.import.warning.${c}`), c).toBe(true);
  });
  it('şablon satırı, Excel TL boş ve gruplar için metin var', () => {
    for (const k of ['budget.import.template', 'budget.import.excelEmpty', 'budget.import.group.added', 'budget.import.group.changed',
      'budget.import.group.removed', 'budget.import.group.ambiguous']) expect(hasKey(k), k).toBe(true);
  });
  it('yükleme ve cevap uçlarının hata kodları err.* metnine sahip', () => {
    const codes = new Set<string>();
    for (const f of ['server/src/budget/parse.ts', 'server/src/budget/preview.ts', 'server/src/routes/budget.ts']) {
      for (const m of src(f).matchAll(/new AppError\(\d+, '(\w+)'\)/g)) codes.add(m[1]!);
    }
    for (const c of ['stale', 'budgetInvalidAnswer', 'noExcelAmount', 'budgetKindMismatch', 'budgetUnanswered', 'versionMismatch']) {
      expect(codes.has(c), `${c} sunucuda yok`).toBe(true);
    }
    // sunucuya eklenen yeni hata kodu metinsiz kalamaz (genel "bir şeyler ters gitti" ile geçiştirilmez)
    const missing = [...codes].filter((c) => !hasKey(`err.${c}`));
    expect(missing).toEqual([]);
  });
  it('bütçe önizlemesi bayatlığı için özel metin var (genel err.stale değil)', () => {
    expect(hasKey('budget.import.stale')).toBe(true);
    expect(hasKey('budget.import.reload')).toBe(true);
  });
});

describe('autoHospitalText', () => {
  const name = (id: string) => ({ h1: 'Ana Hastane', h2: 'Kuzey' })[id] ?? '?';
  it('önek → hastane (alt etiket), sırayla; alt etiket yoksa parantez yok', () => {
    const p = { ...preview(), autoHospitals: [
      { prefix: 'AH', hospitalId: 'h1', subLabel: null },
      { prefix: 'KUH Hastane', hospitalId: 'h2', subLabel: 'KUH Hastane' },
    ] };
    expect(autoHospitalText(p, name)).toBe('AH → Ana Hastane, KUH Hastane → Kuzey (KUH Hastane)');
  });
  it('alan yoksa ya da boşsa null; metin anahtarı sözlükte', () => {
    expect(autoHospitalText(preview(), name)).toBeNull();
    expect(autoHospitalText({ ...preview(), autoHospitals: [] }, name)).toBeNull();
    expect(hasKey('budget.import.autoHospitals')).toBe(true);
  });
});

describe('mappedHospitalText (F2)', () => {
  const name = (id: string) => ({ h1: 'Ana Hastane', h2: 'Kuzey' })[id] ?? '?';
  it('kayıtlı eşlemeler önek → hastane; alan yoksa ya da boşsa null; metin ve düğme anahtarları sözlükte', () => {
    expect(mappedHospitalText({ ...preview(), mappedHospitals: [{ prefix: 'AH', hospitalId: 'h2', subLabel: null }] }, name)).toBe('AH → Kuzey');
    expect(mappedHospitalText(preview(), name)).toBeNull();
    for (const k of ['budget.import.mappedHospitals', 'budget.import.mapChange', 'budget.import.mapChangeFor'] as const) expect(hasKey(k)).toBe(true);
  });
});
