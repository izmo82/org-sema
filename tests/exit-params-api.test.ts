// Çıkış hakları parametreleri (2026-12-15): migration/tohum değeri, GET iki rol, PUT yalnız yönetici + CSRF + Zod +
// sürüm (409) + denetim; eski yedek (tablo yokken alınmış) geri yüklenince parametreler silinmez.
import { exitParamsSchema, type ExitParams } from '@os/cost';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openBackup, sealBackup } from '../server/src/backup/format.ts';
import type { Db } from '../server/src/db.ts';
import { SEED_EXIT_PARAMS_2026 } from '../server/src/seed.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { auditRows, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

let t: TestApp;
let db: Db;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

beforeAll(async () => {
  data = await tempDataDir();
  t = await makeApp({ config: { dataDir: data.dir } });
  db = t.db;
  await resetOrg(db);
});
afterAll(async () => {
  await db.query('delete from exit_params where year in (2097, 2098)');
  await db.query('update exit_params set params = $1, updated_by = null, revision = 1 where year = 2026', [JSON.stringify(SEED_EXIT_PARAMS_2026)]);
  await cleanupTestUsers(db);
  await closeApp(t);
  await data.cleanup();
});
beforeEach(async () => {
  await db.query('delete from audit_log');
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await cleanupTestUsers(db); });

const get = (url: string, s: Session = admin) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });
const put = (p: ExitParams, rev?: number, s: Session = admin) => t.app.inject({
  method: 'PUT', url: `/api/exit-params/${p.year}`,
  headers: { ...s.headers, ...(rev === undefined ? {} : { 'x-params-revision': String(rev) }) }, payload: p as object,
});
const p2097 = (): ExitParams => ({
  ...structuredClone(SEED_EXIT_PARAMS_2026), year: 2097, sourceNote: 'test',
  severanceCeilings: [{ from: '2097-01-01', amount: 100_000 }],
});
type Row = { year: number; revision: number; params: ExitParams };
const rows = async () => (await get('/api/exit-params', user)).json() as Row[];

describe('çıkış hakları parametreleri', () => {
  it('migration ve tohum 2026 satırını doğrulanmamış, aynı değerle yazar', async () => {
    const row = (await db.query<{ params: unknown }>('select params from exit_params where year = 2026')).rows[0]!;
    expect(exitParamsSchema.parse(row.params)).toEqual(SEED_EXIT_PARAMS_2026);
    expect(SEED_EXIT_PARAMS_2026.verified).toBe(false);
    const r = (await rows()).find((x) => x.year === 2026)!;
    expect(r.params).toEqual(SEED_EXIT_PARAMS_2026);
  });

  it('oturumsuz 401; user PUT 403; CSRF olmadan PUT 403', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/exit-params' })).statusCode).toBe(401);
    expect((await put(p2097(), undefined, user)).statusCode).toBe(403);
    const noCsrf = await t.app.inject({ method: 'PUT', url: '/api/exit-params/2097', headers: { cookie: admin.cookie, origin: admin.headers.origin! }, payload: p2097() as object });
    expect(noCsrf.statusCode).toBe(403);
    expect((await rows()).some((x) => x.year === 2097)).toBe(false);
  });

  it('PUT yazar, sürüm artar, eski sürüm 409; şema ve yıl hataları 400; denetimde önce/sonra', async () => {
    await db.query('delete from exit_params where year = 2097');
    const first = p2097();
    expect((await put(first)).statusCode).toBe(200);
    expect((await rows()).find((x) => x.year === 2097)).toMatchObject({ revision: 1, params: first });
    const second = { ...p2097(), verified: true, sourceNote: 'ikinci' };
    expect((await put(second, 1)).statusCode).toBe(200);
    const stale = await put({ ...p2097(), sourceNote: 'bayat' }, 1);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ error: 'paramsStale' });
    expect((await put({ ...p2097(), sourceNote: 'bayat' })).statusCode).toBe(409);
    expect((await rows()).find((x) => x.year === 2097)).toMatchObject({ revision: 2, params: second });

    expect((await put({ ...p2097(), noticeTiers: [{ minMonths: 6, weeks: 4 }] }, 2)).statusCode).toBe(400);
    const mismatch = await t.app.inject({ method: 'PUT', url: '/api/exit-params/2098', headers: admin.headers, payload: p2097() as object });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json()).toEqual({ error: 'yearMismatch' });

    const audits = await auditRows(db, 'exit_params.update');
    expect(audits).toHaveLength(2);
    expect(audits[0]!.detail).toMatchObject({ year: 2097, revision: 1, before: null, after: first });
    expect(audits[1]!.detail).toMatchObject({ year: 2097, revision: 2, verified: true, before: first, after: second });
  });

  it('çıkış parametresinden önceki yedek geri yüklenince parametreler silinmez; yedekte varsa yedekteki gelir', async () => {
    const file = (await get('/api/backup/download')).rawPayload;
    const restore = async (mutate: (p: ReturnType<typeof openBackup>) => void) => {
      const p = openBackup(t.config.payEncKey, file);
      mutate(p);
      const m = multipart('file', 'yedek.osyedek', 'application/octet-stream', sealBackup(t.config.payEncKey, p));
      const r = await t.app.inject({ method: 'POST', url: '/api/backup/restore', headers: { ...admin.headers, ...m.headers }, payload: m.payload });
      expect(r.statusCode).toBe(200);
    };
    const before = await rows();
    await restore((p) => {
      delete p.tables.exit_params;
      p.migrations = p.migrations.filter((x) => !x.startsWith('018'));
    });
    expect(await rows()).toEqual(before);
    await db.query('delete from exit_params where year = 2097');
    await restore(() => {});
    expect(await rows()).toEqual(before);
  });
});
