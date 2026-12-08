import { applyOps, type OrgState, type ScenarioOp } from '@os/domain';
import type { PayrollParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { largeOrg } from '../chart/testFixtures.ts';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { liveSide, scenarioSide } from './data.ts';

const P: PayrollParams = {
  year: 2026,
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
const rows: ParamsRow[] = [{ year: 2026, params: P }];

/** Bir kişinin kadro hastanesini değiştiren işlem (onaydan sonra canlıda zaten uygulanmış). */
function moveOp(s: OrgState): { op: ScenarioOp; approvedLive: OrgState } {
  const p = s.people.find((x) => x.active)!;
  const to = s.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
  const op: ScenarioOp = { id: 'op1', createdAt: '2026-12-08T00:00:00Z', createdBy: 'u1', body: { kind: 'setPayrollHospital', personIds: [p.id], hospitalId: to.id } };
  return { op, approvedLive: applyOps(s, [op]).state };
}

describe('scenarioSide: onaylanmış senaryonun görünümü canlıdır (işlemler canlıda; fix 1 D3)', () => {
  it('onaylanmış: işlemler yeniden uygulanmaz; durum, maliyet ve özet canlıyla aynı, işlem sonucu yok', () => {
    const { op, approvedLive } = moveOp(largeOrg());
    const side = scenarioSide(approvedLive, rows, { paramsYear: 2026, raisePct: 10, status: 'approved' }, [op]);
    const live = liveSide(approvedLive, rows);
    expect(side.state).toBe(approvedLive);
    expect(side.results).toEqual([]);
    expect(side.summary).toEqual(live.summary);
    expect(side.raisePct).toBe(0);
  });
  it('taslak ve arşivlenmiş: işlemler güncel canlıya uygulanır (önceki davranış)', () => {
    const base = largeOrg();
    const { op } = moveOp(base);
    for (const status of ['draft', 'archived'] as const) {
      const side = scenarioSide(base, rows, { paramsYear: 2026, raisePct: 0, status }, [op]);
      expect(side.results.map((r) => r.ok)).toEqual([true]);
      expect(side.state).toEqual(applyOps(base, [op]).state);
    }
  });
});
