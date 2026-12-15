// Kalan izin günü ve işe giriş tarihi toplu girişi (2026-12-15; docs/superpowers/specs/2026-12-15-izin-girisi-design.md):
// GET iki rol (kapsama göre süzülür); PUT yalnız yönetici + CSRF + Zod + satır bazında beklenen değer (409) + denetim.
import type { OrgState } from '@os/domain';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openBackup, sealBackup } from '../server/src/backup/format.ts';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { auditRows, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

let t: TestApp;
let db: Db;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };
let org: OrgState;

beforeAll(async () => {
  data = await tempDataDir();
  t = await makeApp({ config: { dataDir: data.dir } });
  db = t.db;
  await resetOrg(db);
});
afterAll(async () => {
  await db.query('delete from leave_balances');
  await cleanupTestUsers(db);
  await closeApp(t);
  await data.cleanup();
});
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from leave_balances');
  await db.query('delete from audit_log');
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
  org = await getOrg(t.app, admin);
});
afterEach(async () => { await cleanupTestUsers(db); });

type Balance = { personId: string; days: number; asOf: string; updatedAt: string };
const get = (s: Session = user) => t.app.inject({ method: 'GET', url: '/api/leave-balances', headers: { cookie: s.cookie } });
const put = (rows: unknown[], s: Session = admin, headers: Record<string, string> = s.headers) =>
  t.app.inject({ method: 'PUT', url: '/api/people-leave', headers, payload: { rows } });
const balances = async () => (await get()).json() as Balance[];
const active = () => org.people.filter((p) => p.active);
const version = async () => (await db.query<{ version: number }>('select version from org_meta where id = 1')).rows[0]!.version;

describe('kalan izin günü uçları', () => {
  it('GET iki rol; oturumsuz 401; PUT user 403; CSRF yoksa 403', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/leave-balances' })).statusCode).toBe(401);
    expect((await get(user)).statusCode).toBe(200);
    expect((await get(admin)).statusCode).toBe(200);
    const p = active()[0]!;
    const row = { personId: p.id, leave: { value: { days: 1, asOf: '2026-12-15' }, expectedUpdatedAt: null } };
    expect((await put([row], user)).statusCode).toBe(403);
    expect((await put([row], admin, { cookie: admin.cookie })).statusCode).toBe(403);
    expect(await balances()).toEqual([]);
  });

  it('giriş tarihi ve kalan gün tek istekte yazılır, org sürümü artar, iki denetim türü', async () => {
    const p = active()[0]!;
    const v0 = await version();
    const r = await put([{
      personId: p.id,
      startDate: { value: '2015-03-01', expected: p.startDate },
      leave: { value: { days: 12.5, asOf: '2026-12-15' }, expectedUpdatedAt: null },
    }]);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().version).toBe(v0 + 1);
    expect(await version()).toBe(v0 + 1);
    expect((await getOrg(t.app, admin)).people.find((x) => x.id === p.id)!.startDate).toBe('2015-03-01');
    const b = await balances();
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ personId: p.id, days: 12.5, asOf: '2026-12-15' });
    expect(r.json().leave).toEqual(b);
    const pu = await auditRows(db, 'person.update');
    expect(pu).toHaveLength(1);
    expect(pu[0]!.resource_id).toBe(p.id);
    expect(pu[0]!.detail).toEqual({ before: { startDate: p.startDate }, after: { startDate: '2015-03-01' } });
    const lb = await auditRows(db, 'leave_balance.update');
    expect(lb).toHaveLength(1);
    expect(lb[0]!.resource_id).toBe(p.id);
    expect(lb[0]!.detail).toEqual({ before: null, after: { days: 12.5, asOf: '2026-12-15' } });
  });

  it('yalnız kalan gün değişirse org sürümü artmaz', async () => {
    const p = active()[0]!;
    const v0 = await version();
    const r = await put([{ personId: p.id, leave: { value: { days: 3, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().version).toBe(v0);
    expect(await version()).toBe(v0);
    expect(await auditRows(db, 'person.update')).toHaveLength(0);
  });

  it('leave null kaydı siler; güncelleme önceki değeri denetime yazar', async () => {
    const p = active()[0]!;
    await put([{ personId: p.id, leave: { value: { days: 3, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    let cur = (await balances())[0]!;
    const u = await put([{ personId: p.id, leave: { value: { days: 4, asOf: '2026-12-02' }, expectedUpdatedAt: cur.updatedAt } }]);
    expect(u.statusCode, u.body).toBe(200);
    cur = (await balances())[0]!;
    expect(cur.days).toBe(4);
    const d = await put([{ personId: p.id, leave: { value: null, expectedUpdatedAt: cur.updatedAt } }]);
    expect(d.statusCode, d.body).toBe(200);
    expect(await balances()).toEqual([]);
    const lb = await auditRows(db, 'leave_balance.update');
    expect(lb.map((x) => x.detail)).toEqual([
      { before: null, after: { days: 3, asOf: '2026-12-01' } },
      { before: { days: 3, asOf: '2026-12-01' }, after: { days: 4, asOf: '2026-12-02' } },
      { before: { days: 4, asOf: '2026-12-02' }, after: null },
    ]);
  });

  it('beklenen değer tutmazsa 409 stale ve hiçbir şey yazılmaz', async () => {
    const [a, b] = active() as [typeof org.people[0], typeof org.people[0]];
    await put([{ personId: b.id, leave: { value: { days: 3, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    const v0 = await version();
    const r = await put([
      { personId: a.id, leave: { value: { days: 9, asOf: '2026-12-15' }, expectedUpdatedAt: null } },
      { personId: b.id, leave: { value: { days: 8, asOf: '2026-12-15' }, expectedUpdatedAt: '2001-01-01T00:00:00.000Z' } },
    ]);
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('stale');
    expect((await balances()).map((x) => [x.personId, x.days])).toEqual([[b.id, 3]]);
    const s = await put([
      { personId: a.id, leave: { value: { days: 9, asOf: '2026-12-15' }, expectedUpdatedAt: null } },
      { personId: b.id, startDate: { value: '2010-01-01', expected: '1999-01-01' } },
    ]);
    expect(s.statusCode).toBe(409);
    expect(s.json().error).toBe('stale');
    expect(await version()).toBe(v0);
    expect((await balances()).map((x) => x.personId)).toEqual([b.id]);
  });

  it('expectedUpdatedAt null iken kayıt varsa 409', async () => {
    const p = active()[0]!;
    await put([{ personId: p.id, leave: { value: { days: 3, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    const r = await put([{ personId: p.id, leave: { value: { days: 5, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    expect(r.statusCode).toBe(409);
    expect((await balances())[0]!.days).toBe(3);
  });

  it('0,5 katı olmayan, 365 üstü, negatif gün; boş istek; yinelenen kişi; alansız satır 400', async () => {
    const p = active()[0]!;
    for (const days of [1.3, 365.5, -1]) {
      const r = await put([{ personId: p.id, leave: { value: { days, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
      expect(r.statusCode, String(days)).toBe(400);
    }
    expect((await put([{ personId: p.id, leave: { value: { days: 1, asOf: '2026-02-30' }, expectedUpdatedAt: null } }])).statusCode).toBe(400);
    expect((await put([])).statusCode).toBe(400);
    expect((await put([{ personId: p.id }])).statusCode).toBe(400);
    const row = { personId: p.id, leave: { value: { days: 1, asOf: '2026-12-01' }, expectedUpdatedAt: null } };
    expect((await put([row, row])).statusCode).toBe(400);
    expect((await put([{ personId: p.id, startDate: { value: '2010-13-01', expected: null } }])).statusCode).toBe(400);
    expect(await balances()).toEqual([]);
  });

  it('ayrılmış ya da bilinmeyen kişi içeren istek 404, diğer satır da yazılmaz', async () => {
    const p = active()[0]!;
    await db.query('update people set active = false where id = $1', [active()[1]!.id]);
    const ok = { personId: p.id, leave: { value: { days: 1, asOf: '2026-12-01' }, expectedUpdatedAt: null } };
    const gone = { personId: active()[1]!.id, leave: { value: { days: 1, asOf: '2026-12-01' }, expectedUpdatedAt: null } };
    expect((await put([ok, gone])).statusCode).toBe(404);
    const unknown = { personId: '00000000-0000-4000-8000-000000000000', leave: { value: { days: 1, asOf: '2026-12-01' }, expectedUpdatedAt: null } };
    expect((await put([ok, unknown])).statusCode).toBe(404);
    expect(await balances()).toEqual([]);
  });

  it('departmana sınırlı kullanıcının GET\'i yalnız kendi departmanının kişileri', async () => {
    const [d1, d2] = org.departments.map((d) => d.id) as [string, string];
    const p1 = active().find((p) => p.departmentId === d1)!;
    const p2 = active().find((p) => p.departmentId === d2)!;
    await put([p1, p2].map((p) => ({ personId: p.id, leave: { value: { days: 2, asOf: '2026-12-01' }, expectedUpdatedAt: null } })));
    const r = await t.app.inject({ method: 'PATCH', url: `/api/users/${user.userId}`, headers: admin.headers, payload: { departments: [d2] } });
    expect(r.statusCode, r.body).toBe(200);
    expect((await balances()).map((x) => x.personId)).toEqual([p2.id]);
    expect((await get(admin)).json()).toHaveLength(2);
  });

  it('kalan gün tablosundan önceki yedek geri yüklenince kayıtlar silinmez; yedekte varsa yedekteki gelir', async () => {
    const p = active()[0]!;
    await put([{ personId: p.id, leave: { value: { days: 7, asOf: '2026-12-01' }, expectedUpdatedAt: null } }]);
    const file = (await t.app.inject({ method: 'GET', url: '/api/backup/download', headers: { cookie: admin.cookie } })).rawPayload;
    const restore = async (mutate: (b: ReturnType<typeof openBackup>) => void) => {
      const b = openBackup(t.config.payEncKey, file);
      mutate(b);
      const m = multipart('file', 'yedek.osyedek', 'application/octet-stream', sealBackup(t.config.payEncKey, b));
      const r = await t.app.inject({ method: 'POST', url: '/api/backup/restore', headers: { ...admin.headers, ...m.headers }, payload: m.payload });
      expect(r.statusCode, r.body).toBe(200);
    };
    const before = await balances();
    await restore((b) => {
      delete b.tables.leave_balances;
      b.migrations = b.migrations.filter((x) => !x.startsWith('019'));
    });
    expect(await balances()).toEqual(before);
    await db.query('delete from leave_balances');
    await restore(() => {});
    expect(await balances()).toEqual(before);
  });
});
