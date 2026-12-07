import { annualCost } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { P } from '../../cost/src/fixtures.ts';
import { costPeople, splitByBp } from './costs.ts';
import { makeOrg } from './fixtures.ts';

describe('costPeople', () => {
  it('yalnız aktif kişileri maliyetlendirir, anahtar kişi kimliğidir', () => {
    const org = makeOrg();
    const s = { ...org, people: org.people.map((p) => (p.id === 'p3' ? { ...p, active: false } : p)) };
    const m = costPeople(s, P);
    expect(m.size).toBe(7);
    expect(m.has('p3')).toBe(false);
    const p1 = org.people[0]!;
    expect(m.get('p1')).toEqual(
      annualCost({ payType: p1.payType, amount: p1.payAmount, incentive: p1.sgkIncentive }, P),
    );
  });

  it('artış oranını iletir', () => {
    const org = makeOrg();
    const base = costPeople(org, P).get('p1')!.annual;
    const raised = costPeople(org, P, 10).get('p1')!.annual;
    expect(raised).toBeGreaterThan(base);
  });
});

describe('splitByBp (en büyük kalan)', () => {
  it('toplam tam eşit, kalan kuruş en büyük kalana', () => {
    expect(splitByBp(100, [3333, 3333, 3334])).toEqual([33, 33, 34]);
    expect(splitByBp(1, [5000, 5000])).toEqual([1, 0]); // eşitlikte öndeki
    expect(splitByBp(0, [5000, 5000])).toEqual([0, 0]);
    const parts = splitByBp(1_000_003, [2500, 2500, 2500, 2500]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1_000_003);
  });
});
