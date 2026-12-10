import { annualCost } from '@os/cost';
import type { AnnualCost, PayrollParams } from '@os/cost';
import type { Id, OrgState } from './types.ts';

export type CostMap = Map<Id, AnnualCost>;

const ZERO_COST = (): AnnualCost => ({ months: null, annual: 0, monthlyAvg: 0 });

/**
 * Yalnız aktif kişilerin yıllık maliyeti (12 ay, kuruş). Anahtar: kişi kimliği.
 * Senaryoda maliyeti sıfırlanan (`costZeroed`) kişi için bütün alanlar 0'dır; özgün tutar `zeroedCosts`'ta.
 */
export function costPeople(s: OrgState, p: PayrollParams, raisePct?: number): CostMap {
  const out: CostMap = new Map();
  for (const person of s.people) {
    if (!person.active) continue;
    if (person.costZeroed) { out.set(person.id, ZERO_COST()); continue; }
    out.set(
      person.id,
      annualCost(
        { payType: person.payType, amount: person.payAmount, incentive: person.sgkIncentive },
        p,
        raisePct,
      ),
    );
  }
  return out;
}

/** Maliyeti sıfırlanan aktif kişilerin ÖZGÜN yıllık maliyeti. Aktif olmayan kişi sayılmaz (çift sayım yok). */
export function zeroedCosts(s: OrgState, p: PayrollParams, raisePct?: number): CostMap {
  const out: CostMap = new Map();
  for (const person of s.people) {
    if (!person.active || !person.costZeroed) continue;
    out.set(
      person.id,
      annualCost({ payType: person.payType, amount: person.payAmount, incentive: person.sgkIncentive }, p, raisePct),
    );
  }
  return out;
}

/**
 * `total` tutarını ağırlıklara göre böler (en büyük kalan yöntemi).
 * Parçaların toplamı tam olarak `total`'dir. Kalan kuruşlar en büyük kesirli paydan başlayarak
 * dağıtılır; eşitlikte önce gelen indeks kazanır (deterministik). Ağırlık toplamı 0 ise boş dizi.
 */
export function splitByBp(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0 || sum <= 0) return [];
  const t = BigInt(total);
  const den = BigInt(sum);
  const parts: number[] = [];
  const rems: bigint[] = [];
  let given = 0n;
  for (const w of weights) {
    const num = t * BigInt(w);
    const floor = num / den;
    parts.push(Number(floor));
    rems.push(num % den);
    given += floor;
  }
  let left = Number(t - given);
  const order = weights.map((_, i) => i).sort((i, j) => (rems[j]! > rems[i]! ? 1 : rems[j]! < rems[i]! ? -1 : i - j));
  for (const i of order) {
    if (left <= 0) break;
    parts[i]! += 1;
    left -= 1;
  }
  return parts;
}
