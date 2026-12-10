import { describe, expect, it } from 'vitest';
import { formatRdInput, hireRdSplit, parseRdInput, rdChange } from './rdInput.ts';

describe('parseRdInput: ARGE süresi (%) alanı → baz puan', () => {
  it('boş giriş null (girilmemiş)', () => {
    expect(parseRdInput('')).toBeNull();
    expect(parseRdInput('   ')).toBeNull();
  });
  it('yüzde, en çok bir ondalık (virgül ya da nokta); % işareti olabilir', () => {
    expect(parseRdInput('12,5')).toBe(1250);
    expect(parseRdInput('12.5')).toBe(1250);
    expect(parseRdInput('100')).toBe(10000);
    expect(parseRdInput('0')).toBe(0);
    expect(parseRdInput('40')).toBe(4000);
    expect(parseRdInput(' %40 ')).toBe(4000);
    expect(parseRdInput('40%')).toBe(4000);
    expect(parseRdInput('100,0')).toBe(10000);
  });
  it('100 üstü, negatif, iki ondalık, harf → invalid', () => {
    expect(parseRdInput('100,1')).toBe('invalid');
    expect(parseRdInput('101')).toBe('invalid');
    expect(parseRdInput('-5')).toBe('invalid');
    expect(parseRdInput('−5')).toBe('invalid');
    expect(parseRdInput('12,55')).toBe('invalid');
    expect(parseRdInput('abc')).toBe('invalid');
    expect(parseRdInput('4o')).toBe('invalid');
    expect(parseRdInput('1.000')).toBe('invalid');
  });
});

describe('formatRdInput: baz puan → alan metni', () => {
  it('tam ve bir ondalık; gidiş-dönüş', () => {
    expect(formatRdInput(0)).toBe('0');
    expect(formatRdInput(4000)).toBe('40');
    expect(formatRdInput(1250)).toBe('12,5');
    expect(formatRdInput(10000)).toBe('100');
    for (const bp of [0, 10, 1250, 3330, 9990, 10000]) expect(parseRdInput(formatRdInput(bp))).toBe(bp);
  });
});

describe('rdChange: düzenleme penceresinde ARGE alanı', () => {
  it('değişmediyse gövdeye girmez; boş alan %0 sayılır', () => {
    expect(rdChange('40', 4000)).toEqual({ rdBp: undefined, error: undefined });
    expect(rdChange('', 0)).toEqual({ rdBp: undefined, error: undefined });
    expect(rdChange('', 4000)).toEqual({ rdBp: 0, error: undefined });
    expect(rdChange('12,5', 0)).toEqual({ rdBp: 1250, error: undefined });
  });
  it('Excel\'den iki ondalıkla gelmiş değer alana dokunulmadıkça değişmez', () => {
    expect(formatRdInput(1255)).toBe('12,55');
    expect(rdChange(formatRdInput(1255), 1255)).toEqual({ rdBp: undefined, error: undefined });
    expect(rdChange('12,5', 1255)).toEqual({ rdBp: 1250, error: undefined });
  });
  it('geçersizde hata anahtarı, değer yok', () => {
    expect(rdChange('120', 0)).toEqual({ rdBp: undefined, error: 'rd.invalid' });
  });
});

describe('hireRdSplit: işe giriş toplamı (Kural A, 2026-12-10)', () => {
  it('ARGE %40 → kadro %60 + ARGE %40; ARGE %100 → kadro %0; 0, boş ya da geçersizde null (eski ipucu)', () => {
    expect(hireRdSplit('40')).toEqual({ payrollBp: 6000, rdBp: 4000 });
    expect(hireRdSplit('100')).toEqual({ payrollBp: 0, rdBp: 10000 });
    expect(hireRdSplit('12,5')).toEqual({ payrollBp: 8750, rdBp: 1250 });
    expect(hireRdSplit('0')).toBeNull();
    expect(hireRdSplit('')).toBeNull();
    expect(hireRdSplit('101')).toBeNull();
  });
});
