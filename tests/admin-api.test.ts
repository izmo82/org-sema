import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PayrollParams } from '@os/cost';
import type { Db } from '../server/src/db.ts';
import { AddAdminInputError, addAdmin, runAddAdminCli } from '../server/src/cli/addAdmin.ts';
import { PLACEHOLDER_PARAMS_2026 } from '../server/src/seed.ts';
import { TEST_TENANT, cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { TEST_URL, testDb } from './helpers/env.ts';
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

describe('bordro parametreleri: sürüm ve denetim (F-A1)', () => {
  const p2097 = (): PayrollParams => ({ ...structuredClone(PLACEHOLDER_PARAMS_2026), year: 2097, sourceNote: 'test' });
  const putRev = (params: PayrollParams, rev?: number) => t.app.inject({
    method: 'PUT', url: `/api/payroll-params/${params.year}`,
    headers: { ...admin.headers, ...(rev === undefined ? {} : { 'x-params-revision': String(rev) }) }, payload: params as object,
  });
  const row2097 = async () => ((await get('/api/payroll-params', user)).json() as { year: number; revision: number; params: PayrollParams }[]).find((x) => x.year === 2097);

  it('eski sürümle PUT 409 paramsStale, hiçbir şey değişmez; sürümsüz PUT yalnız yeni yıl için; denetimde önce/sonra tam', async () => {
    await db.query('delete from payroll_params where year = 2097');
    try {
      const first = p2097();
      const r1 = await putRev(first);
      expect(r1.statusCode).toBe(200);
      expect((await row2097())?.revision).toBe(1);
      const a1 = (await auditRows(db, 'params.update'))[0]!.detail;
      expect(a1).toMatchObject({ year: 2097, revision: 1, before: null, after: first });

      const second = p2097();
      second.minWageGross += 100;
      second.sourceNote = 'ikinci';
      const r2 = await putRev(second, 1);
      expect(r2.statusCode).toBe(200);
      expect(await row2097()).toMatchObject({ revision: 2, params: second });
      const a2 = (await auditRows(db, 'params.update'))[1]!.detail;
      expect(a2).toMatchObject({ year: 2097, revision: 2, before: first, after: second });

      // Başka sekmede 1. sürümü açık tutan yönetici: yazısı reddedilir, ikinci kayıt korunur.
      const stale = p2097();
      stale.sourceNote = 'bayat';
      const r3 = await putRev(stale, 1);
      expect(r3.statusCode).toBe(409);
      expect(r3.json()).toEqual({ error: 'paramsStale' });
      // Var olan yıla sürümsüz yazma da reddedilir.
      const r4 = await putRev(stale);
      expect(r4.statusCode).toBe(409);
      expect(r4.json()).toEqual({ error: 'paramsStale' });
      expect(await row2097()).toMatchObject({ revision: 2, params: second });
      expect(await auditRows(db, 'params.update')).toHaveLength(2);
    } finally {
      await db.query('delete from payroll_params where year = 2097');
    }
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
    // ekran kişiyi adıyla gösterir (e-posta ikinci satırda): ad, kullanıcı tablosundaki görünen ad
    const shownName = (await db.query<{ display_name: string }>('select display_name from users where id = $1', [admin.userId])).rows[0]!.display_name;
    expect((b1.items[0] as unknown as { actorName: string | null }).actorName).toBe(shownName);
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

  it('kişi (kullanıcı ya da sistem) ve tarih aralığı filtresi (İstanbul günü, uçlar dahil); sayfalamayla birlikte', async () => {
    // 2026-03-09 23:30 İstanbul = 20:30Z; 2026-03-10 00:30 İstanbul = 21:30Z (09.03 Z); 2026-03-11 23:59 İstanbul
    const rows: [string | null, string, string][] = [
      [admin.userId, 'test.a', '2026-03-09T20:30:00Z'],
      [admin.userId, 'test.b', '2026-03-09T21:30:00Z'],
      [user.userId, 'test.a', '2026-03-10T12:00:00Z'],
      [null, 'test.sys', '2026-03-11T20:59:00Z'],
      [admin.userId, 'test.a', '2026-03-11T21:00:00Z'],
    ];
    for (const [actor, action, at] of rows) {
      await db.query(`insert into audit_log(actor_id, action, resource_type, at, detail) values ($1, $2, 'test', $3, '{}')`, [actor, action, at]);
    }
    type Page = { items: { action: string; actorId: string | null; at: string }[]; nextCursor: string | null };
    const q = async (qs: string) => {
      const r = await get(`/api/audit?${qs}`);
      expect(r.statusCode).toBe(200);
      return r.json() as Page;
    };
    expect((await q(`actorId=${admin.userId}`)).items.map((x) => x.at)).toEqual(
      ['2026-03-11T21:00:00.000Z', '2026-03-09T21:30:00.000Z', '2026-03-09T20:30:00.000Z']);
    expect((await q('actorId=system')).items.map((x) => x.action)).toEqual(['test.sys']);
    const range = await q('from=2026-03-10&to=2026-03-11');
    expect(range.items.map((x) => x.at)).toEqual(['2026-03-11T20:59:00.000Z', '2026-03-10T12:00:00.000Z', '2026-03-09T21:30:00.000Z']);
    expect((await q('from=2026-03-12')).items.map((x) => x.at)).toEqual(['2026-03-11T21:00:00.000Z']);
    expect((await q('to=2026-03-09')).items.map((x) => x.at)).toEqual(['2026-03-09T20:30:00.000Z']);
    const both = await q(`actorId=${admin.userId}&action=test.a&from=2026-03-09&to=2026-03-12&limit=1`);
    expect(both.items).toHaveLength(1);
    const next = await q(`actorId=${admin.userId}&action=test.a&from=2026-03-09&to=2026-03-12&limit=1&cursor=${both.nextCursor}`);
    expect(next.items.map((x) => x.at)).toEqual(['2026-03-09T20:30:00.000Z']);
    expect(next.nextCursor).toBeNull();
    for (const bad of ['actorId=abc', 'from=2026-13-01', 'to=10.03.2026', 'from=2026-02-30']) {
      expect((await get(`/api/audit?${bad}`)).statusCode).toBe(400);
    }
  });
});

describe('admin:add komutu (ilk yönetici)', () => {
  const email = 'Ilk.Yonetici@test.local';
  const pendingRows = () => db.query<{ id: string; role: string; active: boolean; entra_oid: string | null; entra_tid: string; display_name: string }>(
    'select id, role, active, entra_oid, entra_tid, display_name from users where lower(email) = lower($1)', [email]);

  it('bekleyen yönetici kaydı açar (oid yok, kiracı yapılandırmadan); sistem aktörüyle denetlenir', async () => {
    const r = await addAdmin(db, { email, displayName: 'İlk Yönetici', tid: TEST_TENANT });
    expect(r.status).toBe('created');
    const rows = (await pendingRows()).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: 'admin', active: true, entra_oid: null, entra_tid: TEST_TENANT, display_name: 'İlk Yönetici' });
    const a = await auditRows(db, 'user.create');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_id: null, resource_id: rows[0]!.id });
    expect(a[0]!.detail).toMatchObject({ email, role: 'admin', source: 'cli' });
    // POST /api/users ile aynı kayıt: listede bekleyen yönetici olarak görünür
    const list = (await get('/api/users')).json() as { email: string; pending: boolean; role: string }[];
    expect(list.find((u) => u.email === email)).toMatchObject({ pending: true, role: 'admin' });
  });

  it('ikinci çağrı yinelenmez (büyük/küçük harf duyarsız); denetim yazılmaz', async () => {
    await addAdmin(db, { email, displayName: 'İlk Yönetici', tid: TEST_TENANT });
    const again = await addAdmin(db, { email: email.toUpperCase(), displayName: 'Başka Ad', tid: TEST_TENANT });
    expect(again.status).toBe('exists');
    expect((await pendingRows()).rows).toHaveLength(1);
    expect((await pendingRows()).rows[0]!.display_name).toBe('İlk Yönetici');
    expect(await auditRows(db, 'user.create')).toHaveLength(1);
    expect(await auditRows(db, 'user.update')).toHaveLength(0);
  });

  it('kayıtlı kullanıcı ya da pasif hesap yöneticiye çevrilir ve etkinleşir (tek denetim)', async () => {
    const r = await addAdmin(db, { email: user.email, displayName: '', tid: TEST_TENANT });
    expect(r.status).toBe('promoted');
    const row = (await db.query('select role, active from users where id = $1', [user.userId])).rows[0];
    expect(row).toEqual({ role: 'admin', active: true });
    const a = await auditRows(db, 'user.update');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_id: null, resource_id: user.userId });
    expect(a[0]!.detail).toMatchObject({ source: 'cli', before: { role: 'user' }, after: { role: 'admin' } });
  });

  it('geçersiz e-posta reddedilir, hiçbir şey yazılmaz', async () => {
    await expect(addAdmin(db, { email: 'gecersiz', displayName: '', tid: TEST_TENANT })).rejects.toThrow(/e-posta/i);
    expect(await auditRows(db, 'user.create')).toHaveLength(0);
  });

  it('200 karakteri aşan ad giriş hatasıdır (veritabanı hatası diye bildirilmez)', async () => {
    const err = await addAdmin(db, { email, displayName: 'a'.repeat(201), tid: TEST_TENANT }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AddAdminInputError);
    expect((err as Error).message).toBe('Ad soyad en çok 200 karakter olabilir.');
    expect((await pendingRows()).rows).toHaveLength(0);
  });
});

describe('admin:add komut satırı (runAddAdminCli)', () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, log: (s: string) => out.push(s), error: (s: string) => err.push(s) };
  };
  const env = { NODE_ENV: 'test', DATABASE_URL: TEST_URL };

  it('argümansız: kullanım metni, çıkış 2', async () => {
    const o = io();
    expect(await runAddAdminCli([], env, o)).toBe(2);
    expect(o.err).toEqual(['Kullanım: pnpm admin:add <e-posta> [ad soyad]']);
  });

  it('yapılandırma hatası: tek satır Türkçe ileti, yığın izi yok, çıkış 1', async () => {
    const o = io();
    expect(await runAddAdminCli(['a@test.local'], { NODE_ENV: 'bozuk' }, o)).toBe(1);
    expect(o.err).toEqual(['Yönetici eklenemedi: yapılandırma geçersiz (NODE_ENV development, test ya da production olmalı).']);
  });

  it('uzun ad: giriş iletisi, çıkış 1; geçersiz e-posta: giriş iletisi, çıkış 1', async () => {
    const o = io();
    expect(await runAddAdminCli(['b@test.local', 'x'.repeat(201)], env, o)).toBe(1);
    expect(await runAddAdminCli(['gecersiz'], env, o)).toBe(1);
    expect(o.err).toEqual(['Ad soyad en çok 200 karakter olabilir.', 'Geçerli bir e-posta adresi yazın.']);
  });

  it('başarı iletileri kılavuzdaki metinle aynı', async () => {
    const o = io();
    expect(await runAddAdminCli(['cli.kisi@test.local', 'Cli', 'Kişi'], env, o)).toBe(0);
    expect(await runAddAdminCli(['cli.kisi@test.local'], env, o)).toBe(0);
    expect(await runAddAdminCli([user.email], env, o)).toBe(0);
    expect(o.out).toEqual([
      'Bekleyen yönetici kaydı açıldı: cli.kisi@test.local. Kişi ilk Microsoft girişinde bu kayda bağlanır.',
      'cli.kisi@test.local zaten etkin bir yönetici; değişiklik yapılmadı.',
      `${user.email} yönetici yapıldı ve etkinleştirildi.`,
    ]);
  });
});
