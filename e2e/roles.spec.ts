// Roller: `user` her şeyi görür, hiçbir yazma denetimi görmez; doğrudan API'ye yazma denemesi 403 (CSRF geçerliyken:
// ret rolden gelir). Karşılaştırma için aynı ekranlarda yöneticinin yazma denetimleri görünür.
import type { Page } from '@playwright/test';
import { nodeById, nodes, openChart } from './support/chart.ts';
import { BASE } from './support/env.ts';
import { api, expect, isPhone, isTouch, seedOnce, test } from './support/fixtures.ts';
import { org } from './support/scenario.ts';

/** Ekranda görünen yazma denetimleri (yalnız yöneticide olması gerekenler). */
const WRITE = /^(Yeni senaryo|Kişi ekle|Birim ekle|Onayla|Arşivle|Düzenle|Hastane ekle|İşe giriş|Kaydet|Kullanıcı ekle|Dosya seç|Geri al.*|Başka hastaneye taşı…|Eforu düzenle…|Fotoğraf.*|Ayrılış.*)$/;

async function visibleWriteControls(page: Page): Promise<string[]> {
  const names = await page.getByRole('button').evaluateAll((els) => els
    .filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; })
    .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
  return names.filter((n) => WRITE.test(n));
}

test.describe('roller', () => {
  seedOnce('large');

  test.describe('yönetici (admin) karşılaştırması', () => {
    test.use({ role: 'admin' });
    test('aynı ekranlarda yazma denetimleri görünür; kullanıcı testleri için bir taslak senaryo açar', async ({ page }) => {
      await openChart(page);
      expect(await visibleWriteControls(page)).toContain('Yeni senaryo');
      const r = await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'Rol denemesi', raisePct: 0, paramsYear: 2026 });
      expect(r.status).toBe(201);
    });
  });

  test.describe('kullanıcı (user)', () => {
    test.use({ role: 'user' });
    // Kullanıcının salt okunur göreceği taslak: yoksa yönetici oturumuyla açılır (işçi yeniden başlarsa tohum yenilenir)
    test.beforeAll(async ({ playwright, authFile }) => {
      const req = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const list = await (await req.get('/api/scenarios')).json() as unknown[];
      if (!list.length) {
        const me = await (await req.get('/api/auth/me')).json() as { csrf: string };
        const r = await req.post('/api/scenarios', { data: { name: 'Rol denemesi', raisePct: 0, paramsYear: 2026 }, headers: { origin: BASE, 'x-csrf-token': me.csrf } });
        expect(r.status()).toBe(201);
      }
      await req.dispose();
    });

    test('her şeyi görür, hiçbir yazma denetimi görmez', async ({ page }, info) => {
      await openChart(page);
      expect((await nodes(page)).length).toBeGreaterThan(1);
      expect(await visibleWriteControls(page)).toEqual([]);
      // Bilgi kartında eylem yok
      const dept = (await nodes(page)).find((n) => n.kind === 'department' && n.inCanvas)!;
      if (isTouch(info)) await nodeById(page, dept.id).tap(); else await nodeById(page, dept.id).hover();
      const card = page.locator('.hovercard--node');
      await expect(card).toBeVisible();
      await expect(card.locator('.ncard__actions')).toHaveCount(0);
      await expect(card).toContainText('Yıllık maliyet (12 ay)');
      await page.keyboard.press('Escape');

      // Ray: yönetimde yalnız Parametreler (salt okunur); admin girişleri yok
      for (const name of ['Kullanıcılar', 'İçe aktar', 'Denetim', 'Ayarlar']) {
        await expect(page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('link', { name, exact: true })).toHaveCount(0);
      }

      // Liste, hastaneler, dağıtım, senaryolar, parametreler: içerik var, yazma denetimi yok
      for (const [path, ready] of [
        ['/liste', '.list-table'], ['/hastaneler', '.hosp-col'], ['/dagitim', 'main'], ['/senaryolar', 'main'], ['/yonetim/parametreler', 'main'],
      ] as const) {
        await page.goto(path);
        await page.locator(ready).first().waitFor();
        await page.waitForLoadState('networkidle');
        expect(await visibleWriteControls(page), `${path} yazma denetimi`).toEqual([]);
      }
      await page.goto('/liste');
      await expect(page.getByRole('table', { name: 'Personel listesi, birime göre gruplu' }).locator('tbody tr').first()).toBeVisible();

      // Bir senaryo (yönetici açmış) kullanıcıya salt okunur açılır: sürükleme, onay, arşiv, ekleme yok
      const sc = (await api<{ id: string }[]>(page, 'GET', '/api/scenarios')).body;
      expect(sc.length).toBeGreaterThan(0);
      await openChart(page, `/sema?senaryo=${sc[0]!.id}`);
      expect(await visibleWriteControls(page)).toEqual([]);
      await expect(page.locator('.chart .node')).not.toHaveCount(0);
      await expect(page.locator('.chart [data-draggable="true"], .chart .node__grip')).toHaveCount(0);

      // Yönetici ekranı adresle açılınca "yalnız yöneticilere açık"
      await page.goto('/yonetim/kullanicilar');
      await expect(page.getByText('Bu ekran yalnız yöneticilere açık')).toBeVisible();
      if (!isPhone(info)) expect(await visibleWriteControls(page)).toEqual([]);
    });

    test('doğrudan API yazma denemeleri 403', async ({ page }) => {
      await page.goto('/sema');
      const o = await org(page);
      const p = o.people.find((x) => x.active)!;
      const h = o.hospitals[0]!;
      const sc = (await api<{ id: string; revision: number }[]>(page, 'GET', '/api/scenarios')).body[0]!;
      const attempts: [string, string, unknown][] = [
        ['POST', '/api/scenarios', { name: 'izinsiz', raisePct: 0, paramsYear: 2026 }],
        ['PATCH', `/api/scenarios/${sc.id}`, { raisePct: 5, revision: sc.revision }],
        ['POST', `/api/scenarios/${sc.id}/ops`, { revision: sc.revision, body: { kind: 'removePerson', personId: p.id } }],
        ['POST', `/api/scenarios/${sc.id}/approve`, { revision: sc.revision }],
        ['POST', `/api/scenarios/${sc.id}/archive`, {}],
        ['PATCH', `/api/people/${p.id}`, { title: 'izinsiz' }],
        ['POST', `/api/people/${p.id}/leave`, { leftAt: '2026-12-01' }],
        ['DELETE', `/api/people/${p.id}/photo`, undefined],
        ['POST', '/api/hospitals', { code: 'IZN', name: 'İzinsiz', isDistributor: false }],
        ['PATCH', `/api/hospitals/${h.id}`, { name: 'İzinsiz' }],
        ['PATCH', `/api/departments/${o.departments[0]!.id}`, { name: 'İzinsiz' }],
        ['PATCH', `/api/units/${o.units[0]!.id}`, { name: 'İzinsiz' }],
        ['PUT', '/api/payroll-params/2026', {}],
        ['PUT', '/api/settings/retention', { days: 30 }],
        ['POST', '/api/users', { email: 'x@ornek.local', role: 'admin' }],
      ];
      for (const [m, path, body] of attempts) {
        const r = await api<{ error?: string }>(page, m, path, body);
        expect(r.status, `${m} ${path}`).toBe(403);
        expect(r.body?.error, `${m} ${path}`).toBe('forbidden');
      }
      // Hiçbir şey değişmedi
      const after = await org(page);
      expect(after.version).toBe(o.version);
      expect((await api<unknown[]>(page, 'GET', '/api/scenarios')).body).toHaveLength(1);
    });
  });
});
