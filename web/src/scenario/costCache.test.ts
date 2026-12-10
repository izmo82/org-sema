import { applyOps, costPeople } from '@os/domain';
import type { PayrollParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { largeOrg } from '../chart/testFixtures.ts';
import { createCostCache } from './costCache.ts';

const P: PayrollParams = {
  year: 2099,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2075, incentivePoints: 0.05, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0,
  incomeTaxBrackets: [{ upTo: 10_000_000, rate: 0.15 }, { upTo: null, rate: 0.2 }],
  minWageExemption: false,
  verified: false,
  sourceNote: 'test: sentetik',
};

describe('maliyet önbelleği (ücret girdisi başına bir kez hesap)', () => {
  it('costPeople ile birebir aynı sonuç (artışlı ve artışsız)', () => {
    const s = largeOrg();
    const cache = createCostCache();
    expect(cache(s, P)).toEqual(costPeople(s, P));
    expect(cache(s, P, 12.5)).toEqual(costPeople(s, P, 12.5));
  });
  it('işlemden sonra yalnız değişen kişi yeniden hesaplanır; sonuç yine aynı', () => {
    const s = largeOrg();
    const cache = createCostCache();
    cache(s, P);
    const misses0 = cache.misses();
    const p = s.people[3]!;
    const v = applyOps(s, [{ id: 'o', createdAt: '', createdBy: '', body: { kind: 'setPay', personId: p.id, payType: 'gross', payAmount: 7_777_700 } }]).state;
    expect(cache(v, P)).toEqual(costPeople(v, P));
    expect(cache.misses() - misses0).toBe(1);
  });
  it('farklı parametre yılı ayrı anahtardır', () => {
    const s = largeOrg();
    const cache = createCostCache();
    const a = cache(s, P);
    const b = cache(s, { ...P, year: 2100, minWageGross: 2_000_000 });
    expect(b).toEqual(costPeople(s, { ...P, year: 2100, minWageGross: 2_000_000 }));
    expect(a).not.toEqual(b);
  });
});

describe('maliyet önbelleği: maliyeti sıfırlanan kişi', () => {
  it('costPeople ile birebir aynı (bayraklı kişi 0)', () => {
    const { state } = applyOps(largeOrg(), [{ id: 'z', createdAt: '', createdBy: 'u', body: { kind: 'setCostZero', personId: largeOrg().people.find((p) => p.active)!.id, on: true } }]);
    const cache = createCostCache();
    const c = cache(state, P);
    expect(c).toEqual(costPeople(state, P));
    expect(c.get(state.people.find((p) => p.costZeroed)!.id)!.annual).toBe(0);
  });
});
