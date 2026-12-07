import { assertKurus, mulRate, RATE_SCALE, toMicro, weightedHalfUp } from './money.ts';
import { payrollParamsSchema } from './params.ts';
import type { PayrollParams } from './params.ts';

export type PayType = 'net' | 'sgdp' | 'gross' | 'direct';

export interface MonthLine {
  month: number;
  gross: number;
  employeeSgk: number;
  employeeUnemployment: number;
  incomeTax: number;
  stampTax: number;
  net: number;
  employerSgk: number;
  employerUnemployment: number;
  employerCost: number;
}

export type MonthResult = MonthLine & { taxBase: number; minWageBase: number };

type BordroType = 'net' | 'sgdp' | 'gross';

/** Doğrulanmış ve mikro tamsayı oranlara çevrilmiş parametreler (iç kullanım). */
export interface Compiled {
  minWage: number;
  ceiling: number;
  empSgk: number;
  empUnemp: number;
  erSgk: number;
  erIncentive: number;
  erUnemp: number;
  sgdpEmp: number;
  sgdpEr: number;
  stamp: number;
  brackets: ReadonlyArray<{ upTo: number | null; micro: number }>;
  exemption: boolean;
  /** Asgari ücret istisna matrahı (aylık). */
  mwBase: number;
  /** Asgari ücret damga vergisi istisnası (aylık). */
  mwStamp: number;
  /** grossForNet en küçük çözüm taraması için pencere (kuruş). */
  scanWindow: number;
}

/** Brüt aramada ulaşılabilecek üst sınır (kuruş); aşılırsa hedef ulaşılamaz sayılır. */
const MAX_GROSS = 1e15;
const MAX_SCAN_WINDOW = 2_000;

export function compileParams(p: PayrollParams): Compiled {
  const parsed = payrollParamsSchema.safeParse(p);
  if (!parsed.success) throw new RangeError('Geçersiz bordro parametreleri');
  const q = parsed.data;
  const empSgk = toMicro(q.employee.sgk);
  const empUnemp = toMicro(q.employee.unemployment);
  const sgdpEmp = toMicro(q.sgdp.employee);
  const stamp = toMicro(q.stampTaxRate);
  const brackets = q.incomeTaxBrackets.map((b) => ({ upTo: b.upTo, micro: toMicro(b.rate) }));
  const exemption = q.minWageExemption;

  // net(brüt)'ün ideal (yuvarlamasız) eğimi en az cMin'dir; yuvarlama hatası |e| ≤ 3 kuruş.
  // Dolayısıyla net(g1) ≥ hedef > net(g2), g1 < g2 olabilmesi için g2 − g1 < 6 / cMin gerekir.
  // Pencere 8 / cMin: ikili aramanın bulduğu sınırın altında bu kadar kuruş taranır.
  const maxEmp = Math.max(empSgk + empUnemp, sgdpEmp) / RATE_SCALE;
  const maxTax = Math.max(...brackets.map((b) => b.micro)) / RATE_SCALE;
  const cMin = (1 - maxEmp) * (1 - maxTax) - stamp / RATE_SCALE;
  const scanWindow = cMin > 0 ? Math.min(MAX_SCAN_WINDOW, Math.ceil(8 / cMin)) : MAX_SCAN_WINDOW;

  return {
    minWage: q.minWageGross,
    ceiling: mulRate(q.minWageGross, toMicro(q.sgkCeilingMultiplier, 1000)),
    empSgk,
    empUnemp,
    erSgk: toMicro(q.employer.sgk),
    erIncentive: toMicro(q.employer.incentivePoints),
    erUnemp: toMicro(q.employer.unemployment),
    sgdpEmp,
    sgdpEr: toMicro(q.sgdp.employer),
    stamp,
    brackets,
    exemption,
    // Brief: mwBase = minWageGross − round(minWageGross × (employee.sgk + employee.unemployment))
    mwBase: q.minWageGross - mulRate(q.minWageGross, empSgk + empUnemp),
    mwStamp: mulRate(q.minWageGross, stamp),
    scanWindow,
  };
}

/** Kümülatif matrah x için toplam gelir vergisi (dilimlere göre), kuruşa yarım yukarı. */
function taxOf(x: number, c: Compiled): number {
  const pairs: Array<readonly [number, number]> = [];
  let prev = 0;
  for (const b of c.brackets) {
    const hi = b.upTo === null ? x : Math.min(x, b.upTo);
    if (hi > prev) pairs.push([hi - prev, b.micro]);
    if (b.upTo === null || x <= b.upTo) break;
    prev = b.upTo;
  }
  return weightedHalfUp(pairs);
}

function assertSafeSum(x: number): void {
  if (!Number.isSafeInteger(x)) throw new RangeError('Tutar hesaplanabilir aralığın dışında');
}

/** Doğrulanmış girdilerle tek ay bordrosu (iç kullanım; girdi denetimi yapmaz). */
export function monthCore(
  gross: number,
  month: number,
  cumTaxBase: number,
  cumMinWageBase: number,
  c: Compiled,
  payType: BordroType,
  incentive: boolean,
): MonthResult {
  const isSgdp = payType === 'sgdp';
  const sgkBase = Math.min(gross, c.ceiling);
  const employeeSgk = mulRate(sgkBase, isSgdp ? c.sgdpEmp : c.empSgk);
  const employeeUnemployment = isSgdp ? 0 : mulRate(sgkBase, c.empUnemp);
  const taxBase = gross - employeeSgk - employeeUnemployment;

  const cumAfter = cumTaxBase + taxBase;
  assertSafeSum(cumAfter);
  let incomeTax = taxOf(cumAfter, c) - taxOf(cumTaxBase, c);

  const minWageBase = c.exemption ? c.mwBase : 0;
  if (c.exemption) {
    const mwAfter = cumMinWageBase + minWageBase;
    assertSafeSum(mwAfter);
    const exemptTax = taxOf(mwAfter, c) - taxOf(cumMinWageBase, c);
    incomeTax = Math.max(0, incomeTax - exemptTax);
  }

  const stampTax = Math.max(0, mulRate(gross, c.stamp) - (c.exemption ? c.mwStamp : 0));
  const net = gross - employeeSgk - employeeUnemployment - incomeTax - stampTax;

  const employerSgk = mulRate(sgkBase, isSgdp ? c.sgdpEr : c.erSgk - (incentive ? c.erIncentive : 0));
  const employerUnemployment = isSgdp ? 0 : mulRate(sgkBase, c.erUnemp);
  const employerCost = gross + employerSgk + employerUnemployment;
  assertSafeSum(employerCost);

  return {
    month,
    gross,
    employeeSgk,
    employeeUnemployment,
    incomeTax,
    stampTax,
    net,
    employerSgk,
    employerUnemployment,
    employerCost,
    taxBase,
    minWageBase,
  };
}

/**
 * net(brüt) ≥ hedef olan en küçük kuruş brüt (iç kullanım; girdi denetimi yapmaz).
 * Kesintiler negatif olmadığından net(g) ≤ g: hedefin altındaki her brüt başarısızdır.
 */
export function grossForNetCore(
  targetNet: number,
  month: number,
  cumTaxBase: number,
  cumMinWageBase: number,
  c: Compiled,
  payType: 'net' | 'sgdp',
  incentive: boolean,
): number {
  const ok = (g: number) => monthCore(g, month, cumTaxBase, cumMinWageBase, c, payType, incentive).net >= targetNet;

  let lo = targetNet - 1; // bilinen başarısız (ya da −1 nöbetçisi)
  let hi = Math.max(1, targetNet * 2);
  while (!ok(hi)) {
    lo = hi;
    hi *= 2;
    if (hi > MAX_GROSS) throw new RangeError('Hedef net bu parametrelerle hesaplanamıyor');
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  // net(g) kuruş yuvarlamaları yüzünden yerel olarak birkaç kuruş monoton değildir;
  // ikili aramanın bulduğu sınırın altında pencere boyunca daha küçük çözüm aranır.
  // Böylece sonuç gerçek en küçük çözümdür ve hedefe göre monotondur.
  let best = hi;
  const floor = Math.max(targetNet, hi - c.scanWindow);
  for (let g = hi - 1; g >= floor; g--) {
    if (ok(g)) best = g;
  }
  return best;
}

function assertMonth(month: number): void {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError('Ay 1..12 olmalı');
}

function assertBordroType(payType: string, allowed: readonly string[]): void {
  if (!allowed.includes(payType)) throw new RangeError('Geçersiz ücret tipi');
}

export function monthFromGross(
  gross: number,
  month: number,
  cumTaxBase: number,
  cumMinWageBase: number,
  p: PayrollParams,
  o: { payType: 'net' | 'sgdp' | 'gross'; incentive: boolean },
): MonthResult {
  assertKurus(gross);
  assertMonth(month);
  assertKurus(cumTaxBase);
  assertKurus(cumMinWageBase);
  assertBordroType(o.payType, ['net', 'sgdp', 'gross']);
  return monthCore(gross, month, cumTaxBase, cumMinWageBase, compileParams(p), o.payType, o.incentive === true);
}

export function grossForNet(
  targetNet: number,
  month: number,
  cumTaxBase: number,
  cumMinWageBase: number,
  p: PayrollParams,
  o: { payType: 'net' | 'sgdp'; incentive: boolean },
): number {
  assertKurus(targetNet);
  assertMonth(month);
  assertKurus(cumTaxBase);
  assertKurus(cumMinWageBase);
  assertBordroType(o.payType, ['net', 'sgdp']);
  return grossForNetCore(targetNet, month, cumTaxBase, cumMinWageBase, compileParams(p), o.payType, o.incentive === true);
}
