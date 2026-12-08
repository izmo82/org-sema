// Kaynak kilidi: FRONT_DOOR_ID verildiyse yalnız o Front Door profilinden gelen istek (X-Azure-FDID) kabul edilir.
// Container Apps yoklamaları kapsayıcıya doğrudan gelir: yalnız GET /api/health muaf. Verilmezse (geliştirme, test) etkisiz.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../server/src/config.ts';
import type { Db } from '../server/src/db.ts';
import { testDb } from './helpers/env.ts';
import { TEST_ORIGIN, cleanupTestUsers, closeApp, makeApp, type TestApp } from './helpers/app.ts';

const FDID = '3f2a9c1e-5b7d-4e2a-9c4f-1a2b3c4d5e6f';
const OTHER = '3f2a9c1e-5b7d-4e2a-9c4f-1a2b3c4d5e70';

let db: Db;
let locked: TestApp;
let open: TestApp;
beforeAll(async () => {
  db = testDb();
  locked = await makeApp({ db, config: { frontDoorId: FDID } });
  open = await makeApp({ db });
});
afterAll(async () => {
  await closeApp(locked, { keepDb: true });
  await closeApp(open, { keepDb: true });
  await cleanupTestUsers(db);
  await db.end();
});

describe('X-Azure-FDID denetimi (FRONT_DOOR_ID verildi)', () => {
  it('başlık yoksa 403 forbidden; güvenlik başlıkları ve no-store yine var', async () => {
    for (const url of ['/api/auth/me', '/api/org', '/api/yok', '/']) {
      const r = await locked.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(403);
      expect(r.json()).toEqual({ error: 'forbidden' });
      expect(r.headers['cache-control']).toBe('no-store');
      expect(String(r.headers['content-security-policy'])).toContain("default-src 'self'");
    }
  });

  it('yanlış kimlik, boş ya da çift başlık 403', async () => {
    for (const v of [OTHER, '', `${FDID}, ${FDID}`, FDID.slice(0, -1)]) {
      const r = await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-azure-fdid': v } });
      expect(r.statusCode, v).toBe(403);
    }
  });

  it('doğru kimlik geçer (büyük/küçük harf duyarsız); oturum ve yetki denetimi değişmez', async () => {
    expect((await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-azure-fdid': FDID } })).statusCode).toBe(401);
    expect((await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-azure-fdid': FDID.toUpperCase() } })).statusCode).toBe(401);
    const s = await locked.loginAs('user');
    const me = await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: s.cookie, 'x-azure-fdid': FDID } });
    expect(me.statusCode).toBe(200);
    const write = await locked.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...s.headers, 'x-azure-fdid': FDID } });
    expect(write.statusCode).toBe(200);
  });

  it('yalnız GET /api/health muaf (Container Apps yoklaması)', async () => {
    const h = await locked.app.inject({ method: 'GET', url: '/api/health' });
    expect(h.statusCode).toBe(200);
    expect(h.json()).toEqual({ ok: true });
    expect((await locked.app.inject({ method: 'GET', url: '/api/health?x=1' })).statusCode).toBe(200);
    expect((await locked.app.inject({ method: 'HEAD', url: '/api/health' })).statusCode).toBe(403);
    expect((await locked.app.inject({ method: 'POST', url: '/api/health', headers: { origin: TEST_ORIGIN } })).statusCode).toBe(403);
    expect((await locked.app.inject({ method: 'GET', url: '/api/healthz' })).statusCode).toBe(403);
  });

  it('reddedilen istek hız sınırı kovasını harcamaz', async () => {
    // Front Door'u atlayan istekler (sahte X-Forwarded-For ile bile) sınır kovasına ulaşmadan düşer.
    const ok = await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-azure-fdid': FDID } });
    expect(ok.headers['x-ratelimit-remaining']).toBeDefined(); // olumlu kontrol: geçen istek sayılır
    for (let i = 0; i < 5; i++) {
      const r = await locked.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-forwarded-for': `203.0.113.${i}` } });
      expect(r.statusCode).toBe(403);
      expect(r.headers['x-ratelimit-remaining']).toBeUndefined();
    }
  });
});

describe('FRONT_DOOR_ID verilmedi', () => {
  it('başlık aranmaz (geliştirme ve test davranışı değişmez)', async () => {
    expect((await open.app.inject({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
    expect((await open.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-azure-fdid': OTHER } })).statusCode).toBe(401);
  });
});

describe('yapılandırma', () => {
  it('FRONT_DOOR_ID isteğe bağlı; verilirse GUID olmalı (küçük harfe çevrilir)', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).frontDoorId).toBeNull();
    expect(loadConfig({ NODE_ENV: 'test', FRONT_DOOR_ID: '  ' }).frontDoorId).toBeNull();
    expect(loadConfig({ NODE_ENV: 'test', FRONT_DOOR_ID: FDID.toUpperCase() }).frontDoorId).toBe(FDID);
    expect(() => loadConfig({ NODE_ENV: 'test', FRONT_DOOR_ID: 'afd-profil' })).toThrow(/FRONT_DOOR_ID/);
  });
});
