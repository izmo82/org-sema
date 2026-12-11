import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { DEV_ONLY_PAY_ENC_KEY, loadConfig } from './config.ts';

const key = randomBytes(32).toString('base64');
const entra = { ENTRA_TENANT_ID: 't', ENTRA_CLIENT_ID: 'c', ENTRA_CLIENT_SECRET: 's' };

describe('loadConfig', () => {
  it('geliştirmede varsayılanlar ve sabit geliştirme anahtarı', () => {
    const c = loadConfig({});
    expect(c.env).toBe('development');
    expect(c.databaseUrl).toBe('postgres://localhost:5432/org_sema');
    expect(c.payEncKey.equals(DEV_ONLY_PAY_ENC_KEY)).toBe(true);
    expect(c.payEncKey.length).toBe(32);
    expect(c.cookieSecure).toBe(false);
    expect(c.entra).toBeNull();
    expect(c.photoStore).toBe('local');
    expect(c.trustProxyHops).toBe(0);
    expect(c.publicUrl).toBe('http://localhost:5380');
  });

  it('test ortamında da dev anahtarı; verilen anahtar kullanılır', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).payEncKey.equals(DEV_ONLY_PAY_ENC_KEY)).toBe(true);
    expect(loadConfig({ PAY_ENC_KEY: key }).payEncKey.equals(Buffer.from(key, 'base64'))).toBe(true);
  });

  it('geliştirmede bile bozuk anahtar fırlatır ve değeri sızdırmaz', () => {
    const bad = Buffer.alloc(8, 1).toString('base64');
    expect(() => loadConfig({ PAY_ENC_KEY: bad })).toThrow(/PAY_ENC_KEY/);
    try { loadConfig({ PAY_ENC_KEY: bad }); } catch (e) { expect((e as Error).message).not.toContain(bad); }
  });

  it('üretimde anahtar ve Entra zorunlu', () => {
    const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://h/org_sema' };
    expect(() => loadConfig(base)).toThrow(/PAY_ENC_KEY/);
    expect(() => loadConfig({ ...base, PAY_ENC_KEY: Buffer.alloc(8).toString('base64'), ...entra })).toThrow(/PAY_ENC_KEY/);
    expect(() => loadConfig({ ...base, PAY_ENC_KEY: DEV_ONLY_PAY_ENC_KEY.toString('base64'), ...entra })).toThrow(/PAY_ENC_KEY/);
    expect(() => loadConfig({ ...base, PAY_ENC_KEY: key })).toThrow(/ENTRA/);
    const c = loadConfig({ ...base, PAY_ENC_KEY: key, ...entra, COOKIE_SECURE: '1', PUBLIC_URL: 'https://org.example/', TRUST_PROXY_HOPS: '1', PHOTO_STORE: 'azure' });
    expect(c.env).toBe('production');
    expect(c.entra).toEqual({ tenantId: 't', clientId: 'c', clientSecret: 's' });
    expect(c.cookieSecure).toBe(true);
    expect(c.publicUrl).toBe('https://org.example');
    expect(c.trustProxyHops).toBe(1);
    expect(c.photoStore).toBe('azure');
  });

  it('Entra ya hep ya hiç', () => {
    expect(() => loadConfig({ ENTRA_TENANT_ID: 't' })).toThrow(/ENTRA/);
    expect(loadConfig(entra).entra?.tenantId).toBe('t');
  });

  it('geçersiz PHOTO_STORE ve TRUST_PROXY_HOPS', () => {
    expect(() => loadConfig({ PHOTO_STORE: 's3' })).toThrow(/PHOTO_STORE/);
    expect(() => loadConfig({ TRUST_PROXY_HOPS: '-1' })).toThrow(/TRUST_PROXY_HOPS/);
    expect(() => loadConfig({ TRUST_PROXY_HOPS: 'x' })).toThrow(/TRUST_PROXY_HOPS/);
  });

  it('tanınmayan NODE_ENV fırlatır (prod yazım hatası dahil); boş = development', () => {
    expect(() => loadConfig({ NODE_ENV: 'prod' })).toThrow(/NODE_ENV/);
    expect(() => loadConfig({ NODE_ENV: 'Production' })).toThrow(/NODE_ENV/);
    expect(loadConfig({ NODE_ENV: '' }).env).toBe('development');
    expect(loadConfig({ NODE_ENV: 'development' }).env).toBe('development');
  });

  it('devLoginAllowed yalnız açıkça verilen NODE_ENV development|test iken', () => {
    expect(loadConfig({}).devLoginAllowed).toBe(false);
    expect(loadConfig({ NODE_ENV: '' }).devLoginAllowed).toBe(false);
    expect(loadConfig({ NODE_ENV: '  ' }).devLoginAllowed).toBe(false);
    expect(loadConfig({ NODE_ENV: 'development' }).devLoginAllowed).toBe(true);
    expect(loadConfig({ NODE_ENV: 'test' }).devLoginAllowed).toBe(true);
    expect(loadConfig({ NODE_ENV: 'production', PAY_ENC_KEY: key, DATABASE_URL: 'postgres://localhost/org_sema', ...entra }).devLoginAllowed).toBe(false);
  });

  it('geliştirme anahtarı uzak veritabanı sunucusuyla reddedilir', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://db.example.com:5432/org_sema' })).toThrow(/yerel/);
    expect(() => loadConfig({ DATABASE_URL: 'postgres://db.example.com/org_sema', PAY_ENC_KEY: DEV_ONLY_PAY_ENC_KEY.toString('base64') })).toThrow(/yerel/);
    expect(() => loadConfig({ DATABASE_URL: 'postgres://db.example.com/org_sema', PAY_ENC_KEY: key })).not.toThrow();
    for (const u of ['postgres://localhost/org_sema', 'postgres://127.0.0.1/org_sema', 'postgres://[::1]/org_sema', 'postgresql://server@/org_sema?host=/tmp']) {
      expect(() => loadConfig({ DATABASE_URL: u })).not.toThrow();
    }
  });
  it('DATA_DIR yalnız mutlak yol olarak açıkça verilirse kalıcı sayılır (üretimde yerel fotoğraf deposu bununla açılır)', async () => {
    expect(loadConfig({}).dataDirPersistent).toBe(false);
    expect(loadConfig({ DATA_DIR: 'data' }).dataDirPersistent).toBe(false);
    expect(loadConfig({ DATA_DIR: '/srv/org-sema' }).dataDirPersistent).toBe(true);
    const { LocalBlobStore } = await import('./storage/local.ts');
    expect(() => new LocalBlobStore('/srv/org-sema/photos', 'production')).toThrow(/kalıcı DATA_DIR/);
    expect(() => new LocalBlobStore('/srv/org-sema/photos', 'production', { persistent: true })).not.toThrow();
  });
});
