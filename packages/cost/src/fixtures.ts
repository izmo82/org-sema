import type { PayrollParams } from './params.ts';

// Sentetik bordro parametreleri (gerçek yıl değeri değil; elle hesap kolay olsun diye).
// Para kuruş cinsinden: asgari ücret 1_000_000 = 10.000 ₺.
export const P: PayrollParams = {
  year: 2099,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2075, incentivePoints: 0.05, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0,
  incomeTaxBrackets: [
    { upTo: 10_000_000, rate: 0.15 },
    { upTo: null, rate: 0.2 },
  ],
  minWageExemption: false,
  verified: false,
  sourceNote: 'test: sentetik',
};

// Asgari ücret istisnası ve damga vergisi açık sentetik varyant.
export const P_EXEMPT: PayrollParams = { ...P, stampTaxRate: 0.00759, minWageExemption: true };

// Aşırı vergi: %90 dilim. net(2×hedef) < hedef olur; üst sınır ikiye katlanarak büyümeli.
export const P_EXTREME: PayrollParams = {
  ...P,
  incomeTaxBrackets: [{ upTo: null, rate: 0.9 }],
};

// Deterministik sözde rastgele üreteç (mulberry32); testler tekrarlanabilir olsun.
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
