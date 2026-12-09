import { describe, expect, it } from 'vitest';
import { makeOrg } from './fixtures.ts';
import { opBodySchema, personSchema, unitSchema, departmentSchema } from './types.ts';
import { validateState } from './validate.ts';
import type { OrgState } from './types.ts';

function mutate(fn: (s: OrgState) => void): OrgState {
  const s = structuredClone(makeOrg());
  fn(s);
  return s;
}
const has = (s: OrgState, path: string, error: string) =>
  validateState(s).some((p) => p.path === path && p.error === error);

describe('validateState', () => {
  it('sağlam fixture sorunsuz', () => {
    expect(validateState(makeOrg())).toEqual([]);
  });

  it('yinelenen aktif sicil', () => {
    const s = mutate((s) => { s.people[2]!.employeeNo = '1001'; });
    expect(has(s, 'people[2].employeeNo', 'duplicateEmployeeNo')).toBe(true);
  });

  it('ayrılmış kişiyle sicil çakışması sorun değil', () => {
    const s = mutate((s) => { s.people[2]!.employeeNo = '1001'; s.people[2]!.active = false; });
    expect(validateState(s).filter((p) => p.error === 'duplicateEmployeeNo')).toEqual([]);
  });

  it('yönetici döngüsü', () => {
    const s = mutate((s) => { s.people[0]!.managerId = 'p3'; });
    const errs = validateState(s).filter((p) => p.error === 'cycle');
    expect(errs.map((e) => e.path).sort()).toEqual(['people[0].managerId', 'people[1].managerId', 'people[2].managerId']);
  });

  it('efor toplamı ve bilinmeyen efor hastanesi', () => {
    const s = mutate((s) => { s.people[3]!.effort = [{ hospitalId: 'h1', bp: 9000 }]; });
    expect(has(s, 'people[3].effort', 'effortSum')).toBe(true);
    const t = mutate((s) => { s.people[3]!.effort = [{ hospitalId: 'hx', bp: 10000 }]; });
    expect(has(t, 'people[3].effort[0].hospitalId', 'unknownHospital')).toBe(true);
  });

  it('var olmayan birim, departman, hastane, yönetici referansları', () => {
    const s = mutate((s) => {
      s.people[1]!.unitId = 'ux';
      s.people[2]!.departmentId = 'dx';
      s.people[3]!.payrollHospitalId = 'hx';
      s.people[4]!.managerId = 'px';
    });
    expect(has(s, 'people[1].unitId', 'unknownUnit')).toBe(true);
    expect(has(s, 'people[2].departmentId', 'unknownDepartment')).toBe(true);
    expect(has(s, 'people[3].payrollHospitalId', 'unknownHospital')).toBe(true);
    expect(has(s, 'people[4].managerId', 'unknownManager')).toBe(true);
  });

  it('birim-departman uyuşmazlığı ve birimin var olmayan departmanı', () => {
    const s = mutate((s) => { s.people[1]!.departmentId = 'd2'; s.units[2]!.departmentId = 'dx'; });
    expect(has(s, 'people[1].unitId', 'unitDepartmentMismatch')).toBe(true);
    expect(has(s, 'units[2].departmentId', 'unknownDepartment')).toBe(true);
  });

  it('sorumlu kişi referansı ve yinelenen id', () => {
    const s = mutate((s) => { s.units[0]!.headPersonId = 'px'; s.departments[1]!.id = 'd1'; });
    expect(has(s, 'units[0].headPersonId', 'unknownPerson')).toBe(true);
    expect(has(s, 'departments[1].id', 'duplicateId')).toBe(true);
  });
});

describe('opBodySchema', () => {
  const p = makeOrg().people[0]!;
  const ok = (v: unknown) => opBodySchema.safeParse(v).success;

  it('her türün geçerli halini kabul eder', () => {
    const u = makeOrg().units[0]!;
    const d = makeOrg().departments[0]!;
    expect(ok({ kind: 'movePerson', personId: 'p1', toDepartmentId: 'd1', toUnitId: null, toManagerId: null })).toBe(true);
    expect(ok({ kind: 'addPerson', person: p })).toBe(true);
    expect(ok({ kind: 'removePerson', personId: 'p1' })).toBe(true);
    expect(ok({ kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' })).toBe(true);
    expect(ok({ kind: 'addUnit', unit: u })).toBe(true);
    expect(ok({ kind: 'removeUnit', unitId: 'u1', moveMembersToUnitId: null })).toBe(true);
    expect(ok({ kind: 'addDepartment', department: d })).toBe(true);
    expect(ok({ kind: 'setPayrollHospital', personIds: ['p1'], hospitalId: 'h1' })).toBe(true);
    expect(ok({ kind: 'setEffort', personId: 'p1', effort: [{ hospitalId: 'h1', bp: 10000 }] })).toBe(true);
    expect(ok({ kind: 'setPay', personId: 'p1', payType: 'direct', payAmount: 100 })).toBe(true);
  });

  it('bilinmeyen alanları reddeder (üst düzey ve iç içe)', () => {
    expect(ok({ kind: 'removePerson', personId: 'p1', extra: 1 })).toBe(false);
    expect(ok({ kind: 'addPerson', person: { ...p, extra: 1 } })).toBe(false);
    expect(ok({ kind: 'setEffort', personId: 'p1', effort: [{ hospitalId: 'h1', bp: 10000, x: 1 }] })).toBe(false);
  });

  it('bilinmeyen tür, boş id reddedilir', () => {
    expect(ok({ kind: 'nope' })).toBe(false);
    expect(ok({ kind: 'removePerson', personId: '' })).toBe(false);
    expect(ok({ kind: 'moveUnit', unitId: '', toDepartmentId: 'd1' })).toBe(false);
    expect(ok({ kind: 'setPayrollHospital', personIds: [''], hospitalId: 'h1' })).toBe(false);
  });

  it('bp tamsayı 1..10000 olmalı', () => {
    const e = (bp: number) => ({ kind: 'setEffort', personId: 'p1', effort: [{ hospitalId: 'h1', bp }] });
    expect(ok(e(0))).toBe(false);
    expect(ok(e(10001))).toBe(false);
    expect(ok(e(1.5))).toBe(false);
    expect(ok(e(1))).toBe(true);
  });

  it('payAmount güvenli, negatif olmayan tamsayı; payType kapalı küme', () => {
    const pay = (payAmount: number, payType = 'net') => ({ kind: 'setPay', personId: 'p1', payType, payAmount });
    expect(ok(pay(-1))).toBe(false);
    expect(ok(pay(1.5))).toBe(false);
    expect(ok(pay(2 ** 60))).toBe(false);
    expect(ok(pay(0))).toBe(true);
    expect(ok(pay(5, 'weekly'))).toBe(false);
  });

  it('startDate YYYY-MM-DD ve gerçek tarih olmalı', () => {
    const sd = (startDate: string) => ok({ kind: 'addPerson', person: { ...p, startDate } });
    expect(sd('2024-02-29')).toBe(true);
    expect(sd('2024-2-9')).toBe(false);
    expect(sd('2023-02-29')).toBe(false);
    expect(sd('2024-13-01')).toBe(false);
    expect(sd('')).toBe(false);
  });

  it('personSchema, unitSchema, departmentSchema dışa açıktır', () => {
    expect(personSchema.safeParse(p).success).toBe(true);
    expect(unitSchema.safeParse(makeOrg().units[0]).success).toBe(true);
    expect(departmentSchema.safeParse(makeOrg().departments[0]).success).toBe(true);
    expect(personSchema.safeParse({ ...p, unitId: '' }).success).toBe(false);
  });
});

describe('işe başlama tarihi bilinmeyebilir (kullanıcı kararı 2026-12-09: BT Excel\'inde tarih yok)', () => {
  it('startDate null geçerli; dolu ama bozuk tarih yine hata', () => {
    expect(validateState(mutate((s) => { s.people[0]!.startDate = null; }))).toEqual([]);
    expect(has(mutate((s) => { s.people[0]!.startDate = '2026-1-1'; }), 'people[0].startDate', 'invalidStartDate')).toBe(true);
  });
  it('kişi şeması null tarihi kabul eder', () => {
    const p = { ...makeOrg().people[0]!, startDate: null };
    expect(personSchema.safeParse(p).success).toBe(true);
  });
});

describe('rdBp (ARGE süresi %)', () => {
  const p = makeOrg().people[0]!;
  const { rdBp: _yok, ...rdBpsiz } = p;
  it('rdBp olmayan kişi gövdesi 0 ile kabul edilir', () => {
    const r = personSchema.parse(rdBpsiz);
    expect(r.rdBp).toBe(0);
    const o = opBodySchema.safeParse({ kind: 'addPerson', person: rdBpsiz });
    expect(o.success).toBe(true);
    if (o.success && o.data.kind === 'addPerson') expect(o.data.person.rdBp).toBe(0);
  });
  it('0..10000 tamsayı kabul; 10001, -1, 12.5 reddedilir', () => {
    expect(personSchema.safeParse({ ...p, rdBp: 10000 }).success).toBe(true);
    expect(personSchema.safeParse({ ...p, rdBp: 0 }).success).toBe(true);
    for (const bad of [10001, -1, 12.5]) expect(personSchema.safeParse({ ...p, rdBp: bad }).success).toBe(false);
  });
});
