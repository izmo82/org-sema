import type { PayrollParams } from '@os/cost';
import { applyOps, costPeople, zeroedCosts, type OrgState, type ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { person, smallOrg } from '../chart/testFixtures.ts';
import { buildExitView, type ExitSource } from './model.ts';

// Sentetik bordro parametreleri (gerçek yıl değeri değil).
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

const live = smallOrg();
const liveCosts = costPeople(live, P);
const op = (id: string, body: ScenarioOp['body']): ScenarioOp => ({ id, createdAt: '', createdBy: '', body });
const zero = (personId: string, n: number) => op(`o${personId}${n}`, { kind: 'setCostZero', personId, on: true });

function source(id: string, name: string, ops: ScenarioOp[], raisePct = 0, base: OrgState = live): ExitSource {
  const { state } = applyOps(base, ops);
  return { id, name, raisePct, side: { state, zeroed: zeroedCosts(state, P, raisePct || undefined) } };
}
const ids = (v: ReturnType<typeof buildExitView>) => v.groups.flatMap((g) => g.people.map((c) => c.person.id));
const liveAnnual = (id: string) => liveCosts.get(id)!.annual;

describe('buildExitView', () => {
  it('çıkış yoksa boş: senaryo, grup ve kişi yok', () => {
    const v = buildExitView({ live, liveCosts, sources: [source('a', 'A', [])], selected: null });
    expect(v.count).toBe(0);
    expect(v.scenarios).toEqual([]);
    expect(v.groups).toEqual([]);
    expect(v.selected).toBeNull();
  });

  it('tek taslak: kişiler departman gruplarında (ad sırası), tutar canlı (artışsız) yıllık maliyet, hastaneye göre dağılım', () => {
    const v = buildExitView({ live, liveCosts, sources: [source('a', 'A', [zero('p6', 1), zero('p2', 1)], 10)], selected: null });
    expect(v.count).toBe(2);
    expect(v.basis).toBe('live');
    expect(v.groups.map((g) => g.department.name)).toEqual(['Finans', 'Operasyon']);
    expect(ids(v)).toEqual(['p2', 'p6']);
    expect(v.annual).toBe(liveAnnual('p2') + liveAnnual('p6'));
    expect(v.groups[0]!.annual).toBe(liveAnnual('p2'));
    expect(v.groups[0]!.people[0]!.unit?.name).toBe('Muhasebe');
    expect(v.groups[1]!.people[0]!.unit).toBeNull();
    expect(v.byHospital.map((h) => [h.hospital.id, h.count, h.annual])).toEqual([['h1', 1, liveAnnual('p2')], ['h2', 1, liveAnnual('p6')]]);
    const z = zeroedCosts(applyOps(live, [zero('p6', 1), zero('p2', 1)]).state, P, 10);
    expect(v.scenarios).toEqual([{ id: 'a', name: 'A', raisePct: 10, count: 2, annual: z.get('p2')!.annual + z.get('p6')!.annual }]);
  });

  it('iki taslakta aynı kişi bir kez sayılır; kartta iki senaryo da yazar', () => {
    const v = buildExitView({
      live, liveCosts,
      sources: [source('a', 'A', [zero('p2', 1)]), source('b', 'B', [zero('p2', 2), zero('p5', 2)])],
      selected: null,
    });
    expect(v.count).toBe(2);
    expect(ids(v)).toEqual(['p2', 'p5']);
    const p2 = v.groups[0]!.people.find((c) => c.person.id === 'p2')!;
    expect(p2.scenarios.map((s) => s.id)).toEqual(['a', 'b']);
    expect(v.scenarios.map((s) => [s.id, s.count])).toEqual([['a', 1], ['b', 2]]);
    expect(v.annual).toBe(liveAnnual('p2') + liveAnnual('p5'));
  });

  it('tek senaryo seçilince yalnız onun kişileri, tutar senaryonun ücret artışıyla', () => {
    const b = source('b', 'B', [zero('p2', 2), zero('p5', 2)], 20);
    const v = buildExitView({ live, liveCosts, sources: [source('a', 'A', [zero('p6', 1)]), b], selected: 'b' });
    expect(v.selected?.id).toBe('b');
    expect(v.basis).toBe('scenario');
    expect(ids(v)).toEqual(['p2', 'p5']);
    expect(v.annual).toBe(b.side.zeroed!.get('p2')!.annual + b.side.zeroed!.get('p5')!.annual);
    expect(v.annual).toBeGreaterThan(liveAnnual('p2') + liveAnnual('p5'));
    // senaryo listesi süzgeçten bağımsız: seçim değiştirmek için hepsi
    expect(v.scenarios.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('bilinmeyen ya da çıkışı olmayan senaryo seçimi bütün taslaklara döner', () => {
    const v = buildExitView({ live, liveCosts, sources: [source('a', 'A', [zero('p6', 1)]), source('c', 'C', [])], selected: 'c' });
    expect(v.selected).toBeNull();
    expect(ids(v)).toEqual(['p6']);
  });

  it('senaryoda eklenip çıkışı işaretlenen kişi (canlıda yok): senaryodaki tutar', () => {
    const add = op('add', { kind: 'addPerson', person: person({ id: 'pn', firstName: 'Yeni', lastName: 'Kişi', departmentId: 'd2', payAmount: 5_000_000 }) });
    const s = source('a', 'A', [add, zero('pn', 1)]);
    const v = buildExitView({ live, liveCosts, sources: [s], selected: null });
    expect(ids(v)).toEqual(['pn']);
    expect(v.annual).toBe(s.side.zeroed!.get('pn')!.annual);
  });

  it('bordro parametresi yoksa tutarlar null, kişiler yine listelenir', () => {
    const { state } = applyOps(live, [zero('p2', 1)]);
    const v = buildExitView({ live, liveCosts: null, sources: [{ id: 'a', name: 'A', raisePct: 0, side: { state, zeroed: null } }], selected: null });
    expect(ids(v)).toEqual(['p2']);
    expect(v.annual).toBeNull();
    expect(v.groups[0]!.annual).toBeNull();
    expect(v.scenarios[0]!.annual).toBeNull();
  });
});
