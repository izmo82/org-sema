// Çıkışı planlananlar özeti (/cikislar, 2026-12-14): bütün açık taslaklarda "Maliyeti sıfırla (çıkış)" ile işaretlenen
// kişiler fotoğraf/rozetiyle; aynı kişi iki taslakta bir kez sayılır; senaryoya daraltılır; kartın senaryo bağlantısı
// Hastaneler'i o senaryoyla açar. Kullanıcı rolü aynı sayfayı salt okunur görür. Tutarlar sayfadan okunur.
import type { Page } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';
import { fullName, org, type OrgLite } from './support/scenario.ts';

const kurus = (s: string | null) => Number((s ?? '').replace(/\D/g, ''));
const cards = (page: Page) => page.locator('.exit-card');
const cardOf = (page: Page, p: { firstName: string; lastName: string }) => cards(page).filter({ has: page.getByRole('heading', { name: fullName(p), exact: true }) });

async function scenarioWithExits(page: Page, name: string, people: string[]): Promise<string> {
  const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body;
  let revision = sc.revision;
  for (const personId of people) {
    const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision, body: { kind: 'setCostZero', personId, on: true } });
    expect(r.status, 'işlem yazıldı').toBe(201);
    revision = r.body.revision;
  }
  return sc.id;
}

/** Farklı departmanlardan üç etkin kişi. */
function three(o: OrgLite) {
  const out: OrgLite['people'] = [];
  for (const p of o.people) {
    if (p.active && !out.some((x) => x.departmentId === p.departmentId)) out.push(p);
    if (out.length === 3) break;
  }
  expect(out).toHaveLength(3);
  return out as [OrgLite['people'][number], OrgLite['people'][number], OrgLite['people'][number]];
}

test.describe('çıkışı planlananlar', () => {
  seedEach('large');

  test('yönetici: boş durum → iki taslak; kişi bir kez, senaryo bağlantıları, daraltma, toplam = kartlar', async ({ page }, info) => {
    await page.goto('/cikislar');
    await expect(page.getByRole('heading', { level: 1, name: 'Çıkışı planlananlar' })).toBeVisible();
    await expect(page.getByText('Çıkışı planlanan kimse yok')).toBeVisible();

    const o = await org(page);
    const [a, b, c] = three(o);
    const idA = await scenarioWithExits(page, 'E2E çıkış A', [a.id, b.id]);
    await scenarioWithExits(page, 'E2E çıkış B', [b.id, c.id]);
    await page.reload();

    await expect(cards(page)).toHaveCount(3);
    await expect(page.locator('.exits-fig').first().locator('dd.num')).toHaveText('3 kişi');
    // her kartta fotoğraf ya da baş harf rozeti (örnek veride fotoğraf yok)
    for (const p of [a, b, c]) await expect(cardOf(page, p).locator('.avatar')).toHaveCount(1);
    // iki taslakta olan kişi: iki bağlantı; bir kez sayılır
    // sıra senaryo listesiyle aynı (Senaryoya göre satırları)
    expect((await cardOf(page, b).locator('.exit-card__scenario').allTextContents()).sort()).toEqual(['E2E çıkış A', 'E2E çıkış B']);
    await expect(cardOf(page, a).locator('.exit-card__scenario')).toHaveText(['E2E çıkış A']);
    // toplam = kart tutarlarının toplamı (canlı maliyet)
    const amounts = await cards(page).locator('.exit-card__amount .num').allTextContents();
    const total = kurus(await page.locator('.exits-fig--total dd.num').textContent());
    expect(total).toBeGreaterThan(0);
    expect(amounts.reduce((s, x) => s + kurus(x), 0)).toBe(total);
    // senaryo satırları
    const rows = page.locator('.exits-breakdown').filter({ hasText: 'Senaryoya göre' }).locator('.exits-row');
    await expect(rows).toHaveCount(2);
    const rowA = rows.filter({ hasText: 'E2E çıkış A' });
    await expect(rowA.locator('.exits-row__count')).toHaveText('2 kişi');

    // B'ye daralt (seçim kutusu): yalnız b ve c, bağlantı yok
    await page.getByLabel('Senaryo', { exact: true }).selectOption({ label: 'E2E çıkış B · 2 kişi' });
    await expect(cards(page)).toHaveCount(2);
    await expect(cardOf(page, a)).toHaveCount(0);
    await expect(page.locator('.exit-card__scenario')).toHaveCount(0);
    // satırdaki düğmeyle A'ya geç, yeniden basınca bütün taslaklar
    const pickA = rowA.getByRole('button', { name: 'E2E çıkış A' });
    await press(page, info, pickA);
    await expect(pickA).toHaveAttribute('aria-pressed', 'true');
    await expect(cards(page)).toHaveCount(2);
    await expect(cardOf(page, c)).toHaveCount(0);
    await press(page, info, pickA);
    await expect(cards(page)).toHaveCount(3);

    // kartın senaryo bağlantısı Hastaneler'i o senaryoyla açar
    await press(page, info, cardOf(page, a).getByRole('link', { name: 'E2E çıkış A' }));
    await expect(page).toHaveURL(new RegExp(`/hastaneler\\?senaryo=${idA}$`));
  });

  test.describe('kullanıcı', () => {
    test.use({ role: 'user' });
    test('rayda Çıkışlar; aynı kartlar, yazma denetimi yok', async ({ page, playwright, authFile }, info) => {
      // Yönetici bir taslakta bir kişiyi çıkış olarak işaretler (kullanıcı yazamaz)
      await page.goto('/sema');
      const o = await org(page);
      const [a] = three(o);
      const admin = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const csrf = ((await (await admin.get('/api/auth/me')).json()) as { csrf: string }).csrf;
      const h = { origin: BASE, 'x-csrf-token': csrf };
      const sc = (await (await admin.post('/api/scenarios', { data: { name: 'E2E çıkış kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: h })).json()) as { id: string; revision: number };
      const op = await admin.post(`/api/scenarios/${sc.id}/ops`, { data: { revision: sc.revision, body: { kind: 'setCostZero', personId: a.id, on: true } }, headers: h });
      expect(op.status(), 'yönetici işlemi yazdı').toBe(201);
      await admin.dispose();

      await press(page, info, page.getByRole('link', { name: 'Çıkışlar' }));
      await expect(page).toHaveURL(/\/cikislar$/);
      await expect(cards(page)).toHaveCount(1);
      await expect(cardOf(page, a)).toBeVisible();
      await expect(page.getByRole('checkbox')).toHaveCount(0);
    });
  });
});
