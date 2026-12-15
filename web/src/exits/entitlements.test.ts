import { annualCost, exitEntitlements, type ExitParams, type PayrollParams } from '@os/cost';
import { applyOps, costPeople, zeroedCosts, type OrgState, type ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import { buildExitPay } from './entitlements.ts';
import { buildExitView, type ExitSource } from './model.ts';

// Sentetik parametreler (gerçek yıl değeri değil).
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
const E: ExitParams = {
  year: 2099,
  severanceDaysPerYear: 30,
  severanceMinYears: 1,
  severanceCeilings: [{ from: '2099-01-01', amount: 6_000_000 }],
  noticeTiers: [{ minMonths: 0, weeks: 2 }, { minMonths: 6, weeks: 4 }, { minMonths: 18, weeks: 6 }, { minMonths: 36, weeks: 8 }],
  leaveTiers: [{ minYears: 1, days: 14 }, { minYears: 6, days: 20 }, { minYears: 15, days: 26 }],
  unusedLeaveYears: 1,
  verified: false,
  sourceNote: '',
};

const base = (): OrgState => {
  const s = smallOrg();
  // p4: brüt 8.000.000, 2090'da başlamış; p5: net, 2095; p2: giriş tarihi yok; p9: doğrudan maliyet
  s.people = s.people.map((p) => (p.id === 'p4' ? { ...p, startDate: '2090-01-15' } : p.id === 'p5' ? { ...p, startDate: '2095-03-01' } : p.id === 'p2' ? { ...p, startDate: null } : p));
  return s;
};
const live = base();
const op = (personId: string): ScenarioOp => ({ id: `o${personId}`, createdAt: '', createdBy: '', body: { kind: 'setCostZero', personId, on: true } });
function view(ids: string[], raisePct = 0, selected: string | null = null) {
  const { state } = applyOps(live, ids.map(op));
  const src: ExitSource = { id: 's1', name: 'S1', raisePct, side: { state, zeroed: zeroedCosts(state, P, raisePct || undefined) } };
  return buildExitView({ live, liveCosts: costPeople(live, P), sources: [src], selected });
}
const payRows = [{ year: 2099, params: P }];
const exitRows = [{ year: 2099, revision: 1, params: E }];

describe('buildExitPay', () => {
  it('brüt ücretli kişi: haklar çıkış ayındaki brütle, motorla aynı', () => {
    const r = buildExitPay({ view: view(['p4']), exitDate: '2099-06-30', payrollRows: payRows, exitRows });
    const p4 = r.byPerson.get('p4');
    expect(p4).toEqual({ gross: 8_000_000, ...exitEntitlements({ grossMonthly: 8_000_000, startDate: '2090-01-15', exitDate: '2099-06-30' }, E) });
    expect(r.params).toBe(E);
    expect(r.total).toMatchObject({ count: 1, missing: 0, severance: p4!.ok ? p4!.severance : -1 });
  });

  it('net ücretli kişinin brütü çıkış ayının bordro satırından', () => {
    const r = buildExitPay({ view: view(['p5']), exitDate: '2099-06-30', payrollRows: payRows, exitRows });
    const gross = annualCost({ payType: 'net', amount: 5_000_000, incentive: false }, P).months![5]!.gross;
    expect(r.byPerson.get('p5')).toMatchObject({ ok: true, gross });
  });

  it('seçili senaryoda ücret artışı uygulanır', () => {
    const r = buildExitPay({ view: view(['p4'], 10, 's1'), exitDate: '2099-06-30', payrollRows: payRows, exitRows, raisePct: 10 });
    expect(r.byPerson.get('p4')).toMatchObject({ ok: true, gross: 8_800_000 });
  });

  it('hesaplanamayanlar nedenleriyle ayrı; toplamlar yalnız hesaplananları içerir', () => {
    const r = buildExitPay({ view: view(['p4', 'p2', 'p9']), exitDate: '2099-06-30', payrollRows: payRows, exitRows });
    expect(r.missing.map((m) => [m.card.person.id, m.reason]).sort()).toEqual([['p2', 'noStartDate'], ['p9', 'directPay']]);
    const p4 = r.byPerson.get('p4')!;
    if (!p4.ok) throw new Error('beklenmedik');
    expect(r.total).toMatchObject({ count: 3, missing: 2, total: p4.total });
    const h1 = r.rows.find((x) => x.hospital.id === 'h1')!;
    expect(h1).toMatchObject({ count: 3, missing: 2, total: p4.total });
  });

  it('maliyet–fayda: net fayda = yıllık tasarruf − ödeme; geri dönüş = ödeme / aylık tasarruf', () => {
    const v = view(['p4']);
    const r = buildExitPay({ view: v, exitDate: '2099-06-30', payrollRows: payRows, exitRows });
    const annual = v.annual!;
    expect(r.total.annual).toBe(annual);
    expect(r.total.net).toBe(annual - r.total.total);
    expect(r.total.paybackMonths).toBeCloseTo((r.total.total * 12) / annual, 10);
  });

  it('hesaplanamayan varken net fayda ve geri dönüş yalnız hesaplananların tasarrufuyla (eksik kişinin tasarrufu sayılmaz)', () => {
    const v = view(['p4', 'p2']);
    const r = buildExitPay({ view: v, exitDate: '2099-06-30', payrollRows: payRows, exitRows });
    const p4card = v.groups.flatMap((g) => g.people).find((c) => c.person.id === 'p4')!;
    expect(r.total.annual).toBe(v.annual); // tasarruf sütunu herkes
    expect(r.total.computedAnnual).toBe(p4card.annual);
    expect(r.total.net).toBe(p4card.annual! - r.total.total);
    expect(r.total.paybackMonths).toBeCloseTo((r.total.total * 12) / p4card.annual!, 10);
  });

  it('yılın çıkış parametresi yoksa herkes noExitParams; bordro parametresi yoksa noPayrollParams; tarih yoksa noDate', () => {
    const a = buildExitPay({ view: view(['p4']), exitDate: '2100-01-10', payrollRows: payRows, exitRows });
    expect([a.params, a.missing[0]?.reason]).toEqual([null, 'noExitParams']);
    const b = buildExitPay({ view: view(['p4']), exitDate: '2099-06-30', payrollRows: [], exitRows });
    expect(b.missing[0]?.reason).toBe('noPayrollParams');
    const c = buildExitPay({ view: view(['p4']), exitDate: '', payrollRows: payRows, exitRows });
    expect([c.year, c.missing[0]?.reason, c.total.total]).toEqual([null, 'noDate', 0]);
  });

  it('bordro parametresi çıkış yılından önceki en son yıldan alınır', () => {
    const later = { ...E, year: 2100, severanceCeilings: [{ from: '2100-01-01', amount: 6_000_000 }] };
    const r = buildExitPay({ view: view(['p4']), exitDate: '2100-03-01', payrollRows: payRows, exitRows: [...exitRows, { year: 2100, revision: 1, params: later }] });
    expect(r.byPerson.get('p4')).toMatchObject({ ok: true, gross: 8_000_000 });
  });
});

describe('buildExitPay: girilen kalan izin günü (2026-12-15)', () => {
  const bal = (personId: string, days: number, asOf: string) => ({ personId, days, asOf, updatedAt: '2099-01-01T00:00:00.000Z' });
  const run = (leaveRows: ReturnType<typeof bal>[] | undefined, exitDate = '2099-06-30', ids = ['p4']) =>
    buildExitPay({ view: view(ids), exitDate, payrollRows: payRows, exitRows, leaveRows });

  it('kalan günü girilen kişide girilen gün kullanılır', () => {
    const r = run([bal('p4', 5, '2099-06-01')]);
    const want = exitEntitlements({ grossMonthly: 8_000_000, startDate: '2090-01-15', exitDate: '2099-06-30', unusedLeaveDays: 5 }, E);
    expect(r.byPerson.get('p4')).toEqual({ gross: 8_000_000, ...want });
    expect(want.ok && want.leaveSource).toBe('entered');
    expect(r.staleLeave.size).toBe(0);
  });
  it('girilmeyen kişide varsayım sürer', () => {
    const p4 = run([bal('p5', 3, '2099-06-01')]).byPerson.get('p4');
    expect(p4?.ok && p4.leaveSource).toBe('assumed');
    expect(run(undefined).byPerson.get('p4')).toEqual(run([]).byPerson.get('p4'));
  });
  it('girildiği tarihten sonra yıldönümü varsa leaveStale ve sayaç', () => {
    const r = run([bal('p4', 5, '2099-01-01')]);
    expect(r.staleLeave.has('p4')).toBe(true);
    expect(r.staleLeaveCount).toBe(1);
    const p4 = r.byPerson.get('p4');
    expect(p4?.ok && p4.leaveDays).toBe(5);
  });
  it('kalan gün var ama giriş tarihi yok → noStartDate', () => {
    const r = run([bal('p2', 5, '2099-06-01')], '2099-06-30', ['p2']);
    expect(r.byPerson.get('p2')).toEqual({ ok: false, reason: 'noStartDate' });
    expect(r.staleLeaveCount).toBe(0);
  });
  it("çıkış günü asOf'tan önce: girilen gün kullanılır, leaveStale false", () => {
    const r = run([bal('p4', 7.5, '2099-12-01')]);
    const p4 = r.byPerson.get('p4');
    expect(p4?.ok && [p4.leaveSource, p4.leaveDays]).toEqual(['entered', 7.5]);
    expect(r.staleLeave.has('p4')).toBe(false);
  });
});
