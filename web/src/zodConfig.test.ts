// Katı CSP (script-src 'self', 'unsafe-eval' yok) altında zod v4, nesne şeması kurulurken `new Function("")` ile
// eval desteğini yoklar; yakalansa da tarayıcı bunu securitypolicyviolation olarak bildirir (Task 17 prod-dist CSP
// taraması). İstemci girişi zod'u eval'siz (jitless) kipe alır; paylaşılan paketlerin şemaları da ondan sonra kurulur.
// Bu test, giriş modülü yüklendikten sonra alan modeli ve maliyet şemalarının kurulup çalıştırılmasının Function
// kurucusunu hiç çağırmadığını doğrular.
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('istemci girişi: zod eval kullanmaz (katı CSP)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('giriş modülünden sonra şema kurmak ve doğrulamak Function kurucusunu çağırmaz', async () => {
    vi.resetModules();
    const calls: string[] = [];
    const Real = globalThis.Function;
    vi.stubGlobal('Function', new Proxy(Real, { construct(t, args) { calls.push('new Function'); return Reflect.construct(t, args); } }));
    await import('./zodConfig.ts');
    const domain = await import('@os/domain');
    const cost = await import('@os/cost');
    const { z } = await import('zod');
    const s = z.object({ a: z.number(), b: z.string() });
    expect(s.safeParse({ a: 1, b: 'x' }).success).toBe(true);
    // paylaşılan paketlerin şemaları da (modül yüklenirken kurulanlar) eval'siz çalışır
    for (const v of Object.values({ ...domain, ...cost })) {
      if (v && typeof v === 'object' && 'safeParse' in v && typeof v.safeParse === 'function') v.safeParse({});
    }
    expect(calls).toEqual([]);
  });
});
