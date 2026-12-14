import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import { P } from '../../cost/src/fixtures.ts';
import { costPeople, zeroedCosts } from './costs.ts';
import { makeOrg } from './fixtures.ts';
import { applyOps, finalizeForApproval } from './ops.ts';
import { rdHeadline } from './rd.ts';
import { rdAnnualOf, summarize } from './rollup.ts';
import { opBodySchema, storedOpBodySchema } from './types.ts';
import type { OpBody, OrgState, Person, ScenarioOp } from './types.ts';

let seq = 0;
const op = (body: OpBody): ScenarioOp => ({ id: `z${++seq}`, createdAt: '2026-12-10T10:00:00Z', createdBy: 'admin1', body });
const zero = (personId: string, on = true): OpBody => ({ kind: 'setCostZero', personId, on });
const run = (bodies: OpBody[], live: OrgState = makeOrg()) => applyOps(live, bodies.map(op));
const person = (s: OrgState, id: string): Person => s.people.find((p) => p.id === id)!;

describe('setCostZero işlemi', () => {
  it('bayrağı açar; kişi aktif kalır; canlı nesneye dokunmaz', () => {
    const live = makeOrg();
    const { state, results } = run([zero('p3')], live);
    expect(results[0]).toEqual({ opId: expect.any(String), ok: true });
    expect(person(state, 'p3').costZeroed).toBe(true);
    expect(person(state, 'p3').active).toBe(true);
    expect(person(live, 'p3').costZeroed).toBeUndefined();
  });

  it('bilinmeyen kişi -> notFound; aktif olmayan -> inactive', () => {
    expect(run([zero('nope')]).results[0]).toMatchObject({ ok: false, error: 'notFound' });
    const r = run([{ kind: 'removePerson', personId: 'p3' }, zero('p3')]);
    expect(r.results[1]).toMatchObject({ ok: false, error: 'inactive' });
    expect(person(r.state, 'p3').costZeroed).toBeUndefined();
  });

  it('bayrak kaldırma ve mevcut bayrakla aynı değer (no-op başarı)', () => {
    const off = run([zero('p3'), zero('p3', false)]);
    expect(off.results.every((r) => r.ok)).toBe(true);
    expect(person(off.state, 'p3').costZeroed).toBeFalsy();
    const same = run([zero('p3', false)]);
    expect(same.results[0]!.ok).toBe(true);
    const twice = run([zero('p3'), zero('p3')]);
    expect(twice.results.every((r) => r.ok)).toBe(true);
    expect(person(twice.state, 'p3').costZeroed).toBe(true);
  });
});

describe('maliyet ve sıfırlanan harita', () => {
  it('costPeople bayraklı kişi için 0 AnnualCost; zeroedCosts özgün maliyet', () => {
    const { state } = run([zero('p3')]);
    const normal = costPeople(makeOrg(), P);
    const costs = costPeople(state, P);
    expect(costs.get('p3')).toEqual({ months: null, annual: 0, monthlyAvg: 0 } satisfies AnnualCost);
    expect(costs.get('p2')).toEqual(normal.get('p2'));
    const z = zeroedCosts(state, P);
    expect([...z.keys()]).toEqual(['p3']);
    expect(z.get('p3')).toEqual(normal.get('p3'));
    expect(zeroedCosts(makeOrg(), P).size).toBe(0);
  });

  it('bayrak kaldırılınca zeroed boş, maliyet özgün', () => {
    const { state } = run([zero('p3'), zero('p3', false)]);
    expect(zeroedCosts(state, P).size).toBe(0);
    expect(costPeople(state, P).get('p3')).toEqual(costPeople(makeOrg(), P).get('p3'));
  });

  it('bayraklı kişi sonra removePerson ile çıkarılırsa çift sayılmaz', () => {
    const { state } = run([zero('p3'), { kind: 'removePerson', personId: 'p3' }]);
    expect(costPeople(state, P).has('p3')).toBe(false);
    expect(zeroedCosts(state, P).has('p3')).toBe(false);
    const sum = summarize(state, costPeople(state, P), zeroedCosts(state, P));
    expect(sum.zeroedTotal).toBe(0);
  });
});

describe('summarize sıfırlanan', () => {
  it('efor %60/%40 -> hastane başına 60/40; toplamlar sıfırlananı içermez', () => {
    const { state } = run([zero('p8')]);
    const costs = costPeople(state, P);
    const zeroed = zeroedCosts(state, P);
    const orig = zeroed.get('p8')!.annual;
    const s = summarize(state, costs, zeroed);
    expect(s.zeroedTotal).toBe(orig);
    expect(s.zeroedByHospital.get('h1')).toBe(Math.round(orig * 0.6));
    expect(s.zeroedByHospital.get('h2')).toBe(orig - Math.round(orig * 0.6));
    expect(s.total.annual).toBe(summarize(makeOrg(), costPeople(makeOrg(), P)).total.annual - orig);
    expect(s.total.rdAnnual).toBe(0);
  });

  it('kadro hastanesine göre (2026-12-14): eforu %60 h1 / %40 h2 olan h2 kadrolu kişinin tamamı h2; kalan kadro = önceki − sıfırlanan', () => {
    const { state } = run([zero('p8')]);
    const zeroed = zeroedCosts(state, P);
    const orig = zeroed.get('p8')!.annual;
    const s = summarize(state, costPeople(state, P), zeroed);
    expect(s.zeroedByPayrollHospital.get('h2')).toBe(orig);
    expect(s.zeroedByPayrollHospital.get('h1') ?? 0).toBe(0);
    const before = summarize(makeOrg(), costPeople(makeOrg(), P));
    expect(s.byPayrollHospital.get('h2')!.annual).toBe(before.byPayrollHospital.get('h2')!.annual - orig);
    expect(s.byPayrollHospital.get('h1')!.annual).toBe(before.byPayrollHospital.get('h1')!.annual);
    expect(summarize(makeOrg(), costPeople(makeOrg(), P), new Map()).zeroedByPayrollHospital.size).toBe(0);
  });

  it('ARGE payı da 0: rdBp > 0 olan bayraklı kişi kişi-yıl, pay ve ARGE maliyetinden düşer', () => {
    const base = structuredClone(makeOrg()) as OrgState;
    for (const id of ['p3', 'p8']) base.people.find((p) => p.id === id)!.rdBp = 5000;
    const before = summarize(base, costPeople(base, P));
    expect(before.total.rdBp).toBe(10000);
    const { state } = run([zero('p3')], base);
    const costs = costPeople(state, P);
    const s = summarize(state, costs, zeroedCosts(state, P));
    expect(s.total.rdBp).toBe(5000);
    expect(s.zeroedCount).toBe(1);
    expect(s.total.rdAnnual).toBe(rdAnnualOf(costs.get('p8')!.annual, 5000));
    expect(s.byDepartment.get('d1')!.rdBp).toBe(0);
    expect(s.byDepartment.get('d2')!.rdBp).toBe(5000);
    const head = rdHeadline(s)!;
    expect(head.fteBp).toBe(5000);
    expect(head.annual).toBe(s.total.rdAnnual);
    // pay: ARGE'si olan kalan kişi başına değil, bayraklı hariç çalışan sayısına göre
    expect(head.shareBp).toBe(Math.round(5000 / (s.total.headcount - 1)));
  });

  it('üçüncü argüman yoksa boş harita ve 0; mevcut alanlar aynı', () => {
    const org = makeOrg();
    const costs = costPeople(org, P);
    const a = summarize(org, costs);
    const b = summarize(org, costs, new Map());
    expect(a.zeroedByHospital.size).toBe(0);
    expect(a.zeroedTotal).toBe(0);
    expect({ ...a, zeroedByHospital: 0, zeroedTotal: 0 }).toEqual({ ...b, zeroedByHospital: 0, zeroedTotal: 0 });
  });

  it('taşınan kişi: bölüşüm yeni efora/bordro hastanesine uyar', () => {
    const { state } = run([zero('p3'), { kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' }]);
    const s = summarize(state, costPeople(state, P), zeroedCosts(state, P));
    const orig = zeroedCosts(state, P).get('p3')!.annual;
    expect(s.zeroedByHospital.get('h2')).toBe(orig);
    expect(s.zeroedByHospital.get('h1') ?? 0).toBe(0);
    const e = run([zero('p3'), { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 2500 }, { hospitalId: 'h2', bp: 7500 }] }]);
    const s2 = summarize(e.state, costPeople(e.state, P), zeroedCosts(e.state, P));
    expect(s2.zeroedByHospital.get('h1')! + s2.zeroedByHospital.get('h2')!).toBe(orig);
    expect(Math.abs(s2.zeroedByHospital.get('h2')! - orig * 0.75)).toBeLessThanOrEqual(1);
  });

  it('bayrak yoksa zeroedByHospital boş', () => {
    const s = summarize(makeOrg(), costPeople(makeOrg(), P), zeroedCosts(makeOrg(), P));
    expect(s.zeroedByHospital.size).toBe(0);
    expect(s.zeroedTotal).toBe(0);
  });
});

describe('finalizeForApproval', () => {
  it('bayraklı kişiye removePerson uygular (bağlar düzelir), bayrakları temizler', () => {
    const { state } = run([zero('p2'), zero('p1')]); // p2 birim sorumlusu, p1 departman müdürü
    const fin = finalizeForApproval(state);
    const direct = applyOps(makeOrg(), [op({ kind: 'removePerson', personId: 'p2' }), op({ kind: 'removePerson', personId: 'p1' })]).state;
    expect(fin).toEqual(direct);
    expect(fin.people.some((p) => p.costZeroed !== undefined)).toBe(false);
    expect(person(fin, 'p2').active).toBe(false);
    expect(person(fin, 'p3').managerId).toBe(null); // p3 -> p2 -> p1 -> null
    expect(fin.units.find((u) => u.id === 'u1')!.headPersonId).toBeNull();
    expect(fin.departments.find((d) => d.id === 'd1')!.headPersonId).toBeNull();
  });

  it('bayrak yoksa durum aynen; girdiyi değiştirmez', () => {
    const org = makeOrg();
    expect(finalizeForApproval(org)).toEqual(org);
    const { state } = run([zero('p3')]);
    const before = structuredClone(state);
    finalizeForApproval(state);
    expect(state).toEqual(before);
  });

  it('aktif olmayan bayraklı kişi sessizce atlanır (bayrak temizlenir)', () => {
    const s = structuredClone(makeOrg()) as OrgState;
    s.people.find((p) => p.id === 'p5')!.active = false;
    s.people.find((p) => p.id === 'p5')!.costZeroed = true;
    const fin = finalizeForApproval(s);
    expect(person(fin, 'p5').costZeroed).toBeUndefined();
  });
});

describe('Zod ve eski kayıtlar', () => {
  it('setCostZero şeması: geçerli kabul, ek anahtar/yanlış tip red', () => {
    expect(opBodySchema.safeParse({ kind: 'setCostZero', personId: 'p1', on: true }).success).toBe(true);
    expect(storedOpBodySchema.safeParse({ kind: 'setCostZero', personId: 'p1', on: false }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setCostZero', personId: 'p1', on: 'yes' }).success).toBe(false);
    expect(opBodySchema.safeParse({ kind: 'setCostZero', personId: 'p1' }).success).toBe(false);
    expect(opBodySchema.safeParse({ kind: 'setCostZero', personId: 'p1', on: true, extra: 1 }).success).toBe(false);
  });

  it('eski işlem kayıtları (bayraksız) aynen yüklenir ve uygulanır', () => {
    const old = [
      { kind: 'removePerson', personId: 'p3' },
      { kind: 'setPay', personId: 'p1', payType: 'gross', payAmount: 9_000_000 },
      { kind: 'setEffort', personId: 'p2', effort: [{ hospitalId: 'h1', bp: 10000 }] },
    ];
    const parsed = old.map((b) => storedOpBodySchema.parse(b));
    expect(parsed).toEqual(old);
    const { state, results } = applyOps(makeOrg(), parsed.map(op));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(state.people.some((p) => p.costZeroed)).toBe(false);
    expect(costPeople(state, P).size).toBe(7);
  });
});
