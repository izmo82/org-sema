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
});
