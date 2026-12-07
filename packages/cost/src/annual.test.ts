import { describe, expect, test } from 'vitest';
import { annualCost, applyRaise } from './annual.ts';
import { P, P_EXEMPT } from './fixtures.ts';

describe('annualCost: net tipi', () => {
  test('net 7.225 ₺, teşviksiz: ilk 11 ay brüt 10.000, işveren 12.275', () => {
    const r = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P);
    expect(r.months).toHaveLength(12);
    for (const m of r.months!.slice(0, 11)) {
      expect(m.gross).toBe(1_000_000);
      expect(m.employerCost).toBe(1_227_500);
      expect(m.net).toBe(722_500);
    }
    expect(r.months!.map((m) => m.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  test('12. ayda %20 dilime geçiş brütü yükseltir (≈10.147,06)', () => {
    const m12 = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P).months![11]!;
    expect(Math.abs(m12.gross - 1_014_706)).toBeLessThanOrEqual(1);
    expect(m12.net).toBeGreaterThanOrEqual(722_500);
    expect(m12.net - 722_500).toBeLessThanOrEqual(1);
    // Elle: brüt 1_014_706, matrah 862_500 (9_350_000 kümülatif üstüne), GV 140_000, net 722_500 tam.
    // İşveren SGK round(210_551,495)=210_551; işsizlik round(20_294,12)=20_294 → 1_245_551
    expect(m12.gross).toBe(1_014_706);
    expect(m12.incomeTax).toBe(140_000);
    expect(m12.net).toBe(722_500);
    expect(m12.employerSgk).toBe(210_551);
    expect(m12.employerUnemployment).toBe(20_294);
    expect(m12.employerCost).toBe(1_245_551);
  });

  test('yıllık = 12 ay toplamı ≈ 147.480,52; aylık ort = yıllık/12', () => {
    const r = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P);
    expect(Math.abs(r.annual - 14_748_052)).toBeLessThanOrEqual(3);
    expect(r.monthlyAvg).toBe(Math.round(r.annual / 12));
    // Elle: 11 × 1_227_500 + 1_245_551 = 14_748_051; ort round(1_229_004,25) = 1_229_004
    expect(r.annual).toBe(14_748_051);
    expect(r.annual).toBe(r.months!.reduce((s, m) => s + m.employerCost, 0));
    expect(r.monthlyAvg).toBe(1_229_004);
  });

  test('teşvik 5 puan işveren SGK payını düşürür', () => {
    // ay1 işveren = 1_000_000 + 1_000_000×(0,2075−0,05)=157_500 + 20_000 = 1_177_500
    const r = annualCost({ payType: 'net', amount: 722_500, incentive: true }, P);
    const m1 = r.months![0]!;
    expect(m1.gross).toBe(1_000_000);
    expect(m1.employerSgk).toBe(157_500);
    expect(m1.employerUnemployment).toBe(20_000);
    expect(m1.employerCost).toBe(1_177_500);
    // İşçi tarafı teşvikten etkilenmez
    expect(m1.net).toBe(722_500);
    expect(m1.employeeSgk).toBe(140_000);
  });

  test('asgari ücretli istisnalı: 12 ay boyunca GV ve DV 0, brüt sabit 10.000', () => {
    // net 850_000 = asgari ücret neti (1_000_000 − 150_000); istisna her ay tam karşılar.
    // Ay 12'de kümülatif matrah ve istisna matrahı aynı (9_350_000) → fark 0.
    const r = annualCost({ payType: 'net', amount: 850_000, incentive: false }, P_EXEMPT);
    for (const m of r.months!) {
      expect(m.gross).toBe(1_000_000);
      expect(m.incomeTax).toBe(0);
      expect(m.stampTax).toBe(0);
      expect(m.net).toBe(850_000);
      expect(m.employerCost).toBe(1_227_500);
    }
    expect(r.annual).toBe(14_730_000);
  });
});

describe('annualCost: sgdp tipi', () => {
  test('sgdp: işsizlik kalemleri 0, işçi/işveren oranı sgdp', () => {
    // Ay 1: brüt 1_000_000 → SGDP işçi 75_000, matrah 925_000, GV 138_750, net 786_250
    // işveren SGDP 247_500 → 1_247_500. brüt 999_999 → net 786_249 (en küçük çözüm 1_000_000)
    const r = annualCost({ payType: 'sgdp', amount: 786_250, incentive: false }, P);
    const m1 = r.months![0]!;
    expect(m1.gross).toBe(1_000_000);
    expect(m1.employeeSgk).toBe(75_000);
    expect(m1.employerSgk).toBe(247_500);
    expect(m1.employerCost).toBe(1_247_500);
    for (const m of r.months!) {
      expect(m.employeeUnemployment).toBe(0);
      expect(m.employerUnemployment).toBe(0);
      expect(m.net).toBeGreaterThanOrEqual(786_250);
    }
    // 10 ay × 925_000 = 9_250_000 (≤ 10_000_000): 1–10. aylar brüt sabit; 11. ayda dilim geçişi brütü artırır
    for (const m of r.months!.slice(0, 10)) expect(m.gross).toBe(1_000_000);
    expect(r.months![10]!.gross).toBeGreaterThan(1_000_000);
  });
});

describe('annualCost: gross tipi', () => {
  test('gross tipi: brüt arama yapılmaz, ay1 gross = girilen', () => {
    // brüt 1_500_000: SGK 210_000, işsizlik 15_000, matrah 1_275_000, GV 191_250, net 1_083_750
    // işveren 311_250 + 30_000 → 1_841_250; brüt sabit → yıllık 12 × 1_841_250 = 22_095_000
    const r = annualCost({ payType: 'gross', amount: 1_500_000, incentive: false }, P);
    const m1 = r.months![0]!;
    expect(m1.gross).toBe(1_500_000);
    expect(m1.incomeTax).toBe(191_250);
    expect(m1.net).toBe(1_083_750);
    expect(m1.employerCost).toBe(1_841_250);
    for (const m of r.months!) expect(m.gross).toBe(1_500_000);
    expect(r.annual).toBe(22_095_000);
    expect(r.monthlyAvg).toBe(1_841_250);
    // Ay 8: kümülatif 7×1_275_000 = 8_925_000; 1_075_000 %15 + 200_000 %20 = 161_250 + 40_000 = 201_250
    expect(r.months![7]!.incomeTax).toBe(201_250);
    expect(r.months![7]!.net).toBe(1_073_750);
  });

  test('gross tipinde artış brüte uygulanır', () => {
    // 1_500_000 × 1,10 = 1_650_000 → her ay brüt 1_650_000
    const r = annualCost({ payType: 'gross', amount: 1_500_000, incentive: false }, P, 10);
    for (const m of r.months!) expect(m.gross).toBe(1_650_000);
  });
});

describe('annualCost: direct tipi', () => {
  test('direct tipi: months null, annual = amount×12', () => {
    const r = annualCost({ payType: 'direct', amount: 5_000_000, incentive: false }, P);
    expect(r).toEqual({ months: null, annual: 60_000_000, monthlyAvg: 5_000_000 });
  });

  test('direct tipinde artış aylık maliyete uygulanır', () => {
    // 5_000_000 × 1,10 = 5_500_000 → yıllık 66_000_000
    const r = annualCost({ payType: 'direct', amount: 5_000_000, incentive: true }, P, 10);
    expect(r).toEqual({ months: null, annual: 66_000_000, monthlyAvg: 5_500_000 });
  });
});

describe('artış', () => {
  test('applyRaise: Math.round(amount × (1 + oran/100)), yarım yukarı', () => {
    expect(applyRaise(722_500, 10)).toBe(794_750);
    expect(applyRaise(1_000_000, 0)).toBe(1_000_000);
    expect(applyRaise(1_000_000, 12.5)).toBe(1_125_000);
    expect(applyRaise(15, 10)).toBe(17); // 16,5 → 17
    expect(applyRaise(1_000_000, -10)).toBe(900_000);
  });

  test('applyRaise geçersiz girdi RangeError', () => {
    expect(() => applyRaise(-1, 10)).toThrow(RangeError);
    expect(() => applyRaise(1.5, 10)).toThrow(RangeError);
    expect(() => applyRaise(100, Number.NaN)).toThrow(RangeError);
    expect(() => applyRaise(100, -101)).toThrow(RangeError);
  });

  test('artış %10 yeni net ile yeniden hesaplanır; dilim etkisiyle annual ≠ eski×1.1', () => {
    const base = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P);
    const raised = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P, 10);
    // Yeni net 794_750. Ay 1–10: brüt 1_100_000 (matrah 935_000, GV 140_250), işveren 1_350_250.
    // Ay 11: kümülatif 9_350_000 → brüt 1_120_956 (matrah 952_812, GV 158_062), işveren
    //   1_120_956 + round(232_598,37)=232_598 + round(22_419,12)=22_419 = 1_375_973.
    // Ay 12: kümülatif 10_302_812 → brüt 1_168_751 (1_168_750'de net 794_749), işveren
    //   1_168_751 + round(242_515,83)=242_516 + round(23_375,02)=23_375 = 1_434_642.
    // Yıllık = 10 × 1_350_250 + 1_375_973 + 1_434_642 = 16_313_115
    const ms = raised.months!;
    for (const m of ms.slice(0, 10)) {
      expect(m.net).toBe(794_750);
      expect(m.gross).toBe(1_100_000);
      expect(m.employerCost).toBe(1_350_250);
    }
    expect(ms[10]!.gross).toBe(1_120_956);
    expect(ms[10]!.employerCost).toBe(1_375_973);
    expect(ms[11]!.gross).toBe(1_168_751);
    expect(ms[11]!.net).toBe(794_750);
    expect(ms[11]!.employerCost).toBe(1_434_642);
    expect(raised.annual).toBe(16_313_115);
    expect(raised.annual).not.toBe(Math.round(base.annual * 1.1));
  });
});

describe('annualCost: girdi denetimi', () => {
  test('negatif ya da tamsayı olmayan tutar RangeError', () => {
    for (const payType of ['net', 'sgdp', 'gross', 'direct'] as const) {
      expect(() => annualCost({ payType, amount: -1, incentive: false }, P)).toThrow(RangeError);
      expect(() => annualCost({ payType, amount: 10.5, incentive: false }, P)).toThrow(RangeError);
      expect(() => annualCost({ payType, amount: Number.NaN, incentive: false }, P)).toThrow(RangeError);
    }
  });

  test('bilinmeyen ücret tipi RangeError', () => {
    expect(() => annualCost({ payType: 'x' as 'net', amount: 1, incentive: false }, P)).toThrow(RangeError);
  });

  test('tutar 0: tüm kalemler 0', () => {
    const r = annualCost({ payType: 'net', amount: 0, incentive: false }, P);
    expect(r.annual).toBe(0);
    expect(r.monthlyAvg).toBe(0);
  });
});
