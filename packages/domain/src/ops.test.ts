import { describe, expect, it } from 'vitest';
import { makeOrg, makePerson } from './fixtures.ts';
import { applyOps, splitEvenly, validateEffort, wouldCycle } from './ops.ts';
import { opBodySchema, storedOpBodySchema } from './types.ts';
import type { OpBody, OrgState, Person, ScenarioOp } from './types.ts';

let seq = 0;
const op = (body: OpBody): ScenarioOp => ({
  id: `op${++seq}`,
  createdAt: '2026-12-07T10:00:00Z',
  createdBy: 'admin1',
  body,
});

function run(body: OpBody, live: OrgState = makeOrg()) {
  const { state, results } = applyOps(live, [op(body)]);
  return { live, state, result: results[0]! };
}
const person = (s: OrgState, id: string): Person => {
  const p = s.people.find((x) => x.id === id);
  if (!p) throw new Error(`yok: ${id}`);
  return p;
};

describe('applyOps genel', () => {
  it('canlı nesneye dokunmaz, version aynen taşınır', () => {
    const live = makeOrg();
    const { state } = applyOps(live, [
      op({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: 'u2', toManagerId: 'p4' }),
    ]);
    expect(state).not.toBe(live);
    expect(state.version).toBe(7);
    expect(person(live, 'p3').unitId).toBe('u1'); // dondurulmuş canlı değişmedi
  });

  it('uygulanamayan işlem sonrakileri engellemez; results sırası ops sırasıdır', () => {
    const ops = [
      op({ kind: 'removePerson', personId: 'nope' }),
      op({ kind: 'setPay', personId: 'p1', payType: 'gross', payAmount: 9_000_000 }),
      op({ kind: 'setEffort', personId: 'p1', effort: [{ hospitalId: 'h1', bp: 9999 }] }),
    ];
    const { state, results } = applyOps(makeOrg(), ops);
    expect(results.map((r) => r.opId)).toEqual(ops.map((o) => o.id));
    expect(results.map((r) => r.ok)).toEqual([false, true, false]);
    expect(person(state, 'p1').payType).toBe('gross');
  });

  it('sonraki işlemler önceki işlemlerin sonucunu görür', () => {
    const { results } = applyOps(makeOrg(), [
      op({ kind: 'removePerson', personId: 'p5' }),
      op({ kind: 'setPay', personId: 'p5', payType: 'net', payAmount: 1 }),
    ]);
    expect(results[0]!.ok).toBe(true);
    expect(results[1]).toMatchObject({ ok: false, error: 'inactive' });
  });
});

describe('movePerson', () => {
  it('kişiyi yeni birime ve yöneticiye taşır', () => {
    const { state, result } = run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: 'u2', toManagerId: 'p4' });
    expect(result.ok).toBe(true);
    expect(person(state, 'p3')).toMatchObject({ unitId: 'u2', managerId: 'p4', departmentId: 'd1' });
  });

  it('başka departmana taşır; ekibi (doğrudan bağlılar) yerinde kalır ve ona bağlı kalır', () => {
    const { state, result } = run({ kind: 'movePerson', personId: 'p2', toDepartmentId: 'd2', toUnitId: 'u3', toManagerId: 'p6' });
    expect(result.ok).toBe(true);
    expect(person(state, 'p2')).toMatchObject({ departmentId: 'd2', unitId: 'u3', managerId: 'p6' });
    expect(person(state, 'p3')).toMatchObject({ departmentId: 'd1', unitId: 'u1', managerId: 'p2' });
  });

  it('birimsiz ve yöneticisiz taşıma (departmana doğrudan)', () => {
    const { state } = run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd2', toUnitId: null, toManagerId: null });
    expect(person(state, 'p3')).toMatchObject({ departmentId: 'd2', unitId: null, managerId: null });
  });

  it('astına taşıma döngü hatası: A->B->C zincirinde A, C\'ye bağlanamaz; durum değişmez', () => {
    const live = makeOrg();
    const { state, results } = applyOps(live, [
      op({ kind: 'movePerson', personId: 'p1', toDepartmentId: 'd1', toUnitId: null, toManagerId: 'p3' }),
    ]);
    expect(results[0]).toMatchObject({ ok: false, error: 'cycle' });
    expect(state).toEqual(live);
  });

  it('kendine bağlama döngüdür', () => {
    expect(run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: 'u1', toManagerId: 'p3' }).result.error).toBe('cycle');
  });

  it('birim hedef departmana ait değilse invalidTarget', () => {
    const r = run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd2', toUnitId: 'u1', toManagerId: null });
    expect(r.result).toMatchObject({ ok: false, error: 'invalidTarget' });
    expect(r.state).toEqual(r.live);
  });

  it('bilinmeyen kişi notFound; bilinmeyen departman/yönetici invalidTarget', () => {
    expect(run({ kind: 'movePerson', personId: 'x', toDepartmentId: 'd1', toUnitId: null, toManagerId: null }).result.error).toBe('notFound');
    expect(run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'dx', toUnitId: null, toManagerId: null }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: null, toManagerId: 'x' }).result.error).toBe('invalidTarget');
  });

  it('ayrılmış kişi taşınamaz; ayrılmış yöneticiye bağlanamaz (inactive)', () => {
    const { state } = applyOps(makeOrg(), [op({ kind: 'removePerson', personId: 'p5' })]);
    const a = applyOps(state, [op({ kind: 'movePerson', personId: 'p5', toDepartmentId: 'd1', toUnitId: null, toManagerId: null })]);
    expect(a.results[0]!.error).toBe('inactive');
    const b = applyOps(state, [op({ kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: null, toManagerId: 'p5' })]);
    expect(b.results[0]!.error).toBe('inactive');
  });
});

describe('removePerson', () => {
  it('çıkarılan yöneticinin ekibi üst yöneticiye geçer; kayıt silinmez, pasif olur', () => {
    const { state, result } = run({ kind: 'removePerson', personId: 'p2' });
    expect(result.ok).toBe(true);
    expect(person(state, 'p3').managerId).toBe('p1');
    expect(person(state, 'p2').active).toBe(false);
    expect(state.people).toHaveLength(8);
  });

  it('üst yönetici yoksa ekip null\'a (birim köküne) geçer', () => {
    const { state } = run({ kind: 'removePerson', personId: 'p1' });
    expect(person(state, 'p2').managerId).toBeNull();
    expect(person(state, 'p4').managerId).toBeNull();
  });

  it('birim ve departman sorumlusuysa headPersonId null olur', () => {
    const a = run({ kind: 'removePerson', personId: 'p2' }).state;
    expect(a.units.find((u) => u.id === 'u1')!.headPersonId).toBeNull();
    const b = run({ kind: 'removePerson', personId: 'p1' }).state;
    expect(b.departments.find((d) => d.id === 'd1')!.headPersonId).toBeNull();
  });

  it('bilinmeyen kişi notFound; zaten ayrılmış kişi inactive', () => {
    expect(run({ kind: 'removePerson', personId: 'x' }).result.error).toBe('notFound');
    const { results } = applyOps(makeOrg(), [
      op({ kind: 'removePerson', personId: 'p5' }),
      op({ kind: 'removePerson', personId: 'p5' }),
    ]);
    expect(results[1]!.error).toBe('inactive');
  });
});

describe('addPerson', () => {
  const np = (over: Partial<Person> = {}) =>
    makePerson({ id: 'tmp_1', employeeNo: '2001', departmentId: 'd1', unitId: 'u1', managerId: 'p2', ...over });

  it('kişiyi ekler', () => {
    const { state, result } = run({ kind: 'addPerson', person: np() });
    expect(result.ok).toBe(true);
    expect(person(state, 'tmp_1').employeeNo).toBe('2001');
    expect(state.people).toHaveLength(9);
  });

  it('yinelenen id ya da aktif sicil duplicate', () => {
    expect(run({ kind: 'addPerson', person: np({ id: 'p1' }) }).result.error).toBe('duplicate');
    expect(run({ kind: 'addPerson', person: np({ employeeNo: '1003' }) }).result.error).toBe('duplicate');
  });

  it('ayrılmış kişinin sicili yeniden kullanılabilir', () => {
    const { results } = applyOps(makeOrg(), [
      op({ kind: 'removePerson', personId: 'p3' }),
      op({ kind: 'addPerson', person: np({ employeeNo: '1003' }) }),
    ]);
    expect(results[1]!.ok).toBe(true);
  });

  it('efor toplamı 10000 değilse effortSum; bilinmeyen referans invalidTarget', () => {
    expect(run({ kind: 'addPerson', person: np({ effort: [{ hospitalId: 'h1', bp: 5000 }] }) }).result.error).toBe('effortSum');
    expect(run({ kind: 'addPerson', person: np({ unitId: 'u3' }) }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'addPerson', person: np({ managerId: 'x' }) }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'addPerson', person: np({ payrollHospitalId: 'hx' }) }).result.error).toBe('invalidTarget');
  });
});

describe('moveUnit', () => {
  it('birim ve tüm üyelerin departmentId\'sini değiştirir', () => {
    const { state, result } = run({ kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' });
    expect(result.ok).toBe(true);
    expect(state.units.find((u) => u.id === 'u1')!.departmentId).toBe('d2');
    expect(person(state, 'p2').departmentId).toBe('d2');
    expect(person(state, 'p3').departmentId).toBe('d2');
    expect(person(state, 'p4').departmentId).toBe('d1');
  });

  it('bilinmeyen birim notFound, bilinmeyen departman invalidTarget', () => {
    expect(run({ kind: 'moveUnit', unitId: 'x', toDepartmentId: 'd2' }).result.error).toBe('notFound');
    expect(run({ kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'x' }).result.error).toBe('invalidTarget');
  });
});

describe('addUnit', () => {
  const nu = { id: 'tmp_u', departmentId: 'd2', name: 'Yeni', description: '', headPersonId: null };
  it('birimi ekler', () => {
    const { state, result } = run({ kind: 'addUnit', unit: nu });
    expect(result.ok).toBe(true);
    expect(state.units).toHaveLength(4);
  });
  it('yinelenen id duplicate; bilinmeyen departman ya da sorumlu invalidTarget', () => {
    expect(run({ kind: 'addUnit', unit: { ...nu, id: 'u1' } }).result.error).toBe('duplicate');
    expect(run({ kind: 'addUnit', unit: { ...nu, departmentId: 'x' } }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'addUnit', unit: { ...nu, headPersonId: 'x' } }).result.error).toBe('invalidTarget');
  });
});

describe('removeUnit', () => {
  it('üyeleri moveMembersToUnitId\'e taşır, departman hedefin departmanı olur', () => {
    const { state, result } = run({ kind: 'removeUnit', unitId: 'u1', moveMembersToUnitId: 'u3' });
    expect(result.ok).toBe(true);
    expect(state.units.map((u) => u.id)).toEqual(['u2', 'u3']);
    expect(person(state, 'p2')).toMatchObject({ unitId: 'u3', departmentId: 'd2' });
    expect(person(state, 'p3')).toMatchObject({ unitId: 'u3', departmentId: 'd2' });
  });

  it('null ise üyeler departmana doğrudan bağlanır (unitId: null)', () => {
    const { state } = run({ kind: 'removeUnit', unitId: 'u1', moveMembersToUnitId: null });
    expect(person(state, 'p2')).toMatchObject({ unitId: null, departmentId: 'd1' });
    expect(person(state, 'p3')).toMatchObject({ unitId: null, departmentId: 'd1' });
  });

  it('hedef kendisi ya da yoksa invalidTarget; birim yoksa notFound', () => {
    expect(run({ kind: 'removeUnit', unitId: 'u1', moveMembersToUnitId: 'u1' }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'removeUnit', unitId: 'u1', moveMembersToUnitId: 'x' }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'removeUnit', unitId: 'x', moveMembersToUnitId: null }).result.error).toBe('notFound');
  });
});

describe('addDepartment', () => {
  const nd = { id: 'tmp_d', name: 'Yeni', description: '', accent: '#123456', headPersonId: null };
  it('departmanı ekler', () => {
    const { state, result } = run({ kind: 'addDepartment', department: nd });
    expect(result.ok).toBe(true);
    expect(state.departments).toHaveLength(3);
  });
  it('yinelenen id duplicate; bilinmeyen sorumlu invalidTarget', () => {
    expect(run({ kind: 'addDepartment', department: { ...nd, id: 'd1' } }).result.error).toBe('duplicate');
    expect(run({ kind: 'addDepartment', department: { ...nd, headPersonId: 'x' } }).result.error).toBe('invalidTarget');
  });
});

describe('setPayrollHospital', () => {
  it('efor varsayılansa (eski hastane 10000) yeni hastane 10000 olur', () => {
    const { state, result } = run({ kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' });
    expect(result.ok).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(person(state, 'p3')).toMatchObject({ payrollHospitalId: 'h2', effort: [{ hospitalId: 'h2', bp: 10000 }] });
  });

  it('elle dağılımda efor korunur ve effortKept uyarısı verilir', () => {
    const { state, result } = run({ kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' });
    expect(result).toMatchObject({ ok: true, warning: 'effortKept' });
    expect(person(state, 'p8').payrollHospitalId).toBe('h1');
    expect(person(state, 'p8').effort).toEqual([
      { hospitalId: 'h1', bp: 6000 },
      { hospitalId: 'h2', bp: 4000 },
    ]);
  });

  it('birden çok kişide hepsi uygulanır; biri elle dağılımlıysa uyarı çıkar', () => {
    const { state, result } = run({ kind: 'setPayrollHospital', personIds: ['p7', 'p8'], hospitalId: 'h1' });
    expect(result.warning).toBe('effortKept');
    expect(person(state, 'p7').effort).toEqual([{ hospitalId: 'h1', bp: 10000 }]);
  });

  it('atomik: bir kişi hatalıysa hiçbiri değişmez', () => {
    const r = run({ kind: 'setPayrollHospital', personIds: ['p3', 'x'], hospitalId: 'h2' });
    expect(r.result).toMatchObject({ ok: false, error: 'notFound' });
    expect(r.state).toEqual(r.live);
  });

  it('bilinmeyen hastane invalidTarget; ayrılmış kişi inactive', () => {
    expect(run({ kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'hx' }).result.error).toBe('invalidTarget');
    const { results } = applyOps(makeOrg(), [
      op({ kind: 'removePerson', personId: 'p3' }),
      op({ kind: 'setPayrollHospital', personIds: ['p3'], hospitalId: 'h2' }),
    ]);
    expect(results[1]!.error).toBe('inactive');
  });
});

describe('setEffort', () => {
  it('geçerli dağılımı uygular', () => {
    const e = [
      { hospitalId: 'h1', bp: 7000 },
      { hospitalId: 'h2', bp: 3000 },
    ];
    const { state, result } = run({ kind: 'setEffort', personId: 'p3', effort: e });
    expect(result.ok).toBe(true);
    expect(person(state, 'p3').effort).toEqual(e);
  });

  it('toplam 9999 effortSum; bilinmeyen hastane invalidTarget', () => {
    const a = run({ kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 9999 }] });
    expect(a.result).toMatchObject({ ok: false, error: 'effortSum' });
    expect(a.state).toEqual(a.live);
    expect(run({ kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'hx', bp: 10000 }] }).result.error).toBe('invalidTarget');
  });

  it('bilinmeyen kişi notFound', () => {
    expect(run({ kind: 'setEffort', personId: 'x', effort: [{ hospitalId: 'h1', bp: 10000 }] }).result.error).toBe('notFound');
  });
});

describe('setPay', () => {
  it('ücret tipi ve tutarı değiştirir', () => {
    const { state, result } = run({ kind: 'setPay', personId: 'p3', payType: 'gross', payAmount: 8_000_000 });
    expect(result.ok).toBe(true);
    expect(person(state, 'p3')).toMatchObject({ payType: 'gross', payAmount: 8_000_000 });
  });
  it('bilinmeyen kişi notFound; geçersiz tutar invalidTarget', () => {
    expect(run({ kind: 'setPay', personId: 'x', payType: 'net', payAmount: 1 }).result.error).toBe('notFound');
    expect(run({ kind: 'setPay', personId: 'p3', payType: 'net', payAmount: -1 }).result.error).toBe('invalidTarget');
    expect(run({ kind: 'setPay', personId: 'p3', payType: 'net', payAmount: 1.5 }).result.error).toBe('invalidTarget');
  });
});

describe('yardımcılar', () => {
  it('splitEvenly: kalan ilk satıra', () => {
    expect(splitEvenly(['a', 'b', 'c']).map((s) => s.bp)).toEqual([3334, 3333, 3333]);
    expect(splitEvenly(['a'])).toEqual([{ hospitalId: 'a', bp: 10000 }]);
    expect(splitEvenly(['a', 'b'])).toEqual([
      { hospitalId: 'a', bp: 5000 },
      { hospitalId: 'b', bp: 5000 },
    ]);
    expect(splitEvenly([])).toEqual([]);
  });

  it('validateEffort', () => {
    const ids = new Set(['a', 'b']);
    expect(validateEffort([{ hospitalId: 'a', bp: 10000 }], ids)).toBeNull();
    expect(validateEffort([{ hospitalId: 'a', bp: 9999 }], ids)).toBe('effortSum');
    expect(validateEffort([], ids)).toBe('effortSum');
    expect(validateEffort([{ hospitalId: 'z', bp: 10000 }], ids)).toBe('invalidTarget');
    expect(
      validateEffort([{ hospitalId: 'a', bp: 5000 }, { hospitalId: 'a', bp: 5000 }], ids),
    ).toBe('invalidTarget');
    expect(validateEffort([{ hospitalId: 'a', bp: 0 }, { hospitalId: 'b', bp: 10000 }], ids)).toBe('effortSum');
  });

  it('wouldCycle', () => {
    const s = makeOrg();
    expect(wouldCycle(s, 'p1', 'p3')).toBe(true);
    expect(wouldCycle(s, 'p1', 'p1')).toBe(true);
    expect(wouldCycle(s, 'p3', 'p4')).toBe(false);
    expect(wouldCycle(s, 'p3', 'p1')).toBe(false);
  });
});

describe('setRd (ARGE süresi, senaryo)', () => {
  it('değeri yazar; canlıya dokunmaz', () => {
    // Kural A (2026-12-10): ARGE yalnız toplam yine %100 kalıyorsa yazılır; kişinin eforu %60 (Task 2b'de güncellendi)
    const base = structuredClone(makeOrg());
    base.people.find((p) => p.id === 'p3')!.effort = [{ hospitalId: 'h1', bp: 6000 }];
    const { live, state, result } = run({ kind: 'setRd', personId: 'p3', rdBp: 4000 }, base);
    expect(result).toEqual({ opId: expect.any(String), ok: true });
    expect(person(state, 'p3').rdBp).toBe(4000);
    expect(person(live, 'p3').rdBp).toBe(0);
  });

  it('olmayan kişi notFound; ayrılmış kişi inactive', () => {
    expect(run({ kind: 'setRd', personId: 'nope', rdBp: 4000 }).result).toMatchObject({ ok: false, error: 'notFound' });
    const { state, results } = applyOps(makeOrg(), [
      op({ kind: 'removePerson', personId: 'p5' }),
      op({ kind: 'setRd', personId: 'p5', rdBp: 4000 }),
    ]);
    expect(results[1]).toMatchObject({ ok: false, error: 'inactive' });
    expect(person(state, 'p5').rdBp).toBe(0);
  });

  it('Zod: 0..10000 tamsayı; 10001, -1, 12.5 ve fazla anahtar reddedilir', () => {
    expect(opBodySchema.safeParse({ kind: 'setRd', personId: 'p1', rdBp: 10000 }).success).toBe(true);
    expect(opBodySchema.safeParse({ kind: 'setRd', personId: 'p1', rdBp: 0 }).success).toBe(true);
    for (const rdBp of [10001, -1, 12.5]) expect(opBodySchema.safeParse({ kind: 'setRd', personId: 'p1', rdBp }).success).toBe(false);
    expect(opBodySchema.safeParse({ kind: 'setRd', personId: 'p1', rdBp: 1, x: 1 }).success).toBe(false);
    expect(storedOpBodySchema.safeParse({ kind: 'setRd', personId: 'p1', rdBp: 4000 }).success).toBe(true);
  });
});
