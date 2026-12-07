import { assertKurus, roundKurus } from './money.ts';
import type { PayrollParams } from './params.ts';
import { compileParams, grossForNetCore, monthCore } from './payroll.ts';
import type { MonthLine, PayType } from './payroll.ts';

export interface PayInput {
  payType: PayType;
  /** net | brüt | doğrudan aylık maliyet (kuruş). */
  amount: number;
  incentive: boolean;
}

export interface AnnualCost {
  months: MonthLine[] | null;
  annual: number;
  monthlyAvg: number;
}

const PCT_SCALE = 1_000_000; // artış oranı milyonda bir yüzde hassasiyetle tam hesaplanır

/**
 * Math.round(amount × (1 + raisePct/100)), yarım yukarı.
 * Oran 6 ondalık basamakla ifade edilebiliyorsa tam aritmetikle (kayan nokta yarım hatası yok),
 * değilse doğrudan kayan nokta formülüyle hesaplanır.
 */
export function applyRaise(amount: number, raisePct: number): number {
  assertKurus(amount);
  if (!Number.isFinite(raisePct) || raisePct < -100) throw new RangeError('Geçersiz artış oranı');
  const scaled = raisePct * PCT_SCALE;
  const micro = Math.round(scaled);
  let result: number;
  if (Number.isSafeInteger(micro) && Math.abs(scaled - micro) < 1e-3) {
    const den = 100n * BigInt(PCT_SCALE);
    const num = BigInt(amount) * (den + BigInt(micro));
    result = Number((2n * num + den) / (2n * den));
  } else {
    result = roundKurus(amount * (1 + raisePct / 100));
  }
  if (!Number.isSafeInteger(result) || result < 0) throw new RangeError('Tutar hesaplanabilir aralığın dışında');
  return result;
}

const PAY_TYPES: readonly string[] = ['net', 'sgdp', 'gross', 'direct'];

/**
 * 12 aylık işveren maliyeti. raisePct verilirse önce tutara uygulanır
 * (net/sgdp: nete, gross: brüte, direct: aylık maliyete) ve maliyet yeni tutarla baştan hesaplanır.
 */
export function annualCost(input: PayInput, p: PayrollParams, raisePct?: number): AnnualCost {
  assertKurus(input.amount);
  if (!PAY_TYPES.includes(input.payType)) throw new RangeError('Geçersiz ücret tipi');
  const amount = raisePct === undefined ? input.amount : applyRaise(input.amount, raisePct);

  if (input.payType === 'direct') {
    const annual = amount * 12;
    if (!Number.isSafeInteger(annual)) throw new RangeError('Tutar hesaplanabilir aralığın dışında');
    return { months: null, annual, monthlyAvg: roundKurus(annual / 12) };
  }

  const c = compileParams(p);
  const payType = input.payType;
  const incentive = input.incentive === true;
  const months: MonthLine[] = [];
  let cumTaxBase = 0;
  let cumMinWageBase = 0;
  let annual = 0;
  for (let month = 1; month <= 12; month++) {
    const gross =
      payType === 'gross'
        ? amount
        : grossForNetCore(amount, month, cumTaxBase, cumMinWageBase, c, payType, incentive);
    const { taxBase, minWageBase, ...line } = monthCore(gross, month, cumTaxBase, cumMinWageBase, c, payType, incentive);
    cumTaxBase += taxBase;
    cumMinWageBase += minWageBase;
    annual += line.employerCost;
    months.push(line);
  }
  if (!Number.isSafeInteger(annual)) throw new RangeError('Tutar hesaplanabilir aralığın dışında');
  return { months, annual, monthlyAvg: roundKurus(annual / 12) };
}
