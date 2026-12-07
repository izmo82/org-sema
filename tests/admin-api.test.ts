import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PayrollParams } from '@os/cost';
import type { Db } from '../server/src/db.ts';
import { PLACEHOLDER_PARAMS_2026 } from '../server/src/seed.ts';
import { TEST_TENANT, cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, resetOrg, tempDataDir } from './helpers/org.ts';

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

beforeAll(async () => { db = testDb(); data = await tempDataDir(); await resetOrg(db); });
afterAll(async () => {
  await db.query('delete from payroll_params where year = 2099');
  await cleanupTestUsers(db);
  await db.end();
  await data.cleanup();
});
beforeEach(async () => {
  // Son admin kuralı için kullanıcı tablosu bu dosyada temiz başlar (yalnız test veritabanı).
  await db.query('delete from users');
  await db.query('delete from audit_log');
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

const send = (method: 'POST' | 'PATCH' | 'PUT', url: string, payload: unknown, s: Session = admin) =>
  t.app.inject({ method, url, headers: s.headers, payload: payload as object });
const get = (url: string, s: Session = admin) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });

describe('bordro parametreleri', () => {
  const p2099 = (): PayrollParams => ({ ...structuredClone(PLACEHOLDER_PARAMS_2026), year: 2099, sourceNote: 'test' });

  it('GET user rolüyle yıl listesi', async () => {
    const r = await get('/api/payroll-params', user);
    expect(r.statusCode).toBe(200);
    const rows = r.json() as { year: number; params: PayrollParams }[];
    expect(rows.find((x) => x.year === 2026)?.params.minWageGross).toBe(PLACEHOLDER_PARAMS_2026.minWageGross);
  });

  it('PUT geçerli parametre yazar ve denetler; geçersiz oran (>1) 400; yıl uyuşmazlığı 400', async () => {
    const ok = await send('PUT', '/api/payroll-params/2099', p2099());
    expect(ok.statusCode).toBe(200);
    const rows = (await get('/api/payroll-params', user)).json() as { year: number; params: PayrollParams }[];
    expect(rows.find((x) => x.year === 2099)?.params).toEqual(p2099());
    expect((await auditRows(db, 'params.update'))[0]!.detail).toMatchObject({ year: 2099 });

    const bad = p2099();
    bad.employee.sgk = 1.2;
    expect((await send('PUT', '/api/payroll-params/2099', bad)).statusCode).toBe(400);
    const mismatch = await send('PUT', '/api/payroll-params/2098', p2099());
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json()).toEqual({ error: 'yearMismatch' });
    expect((await send('PUT', '/api/payroll-params/abc', p2099())).statusCode).toBe(400);
    expect(await auditRows(db, 'params.update')).toHaveLength(1);
  });
});

describe('kullanıcılar', () => {
  it('liste; bekleyen kullanıcı ekleme (oid null, kiracı yapılandırmadan); e-posta büyük/küçük harf duyarsız tekil', async () => {
    const r = await send('POST', '/api/users', { email: 'Yeni.Kisi@test.local', displayName: 'Yeni Kişi', role: 'user' });
    expect(r.statusCode).toBe(201);
    const u = r.json() as { id: string; pending: boolean; email: string; active: boolean };
    expect(u).toMatchObject({ email: 'Yeni.Kisi@test.local', pending: true, active: true });
    const row = (await db.query('select entra_tid, entra_oid from users where id = $1', [u.id])).rows[0];
    expect(row).toEqual({ entra_tid: TEST_TENANT, entra_oid: null });
    const dup = await send('POST', '/api/users', { email: 'yeni.kisi@TEST.local', displayName: 'X', role: 'admin' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: 'duplicateEmail' });
    expect((await send('POST', '/api/users', { email: 'gecersiz', displayName: 'X', role: 'user' })).statusCode).toBe(400);
    expect((await send('POST', '/api/users', { email: 'a@test.local', displayName: 'X', role: 'root' })).statusCode).toBe(400);
    const list = (await get('/api/users')).json() as { id: string; email: string }[];
    expect(list.map((x) => x.id)).toContain(u.id);
    expect(list).toHaveLength(3);
    expect((await auditRows(db, 'user.create'))[0]!.detail).toMatchObject({ email: 'Yeni.Kisi@test.local', role: 'user' });
  });

  it('Entra yapılandırılmamışsa kiracı "dev"', async () => {
    const dev = await makeApp({ db, config: { entra: null, dataDir: data.dir } });
    try {
      const s = await dev.loginAs('admin');
      const r = await dev.app.inject({ method: 'POST', url: '/api/users', headers: s.headers, payload: { email: 'dev.kisi@test.local', displayName: 'D', role: 'user' } });
      expect(r.statusCode).toBe(201);
      expect((await db.query('select entra_tid from users where id = $1', [(r.json() as { id: string }).id])).rows[0].entra_tid).toBe('dev');
    } finally { await closeApp(dev, { keepDb: true }); }
  });

  it('kendini pasifleştiren/düşüren son admin 409; ikinci admin varken izin verilir ve oturumu kapanır', async () => {
    const self1 = await send('PATCH', `/api/users/${admin.userId}`, { active: false });
    expect(self1.statusCode).toBe(409);
    expect(self1.json()).toEqual({ error: 'lastAdmin' });
    expect((await send('PATCH', `/api/users/${admin.userId}`, { role: 'user' })).statusCode).toBe(409);

    const other = await t.loginAs('admin');
    const r = await send('PATCH', `/api/users/${other.userId}`, { active: false });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: other.userId, active: false, role: 'admin' });
    expect((await get('/api/users', other)).statusCode).toBe(401);
    expect(Number((await db.query('select count(*) n from sessions where user_id = $1', [other.userId])).rows[0].n)).toBe(0);
    // Pasif admin sayılmaz: tek aktif admin yine kendini düşüremez.
    expect((await send('PATCH', `/api/users/${admin.userId}`, { role: 'user' })).statusCode).toBe(409);

    const ch = await send('PATCH', `/api/users/${user.userId}`, { role: 'admin', displayName: 'Yeni Ad' });
    expect(ch.statusCode).toBe(200);
    expect(ch.json()).toMatchObject({ role: 'admin', displayName: 'Yeni Ad' });
    expect((await send('PATCH', `/api/users/${admin.userId}`, { role: 'user' })).statusCode).toBe(200);
    const a = await auditRows(db, 'user.update');
    expect(a.length).toBe(3);
    expect(a[1]!.detail).toMatchObject({ before: { role: 'user', displayName: 'Test user' }, after: { role: 'admin', displayName: 'Yeni Ad' } });
  });

  it('boş ya da bilinmeyen alanlı PATCH 400; bilinmeyen kullanıcı 404', async () => {
    expect((await send('PATCH', `/api/users/${user.userId}`, {})).statusCode).toBe(400);
    expect((await send('PATCH', `/api/users/${user.userId}`, { email: 'x@test.local' })).statusCode).toBe(400);
    expect((await send('PATCH', '/api/users/00000000-0000-4000-8000-000000000000', { active: false })).statusCode).toBe(404);
  });
});

describe('denetim kaydı', () => {
  it('sayfalı: en yeniden eskiye, nextCursor; işlem filtresi', async () => {
    for (let i = 0; i < 60; i++) {
      await db.query(`insert into audit_log(actor_id, action, resource_type, resource_id, detail) values ($1, $2, 'test', $3, '{}')`,
        [admin.userId, i % 3 === 0 ? 'test.a' : 'test.b', String(i)]);
    }
    const p1 = await get('/api/audit');
    expect(p1.statusCode).toBe(200);
    const b1 = p1.json() as { items: { id: number; action: string; resourceId: string; actorEmail: string | null; at: string }[]; nextCursor: string | null };
    expect(b1.items).toHaveLength(50);
    expect(b1.items[0]!.resourceId).toBe('59');
    expect(b1.items[0]!.actorEmail).toBe(admin.email);
    expect(b1.nextCursor).not.toBeNull();
    const p2 = (await get(`/api/audit?cursor=${b1.nextCursor}`)).json() as typeof b1;
    expect(p2.items).toHaveLength(10);
    expect(p2.items.at(-1)!.resourceId).toBe('0');
    expect(p2.nextCursor).toBeNull();
    const ids = [...b1.items, ...p2.items].map((x) => x.id);
    expect(new Set(ids).size).toBe(60);

    const fa = (await get('/api/audit?action=test.a')).json() as typeof b1;
    expect(fa.items).toHaveLength(20);
    expect(fa.items.every((x) => x.action === 'test.a')).toBe(true);
    expect((await get('/api/audit?cursor=abc')).statusCode).toBe(400);
    expect((await get('/api/audit', user)).statusCode).toBe(403);
  });
});
