// Rapor indirme denetim ucu (2026-12-22; docs/superpowers/specs/2026-12-22-cikis-pdf-raporu-design.md): PDF tarayıcıda
// üretilir, sunucu yalnız indirme olayını denetime yazar. İki rol (kullanıcı onaylı istisna) + CSRF + Zod; tutar yok.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { auditRows, resetOrg } from './helpers/org.ts';

let t: TestApp;
let db: Db;
let admin: Session;
let user: Session;

beforeAll(async () => {
  t = await makeApp();
  db = t.db;
  await resetOrg(db);
});
afterAll(async () => {
  await cleanupTestUsers(db);
  await closeApp(t);
});
beforeEach(async () => {
  await db.query('delete from audit_log');
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await cleanupTestUsers(db); });

const post = (payload: unknown, s: Session = user, headers: Record<string, string> = s.headers) =>
  t.app.inject({ method: 'POST', url: '/api/audit/export', headers, payload: payload as object });
const resourceTypes = async () => (await db.query<{ resource_type: string | null }>(
  "select resource_type from audit_log where action = 'report.export' order by id")).rows.map((r) => r.resource_type);
const version = async () => (await db.query<{ version: number }>('select version from org_meta where id = 1')).rows[0]!.version;

describe('rapor indirme denetimi', () => {
  it('kullanıcı rolü indirmeyi kaydeder: 204, tek denetim satırı, tutar yok', async () => {
    const r = await post({ kind: 'exitsPdf', rows: 7 }, user);
    expect(r.statusCode).toBe(204);
    const rows = await auditRows(db, 'report.export');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: user.userId, detail: { kind: 'exitsPdf', rows: 7 } });
    expect(Object.keys(rows[0]!.detail).sort()).toEqual(['kind', 'rows']);
    expect(await resourceTypes()).toEqual(['report']);
  });

  it('yönetici de kaydeder: 204', async () => {
    expect((await post({ kind: 'exitsPdf', rows: 0 }, admin)).statusCode).toBe(204);
    expect((await auditRows(db, 'report.export'))[0]).toMatchObject({ actor_id: admin.userId });
  });

  it('oturumsuz 401 (Origin doğru, çerez yok)', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/audit/export', headers: { origin: user.headers.origin! }, payload: { kind: 'exitsPdf', rows: 1 } });
    expect(r.statusCode).toBe(401);
    expect(await auditRows(db, 'report.export')).toEqual([]);
  });

  it('CSRF başlığı yoksa 403 ve satır yazılmaz', async () => {
    expect((await post({ kind: 'exitsPdf', rows: 1 }, user, { cookie: user.cookie })).statusCode).toBe(403);
    expect(await auditRows(db, 'report.export')).toEqual([]);
  });

  it('bilinmeyen kind, ek alan, negatif, kesirli ya da çok büyük rows → 400 ve satır yok', async () => {
    for (const bad of [
      { kind: 'x', rows: 1 },
      { kind: 'exitsPdf', rows: 1, extra: 1 },
      { kind: 'exitsPdf', rows: -1 },
      { kind: 'exitsPdf', rows: 1.5 },
      { kind: 'exitsPdf', rows: 100001 },
      { kind: 'exitsPdf' },
    ]) {
      expect((await post(bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect(await auditRows(db, 'report.export')).toEqual([]);
  });

  it('canlı veriye dokunmaz: org sürümü değişmez', async () => {
    const before = await version();
    await post({ kind: 'exitsPdf', rows: 3 });
    expect(await version()).toBe(before);
  });
});
