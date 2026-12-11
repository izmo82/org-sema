import { describe, expect, it } from 'vitest';
import type { ScenarioOp } from '@os/domain';
import { makeOrg, makePerson } from '../../packages/domain/src/fixtures.ts';
import { ALL, personInScope, scopeOrg, scopeScenario } from './scope.ts';

const op = (id: string, body: ScenarioOp['body']): ScenarioOp => ({ id, createdAt: '2026-12-11T00:00:00Z', createdBy: 'a', body });
const d2only = { all: false as const, departmentIds: ['d2'] };

describe('scopeOrg', () => {
  it('tüm departmanlar: yapı aynen döner', () => {
    const o = makeOrg();
    expect(scopeOrg(o, ALL)).toBe(o);
  });

  it('tek departman: yalnız o departman, birimleri ve kişileri; hastaneler ve sürüm aynen', () => {
    const o = makeOrg();
    const s = scopeOrg(o, d2only);
    expect(s.departments.map((d) => d.id)).toEqual(['d2']);
    expect(s.units.every((u) => u.departmentId === 'd2')).toBe(true);
    expect(s.people.map((p) => p.id).sort()).toEqual(['p6', 'p7', 'p8']);
    expect(s.hospitals).toEqual(o.hospitals);
    expect(s.version).toBe(o.version);
    expect(s.rootName).toBe(o.rootName);
  });

  it('birden çok departman ve boş liste', () => {
    const o = makeOrg();
    expect(scopeOrg(o, { all: false, departmentIds: ['d1', 'd2'] }).people).toHaveLength(o.people.length);
    const none = scopeOrg(o, { all: false, departmentIds: [] });
    expect(none.people).toEqual([]);
    expect(none.departments).toEqual([]);
    expect(none.units).toEqual([]);
  });

  it('kapsam dışındaki yönetici ve sorumlu kimliği null olur', () => {
    const base = makeOrg();
    const o = { ...base, people: base.people.map((p) => (p.id === 'p6' ? { ...p, managerId: 'p1' } : p)),
      departments: base.departments.map((d) => (d.id === 'd2' ? { ...d, headPersonId: 'p1' } : d)) };
    const s = scopeOrg(o, d2only);
    expect(s.people.find((p) => p.id === 'p6')!.managerId).toBeNull();
    expect(s.departments[0]!.headPersonId).toBeNull();
    expect(JSON.stringify(s)).not.toContain('"p1"');
  });

  it('personInScope', () => {
    const o = makeOrg();
    expect(personInScope(o, d2only, 'p7')).toBe(true);
    expect(personInScope(o, d2only, 'p1')).toBe(false);
    expect(personInScope(o, d2only, 'yok')).toBe(false);
    expect(personInScope(o, ALL, 'p1')).toBe(true);
  });
});

describe('scopeScenario', () => {
  it('kapsam dışındaki kişinin ücret işlemi gönderilmez; kapsamdakinin gönderilir', () => {
    const o = makeOrg();
    const ops = [op('a', { kind: 'setPay', personId: 'p1', payType: 'net', payAmount: 9_999_999 }), op('b', { kind: 'setPay', personId: 'p7', payType: 'net', payAmount: 7_000_000 })];
    const r = scopeScenario(o, ops, false, d2only);
    expect(r.ops.map((x) => x.id)).toEqual(['b']);
    expect(JSON.stringify(r)).not.toContain('9999999');
    expect(r.scoped.state.people.find((p) => p.id === 'p7')!.payAmount).toBe(7_000_000);
    expect(r.scoped.state.people.some((p) => p.id === 'p1')).toBe(false);
  });

  it('kapsama giren ve kapsamdan çıkan kişi işlemi gösterilir; durum tam canlıdan hesaplanır', () => {
    const o = makeOrg();
    const ops = [
      op('in', { kind: 'movePerson', personId: 'p3', toDepartmentId: 'd2', toUnitId: null, toManagerId: 'p6' }),
      op('out', { kind: 'movePerson', personId: 'p8', toDepartmentId: 'd1', toUnitId: null, toManagerId: 'p1' }),
      op('other', { kind: 'setRd', personId: 'p2', rdBp: 0 }),
    ];
    const r = scopeScenario(o, ops, false, d2only);
    expect(r.ops.map((x) => x.id)).toEqual(['in', 'out']);
    const ids = r.scoped.state.people.map((p) => p.id).sort();
    expect(ids).toContain('p3');
    expect(ids).not.toContain('p8');
    expect(r.scoped.state.people.find((p) => p.id === 'p3')!.managerId).toBe('p6');
  });

  it('kapsamdaki departmana kişi ekleme gösterilir, diğerine eklenen gizlenir', () => {
    const o = makeOrg();
    const ops = [
      op('x', { kind: 'addPerson', person: makePerson({ id: 'n1', departmentId: 'd2', employeeNo: 'N1' }) }),
      op('y', { kind: 'addPerson', person: makePerson({ id: 'n2', departmentId: 'd1', employeeNo: 'N2', payAmount: 8_888_888 }) }),
    ];
    const r = scopeScenario(o, ops, false, d2only);
    expect(r.ops.map((x) => x.id)).toEqual(['x']);
    expect(JSON.stringify(r)).not.toContain('8888888');
    expect(r.scoped.state.people.some((p) => p.id === 'n1')).toBe(true);
  });

  it('çok kişili kadro hastanesi işleminden kapsam dışındaki kişiler çıkarılır', () => {
    const o = makeOrg();
    const r = scopeScenario(o, [op('m', { kind: 'setPayrollHospital', personIds: ['p1', 'p7', 'p8'], hospitalId: 'h2' })], false, d2only);
    expect(r.ops[0]!.body).toMatchObject({ personIds: ['p7', 'p8'] });
  });

  it('işlem sonuçları yalnız gönderilen işlemler için', () => {
    const o = makeOrg();
    const ops = [op('bad1', { kind: 'removePerson', personId: 'yok' }), op('bad2', { kind: 'setRd', personId: 'p7', rdBp: 20000 })];
    const r = scopeScenario(o, ops, false, d2only);
    expect(r.scoped.results.every((x) => r.ops.some((k) => k.id === x.opId))).toBe(true);
  });

  it('onaylanmış senaryo: durum güncel canlının süzülmüşü, işlemler yeniden uygulanmaz', () => {
    const o = makeOrg();
    const r = scopeScenario(o, [op('a', { kind: 'removePerson', personId: 'p7' })], true, d2only);
    expect(r.scoped.state).toEqual(scopeOrg(o, d2only));
    expect(r.scoped.results).toEqual([]);
    expect(r.ops.map((x) => x.id)).toEqual(['a']);
  });
});
