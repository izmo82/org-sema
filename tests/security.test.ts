import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, errorForLog } from '../server/src/errors.ts';
import type { Db } from '../server/src/db.ts';
import { testDb } from './helpers/env.ts';
import { TEST_ORIGIN, cleanupTestUsers, closeApp, makeApp, type TestApp } from './helpers/app.ts';

const CSP = "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

let db: Db;
let t: TestApp;
beforeAll(() => { db = testDb(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); });
beforeEach(async () => { t = await makeApp({ db }); });
afterEach(async () => { await closeApp(t, { keepDb: true }); });

type Res = { statusCode: number; headers: Record<string, unknown> };
function expectApiHeaders(r: Res): void {
  expect(r.headers['cache-control']).toBe('no-store');
  // helmet yönergeleri ';' ile birleştirir (boşluksuz); anlamca aynı: yönerge kümesi karşılaştırılır.
  const norm = (v: unknown) => String(v).split(';').map((d) => d.trim()).filter(Boolean);
  expect(norm(r.headers['content-security-policy'])).toEqual(norm(CSP));
  expect(r.headers['referrer-policy']).toBe('no-referrer');
  expect(r.headers['x-content-type-options']).toBe('nosniff');
}

describe('sağlık ucu', () => {
  it('oturumsuz { ok: true }; DB ayrıntısı yok', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expectApiHeaders(r);
  });
});

describe('güvenlik başlıkları', () => {
  it('her /api yanıtında cache-control: no-store ve CSP (200, 401, 403, 404, 302, 400)', async () => {
    const s = await t.loginAs('admin');
    const rs = [
      await t.app.inject({ method: 'GET', url: '/api/health' }),
      await t.app.inject({ method: 'GET', url: '/api/auth/me' }),
      await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: s.cookie } }),
      await t.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: s.cookie, origin: TEST_ORIGIN } }),
      await t.app.inject({ method: 'GET', url: '/api/yok' }),
      await t.app.inject({ method: 'GET', url: '/api/auth/entra/start' }),
      await t.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: {}, headers: { origin: TEST_ORIGIN } }),
    ];
    expect(rs.map((r) => r.statusCode)).toEqual([200, 401, 200, 403, 404, 302, 400]);
    for (const r of rs) expectApiHeaders(r);
  });

  it('HSTS yalnız production\'da', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/health' })).headers['strict-transport-security']).toBeUndefined();
    const prod = await makeApp({ db, config: { env: 'production' } });
    try {
      const h = (await prod.app.inject({ method: 'GET', url: '/api/health' })).headers['strict-transport-security'];
      expect(String(h)).toMatch(/max-age=\d{8,}/);
      expect(String(h)).toMatch(/includeSubDomains/);
    } finally { await closeApp(prod, { keepDb: true }); }
  });

  it('404 gövdesi sade', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/yok?x=1' });
    expect(r.json()).toEqual({ error: 'not_found' });
  });
});

describe('hata işleyici', () => {
  beforeEach(() => {
    t.app.get('/api/__t/boom', async () => { throw new Error('Gizli maaş 4567891 detay'); });
    t.app.post('/api/__t/zod', async (req) => z.object({ payAmount: z.number().int().min(0), name: z.string().min(2) }).parse(req.body));
    t.app.get('/api/__t/app-error', async () => { throw new AppError(409, 'staleRevision', { revision: 3 }); });
    t.app.post('/api/__t/echo', async (req) => ({ size: JSON.stringify(req.body).length }));
  });

  it('500 yanıtı yığın izi ve ileti içermez; correlationId = istek kimliği', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/__t/boom' });
    expect(r.statusCode).toBe(500);
    const body = r.json();
    expect(Object.keys(body).sort()).toEqual(['correlationId', 'error']);
    expect(body.error).toBe('internal');
    expect(typeof body.correlationId).toBe('string');
    expect(body.correlationId.length).toBeGreaterThanOrEqual(16);
    expect(r.body).not.toMatch(/Gizli|4567891|at |\.ts|stack/);
    expectApiHeaders(r);
  });

  it('ZodError → 400 { error: validation, issues: [{ path, code }] } (değer yok)', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/__t/zod', payload: { payAmount: -9876543, name: 'Q' }, headers: { origin: TEST_ORIGIN } });
    expect(r.statusCode).toBe(400);
    const body = r.json();
    expect(body.error).toBe('validation');
    expect(body.issues).toEqual(expect.arrayContaining([{ path: ['payAmount'], code: 'too_small' }, { path: ['name'], code: 'too_small' }]));
    for (const i of body.issues) expect(Object.keys(i).sort()).toEqual(['code', 'path']);
    expect(r.body).not.toMatch(/9876543|"Q"/);
  });

  it('AppError → kendi durum kodu ve gövdesi', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/__t/app-error' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'staleRevision', revision: 3 });
  });

  it('bozuk JSON 400, değer yansıtılmaz', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/api/__t/echo', payload: '{"payAmount": 7654321,', headers: { origin: TEST_ORIGIN, 'content-type': 'application/json' } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'bad_request' });
  });

  it('gövde sınırı 1 MB: aşan istek 413', async () => {
    const ok = await t.app.inject({ method: 'POST', url: '/api/__t/echo', payload: { s: 'a'.repeat(900_000) }, headers: { origin: TEST_ORIGIN } });
    expect(ok.statusCode).toBe(200);
    const big = await t.app.inject({ method: 'POST', url: '/api/__t/echo', payload: { s: 'a'.repeat(1_100_000) }, headers: { origin: TEST_ORIGIN } });
    expect(big.statusCode).toBe(413);
    expect(big.json()).toEqual({ error: 'payload_too_large' });
  });

  it('günlük için hata özeti: pg ayrıntısı yok, sayılar ve tırnaklı değerler maskeli', () => {
    const e = Object.assign(new Error('invalid input syntax for type integer: "123456789"'), { code: '22P02', detail: 'Key (email)=(a@b.c) exists', where: 'x', parameters: [123456789] });
    const s = JSON.stringify(errorForLog(e));
    expect(s).not.toMatch(/123456789|a@b\.c|Key \(email\)/);
    expect(s).toContain('22P02');
    const l = errorForLog(e) as { message: string; stack?: string };
    expect(l.message).toContain('invalid input syntax');
    expect(l.stack ?? '').not.toContain('123456789');
    expect(JSON.stringify(errorForLog(new Error('kullanıcı ali.veli@kurum.com bulunamadı, tutar 1500000')))).not.toMatch(/ali\.veli|kurum\.com|1500000/);
  });
});

describe('günlük maskeleme (gerçek pino çıktısı)', () => {
  it('çerez, CSRF belirteci, sorgu dizesi, maaş alanı ve hata iletisindeki değerler günlüğe girmez', async () => {
    const lines: string[] = [];
    const logged = await makeApp({ db, logStream: { write: (l: string) => { lines.push(l); } } });
    try {
      logged.app.get('/api/__t/boom', async () => { throw new Error('Gizli "ali@kurum.com" maaş 4567891'); });
      logged.app.get('/api/__t/pay', async (req) => {
        req.log.info({ person: { payAmount: 7654321 }, row: { pay_amount: 7654322 } }, 'deneme');
        return { ok: true };
      });
      const s = await logged.loginAs('admin');
      const boom = await logged.app.inject({
        method: 'GET', url: '/api/__t/boom?code=SECRETCODE123&state=STATEVAL',
        headers: { cookie: s.cookie, 'x-csrf-token': s.csrf, 'x-request-id': 'SAHTEKIMLIK' },
      });
      expect(boom.statusCode).toBe(500);
      await logged.app.inject({ method: 'GET', url: '/api/__t/pay', headers: { cookie: s.cookie, 'x-csrf-token': s.csrf } });
      const out = lines.join('');
      // günlük gerçekten yazıldı: hata satırı istek kimliğiyle
      expect(out).toContain(boom.json().correlationId);
      expect(out).toContain('"level":50');
      expect(out).toContain('deneme');
      const token = s.cookie.split('=')[1]!;
      for (const secret of [token, s.csrf, 'SECRETCODE123', 'STATEVAL', 'ali@kurum.com', '4567891', '7654321', '7654322', 'SAHTEKIMLIK']) {
        expect(out).not.toContain(secret);
      }
    } finally { await closeApp(logged, { keepDb: true }); }
  });
});

describe('hız sınırı', () => {
  it('/api/auth/* IP başına 20/dk (ortak kova); aşınca 429 + retry-after', async () => {
    const ip = '10.20.30.40';
    for (let i = 0; i < 20; i++) {
      const url = i % 2 ? '/api/auth/entra/start' : '/api/auth/entra/callback?state=x&code=y';
      const r = await t.app.inject({ method: 'GET', url, remoteAddress: ip });
      expect(r.statusCode).not.toBe(429);
    }
    const r = await t.app.inject({ method: 'POST', url: '/api/auth/dev-login', payload: { email: 'a@b.c' }, headers: { origin: TEST_ORIGIN }, remoteAddress: ip });
    expect(r.statusCode).toBe(429);
    expect(r.json()).toEqual({ error: 'rate_limited' });
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expectApiHeaders(r);
    // başka IP etkilenmez; genel uçlar da etkilenmez
    expect((await t.app.inject({ method: 'GET', url: '/api/auth/entra/start', remoteAddress: '10.20.30.41' })).statusCode).toBe(302);
    expect((await t.app.inject({ method: 'GET', url: '/api/health', remoteAddress: ip })).statusCode).toBe(200);
  });

  it('genel sınır IP başına 300/dk', async () => {
    const ip = '10.20.30.50';
    for (let i = 0; i < 300; i++) {
      const r = await t.app.inject({ method: 'GET', url: '/api/health', remoteAddress: ip });
      if (r.statusCode !== 200) throw new Error(`istek ${i}: ${r.statusCode}`);
    }
    expect((await t.app.inject({ method: 'GET', url: '/api/health', remoteAddress: ip })).statusCode).toBe(429);
    expect((await t.app.inject({ method: 'GET', url: '/api/yok', remoteAddress: ip })).statusCode).toBe(429);
  });
});

describe('ters vekil güveni', () => {
  const ipRoute = (app: TestApp['app']) => app.get('/api/__t/ip', async (req) => ({ ip: req.ip }));

  it('TRUST_PROXY_HOPS=0: X-Forwarded-For yok sayılır', async () => {
    ipRoute(t.app);
    const r = await t.app.inject({ method: 'GET', url: '/api/__t/ip', remoteAddress: '10.0.0.9', headers: { 'x-forwarded-for': '1.2.3.4' } });
    expect(r.json()).toEqual({ ip: '10.0.0.9' });
  });

  it('TRUST_PROXY_HOPS=1: yalnız en yakın bir vekile güvenilir', async () => {
    const p = await makeApp({ db, config: { trustProxyHops: 1 } });
    try {
      ipRoute(p.app);
      const r = await p.app.inject({ method: 'GET', url: '/api/__t/ip', remoteAddress: '10.0.0.9', headers: { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' } });
      expect(r.json()).toEqual({ ip: '1.2.3.4' });
    } finally { await closeApp(p, { keepDb: true }); }
  });
});
