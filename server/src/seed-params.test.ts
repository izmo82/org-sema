// Tohumun 2026 bordro parametreleri resmî kaynaklardaki örnek hesapları birebir verir mi (kaynaklar:
// .superpowers/sdd/2026-12-07-organizasyon-semasi/task-15a-evidence/sources.md, docs/IMPLEMENTATION_STATUS.md).
// Maliyet motorunun kendi testleri sentetik parametre kullanır; bu dosya yalnız tohum satırını denetler.
import { annualCost, monthFromGross, payrollParamsSchema } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { SEED_PARAMS_2026 } from './seed.ts';

const P = SEED_PARAMS_2026;

describe('tohum 2026 bordro parametreleri (resmî)', () => {
  it('şemaya uyar, doğrulanmadı işaretli, her değerin kaynağı notta', () => {
    expect(payrollParamsSchema.parse(P)).toEqual(P);
    expect(P.year).toBe(2026);
    expect(P.verified).toBe(false);
    for (const host of ['gib.gov.tr', 'sgk.gov.tr', 'csgb.gov.tr']) expect(P.sourceNote).toContain(host);
    expect(P.sourceNote).toContain('2026-12-08');
  });

  it('GİB/ÇSGB asgari ücret 2026: brüt 33.030,00 → SGK 4.624,20, işsizlik 330,30, GV 0, DV 0, net 28.075,50', () => {
    const m = monthFromGross(P.minWageGross, 1, 0, 0, P, { payType: 'net', incentive: false });
    expect(P.minWageGross).toBe(3_303_000);
    expect(m.employeeSgk).toBe(462_420);
    expect(m.employeeUnemployment).toBe(33_030);
    expect(m.incomeTax).toBe(0);
    expect(m.stampTax).toBe(0);
    expect(m.net).toBe(2_807_550);
  });

  it('ÇSGB işveren maliyeti 2026: teşviksiz 40.874,63; 2 puan indirimle 40.214,03 (işsizlik 660,60)', () => {
    const none = monthFromGross(P.minWageGross, 1, 0, 0, P, { payType: 'net', incentive: false });
    expect(none.employerSgk).toBe(718_403);
    expect(none.employerUnemployment).toBe(66_060);
    expect(none.employerCost).toBe(4_087_463);
    const inc = monthFromGross(P.minWageGross, 1, 0, 0, P, { payType: 'net', incentive: true });
    expect(inc.employerSgk).toBe(652_343);
    expect(inc.employerCost).toBe(4_021_403);
  });

  it('asgari ücret neti 12 ay boyunca aynı brüte çözülür (istisna dilim geçişini karşılar)', () => {
    const r = annualCost({ payType: 'net', amount: 2_807_550, incentive: false }, P);
    for (const m of r.months!) {
      expect(m.gross).toBe(3_303_000);
      expect(m.incomeTax).toBe(0);
    }
  });

  it('SGK tavanı 297.270,00 (SGK prime esas kazanç üst sınırı 2026)', () => {
    const high = monthFromGross(40_000_000, 1, 0, 0, P, { payType: 'gross', incentive: false });
    expect(high.employeeSgk).toBe(Math.round(29_727_000 * 0.14));
  });

  it('GİB 2026 ücret tarifesi: dilim vergileri 28.500 / 70.500 / 367.500 / 1.697.500', () => {
    const b = P.incomeTaxBrackets;
    expect(b.map((x) => x.upTo)).toEqual([19_000_000, 40_000_000, 150_000_000, 530_000_000, null]);
    expect(b.map((x) => x.rate)).toEqual([0.15, 0.2, 0.27, 0.35, 0.4]);
    let prev = 0;
    let tax = 0;
    const cum: number[] = [];
    for (const x of b.slice(0, -1)) {
      tax += (x.upTo! - prev) * x.rate;
      prev = x.upTo!;
      cum.push(Math.round(tax));
    }
    expect(cum).toEqual([2_850_000, 7_050_000, 36_750_000, 169_750_000]);
  });
});
