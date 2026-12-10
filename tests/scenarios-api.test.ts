import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OpBody, OrgState } from '@os/domain';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, byName, getOrg, resetOrg, tempDataDir } from './helpers/org.ts';
import { readBook, sheetRows } from './helpers/xlsx.ts';

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };
let live: OrgState;

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); await data.cleanup(); });
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
  live = await getOrg(t.app, admin);
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

interface Meta {
  id: string; name: string; status: string; baseVersion: number; liveVersion: number; raisePct: number;
  paramsYear: number; revision: number; createdBy: string | null; createdAt: string; approvedBy: string | null; approvedAt: string | null;
}
interface Op { id: string; createdAt: string; createdBy: string | null; body: OpBody }

const send = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, s: Session = admin) =>
  t.app.inject({ method, url, headers: s.headers, ...(payload === undefined ? {} : { payload: payload as object }) });
const get = (url: string, s: Session = user) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });
const version = async () => Number((await db.query('select version from org_meta')).rows[0].version);

async function create(name = 'Yeniden yapılanma'): Promise<Meta> {
  const r = await send('POST', '/api/scenarios', { name, raisePct: 12.5, paramsYear: 2026 });
  expect(r.statusCode).toBe(201);
  return r.json() as Meta;
}
async function addOp(id: string, body: OpBody, revision: number): Promise<{ op: Op; revision: number }> {
  const r = await send('POST', `/api/scenarios/${id}/ops`, { body, revision });
  expect(r.statusCode).toBe(201);
  return r.json() as { op: Op; revision: number };
}

const moveKemal = (): OpBody => {
  const burcu = byName(live, 'Burcu');
  return { kind: 'movePerson', personId: byName(live, 'Kemal').id, toDepartmentId: burcu.departmentId, toUnitId: burcu.unitId, toManagerId: burcu.id };
};

describe('senaryo oluşturma ve işlem günlüğü', () => {
  it('oluştur: taslak, baseVersion = canlı sürüm, revizyon 0; denetim', async () => {
    const m = await create();
    expect(m).toMatchObject({ name: 'Yeniden yapılanma', status: 'draft', baseVersion: 1, liveVersion: 1, raisePct: 12.5, paramsYear: 2026, revision: 0, createdBy: admin.userId, approvedBy: null, approvedAt: null });
    expect(await auditRows(db, 'scenario.create')).toHaveLength(1);
    const list = await get('/api/scenarios');
    expect(list.statusCode).toBe(200);
    expect((list.json() as Meta[]).map((x) => x.id)).toEqual([m.id]);
  });

  it('geçersiz gövde 400; bilinmeyen bordro yılı 400', async () => {
    expect((await send('POST', '/api/scenarios', { name: '', raisePct: 0, paramsYear: 2026 })).statusCode).toBe(400);
    expect((await send('POST', '/api/scenarios', { name: 'x', raisePct: 0, paramsYear: 2026, extra: 1 })).statusCode).toBe(400);
    const r = await send('POST', '/api/scenarios', { name: 'x', raisePct: 0, paramsYear: 2150 });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'unknownParamsYear' });
  });

  it('işlem ekle → GET işlemleri sırayla döner; kimlikler sunucuda üretilir', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const bodies: OpBody[] = [
      moveKemal(),
      { kind: 'setPay', personId: omer.id, payType: 'net', payAmount: 5_000_000 },
      { kind: 'setPayrollHospital', personIds: [omer.id], hospitalId: live.hospitals[0]!.id },
    ];
    let rev = 0;
    const ids: string[] = [];
    for (const b of bodies) {
      const r = await addOp(m.id, b, rev);
      expect(r.revision).toBe(rev + 1);
      expect(r.op.body).toEqual(b);
      expect(r.op.createdBy).toBe(admin.userId);
      rev = r.revision;
      ids.push(r.op.id);
    }
    const g = await get(`/api/scenarios/${m.id}`);
    expect(g.statusCode).toBe(200);
    const s = g.json() as Meta & { ops: Op[] };
    expect(s.revision).toBe(3);
    expect(s.ops.map((o) => o.id)).toEqual(ids);
    expect(s.ops.map((o) => o.body)).toEqual(bodies);
    // Liste her senaryonun işlem sayısını da verir (Senaryolar tablosu; işlem gövdesi listede yok)
    const list = (await get('/api/scenarios')).json() as (Meta & { opCount: number; ops?: unknown })[];
    expect(list.find((x) => x.id === m.id)).toMatchObject({ opCount: 3 });
    expect(list.find((x) => x.id === m.id)!.ops).toBeUndefined();
    // Senaryodaki ücret de veritabanında şifreli (people.pay_amount_enc gibi): düz metin tutar yok.
    const stored = (await db.query('select body::text b from scenario_ops where scenario_id = $1', [m.id])).rows.map((x) => x.b as string);
    expect(stored).toHaveLength(3);
    expect(stored.join()).not.toContain('5000000');
    expect(stored.join()).not.toContain('payAmount"');
    const audits = await auditRows(db, 'scenario.op.add');
    expect(audits).toHaveLength(3);
    expect(audits[1]!.detail).toEqual({ scenarioId: m.id, kind: 'setPay', seq: 2 });
  });

  it('eski revizyon 409: revizyon 3 iken revision:2 ile ekleme reddedilir', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    for (let i = 0; i < 3; i++) await addOp(m.id, { kind: 'setPay', personId: omer.id, payType: 'net', payAmount: 4_000_000 + i }, i);
    const r = await send('POST', `/api/scenarios/${m.id}/ops`, { body: moveKemal(), revision: 2 });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'staleRevision', revision: 3 });
    expect(((await get(`/api/scenarios/${m.id}`)).json() as { ops: Op[] }).ops).toHaveLength(3);
  });

  it('işlem silme revizyonu artırır; eski revizyonla silme 409; bilinmeyen işlem 404', async () => {
    const m = await create();
    const a = await addOp(m.id, moveKemal(), 0);
    const b = await addOp(m.id, { kind: 'removePerson', personId: byName(live, 'Tolga').id }, 1);
    expect((await send('DELETE', `/api/scenarios/${m.id}/ops/${a.op.id}`, { revision: 1 })).statusCode).toBe(409);
    const d = await send('DELETE', `/api/scenarios/${m.id}/ops/${a.op.id}`, { revision: 2 });
    expect(d.statusCode).toBe(200);
    expect(d.json()).toEqual({ revision: 3 });
    const s = (await get(`/api/scenarios/${m.id}`)).json() as Meta & { ops: Op[] };
    expect(s.ops.map((o) => o.id)).toEqual([b.op.id]);
    expect(s.revision).toBe(3);
    expect((await send('DELETE', `/api/scenarios/${m.id}/ops/${randomUUID()}`, { revision: 3 })).statusCode).toBe(404);
    expect(await auditRows(db, 'scenario.op.remove')).toHaveLength(1);
    // Silmeden sonra eklenen işlem sırayı korur (seq yeniden kullanılmaz).
    const c = await addOp(m.id, moveKemal(), 3);
    expect(((await get(`/api/scenarios/${m.id}`)).json() as { ops: Op[] }).ops.map((o) => o.id)).toEqual([b.op.id, c.op.id]);
  });

  it('geçersiz işlem gövdesi 400 ve revizyon değişmez; yeni varlık kimliği uuid olmalı', async () => {
    const m = await create();
    expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: { kind: 'explode' }, revision: 0 })).statusCode).toBe(400);
    expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: moveKemal() })).statusCode).toBe(400);
    const unit = { id: 'birim-1', departmentId: live.departments[0]!.id, name: 'Yeni', description: '', headPersonId: null };
    expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: { kind: 'addUnit', unit }, revision: 0 })).statusCode).toBe(400);
    expect(((await get(`/api/scenarios/${m.id}`)).json() as Meta).revision).toBe(0);
  });

  it('PATCH ad/artış revizyonla; revizyonu artırır', async () => {
    const m = await create();
    const r = await send('PATCH', `/api/scenarios/${m.id}`, { name: 'Bütçe 2027', raisePct: -5, revision: 0 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ name: 'Bütçe 2027', raisePct: -5, revision: 1 });
    expect((await send('PATCH', `/api/scenarios/${m.id}`, { name: 'X', revision: 0 })).statusCode).toBe(409);
    expect((await send('PATCH', `/api/scenarios/${m.id}`, { paramsYear: 2150, revision: 1 })).statusCode).toBe(400);
    expect(await auditRows(db, 'scenario.update')).toHaveLength(1);
  });

  it('bilinmeyen senaryo 404', async () => {
    expect((await get(`/api/scenarios/${randomUUID()}`)).statusCode).toBe(404);
    expect((await send('POST', `/api/scenarios/${randomUUID()}/ops`, { body: moveKemal(), revision: 0 })).statusCode).toBe(404);
    expect((await send('POST', `/api/scenarios/${randomUUID()}/approve`, { revision: 0 })).statusCode).toBe(404);
  });
});

describe('onay', () => {
  it('canlı değişmemişse tüm işlemler tek transaction’da uygulanır; sürüm artar; approved; denetim', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const deptId = live.departments[1]!.id;
    const newUnitId = randomUUID();
    const newPersonId = randomUUID();
    let rev = 0;
    for (const b of [
      moveKemal(),
      { kind: 'setPay', personId: omer.id, payType: 'gross', payAmount: 7_777_700 } as OpBody,
      { kind: 'addUnit', unit: { id: newUnitId, departmentId: deptId, name: 'Eğitim', description: 'Eğitim planları', headPersonId: null } } as OpBody,
      {
        kind: 'addPerson',
        person: {
          id: newPersonId, employeeNo: 'S777777', firstName: 'Senaryo', lastName: 'Kişisi', title: 'Eğitmen', payType: 'net', payAmount: 3_000_000,
          sgkIncentive: false, specialCase: null, departmentId: deptId, unitId: newUnitId, managerId: null, payrollHospitalId: live.hospitals[0]!.id,
          startDate: '2027-01-01', hasPhoto: false, active: true, effort: [{ hospitalId: live.hospitals[0]!.id, bp: 10000 }], rdBp: 0,
        },
      } as OpBody,
      { kind: 'setEffort', personId: omer.id, effort: [{ hospitalId: live.hospitals[0]!.id, bp: 10000 }] } as OpBody,
    ]) rev = (await addOp(m.id, b, rev)).revision;

    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ applied: 5, version: 2 });
    expect(await version()).toBe(2);

    const s = await getOrg(t.app, user);
    const burcu = byName(s, 'Burcu');
    expect(byName(s, 'Kemal')).toMatchObject({ unitId: burcu.unitId, managerId: burcu.id, departmentId: burcu.departmentId });
    expect(byName(s, 'Ömer')).toMatchObject({ payType: 'gross', payAmount: 7_777_700 });
    expect(s.units.find((u) => u.id === newUnitId)).toMatchObject({ name: 'Eğitim', departmentId: deptId });
    expect(s.people.find((p) => p.id === newPersonId)).toMatchObject({ firstName: 'Senaryo', payAmount: 3_000_000, unitId: newUnitId, active: true });
    expect((await db.query('select body::text b from scenario_ops where scenario_id = $1', [m.id])).rows.map((x) => x.b).join()).not.toMatch(/7777700|3000000/);

    const meta = (await get(`/api/scenarios/${m.id}`)).json() as Meta;
    expect(meta).toMatchObject({ status: 'approved', approvedBy: admin.userId, liveVersion: 2 });
    expect(meta.approvedAt).not.toBeNull();
    const a = await auditRows(db, 'scenario.approve');
    expect(a).toHaveLength(1);
    expect(a[0]!.detail).toMatchObject({ opCount: 5 });
    expect(JSON.stringify(a[0]!.detail)).not.toContain('7777700');

    // Onaylanmış senaryoya yazılamaz.
    const add = await send('POST', `/api/scenarios/${m.id}/ops`, { body: moveKemal(), revision: meta.revision });
    expect(add.statusCode).toBe(409);
    expect(add.json()).toEqual({ error: 'scenarioClosed' });
    expect((await send('PATCH', `/api/scenarios/${m.id}`, { name: 'x', revision: meta.revision })).statusCode).toBe(409);
    expect((await send('POST', `/api/scenarios/${m.id}/approve`, { revision: meta.revision })).statusCode).toBe(409);
    expect((await send('POST', `/api/scenarios/${m.id}/archive`)).statusCode).toBe(409);
    expect(await version()).toBe(2);
  });

  it('çakışma: senaryo açıldıktan sonra taşınan kişi canlıda ayrılırsa 409 conflicts, canlı değişmez', async () => {
    const m = await create();
    const kemal = byName(live, 'Kemal');
    const a = await addOp(m.id, moveKemal(), 0);
    const ok = await addOp(m.id, { kind: 'setPay', personId: byName(live, 'Ömer').id, payType: 'net', payAmount: 9_999_900 }, 1);
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: '2026-12-01' })).statusCode).toBe(200);
    const before = await getOrg(t.app, admin);
    expect(before.version).toBe(2);

    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: ok.revision });
    expect(r.statusCode).toBe(409);
    const body = r.json() as { error: string; conflicts: { opId: string; ok: boolean; error: string }[] };
    expect(body.error).toBe('conflicts');
    expect(body.conflicts).toEqual([{ opId: a.op.id, ok: false, error: 'inactive' }]);

    const after = await getOrg(t.app, admin);
    expect(after).toEqual(before);
    expect(((await get(`/api/scenarios/${m.id}`)).json() as Meta).status).toBe('draft');
    expect(await auditRows(db, 'scenario.approve')).toHaveLength(0);

    // Çakışan işlem çıkarılınca onay geçer.
    const d = await send('DELETE', `/api/scenarios/${m.id}/ops/${a.op.id}`, { revision: ok.revision });
    const r2 = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: (d.json() as { revision: number }).revision });
    expect(r2.statusCode).toBe(200);
    expect(byName(await getOrg(t.app, admin), 'Ömer').payAmount).toBe(9_999_900);
  });

  it('ayrılmış kişinin sicilini kullanan addPerson: onayda işlem bazında employeeNoTaken çakışması; canlı değişmez', async () => {
    const kemal = byName(live, 'Kemal');
    const omer = byName(live, 'Ömer');
    const person = (employeeNo: string) => ({
      id: randomUUID(), employeeNo, firstName: 'Senaryo', lastName: 'Kişisi', title: 'Eğitmen', payType: 'net' as const, payAmount: 3_000_000,
      sgkIncentive: false, specialCase: null, departmentId: kemal.departmentId, unitId: null, managerId: null, payrollHospitalId: live.hospitals[0]!.id,
      startDate: '2027-01-01', hasPhoto: false, active: true, effort: [{ hospitalId: live.hospitals[0]!.id, bp: 10000 }], rdBp: 0,
    });
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: '2026-11-30' })).statusCode).toBe(200);
    const m = await create();
    const a = await addOp(m.id, { kind: 'addPerson', person: person(kemal.employeeNo) }, 0);
    // Aynı senaryoda çıkarılıp sicili yeniden kullanılan kişi de (tabloda sicil tüm kayıtlarda tekil).
    const rm = await addOp(m.id, { kind: 'removePerson', personId: omer.id }, a.revision);
    const b = await addOp(m.id, { kind: 'addPerson', person: person(omer.employeeNo) }, rm.revision);
    const before = await getOrg(t.app, admin);
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: b.revision });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({
      error: 'conflicts',
      conflicts: [{ opId: a.op.id, ok: false, error: 'employeeNoTaken' }, { opId: b.op.id, ok: false, error: 'employeeNoTaken' }],
    });
    expect(await getOrg(t.app, admin)).toEqual(before);
  });

  it('yapı işlemleri: departman ekle, birim taşı, birim sil (üyeler hedefe), kişi çıkar — tablolara yazılır', async () => {
    const m = await create();
    const [u1, u2] = live.units;
    const newDept = randomUUID();
    const tolga = byName(live, 'Tolga');
    let rev = 0;
    for (const b of [
      { kind: 'addDepartment', department: { id: newDept, name: 'Kalite', description: 'Kalite yönetimi', accent: '#336699', headPersonId: null } },
      { kind: 'moveUnit', unitId: u1!.id, toDepartmentId: newDept },
      { kind: 'removeUnit', unitId: u2!.id, moveMembersToUnitId: u1!.id },
      { kind: 'removePerson', personId: tolga.id },
    ] as OpBody[]) rev = (await addOp(m.id, b, rev)).revision;
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
    expect(r.statusCode).toBe(200);
    const s = await getOrg(t.app, user);
    expect(s.departments.find((d) => d.id === newDept)).toMatchObject({ name: 'Kalite' });
    expect(s.units.map((u) => u.id)).toEqual([u1!.id]);
    expect(s.units[0]!.departmentId).toBe(newDept);
    for (const p of s.people.filter((x) => x.unitId !== null)) expect(p).toMatchObject({ unitId: u1!.id, departmentId: newDept });
    expect(s.people.find((p) => p.id === tolga.id)!.active).toBe(false);
    expect((await db.query('select left_at from people where id = $1', [tolga.id])).rows[0].left_at).toBe(new Date().toISOString().slice(0, 10));
    expect(Number((await db.query('select count(*) n from units where id = $1', [u2!.id])).rows[0].n)).toBe(0);
  });

  it('eski revizyonla onay 409 staleRevision', async () => {
    const m = await create();
    await addOp(m.id, moveKemal(), 0);
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: 0 });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'staleRevision', revision: 1 });
    expect(await version()).toBe(1);
  });

  it('arşiv: taslak arşivlenir; sonra yazılamaz; denetim', async () => {
    const m = await create();
    const r = await send('POST', `/api/scenarios/${m.id}/archive`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: 'archived' });
    const add = await send('POST', `/api/scenarios/${m.id}/ops`, { body: moveKemal(), revision: 0 });
    expect(add.statusCode).toBe(409);
    expect(add.json()).toEqual({ error: 'scenarioClosed' });
    expect(await auditRows(db, 'scenario.archive')).toHaveLength(1);
  });
});

// Final fix wave F-A2: senaryo işlemleri canlı doğrudan yazmalarla aynı sıkılıkta doğrulanır (ortak Zod şemaları); onay,
// canlı yazma yolunun reddedeceği bir değeri canlı tablolara asla kopyalamaz.
describe('senaryo işlemi doğrulaması canlı yazmayla aynı (F-A2)', () => {
  const personOf = (over: Record<string, unknown> = {}) => {
    const h = live.hospitals[0]!;
    return {
      id: randomUUID(), employeeNo: 'S-500', firstName: 'Yeni', lastName: 'Kişi', title: 'Eğitmen', payType: 'net' as const, payAmount: 3_000_000,
      sgkIncentive: false, specialCase: null, departmentId: live.departments[0]!.id, unitId: null, managerId: null, payrollHospitalId: h.id,
      startDate: '2027-01-01', hasPhoto: false, active: true, effort: [{ hospitalId: h.id, bp: 10000 }], ...over,
    };
  };
  const unitOf = (over: Record<string, unknown> = {}) => ({ id: randomUUID(), departmentId: live.departments[0]!.id, name: 'Yeni Birim', description: '', headPersonId: null, ...over });
  const deptOf = (over: Record<string, unknown> = {}) => ({ id: randomUUID(), name: 'Yeni Departman', description: '', accent: '', headPersonId: null, ...over });

  it('gevşek alanlar işlem eklemede 400; revizyon değişmez', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const bad: [string, unknown][] = [
      ['boş ad', { kind: 'addPerson', person: personOf({ firstName: '' }) }],
      ['yalnız boşluk ad', { kind: 'addPerson', person: personOf({ firstName: '   ' }) }],
      ['boş soyad', { kind: 'addPerson', person: personOf({ lastName: '' }) }],
      ['201 karakter ad', { kind: 'addPerson', person: personOf({ firstName: 'a'.repeat(201) }) }],
      ['201 karakter unvan', { kind: 'addPerson', person: personOf({ title: 'a'.repeat(201) }) }],
      ['201 karakter özel durum', { kind: 'addPerson', person: personOf({ specialCase: 'a'.repeat(201) }) }],
      ['boşluk sicil', { kind: 'addPerson', person: personOf({ employeeNo: '   ' }) }],
      ['51 karakter sicil', { kind: 'addPerson', person: personOf({ employeeNo: 'S'.repeat(51) }) }],
      ['tavanı aşan ücret', { kind: 'addPerson', person: personOf({ payAmount: 100_000_000_001 }) }],
      ['MAX_SAFE_INTEGER ücret', { kind: 'addPerson', person: personOf({ payAmount: Number.MAX_SAFE_INTEGER }) }],
      ['boş birim adı', { kind: 'addUnit', unit: unitOf({ name: ' ' }) }],
      ['2001 karakter birim açıklaması', { kind: 'addUnit', unit: unitOf({ description: 'a'.repeat(2001) }) }],
      ['boş departman adı', { kind: 'addDepartment', department: deptOf({ name: '' }) }],
      ['geçersiz aksan', { kind: 'addDepartment', department: deptOf({ accent: 'red' }) }],
      ['2001 karakter departman açıklaması', { kind: 'addDepartment', department: deptOf({ description: 'a'.repeat(2001) }) }],
      ['setPay tavanı aşan ücret', { kind: 'setPay', personId: omer.id, payType: 'net', payAmount: 100_000_000_001 }],
    ];
    for (const [label, body] of bad) {
      const r = await send('POST', `/api/scenarios/${m.id}/ops`, { body, revision: 0 });
      expect(r.statusCode, label).toBe(400);
    }
    expect(((await get(`/api/scenarios/${m.id}`)).json() as Meta).revision).toBe(0);
    // sınırdaki değerler kabul
    const okBodies: unknown[] = [
      { kind: 'addPerson', person: personOf({ firstName: 'a'.repeat(200), employeeNo: 'S'.repeat(50), payAmount: 100_000_000_000 }) },
      { kind: 'addDepartment', department: deptOf({ accent: '#2F6f9f', description: 'a'.repeat(2000) }) },
    ];
    let rev = 0;
    for (const body of okBodies) rev = (await addOp(m.id, body as OpBody, rev)).revision;
  });

  it('addPerson: fotoğraf işareti zorla false; sicil ve adlar kırpılır (canlı işe girişle aynı); onay canlıya öyle yazar', async () => {
    const m = await create();
    const pid = randomUUID();
    const a = await addOp(m.id, { kind: 'addPerson', person: personOf({ id: pid, hasPhoto: true, employeeNo: '  S-501 ', firstName: ' Ada ', lastName: 'Kaya ' }) } as unknown as OpBody, 0);
    expect(a.op.body).toMatchObject({ kind: 'addPerson', person: { hasPhoto: false, employeeNo: 'S-501', firstName: 'Ada', lastName: 'Kaya' } });
    const stored = ((await get(`/api/scenarios/${m.id}`)).json() as { ops: Op[] }).ops[0]!.body;
    expect(stored).toMatchObject({ person: { hasPhoto: false, employeeNo: 'S-501' } });
    expect((await send('POST', `/api/scenarios/${m.id}/approve`, { revision: a.revision })).statusCode).toBe(200);
    const p = (await getOrg(t.app, admin)).people.find((x) => x.id === pid)!;
    expect(p).toMatchObject({ hasPhoto: false, employeeNo: 'S-501', firstName: 'Ada', lastName: 'Kaya' });
  });

  it('eski (gevşek doğrulamayla yazılmış) geçersiz işlem: senaryo okunur; onay güvenle reddedilir, hiçbir şey yazılmaz', async () => {
    const m = await create();
    const a = await addOp(m.id, moveKemal(), 0);
    // Gevşek şemayla kaydedilmiş eski işlem (bugünkü API kabul etmez): boş adlı, aksanı geçersiz departman
    const legacy = (await db.query<{ id: string }>(
      `insert into scenario_ops(scenario_id, seq, body, created_by) values ($1, 2, $2, $3) returning id`,
      [m.id, JSON.stringify({ kind: 'addDepartment', department: { id: randomUUID(), name: '', description: '', accent: 'red', headPersonId: null } }), admin.userId])).rows[0]!.id;
    await db.query('update scenarios set revision = revision + 1 where id = $1', [m.id]);
    const detail = await get(`/api/scenarios/${m.id}`);
    expect(detail.statusCode, 'senaryo hâlâ okunur (geri alınabilsin)').toBe(200);
    expect((detail.json() as { ops: Op[] }).ops.map((o) => o.id)).toEqual([a.op.id, legacy]);
    const before = await getOrg(t.app, admin);
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: a.revision + 1 });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'conflicts', conflicts: [{ opId: legacy, ok: false, error: 'invalidValue' }] });
    expect(await getOrg(t.app, admin), 'canlı değişmedi (taşıma da yazılmadı)').toEqual(before);
    expect(await version()).toBe(1);
    expect(((await get(`/api/scenarios/${m.id}`)).json() as Meta).status).toBe('draft');
    expect(await auditRows(db, 'scenario.approve')).toHaveLength(0);
    // eski işlem geri alınınca onay geçer
    const del = await send('DELETE', `/api/scenarios/${m.id}/ops/${legacy}`, { revision: a.revision + 1 });
    expect(del.statusCode).toBe(200);
    expect((await send('POST', `/api/scenarios/${m.id}/approve`, { revision: (del.json() as { revision: number }).revision })).statusCode).toBe(200);
  });
});

describe('maliyeti sıfırla (setCostZero)', () => {
  const zero = (personId: string, on = true): OpBody => ({ kind: 'setCostZero', personId, on });
  const row = async (id: string) =>
    (await db.query('select active, left_at, left_recorded_at, manager_id from people where id = $1', [id])).rows[0] as
      { active: boolean; left_at: string | null; left_recorded_at: Date | null; manager_id: string | null };

  it('yönetici ekler: 201, işlem günlükte; taslak maliyet çıktısında kişi 0, diğerleri aynı; denetimde tutar yok', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const baseRows = sheetRows(await readBook((await t.app.inject({ method: 'GET', url: `/api/excel/staff?scenarioId=${m.id}`, headers: { cookie: user.cookie } })).rawPayload), 'Personel');
    const a = await addOp(m.id, zero(omer.id), 0);
    expect(a.op.body).toEqual({ kind: 'setCostZero', personId: omer.id, on: true });
    const r = await t.app.inject({ method: 'GET', url: `/api/excel/staff?scenarioId=${m.id}`, headers: { cookie: user.cookie } });
    expect(r.statusCode).toBe(200);
    const rows = sheetRows(await readBook(r.rawPayload), 'Personel');
    const col = rows[0]!.indexOf('Yıllık maliyet (12 ay)');
    const no = rows[0]!.indexOf('Sicil No');
    const before = baseRows.find((x) => x[no] === omer.employeeNo)![col] as number;
    expect(before).toBeGreaterThan(0);
    expect(rows.find((x) => x[no] === omer.employeeNo)![col]).toBe(0);
    const other = byName(live, 'Burcu');
    expect(rows.find((x) => x[no] === other.employeeNo)![col]).toBe(baseRows.find((x) => x[no] === other.employeeNo)![col]);
    const au = await auditRows(db, 'scenario.op.add');
    expect(au).toHaveLength(1);
    expect(au[0]!.detail).toMatchObject({ kind: 'setCostZero' });
    expect(JSON.stringify(au[0]!.detail)).not.toMatch(/payAmount|annual|amount/i);
  });

  it('senaryo Excel çıktısında sıfırlanan kişi "Çıkış (senaryo)" olarak işaretli; Bilgi sayfasında sayısı; canlı çıktıda sütun yok', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    await addOp(m.id, zero(omer.id), 0);
    const rows = sheetRows(await readBook((await t.app.inject({ method: 'GET', url: `/api/excel/staff?scenarioId=${m.id}`, headers: { cookie: user.cookie } })).rawPayload), 'Personel');
    const col = rows[0]!.indexOf('Senaryo durumu');
    const no = rows[0]!.indexOf('Sicil No');
    expect(col).toBeGreaterThan(rows[0]!.indexOf('ARGE %'));
    expect(rows.find((x) => x[no] === omer.employeeNo)![col]).toBe('Çıkış (senaryo)');
    const other = byName(live, 'Burcu');
    expect(rows.find((x) => x[no] === other.employeeNo)![col] ?? '').toBe('');
    const bookS = await readBook((await t.app.inject({ method: 'GET', url: `/api/excel/staff?scenarioId=${m.id}`, headers: { cookie: user.cookie } })).rawPayload);
    const info = sheetRows(bookS, 'Bilgi');
    expect(info.find((r) => r[0] === 'Çıkış (senaryo), kişi')?.[1]).toBe(1);
    const liveRows = sheetRows(await readBook((await t.app.inject({ method: 'GET', url: '/api/excel/staff', headers: { cookie: user.cookie } })).rawPayload), 'Personel');
    expect(liveRows[0]).not.toContain('Senaryo durumu');
  });

  it('user rolü 403, işlem yazılmaz; geçersiz gövde 400', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const r = await send('POST', `/api/scenarios/${m.id}/ops`, { body: zero(omer.id), revision: 0 }, user);
    expect(r.statusCode).toBe(403);
    expect((await db.query('select count(*)::int n from scenario_ops where scenario_id = $1', [m.id])).rows[0].n).toBe(0);
    expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: { kind: 'setCostZero', personId: omer.id, on: 'evet' }, revision: 0 })).statusCode).toBe(400);
  });

  it('onay: kişi canlıda aktif değil, removePerson ile aynı biçimde kayıtlı (bağlar, left_at, left_recorded_at); denetim var, tutar yok', async () => {
    const burcu = byName(live, 'Burcu'); // birim sorumlusu; ekibi var
    const kemal = byName(live, 'Kemal');
    const m = await create();
    let rev = (await addOp(m.id, zero(burcu.id), 0)).revision;
    rev = (await addOp(m.id, { kind: 'removePerson', personId: kemal.id }, rev)).revision;
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ applied: 2, version: 2 });
    const b = await row(burcu.id);
    const k = await row(kemal.id);
    expect(b.active).toBe(false);
    expect(b.left_at).not.toBeNull();
    expect(b.left_recorded_at).not.toBeNull();
    expect(b).toMatchObject({ active: k.active, left_at: k.left_at }); // removePerson ile aynı biçim
    const s = await getOrg(t.app, user);
    expect(s.people.find((p) => p.id === burcu.id)!.active).toBe(false);
    expect(s.units.find((u) => u.headPersonId === burcu.id)).toBeUndefined();
    for (const p of live.people.filter((p) => p.managerId === burcu.id && p.id !== kemal.id)) {
      expect(s.people.find((x) => x.id === p.id)!.managerId).toBe(burcu.managerId);
    }
    expect(JSON.stringify(s)).not.toContain('costZeroed');
    const a = await auditRows(db, 'scenario.approve');
    expect(a).toHaveLength(1);
    expect(a[0]!.detail).toMatchObject({ opCount: 2 });
    expect(JSON.stringify(a[0]!.detail)).not.toMatch(/payAmount|annual/);
  });

  it('bayrak kapatılırsa onayda kişi canlıda aktif kalır', async () => {
    const omer = byName(live, 'Ömer');
    const m = await create();
    let rev = (await addOp(m.id, zero(omer.id), 0)).revision;
    rev = (await addOp(m.id, zero(omer.id, false), rev)).revision;
    expect((await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev })).statusCode).toBe(200);
    expect((await row(omer.id)).active).toBe(true);
  });

  it('eski işlem kayıtları (bayrak yok) aynen yüklenir', async () => {
    const m = await create();
    const rev = (await addOp(m.id, moveKemal(), 0)).revision;
    const d = (await get(`/api/scenarios/${m.id}`)).json() as { ops: Op[]; revision: number };
    expect(d.ops.map((o) => o.body.kind)).toEqual(['movePerson']);
    expect((await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev })).statusCode).toBe(200);
  });
});

describe('ARGE süresi senaryoda (setRd, 2026-12-10)', () => {
  const rd = (personId: string, rdBp: number): OpBody => ({ kind: 'setRd', personId, rdBp });
  const rdOf = async (id: string) => Number((await db.query('select rd_bp from people where id = $1', [id])).rows[0].rd_bp);
  const argeCell = async (scenarioId: string, employeeNo: string) => {
    const r = await t.app.inject({ method: 'GET', url: `/api/excel/staff?scenarioId=${scenarioId}`, headers: { cookie: user.cookie } });
    expect(r.statusCode).toBe(200);
    const rows = sheetRows(await readBook(r.rawPayload), 'Personel');
    return rows.find((x) => x[rows[0]!.indexOf('Sicil No')] === employeeNo)![rows[0]!.indexOf('ARGE %')];
  };

  // Kural A (kullanıcı 2026-12-10, Task 2b): ARGE tek başına değişemez (efor %100 iken setRd toplamı bozar); efor ve ARGE
  // birlikte setEffort { effort, rdBp } ile değişir. Bu iki test Task 1'de setRd ile yazılmıştı; kural gereği setEffort'a döndü.
  const effortRd = (personId: string, hospitalId: string, bp: number, rdBp: number): OpBody => ({ kind: 'setEffort', personId, effort: [{ hospitalId, bp }], rdBp });

  it('işlem eklenir (201, günlükte); önizleme yeni ARGE süresini gösterir; canlı değişmez; denetimde tür', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const h = omer.effort[0]!.hospitalId;
    const a = await addOp(m.id, effortRd(omer.id, h, 6000, 4000), 0);
    expect(a.op.body).toEqual({ kind: 'setEffort', personId: omer.id, effort: [{ hospitalId: h, bp: 6000 }], rdBp: 4000 });
    const d = (await get(`/api/scenarios/${m.id}`)).json() as { ops: Op[] };
    expect(d.ops.map((o) => o.body)).toEqual([a.op.body]);
    expect(await argeCell(m.id, omer.employeeNo)).toBe(0.4);
    expect(await rdOf(omer.id)).toBe(0);
    expect(await version()).toBe(1);
    expect((await auditRows(db, 'scenario.op.add'))[0]!.detail).toMatchObject({ kind: 'setEffort' });
    // setRd de eklenebilir (201); toplamı bozduğu için önizlemede uygulanmaz
    const b = await addOp(m.id, rd(omer.id, 5000), a.revision);
    expect(b.op.body).toEqual({ kind: 'setRd', personId: omer.id, rdBp: 5000 });
    expect(await argeCell(m.id, omer.employeeNo)).toBe(0.4);
  });

  it('onayda canlı efor ve rd_bp birlikte yazılır; sürüm artar', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const h = omer.effort[0]!.hospitalId;
    const rev = (await addOp(m.id, effortRd(omer.id, h, 6000, 4000), 0)).revision;
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ applied: 1, version: 2 });
    expect(await rdOf(omer.id)).toBe(4000);
    expect((await getOrg(t.app, user)).people.find((p) => p.id === omer.id)).toMatchObject({ rdBp: 4000, effort: [{ hospitalId: h, bp: 6000 }] });
  });

  it('Kural A onayda: setRd tek başına (efor %100) ve setEffort efor %100 + ARGE %40 → 409 effortSum çakışması; canlı değişmez', async () => {
    const omer = byName(live, 'Ömer');
    const h = omer.effort[0]!.hospitalId;
    for (const body of [rd(omer.id, 4000), effortRd(omer.id, h, 10000, 4000)]) {
      const m = await create();
      const rev = (await addOp(m.id, body, 0)).revision;
      const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
      expect(r.statusCode).toBe(409);
      expect(r.json()).toMatchObject({ error: 'conflicts', conflicts: [{ ok: false, error: 'effortSum' }] });
      expect(await rdOf(omer.id)).toBe(0);
      expect(await version()).toBe(1);
    }
  });

  it('arşivlenen senaryonun işlemi canlıya yazılmaz', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    await addOp(m.id, rd(omer.id, 4000), 0);
    expect((await send('POST', `/api/scenarios/${m.id}/archive`)).statusCode).toBe(200);
    expect(await rdOf(omer.id)).toBe(0);
    expect(await version()).toBe(1);
  });

  it('geçersiz değer 400 (10001, 12.5); user 403; işlem yazılmaz', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    for (const v of [10001, 12.5, -1]) expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: rd(omer.id, v), revision: 0 })).statusCode).toBe(400);
    for (const v of [10001, 12.5, -1]) expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: effortRd(omer.id, omer.effort[0]!.hospitalId, 6000, v), revision: 0 })).statusCode).toBe(400);
    expect((await send('POST', `/api/scenarios/${m.id}/ops`, { body: rd(omer.id, 4000), revision: 0 }, user)).statusCode).toBe(403);
    expect((await db.query('select count(*)::int n from scenario_ops where scenario_id = $1', [m.id])).rows[0].n).toBe(0);
  });

  it('onayda ayrılmış kişiye setRd çakışma (inactive); canlı değişmez', async () => {
    const m = await create();
    const omer = byName(live, 'Ömer');
    const rev = (await addOp(m.id, rd(omer.id, 4000), 0)).revision;
    expect((await send('POST', `/api/people/${omer.id}/leave`, { leftAt: '2026-12-01' })).statusCode).toBe(200);
    const r = await send('POST', `/api/scenarios/${m.id}/approve`, { revision: rev });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: 'conflicts', conflicts: [{ ok: false, error: 'inactive' }] });
    expect(await rdOf(omer.id)).toBe(0);
  });
});
