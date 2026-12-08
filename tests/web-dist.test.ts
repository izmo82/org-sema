// Üretim kapsayıcısı: API derlenmiş web'i (WEB_DIST_DIR) aynı başlıklarla sunar; /api davranışı değişmez.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COOKIE } from '../server/src/auth/session.ts';
import { loadConfig } from '../server/src/config.ts';
import type { Db } from '../server/src/db.ts';
import { loadWebDist } from '../server/src/webDist.ts';
import { testDb } from './helpers/env.ts';
import { TEST_ORIGIN, closeApp, makeApp, type TestApp } from './helpers/app.ts';

const INDEX = '<!doctype html><html lang="tr"><head><script type="module" src="/assets/index-abc123.js"></script></head><body><div id="root"></div></body></html>';
const JS = 'console.info("x")';

let dir: string;
let db: Db;
let t: TestApp;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'org-sema-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), INDEX);
  writeFileSync(join(dir, 'assets', 'index-abc123.js'), JS);
  writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  db = testDb();
  t = await makeApp({ db, config: { webDistDir: dir } });
});
afterAll(async () => {
  await closeApp(t);
  rmSync(dir, { recursive: true, force: true });
});

const norm = (v: unknown) => String(v).split(';').map((d) => d.trim()).filter(Boolean).sort();
const CSP = "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

describe('derlenmiş web (WEB_DIST_DIR)', () => {
  it('/ ve istemci rotaları index.html; CSP, no-store, nosniff', async () => {
    for (const url of ['/', '/sema', '/yonetim/kullanicilar', '/liste?departman=x', '/index.html']) {
      const r = await t.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(200);
      expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(r.body).toBe(INDEX);
      expect(r.headers['cache-control']).toBe('no-store');
      expect(norm(r.headers['content-security-policy'])).toEqual(norm(CSP));
      expect(r.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  it('dosyalar türüyle; olmayan dosya JSON 404 (index.html değil)', async () => {
    const js = await t.app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(js.body).toBe(JS);
    expect((await t.app.inject({ method: 'GET', url: '/favicon.svg' })).headers['content-type']).toBe('image/svg+xml');
    const miss = await t.app.inject({ method: 'GET', url: '/assets/yok-000.js' });
    expect(miss.statusCode).toBe(404);
    expect(miss.json()).toEqual({ error: 'not_found' });
  });

  it('HEAD de çalışır', async () => {
    const r = await t.app.inject({ method: 'HEAD', url: '/sema' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe('');
  });

  it('/api altı değişmez: uçlar çalışır, bilinmeyen uç JSON 404', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/health' })).json()).toEqual({ ok: true });
    expect((await t.app.inject({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
    for (const url of ['/api', '/api/yok', '/api/yok/alt?x=1']) {
      const r = await t.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(404);
      expect(r.json()).toEqual({ error: 'not_found' });
      expect(r.headers['cache-control']).toBe('no-store');
    }
  });

  it('klasör dışına çıkılamaz; bozuk kodlama 400', async () => {
    for (const url of ['/../package.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json', '/%2e%2e%2f%2e%2e%2fpackage.json']) {
      const r = await t.app.inject({ method: 'GET', url });
      expect(r.body, url).not.toContain('"packageManager"');
      expect([200, 404], url).toContain(r.statusCode);
      if (r.statusCode === 200) expect(r.body).toBe(INDEX);
    }
    expect((await t.app.inject({ method: 'GET', url: '/%E0%A4%A' })).statusCode).toBe(400);
  });

  it('yazma yöntemleri statik rotaya düşmez', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/sema', headers: { origin: TEST_ORIGIN }, payload: {} });
    expect(r.statusCode).toBe(404);
  });

  it('geçersiz oturum çerezi statik dosyayı etkilemez', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/sema', headers: { cookie: `${COOKIE}=gecersiz` } });
    expect(r.statusCode).toBe(200);
  });
});

describe('WEB_DIST_DIR yok (geliştirme ve testler)', () => {
  it('kök adres eskisi gibi JSON 404', async () => {
    const plain = await makeApp({ db });
    try {
      const r = await plain.app.inject({ method: 'GET', url: '/' });
      expect(r.statusCode).toBe(404);
      expect(r.json()).toEqual({ error: 'not_found' });
    } finally { await closeApp(plain, { keepDb: true }); }
  });

  it('yapılandırma: verilmezse null, verilirse mutlak yol', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).webDistDir).toBeNull();
    expect(loadConfig({ NODE_ENV: 'test', WEB_DIST_DIR: dir }).webDistDir).toBe(dir);
  });
});

describe('loadWebDist', () => {
  it('index.html yoksa ya da tanınmayan dosya varsa açılışta hata', () => {
    const empty = mkdtempSync(join(tmpdir(), 'org-sema-dist-'));
    try {
      expect(() => loadWebDist(empty)).toThrow(/index\.html/);
      writeFileSync(join(empty, 'index.html'), INDEX);
      writeFileSync(join(empty, 'x.map'), '{}');
      expect(() => loadWebDist(empty)).toThrow(/tanınmayan/);
      expect(() => loadWebDist(join(empty, 'yok'))).toThrow(/okunamadı/);
    } finally { rmSync(empty, { recursive: true, force: true }); }
  });
});
