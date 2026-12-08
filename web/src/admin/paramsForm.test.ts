import type { PayrollParams } from '@os/cost';
import { payrollParamsSchema } from '@os/cost';
import { describe, expect, it } from 'vitest';
import {
  addBracket, formatRatePctTR, fromForm, moneyInputTR, parseDecimalTR, parseRatePctTR, removeBracket, toForm, type ParamsForm,
} from './paramsForm.ts';

// Sentetik parametre (gerçek yıl değeri değil).
const P: PayrollParams = {
  year: 2099,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 7.5,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2175, incentivePoints: 0.02, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0.00759,
  incomeTaxBrackets: [
    { upTo: 10_000_000, rate: 0.15 },
    { upTo: 25_050_050, rate: 0.2 },
    { upTo: null, rate: 0.27 },
  ],
  minWageExemption: true,
  verified: false,
  sourceNote: 'test',
};

describe('oran girişi (%)', () => {
  it('Türkçe yüzde → oran (milyonda bir tam): "14" "%21,75" "0,759" "% 7,5" "100" "0"', () => {
    expect(parseRatePctTR('14')).toBe(0.14);
    expect(parseRatePctTR('%21,75')).toBe(0.2175);
    expect(parseRatePctTR('0,759')).toBe(0.00759);
    expect(parseRatePctTR('% 7,5')).toBe(0.075);
    expect(parseRatePctTR('7,5 %')).toBe(0.075);
    expect(parseRatePctTR('100')).toBe(1);
    expect(parseRatePctTR('0')).toBe(0);
    expect(parseRatePctTR('24,75')).toBe(0.2475);
  });
  it('geçersiz: boş, nokta ondalık, 4 haneden ince, negatif, %100 üstü, harf', () => {
    for (const s of ['', ' ', '21.75', '0,75901', '-1', '100,01', '101', 'abc', '1,2,3', ',5']) expect(parseRatePctTR(s)).toBeNull();
  });
  it('oran → giriş metni: 0.2175 "21,75", 0.00759 "0,759", 0.14 "14", 1 "100", 0 "0"', () => {
    expect(formatRatePctTR(0.2175)).toBe('21,75');
    expect(formatRatePctTR(0.00759)).toBe('0,759');
    expect(formatRatePctTR(0.14)).toBe('14');
    expect(formatRatePctTR(1)).toBe('100');
    expect(formatRatePctTR(0)).toBe('0');
    for (const r of [0.2175, 0.00759, 0.075, 0.123456, 0.000001]) expect(parseRatePctTR(formatRatePctTR(r))).toBe(r);
  });
});

describe('tutar ve çarpan girişi', () => {
  it('kuruş → giriş metni (₺ işareti yok): 3_303_000 "33.030,00", 19_000_000 "190.000,00"', () => {
    expect(moneyInputTR(3_303_000)).toBe('33.030,00');
    expect(moneyInputTR(19_000_000)).toBe('190.000,00');
    expect(moneyInputTR(5)).toBe('0,05');
  });
  it('ondalık: "9" "7,5" "7,123456"; geçersiz "7.5" "-1" "7,1234567" ""', () => {
    expect(parseDecimalTR('9')).toBe(9);
    expect(parseDecimalTR('7,5')).toBe(7.5);
    expect(parseDecimalTR('7,123456')).toBe(7.123456);
    for (const s of ['7.5', '-1', '7,1234567', '', 'x']) expect(parseDecimalTR(s)).toBeNull();
  });
});

describe('form ↔ parametre', () => {
  it('toForm → fromForm aynı parametreyi verir (şemaya uyar)', () => {
    const r = fromForm(toForm(P), P.year);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.params).toEqual(P);
      expect(payrollParamsSchema.parse(r.params)).toEqual(P);
    }
  });
  it('dilim tablosu: son satır sınırsız; alt sınır bir önceki üst sınır (ardışık)', () => {
    const f = toForm(P);
    expect(f.brackets.map((b) => b.upTo)).toEqual(['100.000,00', '250.500,50', '']);
    expect(f.brackets.map((b) => b.rate)).toEqual(['15', '20', '27']);
  });
  it('alan hataları Türkçe anahtarla: geçersiz oran, tutar, çarpan; işçi toplamı %100 üstü; teşvik işveren SGK üstü', () => {
    const f: ParamsForm = { ...toForm(P), minWageGross: '12,345', employeeSgk: '21.75', multiplier: '0' };
    const r = fromForm(f, P.year);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.minWageGross).toBe('params.err.money');
      expect(r.errors.employeeSgk).toBe('params.err.rate');
      expect(r.errors.multiplier).toBe('params.err.multiplier');
    }
    const r2 = fromForm({ ...toForm(P), employeeSgk: '99,5', employeeUnemployment: '1' }, P.year);
    expect(!r2.ok && r2.errors.employeeUnemployment).toBe('params.err.employeeTotal');
    const r3 = fromForm({ ...toForm(P), incentivePoints: '30' }, P.year);
    expect(!r3.ok && r3.errors.incentivePoints).toBe('params.err.incentive');
  });
  it('dilim doğrulama: artan olmayan, boş, sıfır üst sınır ve geçersiz oran satır bazında', () => {
    const f = toForm(P);
    f.brackets[1] = { ...f.brackets[1]!, upTo: '90.000,00' };
    let r = fromForm(f, P.year);
    expect(!r.ok && r.errors.brackets).toEqual([undefined, { upTo: 'params.err.bracketOrder' }, undefined]);
    f.brackets[1] = { upTo: '', rate: 'x' };
    r = fromForm(f, P.year);
    expect(!r.ok && r.errors.brackets).toEqual([undefined, { upTo: 'params.err.money', rate: 'params.err.rate' }, undefined]);
    f.brackets[0] = { upTo: '0', rate: '15' };
    f.brackets[1] = { upTo: '1.000,00', rate: '20' };
    r = fromForm(f, P.year);
    expect(!r.ok && r.errors.brackets).toEqual([{ upTo: 'params.err.money' }, undefined, undefined]);
  });
  it('dilim ekle: sınırsız son satırın önüne boş satır; sil: son satır silinmez, tek satır kalır', () => {
    const f = toForm(P);
    const added = addBracket(f.brackets);
    expect(added).toHaveLength(4);
    expect(added[2]).toEqual({ upTo: '', rate: '' });
    expect(added[3]).toEqual(f.brackets[2]);
    expect(removeBracket(f.brackets, 0).map((b) => b.rate)).toEqual(['20', '27']);
    expect(removeBracket(f.brackets, 2)).toEqual(f.brackets);
    expect(removeBracket([{ upTo: '', rate: '15' }], 0)).toEqual([{ upTo: '', rate: '15' }]);
    const one = fromForm({ ...f, brackets: [{ upTo: '', rate: '20' }] }, P.year);
    expect(one.ok && one.params.incomeTaxBrackets).toEqual([{ upTo: null, rate: 0.2 }]);
  });
  it('doğrulandı ve kaynak notu taşınır; not 4000 karakteri aşamaz', () => {
    const r = fromForm({ ...toForm(P), verified: true, sourceNote: '  GİB 2099  ' }, P.year);
    expect(r.ok && [r.params.verified, r.params.sourceNote]).toEqual([true, 'GİB 2099']);
    const long = fromForm({ ...toForm(P), sourceNote: 'a'.repeat(4001) }, P.year);
    expect(!long.ok && long.errors.sourceNote).toBe('params.err.noteLong');
  });
});
