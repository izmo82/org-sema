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

describe('önbellek ve hız sınırı (fix round 1, Z2)', () => {
  it('karma adlı /assets/* bir yıl immutable; index.html, istemci rotaları, kök dosyalar ve 404 no-store', async () => {
    const js = await t.app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(js.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const head = await t.app.inject({ method: 'HEAD', url: '/assets/index-abc123.js' });
    expect(head.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    for (const url of ['/', '/index.html', '/sema', '/favicon.svg', '/assets/yok-000.js', '/assets/alt/sayfa']) {
      expect((await t.app.inject({ method: 'GET', url })).headers['cache-control'], url).toBe('no-store');
    }
  });

  it('/api yanıtları no-store kalır (statik başlık /api\'ye sızmaz)', async () => {
    for (const url of ['/api/health', '/api/auth/me', '/api/assets/x.js', '/api/yok']) {
      expect((await t.app.inject({ method: 'GET', url })).headers['cache-control'], url).toBe('no-store');
    }
  });

  it('statik rotalar hız sınırına girmez (aynı NAT arkasındaki kullanıcılar); /api sınırlı kalır', async () => {
    for (let i = 0; i < 320; i++) {
      const url = i % 2 ? '/sema' : '/assets/index-abc123.js';
      const r = await t.app.inject({ method: 'GET', url, remoteAddress: '198.51.100.7' });
      if (r.statusCode !== 200) throw new Error(`${i}. istek ${r.statusCode}`);
      expect(r.headers['x-ratelimit-remaining']).toBeUndefined();
    }
    const api = await t.app.inject({ method: 'GET', url: '/api/health', remoteAddress: '198.51.100.7' });
    expect(api.statusCode).toBe(200);
    expect(api.headers['x-ratelimit-remaining']).toBeDefined();
  });
});

describe('loadWebDist dosya türleri (fix round 1, M6)', () => {
  it('yazı tipi, görsel ve manifest türleri tanınır', () => {
    const d = mkdtempSync(join(tmpdir(), 'org-sema-dist-'));
    try {
      writeFileSync(join(d, 'index.html'), INDEX);
      const want: Record<string, string> = {
        'a.ttf': 'font/ttf', 'b.jpg': 'image/jpeg', 'c.jpeg': 'image/jpeg', 'd.gif': 'image/gif',
        'e.avif': 'image/avif', 'site.webmanifest': 'application/manifest+json', 'F.PNG': 'image/png',
      };
      for (const f of Object.keys(want)) writeFileSync(join(d, f), 'x');
      const files = loadWebDist(d);
      for (const [f, type] of Object.entries(want)) expect(files.get(`/${f}`)?.type, f).toBe(type);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('tanınmayan uzantı açılışı durdurur; ileti dosyayı ve eklenecek yeri söyler', () => {
    const d = mkdtempSync(join(tmpdir(), 'org-sema-dist-'));
    try {
      writeFileSync(join(d, 'index.html'), INDEX);
      mkdirSync(join(d, 'assets'));
      writeFileSync(join(d, 'assets', 'video-1a2b.mp4'), 'x');
      expect(() => loadWebDist(d)).toThrow('WEB_DIST_DIR: tanınmayan dosya türü (assets/video-1a2b.mp4); server/src/webDist.ts TYPES listesine ekleyin');
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
