// En az yetkili uygulama rolü (fix round 1, I2): 007_app_role.sql + ensureAppLogin. Test kullanıcısı yeni giriş açmadan
// `set role org_sema_rw` ile role geçer (rol işlemleri transaction içinde denenip geri alınır; kümede kalıcı giriş açılmaz).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OpBody, OrgState } from '@os/domain';
import { withTx, type Db } from '../server/src/db.ts';
import { APP_DB_LOGIN, APP_DB_ROLE, ensureAppLogin, migrateTarget } from '../server/src/migrate.ts';
import { roleDb, testDb } from './helpers/env.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { byName, getOrg, resetOrg, tempDataDir } from './helpers/org.ts';

let db: Db;
beforeAll(() => { db = testDb(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); });

/** Rol altında tek ifade; her zaman geri alınır. Başarıda 'ok', yoksa PostgreSQL hata kodu. */
async function asRole(sql: string, params: unknown[] = []): Promise<string> {
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${APP_DB_ROLE}`);
    await c.query(sql, params);
    return 'ok';
  } catch (e) {
    return (e as { code?: string }).code ?? 'hata';
  } finally {
    await c.query('rollback').catch(() => {});
    c.release();
  }
}

type Client = Parameters<Parameters<typeof withTx>[1]>[0];

async function inRolledBackTx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('begin');
    return await fn(c);
  } finally {
    await c.query('rollback').catch(() => {});
    c.release();
  }
}

const priv = async (sql: string, params: unknown[] = []) => (await db.query<{ v: boolean }>(sql, params)).rows[0]!.v;

describe('007_app_role: org_sema_rw', () => {
  it('rol var, giriş yetkisi yok, süper kullanıcı değil', async () => {
    const r = (await db.query<{ rolcanlogin: boolean; rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean }>(
      'select rolcanlogin, rolsuper, rolcreaterole, rolcreatedb from pg_roles where rolname = $1', [APP_DB_ROLE])).rows;
    expect(r).toEqual([{ rolcanlogin: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false }]);
  });

  it('her uygulama tablosunda SELECT/INSERT/UPDATE/DELETE; TRUNCATE ve şema CREATE yok', async () => {
    const tables = (await db.query<{ t: string }>(
      `select tablename t from pg_tables where schemaname = 'public' and tablename not in ('audit_log', 'schema_migrations') order by 1`)).rows.map((r) => r.t);
    expect(tables).toEqual(expect.arrayContaining(['people', 'efforts', 'scenarios', 'scenario_ops', 'sessions', 'users', 'import_batches', 'org_meta', 'settings', 'payroll_params']));
    for (const t of tables) {
      for (const p of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) expect(await priv('select has_table_privilege($1, $2, $3) v', [APP_DB_ROLE, `public.${t}`, p]), `${t} ${p}`).toBe(true);
      expect(await priv('select has_table_privilege($1, $2, $3) v', [APP_DB_ROLE, `public.${t}`, 'TRUNCATE']), `${t} TRUNCATE`).toBe(false);
    }
    expect(await priv(`select has_schema_privilege($1, 'public', 'CREATE') v`, [APP_DB_ROLE])).toBe(false);
    const seqs = (await db.query<{ s: string }>(`select sequencename s from pg_sequences where schemaname = 'public'`)).rows.map((r) => r.s);
    for (const s of seqs) expect(await priv('select has_sequence_privilege($1, $2, $3) v', [APP_DB_ROLE, `public.${s}`, 'USAGE']), s).toBe(true);
  });

  it('audit_log: ekler ve okur; değiştiremez, silemez, boşaltamaz', async () => {
    expect(await asRole(`insert into audit_log(action, resource_type) values ('rol.test', 'x')`)).toBe('ok');
    expect(await asRole('select count(*) from audit_log')).toBe('ok');
    expect(await asRole(`update audit_log set action = 'x'`)).toBe('42501');
    expect(await asRole('delete from audit_log')).toBe('42501');
    expect(await asRole('truncate audit_log')).toBe('42501');
  });

  it('schema_migrations yalnız okunur; DDL yapılamaz', async () => {
    expect(await asRole('select count(*) from schema_migrations')).toBe('ok');
    expect(await asRole(`insert into schema_migrations(name) values ('999_x.sql')`)).toBe('42501');
    expect(await asRole('delete from schema_migrations')).toBe('42501');
    expect(await asRole('create table rol_deneme (x int)')).toBe('42501');
    expect(await asRole('alter table people add column rol_deneme int')).toBe('42501');
    expect(await asRole('drop table settings')).toBe('42501');
  });

  it('olağan uygulama yazmaları geçer (FOR UPDATE kilidi dahil)', async () => {
    await resetOrg(db);
    expect(await asRole(`update people set title = title`)).toBe('ok');
    expect(await asRole(`delete from sessions where false`)).toBe('ok');
    expect(await asRole('select version from org_meta where id = 1 for update')).toBe('ok');
    expect(await asRole(`update org_meta set version = version`)).toBe('ok');
  });
});

describe('ensureAppLogin (migrate işi, APP_DB_PASSWORD)', () => {
  const pw = "Uzun-ve-rastgele-parola-'tırnaklı'-1234567890";

  it('girişi açar, org_sema_rw üyesi yapar, parolayı SCRAM olarak yazar; ikinci çağrı günceller (geri alınır)', async () => {
    const before = (await db.query('select 1 from pg_roles where rolname = $1', [APP_DB_LOGIN])).rowCount;
    await inRolledBackTx(async (c) => {
      const first = await ensureAppLogin(c, pw);
      expect(first).toBe(before ? 'updated' : 'created');
      const r = (await c.query<{ rolcanlogin: boolean; rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolinherit: boolean; member: boolean; pass: string }>(
        `select a.rolcanlogin, a.rolsuper, a.rolcreaterole, a.rolcreatedb, a.rolinherit,
                pg_has_role(a.rolname, $2, 'member') as member, a.rolpassword as pass
           from pg_authid a where a.rolname = $1`, [APP_DB_LOGIN, APP_DB_ROLE])).rows[0]!;
      expect(r).toMatchObject({ rolcanlogin: true, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolinherit: true, member: true });
      expect(r.pass.startsWith('SCRAM-SHA-256$')).toBe(true);
      expect(r.pass).not.toContain('tırnaklı');
      expect(await ensureAppLogin(c, `${pw}-2`)).toBe('updated');
      const r2 = (await c.query<{ pass: string }>('select rolpassword as pass from pg_authid where rolname = $1', [APP_DB_LOGIN])).rows[0]!;
      expect(r2.pass).not.toBe(r.pass);
      // Giriş, rol üzerinden uygulama yetkilerini alır; audit_log'u yine değiştiremez.
      expect((await c.query<{ v: boolean }>(`select has_table_privilege($1, 'public.audit_log', 'INSERT') v`, [APP_DB_LOGIN])).rows[0]!.v).toBe(true);
      expect((await c.query<{ v: boolean }>(`select has_table_privilege($1, 'public.audit_log', 'UPDATE') v`, [APP_DB_LOGIN])).rows[0]!.v).toBe(false);
    });
    expect((await db.query('select 1 from pg_roles where rolname = $1', [APP_DB_LOGIN])).rowCount).toBe(before);
  });

  it('kısa parola reddedilir; ileti parolayı içermez', async () => {
    await inRolledBackTx(async (c) => {
      await expect(ensureAppLogin(c, 'kisa-parola')).rejects.toThrow(/APP_DB_PASSWORD en az 24/);
      await ensureAppLogin(c, 'kisa-parola').catch((e: Error) => expect(e.message).not.toContain('kisa-parola'));
    });
  });

  it('migrateTarget: DATABASE_URL önce; APP_DB_PASSWORD yoksa null', () => {
    const fb = () => 'postgres://localhost/org_sema';
    expect(migrateTarget({}, fb)).toEqual({ url: 'postgres://localhost/org_sema', appPassword: null });
    expect(migrateTarget({ DATABASE_URL: ' postgres://h/org_sema ', APP_DB_PASSWORD: '' }, fb)).toEqual({ url: 'postgres://h/org_sema', appPassword: null });
    expect(migrateTarget({ DATABASE_URL: 'postgres://h/org_sema', APP_DB_PASSWORD: pw }, fb).appPassword).toBe(pw);
  });
});

describe('API org_sema_rw rolüyle (yazma yolları)', () => {
  let rdb: Db;
  let t: TestApp;
  let admin: Session;
  let data: { dir: string; cleanup(): Promise<void> };

  beforeAll(async () => {
    await resetOrg(db);
    data = await tempDataDir();
    rdb = roleDb(APP_DB_ROLE);
    t = await makeApp({ db: rdb, config: { dataDir: data.dir } });
    admin = await t.loginAs('admin');
  });
  afterAll(async () => {
    await closeApp(t, { keepDb: true });
    await rdb.end();
    await data.cleanup();
  });

  it('bağlantı gerçekten org_sema_rw', async () => {
    const r = (await rdb.query<{ u: string; s: boolean }>(`select current_user u, (select rolsuper from pg_roles where rolname = current_user) s`)).rows[0]!;
    expect(r).toEqual({ u: APP_DB_ROLE, s: false });
  });

  it('şema okunur; senaryo açılır, işlem eklenir, onaylanır; denetim yazılır ve okunur; çıkış oturumu siler', async () => {
    const live: OrgState = await getOrg(t.app, admin);
    const created = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Rol denemesi', raisePct: 0, paramsYear: 2026 } });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    const burcu = byName(live, 'Burcu');
    const body: OpBody = { kind: 'movePerson', personId: byName(live, 'Kemal').id, toDepartmentId: burcu.departmentId, toUnitId: burcu.unitId, toManagerId: burcu.id };
    const op = await t.app.inject({ method: 'POST', url: `/api/scenarios/${id}/ops`, headers: admin.headers, payload: { body, revision: 0 } });
    expect(op.statusCode).toBe(201);
    const approve = await t.app.inject({ method: 'POST', url: `/api/scenarios/${id}/approve`, headers: admin.headers, payload: { revision: 1 } });
    expect(approve.statusCode).toBe(200);
    expect(byName(await getOrg(t.app, admin), 'Kemal').managerId).toBe(burcu.id);
    const audit = await t.app.inject({ method: 'GET', url: '/api/audit', headers: { cookie: admin.cookie } });
    expect(audit.statusCode).toBe(200);
    expect(JSON.stringify(audit.json())).toContain('scenario.approve');
    const out = await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: admin.headers });
    expect(out.statusCode).toBe(200);
    expect((await db.query('select 1 from sessions where user_id = $1', [admin.userId])).rowCount).toBe(0);
  });
});
