import { describe, expect, test } from 'vitest';
import { P, P_EXEMPT, P_EXTREME, rng } from './fixtures.ts';
import { roundKurus } from './money.ts';
import { payrollParamsSchema } from './params.ts';
import type { PayrollParams } from './params.ts';
import { grossForNet, monthFromGross } from './payroll.ts';

const NORMAL = { payType: 'net', incentive: false } as const;

describe('monthFromGross', () => {
  test('brüt 10.000 ₺ ay 1: kalemler elle hesaplanan değerlere eşit', () => {
    // SGK 1_000_000×0,14=140_000; işsizlik 10_000; matrah 850_000; GV %15 = 127_500
    // net = 1_000_000 − 150_000 − 127_500 = 722_500
    // işveren SGK 207_500, işsizlik 20_000 → maliyet 1_227_500
    const m = monthFromGross(1_000_000, 1, 0, 0, P, NORMAL);
    expect(m).toEqual({
      month: 1,
      gross: 1_000_000,
      employeeSgk: 140_000,
      employeeUnemployment: 10_000,
      incomeTax: 127_500,
      stampTax: 0,
      net: 722_500,
      employerSgk: 207_500,
      employerUnemployment: 20_000,
      employerCost: 1_227_500,
      taxBase: 850_000,
      minWageBase: 0,
    });
  });

  test('SGK tavanı: brüt 200.000 ₺ iken SGK matrahı 90.000 ₺', () => {
    // tavan = 1_000_000 × 9 = 9_000_000; işçi SGK = 9_000_000×0,14 = 1_260_000; işsizlik 90_000
    // matrah = 20_000_000 − 1_350_000 = 18_650_000
    // GV ay1 = 10_000_000×0,15 + 8_650_000×0,20 = 1_500_000 + 1_730_000 = 3_230_000
    // net = 18_650_000 − 3_230_000 = 15_420_000
    // işveren SGK = 9_000_000×0,2075 = 1_867_500; işsizlik 180_000 → 22_047_500
    const m = monthFromGross(20_000_000, 1, 0, 0, P, { payType: 'gross', incentive: false });
    expect(m.employeeSgk).toBe(1_260_000);
    expect(m.employeeUnemployment).toBe(90_000);
    expect(m.taxBase).toBe(18_650_000);
    expect(m.incomeTax).toBe(3_230_000);
    expect(m.net).toBe(15_420_000);
    expect(m.employerSgk).toBe(1_867_500);
    expect(m.employerUnemployment).toBe(180_000);
    expect(m.employerCost).toBe(22_047_500);
    // Ay 2: kümülatif matrah 18_650_000 → tamamı %20: 3_730_000
    const m2 = monthFromGross(20_000_000, 2, m.taxBase, 0, P, { payType: 'gross', incentive: false });
    expect(m2.incomeTax).toBe(3_730_000);
  });

  test('asgari ücret istisnası açıkken gelir vergisi azalır, negatif olmaz', () => {
    // brüt 2_000_000: SGK 280_000, işsizlik 20_000, matrah 1_700_000, GV 255_000
    // istisna matrahı = 1_000_000 − round(1_000_000×0,15) = 850_000 → istisna GV 127_500
    // GV = 255_000 − 127_500 = 127_500
    // DV = round(2_000_000×0,00759)=15_180 − round(1_000_000×0,00759)=7_590 → 7_590
    // net = 2_000_000 − 300_000 − 127_500 − 7_590 = 1_564_910
    const withEx = monthFromGross(2_000_000, 1, 0, 0, P_EXEMPT, NORMAL);
    expect(withEx.incomeTax).toBe(127_500);
    expect(withEx.stampTax).toBe(7_590);
    expect(withEx.net).toBe(1_564_910);
    expect(withEx.minWageBase).toBe(850_000);
    // İstisna kapalı (aynı damga oranı): GV 255_000, DV 15_180, net 1_429_820
    const noEx = monthFromGross(2_000_000, 1, 0, 0, { ...P_EXEMPT, minWageExemption: false }, NORMAL);
    expect(noEx.incomeTax).toBe(255_000);
    expect(noEx.stampTax).toBe(15_180);
    expect(noEx.net).toBe(1_429_820);
    expect(noEx.minWageBase).toBe(0);
    // Asgari ücretin altında (yarı zamanlı) brüt 500_000: matrah 425_000, GV 63_750 − 127_500 → 0;
    // DV round(3_795) − 7_590 → 0; net = 425_000
    const low = monthFromGross(500_000, 1, 0, 0, P_EXEMPT, NORMAL);
    expect(low.incomeTax).toBe(0);
    expect(low.stampTax).toBe(0);
    expect(low.net).toBe(425_000);
  });

  test('sgdp: işsizlik kalemleri 0, işçi/işveren oranı sgdp', () => {
    // SGDP işçi 1_000_000×0,075 = 75_000; matrah 925_000; GV 138_750; net 786_250
    // SGDP işveren 1_000_000×0,2475 = 247_500 → maliyet 1_247_500 (teşvik SGDP'ye uygulanmaz)
    for (const incentive of [false, true]) {
      const m = monthFromGross(1_000_000, 1, 0, 0, P, { payType: 'sgdp', incentive });
      expect(m.employeeSgk).toBe(75_000);
      expect(m.employeeUnemployment).toBe(0);
      expect(m.incomeTax).toBe(138_750);
      expect(m.net).toBe(786_250);
      expect(m.employerSgk).toBe(247_500);
      expect(m.employerUnemployment).toBe(0);
      expect(m.employerCost).toBe(1_247_500);
    }
  });

  test('geçersiz girdi RangeError', () => {
    expect(() => monthFromGross(-1, 1, 0, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100.5, 1, 0, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100, 0, 0, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100, 13, 0, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100, 1, -1, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100, 1, 0, 0.5, P, NORMAL)).toThrow(RangeError);
    expect(() => monthFromGross(100, 1, 0, 0, { ...P, stampTaxRate: 1.5 }, NORMAL)).toThrow(RangeError);
  });

  test('hata mesajı tutar içermez', () => {
    let err: unknown;
    try {
      monthFromGross(-1_234_567, 1, 0, 0, P, NORMAL);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RangeError);
    expect((err as Error).message).not.toMatch(/1234567|1_234_567|1\.234\.567/);
  });
});

describe('grossForNet', () => {
  function netOf(g: number, month: number, cum: number, cumMw: number, p: PayrollParams, payType: 'net' | 'sgdp') {
    return monthFromGross(g, month, cum, cumMw, p, { payType, incentive: false }).net;
  }

  test('net 722.500 ay 1 → brüt 1.000.000 (en küçük)', () => {
    // brüt 999_999: SGK 140_000 (139_999,86), işsizlik 10_000, matrah 849_999, GV 127_500 (127_499,85) → net 722_499
    expect(grossForNet(722_500, 1, 0, 0, P, NORMAL)).toBe(1_000_000);
  });

  test('12. ay dilim geçişi: kümülatif 9.350.000 → brüt 1.014.706', () => {
    // brüt 1_014_706: SGK 142_059, işsizlik 10_147, matrah 862_500;
    // GV = tax(10_212_500) − tax(9_350_000) = 1_542_500 − 1_402_500 = 140_000; net 722_500
    // brüt 1_014_705: matrah 862_499, GV round(1_542_499,8)=1_542_500 − 1_402_500 → net 722_499
    expect(grossForNet(722_500, 12, 9_350_000, 0, P, NORMAL)).toBe(1_014_706);
  });

  test('net 0 → brüt 0', () => {
    expect(grossForNet(0, 1, 0, 0, P, NORMAL)).toBe(0);
  });

  test('aşırı vergide üst sınır ikiye katlanır; net ≥ hedef, bir kuruş eksiği < hedef', () => {
    // %90 dilim: net ≈ 0,85×0,10×brüt = 0,085×brüt → brüt ≈ 11,8 × hedef (2×hedef yetmez)
    const target = 1_000_000;
    const g = grossForNet(target, 1, 0, 0, P_EXTREME, NORMAL);
    expect(g).toBeGreaterThan(2 * target);
    expect(netOf(g, 1, 0, 0, P_EXTREME, 'net')).toBeGreaterThanOrEqual(target);
    expect(netOf(g - 1, 1, 0, 0, P_EXTREME, 'net')).toBeLessThan(target);
  });

  test('ulaşılamaz hedef (vergi %100) RangeError, sonsuz döngü yok', () => {
    const P100: PayrollParams = { ...P, incomeTaxBrackets: [{ upTo: null, rate: 1 }] };
    expect(() => grossForNet(1_000_000, 1, 0, 0, P100, NORMAL)).toThrow(RangeError);
  });

  test('geçersiz hedef RangeError', () => {
    expect(() => grossForNet(-5, 1, 0, 0, P, NORMAL)).toThrow(RangeError);
    expect(() => grossForNet(5.5, 1, 0, 0, P, NORMAL)).toThrow(RangeError);
  });

  test('grossForNet monoton: net arttıkça brüt azalmaz (rastgele 200 örnek)', () => {
    for (const [p, payType, seed] of [
      [P, 'net', 1],
      [P_EXEMPT, 'net', 2],
      [P_EXEMPT, 'sgdp', 3],
    ] as const) {
      const r = rng(seed);
      const month = 1 + Math.floor(r() * 12);
      const cum = Math.floor(r() * 12_000_000);
      const cumMw = Math.floor(r() * 9_350_000);
      const targets = Array.from({ length: 200 }, () => Math.floor(r() * 5_000_000)).sort((a, b) => a - b);
      let prev = -1;
      for (const t of targets) {
        const g = grossForNet(t, month, cum, cumMw, p, { payType, incentive: false });
        expect(g).toBeGreaterThanOrEqual(prev);
        // net ≥ hedef ve g gerçekten en küçük çözüm (yakın komşular hedefin altında)
        expect(netOf(g, month, cum, cumMw, p, payType)).toBeGreaterThanOrEqual(t);
        for (let k = 1; k <= 40 && g - k >= 0; k++) {
          expect(netOf(g - k, month, cum, cumMw, p, payType)).toBeLessThan(t);
        }
        prev = g;
      }
    }
  });
});

describe('roundKurus', () => {
  test('yarım yukarı', () => {
    expect(roundKurus(2.5)).toBe(3);
    expect(roundKurus(2.4999)).toBe(2);
    expect(roundKurus(10)).toBe(10);
  });
});

describe('payrollParamsSchema', () => {
  test('geçerli sentetik parametreler kabul edilir', () => {
    expect(payrollParamsSchema.parse(P)).toEqual(P);
    expect(payrollParamsSchema.parse(P_EXEMPT)).toEqual(P_EXEMPT);
  });

  test('geçersiz parametreler reddedilir', () => {
    const bad: unknown[] = [
      { ...P, minWageGross: 100.5 },
      { ...P, minWageGross: -1 },
      { ...P, stampTaxRate: 1.2 },
      { ...P, employee: { sgk: -0.1, unemployment: 0.01 } },
      { ...P, incomeTaxBrackets: [] },
      { ...P, incomeTaxBrackets: [{ upTo: 10, rate: 0.15 }] }, // son dilim sonsuz değil
      { ...P, incomeTaxBrackets: [{ upTo: null, rate: 0.15 }, { upTo: null, rate: 0.2 }] },
      { ...P, incomeTaxBrackets: [{ upTo: 20, rate: 0.15 }, { upTo: 10, rate: 0.2 }, { upTo: null, rate: 0.3 }] },
      { ...P, employer: { sgk: 0.2075, incentivePoints: 0.3, unemployment: 0.02 } }, // teşvik > oran
      { ...P, employee: { sgk: 0.1234567, unemployment: 0.01 } }, // 6 basamaktan ince oran
      { ...P, sgkCeilingMultiplier: 0 },
      { ...P, sourceNote: undefined },
    ];
    for (const b of bad) expect(payrollParamsSchema.safeParse(b).success).toBe(false);
  });
});
