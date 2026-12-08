// Ortak fikstürler: rol başına oturum (dev-login bir kez, sonra kayıtlı çerez), sayfada yakalanmamış hata olmaması,
// tohum yükleme kancaları ve küçük yardımcılar.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { seed, type SeedSize } from './db.ts';
import { BASE, ROOT, USERS, type Role } from './env.ts';

const AUTH_DIR = join(ROOT, 'e2e/.auth');

interface Opts { role: Role | null }
interface WorkerFx { authFile: (role: Role) => Promise<string> }

export const test = base.extend<Opts & { engineGate: void }, WorkerFx>({
  role: ['admin', { option: true }],
  authFile: [async ({ playwright }, use) => {
    const cache = new Map<Role, string>();
    await use(async (role) => {
      const hit = cache.get(role);
      if (hit) return hit;
      mkdirSync(AUTH_DIR, { recursive: true });
      const file = join(AUTH_DIR, `${role}.json`);
      // Önceki işçinin dosyası hâlâ geçerliyse yeniden giriş yapılmaz (dev-login hız sınırı 20/dk).
      if (existsSync(file)) {
        const probe = await playwright.request.newContext({ baseURL: BASE, storageState: file });
        const ok = (await probe.get('/api/auth/me')).ok();
        await probe.dispose();
        if (ok) { cache.set(role, file); return file; }
      }
      const req = await playwright.request.newContext({ baseURL: BASE });
      const res = await req.post('/api/auth/dev-login', { data: { email: USERS[role].email }, headers: { origin: BASE } });
      if (!res.ok()) throw new Error(`dev-login ${role}: ${res.status()}`);
      await req.storageState({ path: file });
      await req.dispose();
      cache.set(role, file);
      return file;
    });
  }, { scope: 'worker' }],
  // Her teste ayrı istemci adresi (yalnız e2e API'si X-Forwarded-For'a güvenir; playwright.config.ts): hız sınırı kovası
  // testler arasında paylaşılmaz. Üretim kipi sunucusu (prod-dist) başlığa güvenmez; orada etkisizdir.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, info) => {
    let h = 0;
    for (const ch of `${info.project.name}|${info.testId}|${info.retry}|${info.repeatEachIndex}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    await use({ ...extraHTTPHeaders, 'x-forwarded-for': `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${h & 255}` });
  },
  storageState: async ({ role, authFile }, use) => {
    await use(role ? await authFile(role) : { cookies: [], origins: [] });
  },
  // Bu makinede açılamayan tarayıcı motoru (playwright.config.ts yoklaması): test nedeniyle birlikte atlanır, sessizce geçmez.
  engineGate: [async ({}, use, info) => {
    const broken = info.project.name.startsWith('firefox') ? process.env.E2E_FIREFOX_BROKEN : undefined;
    info.skip(Boolean(broken), `Firefox bu makinede açılamıyor: ${broken}`);
    await use();
  }, { auto: true }],
  // Yakalanmamış sayfa hatası testi düşürür (konsoldaki beklenen 4xx kaynak hataları sayılmaz).
  page: async ({ page }, use) => {
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await use(page);
    expect(errs, 'yakalanmamış sayfa hatası').toEqual([]);
  },
});
export { expect };

/** Dosyadaki testlerden önce bir kez tohum yükler (salt okunur dosyalar). */
export function seedOnce(size: SeedSize): void {
  test.beforeAll(() => seed(size));
}
/** Her testten önce tohum (veriyi değiştiren testler). */
export function seedEach(size: SeedSize): void {
  test.beforeEach(() => seed(size));
}

export const isTouch = (info: TestInfo): boolean => Boolean(info.project.use.hasTouch);
export const isPhone = (info: TestInfo): boolean => (info.project.use.viewport?.width ?? 1280) <= 720;
export const engine = (info: TestInfo): string => info.project.use.defaultBrowserType ?? 'chromium';

/** Sayfanın kullandığı oturumla JSON API çağrısı (CSRF + Origin sayfanınkiyle). */
export async function api<T = unknown>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  return page.evaluate(async ({ method, path, body }) => {
    const me = await (await fetch('/api/auth/me')).json() as { csrf?: string };
    const r = await fetch(path, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-csrf-token': me.csrf ?? '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, { method, path, body }) as Promise<{ status: number; body: T }>;
}

/** Tıklama ya da dokunuş (dokunmatik projede). */
export async function press(page: Page, info: TestInfo, l: ReturnType<Page['locator']>): Promise<void> {
  if (isTouch(info)) await l.tap(); else await l.click();
}
