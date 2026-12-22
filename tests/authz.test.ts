// Tablo güdümlü yetki testi. Uygulamaya yeni bir /api ucu eklenip bu tabloya eklenmezse test başarısız olur.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../server/src/db.ts';
import { TEST_ORIGIN, cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { tempDataDir } from './helpers/org.ts';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Role = 'admin' | 'user';

/** [yöntem, rota, en düşük rol]. Kimlik doğrulama uçları (/api/auth/*) ve /api/health ayrı testlerde. */
const TABLE: [Method, string, Role][] = [
  ['GET', '/api/org', 'user'],
  ['PATCH', '/api/people/:id', 'admin'],
  ['POST', '/api/people', 'admin'],
  ['POST', '/api/people/:id/leave', 'admin'],
  ['PUT', '/api/people/:id/photo', 'admin'],
  ['GET', '/api/people/:id/photo', 'user'],
  ['DELETE', '/api/people/:id/photo', 'admin'],
  ['GET', '/api/people/:id/export', 'admin'],
  ['POST', '/api/hospitals', 'admin'],
  ['PATCH', '/api/hospitals/:id', 'admin'],
  ['PUT', '/api/hospitals/order', 'admin'],
  ['PATCH', '/api/departments/:id', 'admin'],
  ['PATCH', '/api/units/:id', 'admin'],
  ['GET', '/api/settings/retention', 'admin'],
  ['PUT', '/api/settings/retention', 'admin'],
  ['GET', '/api/backup/summary', 'admin'],
  ['GET', '/api/backup/download', 'admin'],
  ['GET', '/api/backup/pre-restore', 'admin'],
  ['POST', '/api/backup/preview', 'admin'],
  ['POST', '/api/backup/restore', 'admin'],
  ['GET', '/api/payroll-params', 'user'],
  ['PUT', '/api/payroll-params/:year', 'admin'],
  // 2026-12-15: çıkış hakları parametreleri (eklendi; mevcut satırlar değişmedi)
  ['GET', '/api/exit-params', 'user'],
  ['PUT', '/api/exit-params/:year', 'admin'],
  ['GET', '/api/leave-balances', 'user'],
  ['PUT', '/api/people-leave', 'admin'],
  ['GET', '/api/scenarios', 'user'],
  ['POST', '/api/scenarios', 'admin'],
  ['GET', '/api/scenarios/:id', 'user'],
  ['PATCH', '/api/scenarios/:id', 'admin'],
  ['POST', '/api/scenarios/:id/ops', 'admin'],
  ['DELETE', '/api/scenarios/:id/ops/:opId', 'admin'],
  ['POST', '/api/scenarios/:id/approve', 'admin'],
  ['POST', '/api/scenarios/:id/archive', 'admin'],
  ['GET', '/api/users', 'admin'],
  ['POST', '/api/users', 'admin'],
  ['PATCH', '/api/users/:id', 'admin'],
  ['GET', '/api/audit', 'admin'],
  ['POST', '/api/audit/export', 'user'],
  ['GET', '/api/excel/template', 'admin'],
  ['POST', '/api/excel/import/preview', 'admin'],
  ['POST', '/api/excel/import/:batchId/commit', 'admin'],
  ['POST', '/api/excel/import/:batchId/discard', 'admin'],
  // Final fix wave F-C1: yeni uç (hata raporu indirme); tablo her ucu listelemek zorunda.
  ['GET', '/api/excel/import/:batchId/errors', 'admin'],
  ['GET', '/api/excel/staff', 'user'],
  ['GET', '/api/excel/allocation', 'user'],
  ['POST', '/api/budget/import/preview', 'admin'],
  ['POST', '/api/budget/import/:batchId/answers', 'admin'],
  ['POST', '/api/budget/import/:batchId/commit', 'admin'],
  ['POST', '/api/budget/import/:batchId/discard', 'admin'],
  ['GET', '/api/budget/:year', 'user'],
  ['PATCH', '/api/budget/items/:id', 'admin'],
  ['POST', '/api/budget/items/bulk', 'admin'],
  ['PUT', '/api/budget/items/:id/allocation', 'admin'],
  ['DELETE', '/api/budget/items/:id/allocation', 'admin'],
  ['PUT', '/api/budget/items/:id/saving', 'admin'],
  ['DELETE', '/api/budget/items/:id/saving', 'admin'],
  ['POST', '/api/budget/:year/savings/clear', 'admin'],
  ['PUT', '/api/budget/:year/vendors/alias', 'admin'],
  ['PUT', '/api/budget/items/:id/amount', 'admin'],
  ['PUT', '/api/budget/:year/settings', 'admin'],
  ['GET', '/api/budget/:year/versions', 'user'],
  ['GET', '/api/budget/versions/:a/diff/:b', 'user'],
];

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const concrete = (url: string) => url.replace(':year', '2099').replace(/:[A-Za-z]+/g, () => randomUUID());

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

beforeAll(async () => {
  db = testDb();
  data = await tempDataDir();
  t = await makeApp({ db, config: { dataDir: data.dir } });
  await t.app.ready();
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterAll(async () => { await closeApp(t, { keepDb: true }); await cleanupTestUsers(db); await db.end(); await data.cleanup(); });

/** `printRoutes({ commonPrefix: false })` ağacından (yöntem, tam yol) çiftleri. */
function appRoutes(): [string, string][] {
  const out: [string, string][] = [];
  const stack: { depth: number; path: string }[] = [];
  for (const line of t.app.printRoutes({ commonPrefix: false }).split('\n')) {
    const m = /^([│\s]*)[└├]── (.*?)(?: \(([A-Z, ]+)\))?$/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length;
    while (stack.length && stack.at(-1)!.depth >= depth) stack.pop();
    const path = (stack.at(-1)?.path ?? '') + m[2]!;
    stack.push({ depth, path });
    if (m[3]) for (const meth of m[3].split(',').map((x) => x.trim())) out.push([meth, path]);
  }
  return out;
}

/** user rolüne açık yazma uçları: veri değiştirmez, yalnız kendi denetim satırını yazar (CLAUDE.md istisnası, 2026-12-22). */
const USER_WRITES = new Set(['POST /api/audit/export']);

describe('rota envanteri', () => {
  it('uygulamadaki her /api ucu (auth ve health hariç) tabloda; tablodaki her uç uygulamada', () => {
    const routes = appRoutes();
    expect(routes.some(([m, p]) => m === 'GET' && p === '/api/health')).toBe(true); // ayrıştırıcı denetimi
    const inApp = routes
      .filter(([m, p]) => p.startsWith('/api/') && !p.startsWith('/api/auth/') && p !== '/api/health' && m !== 'HEAD' && m !== 'OPTIONS')
      .map(([m, p]) => `${m} ${p}`)
      .sort();
    const inTable = TABLE.map(([m, p]) => `${m} ${p}`).sort();
    expect(inApp).toEqual(inTable);
    // Durum değiştiren her uç admin; tek istisna onaylı (CLAUDE.md, kullanıcı 2026-12-22): rapor indirme kaydı.
    for (const [m, p, r] of TABLE) if (UNSAFE.has(m) && !USER_WRITES.has(`${m} ${p}`)) expect(`${m} ${p} ${r}`).toBe(`${m} ${p} admin`);
    for (const k of USER_WRITES) expect(TABLE.some(([m, p, r]) => `${m} ${p}` === k && r === 'user')).toBe(true);
  });
});

describe.each(TABLE)('%s %s (%s)', (method, url, role) => {
  it('oturumsuz 401', async () => {
    const headers: Record<string, string> = UNSAFE.has(method) ? { origin: TEST_ORIGIN } : {};
    const r = await t.app.inject({ method, url: concrete(url), headers, ...(UNSAFE.has(method) ? { payload: {} } : {}) });
    expect(r.statusCode).toBe(401);
  });

  if (role === 'admin') {
    it('user oturumuyla 403', async () => {
      const r = await t.app.inject({
        method, url: concrete(url),
        headers: UNSAFE.has(method) ? user.headers : { cookie: user.cookie },
        ...(UNSAFE.has(method) ? { payload: {} } : {}),
      });
      expect(r.statusCode).toBe(403);
      expect(r.json()).toEqual({ error: 'forbidden' });
    });
  } else {
    it('user oturumuyla erişilir (401/403 değil)', async () => {
      const r = await t.app.inject({
        method, url: concrete(url),
        headers: UNSAFE.has(method) ? user.headers : { cookie: user.cookie },
        ...(UNSAFE.has(method) ? { payload: {} } : {}),
      });
      expect([401, 403]).not.toContain(r.statusCode);
    });
  }

  if (UNSAFE.has(method)) {
    it('admin oturumu, CSRF belirteci yok → 403 csrf', async () => {
      const r = await t.app.inject({ method, url: concrete(url), headers: { cookie: admin.cookie, origin: TEST_ORIGIN }, payload: {} });
      expect(r.statusCode).toBe(403);
      expect(r.json()).toEqual({ error: 'csrf' });
    });
    it('admin oturumu, Origin yok → 403 csrf', async () => {
      const r = await t.app.inject({ method, url: concrete(url), headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf }, payload: {} });
      expect(r.statusCode).toBe(403);
      expect(r.json()).toEqual({ error: 'csrf' });
    });
  }
});
