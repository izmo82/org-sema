// Üretim paketi (proje "prod-dist"): API üretim kipinde derlenmiş web/dist'i sunar (e2e/support/prod-server.ts; gerçek
// CSP, FRONT_DOOR_ID yok, geliştirme girişi yok). Giriş sahte Entra ile (login.microsoftonline.com isteği yardımcı
// sunucuya yönlendirilir). Her ekranda ve etkileşimde CSP ihlali 0 (securitypolicyviolation olayı + konsol), yakalanmamış
// hata 0; HTML'de CSP başlığı, API yanıtlarında no-store.
import { onlySources } from './support/allocation.ts';
import type { Page } from '@playwright/test';
import { seed } from './support/db.ts';
import { OIDC_HELPER_PORT, PROD_BASE } from './support/env.ts';
import { api, expect, test } from './support/fixtures.ts';

const CSP = "default-src 'self';img-src 'self' blob: data:;style-src 'self';script-src 'self';frame-ancestors 'none';base-uri 'none';form-action 'self'";

async function watch(page: Page): Promise<() => Promise<string[]>> {
  const console: string[] = [];
  page.on('console', (m) => { if (/Content[- ]Security[- ]Policy|CSP/i.test(m.text())) console.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => { console.push(`yakalanmamış hata: ${e.name}`); }); // ileti değil ad: tutar içerebilir
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => { w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`); });
  });
  return async () => [...console, ...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []))];
}

async function entraLogin(page: Page, who: 'admin' | 'user'): Promise<void> {
  await page.route('https://login.microsoftonline.com/**', async (route) => {
    if (!new URL(route.request().url()).pathname.endsWith('/oauth2/v2.0/authorize')) { await route.abort(); return; }
    const r = await fetch(`http://127.0.0.1:${OIDC_HELPER_PORT}/authorize?who=${who}&url=${encodeURIComponent(route.request().url())}`);
    const { location } = await r.json() as { location: string };
    await route.fulfill({ status: 302, headers: { location } });
  });
  await page.goto('/giris');
  await expect(page.getByRole('link', { name: 'Microsoft ile giriş' })).toBeVisible();
  await expect(page.getByText('Geliştirme girişi')).toHaveCount(0); // üretim paketinde geliştirme girişi yok
  await page.getByRole('link', { name: 'Microsoft ile giriş' }).click();
  await expect(page).toHaveURL(/\/sema/);
  await page.locator('.chart .node').first().waitFor();
}

const PAGES = ['/sema', '/liste', '/hastaneler', '/dagitim', '/senaryolar', '/senaryolar/karsilastir', '/yonetim/parametreler', '/olmayan-sayfa'];
const ADMIN = ['/yonetim/kullanicilar', '/yonetim/ice-aktar', '/yonetim/denetim', '/yonetim/ayarlar'];

test.describe('üretim paketi: CSP', () => {
  test.use({ role: null, baseURL: PROD_BASE });
  test.beforeAll(() => seed('large', { prod: true }));
  test.afterAll(() => seed('large')); // geliştirme sunucusunun anahtarıyla geri yükle

  test('başlıklar: HTML\'de CSP, API no-store; geliştirme girişi kapalı', async ({ request }) => {
    const html = await request.get(`${PROD_BASE}/giris`);
    expect(html.status()).toBe(200);
    expect(html.headers()['content-security-policy']).toBe(CSP);
    expect(html.headers()['cache-control']).toContain('no-store');
    const me = await request.get(`${PROD_BASE}/api/auth/me`);
    expect(me.status()).toBe(401);
    expect(me.headers()['cache-control']).toContain('no-store');
    const dev = await request.post(`${PROD_BASE}/api/auth/dev-login`, { data: { email: 'gelistirme.yonetici@ornek.local' }, headers: { origin: PROD_BASE } });
    expect(dev.status()).toBe(404);
  });

  test('yönetici: her ekran ve etkileşimde CSP ihlali 0', async ({ page }, info) => {
    const violations = await watch(page);
    await entraLogin(page, 'admin');
    const seen: Record<string, string[]> = {};
    for (const path of [...PAGES, ...ADMIN]) {
      await page.goto(path);
      await page.locator('main').first().waitFor();
      await page.waitForLoadState('networkidle');
      seen[path] = await violations();
    }
    // Etkileşimler: bilgi kartı, yeni senaryo iletişim kutusu, senaryo şeması, dağıtım sonucu, Excel indirme
    await page.goto('/sema');
    await page.locator('.chart .node--department').first().hover();
    await expect(page.locator('.hovercard--node')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Yeni senaryo' }).first().click();
    const dlg = page.locator('dialog[open]');
    await dlg.getByLabel('Ad', { exact: true }).fill('CSP denemesi');
    await dlg.getByRole('button', { name: 'Oluştur' }).click();
    await expect(page).toHaveURL(/senaryo=/);
    await page.getByRole('region', { name: 'Senaryo farkı' }).getByRole('button', { name: 'Ayrıntı' }).click();
    await page.waitForTimeout(500);
    await page.goto('/dagitim');
    await page.locator('.alloc-setup').first().waitFor();
    // 2026-12-14: kaynaklar onay kutulu kartlar, "Dağıt" yok (sonuç seçimle gelir)
    await onlySources(page, info, ['Genel Müdürlük']);
    await expect(page.getByRole('table', { name: /^Dağıtım matrisi/ })).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Excel'e aktar/ }).first().click()]);
    expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);
    seen['etkileşimler'] = await violations();
    expect(Object.values(seen).at(-1), 'CSP ihlali').toEqual([]);
  });

  // 2026-12-22: PDF raporu tarayıcıda (pdfmake, yazı tipleri aynı kökten); eval/WebAssembly yok, CSP değişmedi.
  test('üretim paketinde /cikislar PDF indirme: CSP ihlali 0, yakalanmamış hata 0, indirme gelir', async ({ page }) => {
    const violations = await watch(page);
    await entraLogin(page, 'admin');
    const o = (await api<{ people: { id: string; active: boolean }[] }>(page, 'GET', '/api/org')).body;
    const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name: 'CSP PDF', raisePct: 0, paramsYear: 2026 })).body;
    let revision = sc.revision;
    for (const p of o.people.filter((x) => x.active).slice(0, 3)) {
      const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision, body: { kind: 'setCostZero', personId: p.id, on: true } });
      expect(r.status).toBe(201);
      revision = r.body.revision;
    }
    await page.goto('/cikislar');
    await expect(page.locator('.exit-card')).toHaveCount(3);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF raporu indir' }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^cikis-plani-\d{4}-\d{2}-\d{2}\.pdf$/);
    await expect(page.getByRole('button', { name: 'PDF raporu indir' })).toBeEnabled();
    expect(await violations(), 'CSP ihlali / yakalanmamış hata').toEqual([]);
  });

  test('kullanıcı: ekranlarda CSP ihlali 0', async ({ page }) => {
    const violations = await watch(page);
    await entraLogin(page, 'user');
    for (const path of [...PAGES, '/yonetim/kullanicilar']) {
      await page.goto(path);
      await page.locator('main').first().waitFor();
      await page.waitForLoadState('networkidle');
    }
    await expect(page.getByText('Bu ekran yalnız yöneticilere açık')).toBeVisible();
    expect(await violations(), 'CSP ihlali').toEqual([]);
  });
});
