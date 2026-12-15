// İzinler ve işe giriş tarihleri (2026-12-15; docs/superpowers/specs/2026-12-15-izin-girisi-design.md): yönetici
// listeden kişileri seçer, toplu ya da satır satır değer girer, tek "Kaydet" yazar. Başka yönetici araya girerse 409
// uyarısı, taslak kalır. Kaydedilmemiş değişiklikle ekrandan çıkış onay ister. Kullanıcı salt okunur görür.
import type { Page, TestInfo } from '@playwright/test';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';

interface P { id: string; employeeNo: string; firstName: string; lastName: string; active: boolean; startDate: string | null }
type Balance = { personId: string; days: number; asOf: string; updatedAt: string };

async function twoPeople(page: Page): Promise<[P, P]> {
  const o = (await api<{ people: P[] }>(page, 'GET', '/api/org')).body;
  const out = o.people.filter((p) => p.active).slice(0, 2);
  expect(out).toHaveLength(2);
  return out as [P, P];
}
const name = (p: P) => `${p.firstName} ${p.lastName}`;
const search = (page: Page) => page.getByLabel('Kişi ara');
async function find(page: Page, p: P): Promise<void> {
  await search(page).fill(p.employeeNo);
  await expect(page.locator('.leave-table tbody tr')).toHaveCount(1);
}
const daysField = (page: Page, p: P) => page.getByLabel(`${name(p)} kalan izin günü`);

// Her genişlikte: sayfa yatayda taşmaz (masaüstünde tablo kabı kaymaz; tablo sığmalı. 1280'de 30 px taşma yakalandı).
async function noHorizontalOverflow(page: Page, info: TestInfo): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, info.project.name).toBeLessThanOrEqual(0);
}

test.describe('izinler ekranı', () => {
  seedEach('large');

  test('yönetici: iki kişi seç, toplu kalan gün, satıra giriş tarihi, kaydet; değerler kalıcı; denetimde görünür', async ({ page }, info) => {
    const [a, b] = await (async () => { await page.goto('/yonetim/izinler'); return twoPeople(page); })();
    await expect(page.getByRole('heading', { name: 'İzinler ve işe giriş tarihleri' })).toBeVisible();
    await noHorizontalOverflow(page, info);

    await find(page, a);
    await page.getByLabel(`${name(a)} seç`).check();
    await find(page, b);
    await page.getByLabel(`${name(b)} seç`).check();
    await expect(page.getByText('Seçili 2 kişi')).toBeVisible();
    await page.getByLabel('Toplu kalan izin günü').fill('10');
    await page.getByLabel('Toplu itibarıyla tarihi').fill('15.12.2026');
    await press(page, info, page.getByRole('button', { name: 'Kalan günü uygula' }));
    await page.getByLabel(`${name(b)} işe giriş tarihi`).fill('01.02.2012');
    await noHorizontalOverflow(page, info);
    await press(page, info, page.getByRole('button', { name: 'Kaydet (3 değişiklik)' }));
    await expect(page.locator('.toast').getByText('İzin bilgileri kaydedildi.')).toBeVisible();

    const bal = (await api<Balance[]>(page, 'GET', '/api/leave-balances')).body;
    expect(bal.map((x) => [x.personId, x.days, x.asOf]).sort()).toEqual([[a.id, 10, '2026-12-15'], [b.id, 10, '2026-12-15']].sort());
    const o = (await api<{ people: P[] }>(page, 'GET', '/api/org')).body;
    expect(o.people.find((p) => p.id === b.id)!.startDate).toBe('2012-02-01');

    await page.reload();
    await find(page, a);
    await expect(daysField(page, a)).toHaveValue('10');
    await page.goto('/yonetim/denetim');
    // denetim kaydı testler arasında sıfırlanmaz (önceki projelerin kayıtları da listede): en az bir satır yeter
    await expect(page.locator('table').getByText('Kalan izin günü güncellendi').first()).toBeVisible();
    await expect(page.locator('table').getByText('10 gün · 15.12.2026 itibarıyla', { exact: false }).first()).toBeVisible();
  });

  test('başka yönetici araya girerse kayıt reddedilir, taslak kalır; güncel değerler yüklenebilir', async ({ page }, info) => {
    await page.goto('/yonetim/izinler');
    const [a] = await twoPeople(page);
    await find(page, a);
    await daysField(page, a).fill('5');
    const w = await api(page, 'PUT', '/api/people-leave', { rows: [{ personId: a.id, leave: { value: { days: 7, asOf: '2026-12-01' }, expectedUpdatedAt: null } }] });
    expect(w.status).toBe(200);
    await press(page, info, page.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await expect(page.getByText('Başka bir yönetici bu kişilerden birini bu sırada değiştirdi.', { exact: false })).toBeVisible();
    await expect(daysField(page, a)).toHaveValue('5');
    await press(page, info, page.getByRole('button', { name: 'Güncel değerleri yükle' }));
    await expect(daysField(page, a)).toHaveValue('7');
    await expect(page.getByRole('button', { name: /^Kaydet/ })).toBeDisabled();
  });

  test('kaydedilmemiş değişiklikle ekrandan çıkış onay ister; geçersiz gün kaydedilmez', async ({ page }, info) => {
    await page.goto('/yonetim/izinler');
    const [a] = await twoPeople(page);
    await find(page, a);
    await daysField(page, a).fill('12,3');
    await press(page, info, page.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await expect(page.getByText('0 ile 365 arasında, yarım gün adımlı olmalı')).toBeVisible();
    expect((await api<Balance[]>(page, 'GET', '/api/leave-balances')).body).toEqual([]);
    await daysField(page, a).fill('12,5');
    await press(page, info, page.getByRole('link', { name: 'Şema' }));
    await expect(page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler silinsin mi?' })).toBeVisible();
    await press(page, info, page.getByRole('button', { name: 'Değişiklikleri sil' }));
    await expect(page).toHaveURL(/\/sema$/);
  });

  // Dal incelemesi düzeltmeleri (2026-12-15), önce kırmızı:
  test('kayıttan sonra seçim temizlenir; süzgeçte gizli kalan seçili kişi sayısı gösterilir', async ({ page }, info) => {
    await page.goto('/yonetim/izinler');
    const [a, b] = await twoPeople(page);
    await find(page, a);
    await page.getByLabel(`${name(a)} seç`).check();
    await find(page, b);
    await expect(page.getByText('Seçili 1 kişi')).toBeVisible();
    await expect(page.getByText('1 kişi süzgeçte gizli')).toBeVisible();
    await page.getByLabel(`${name(b)} seç`).check();
    await page.getByLabel('Toplu kalan izin günü').fill('4');
    await press(page, info, page.getByRole('button', { name: 'Kalan günü uygula' }));
    await press(page, info, page.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    await expect(page.locator('.toast').getByText('İzin bilgileri kaydedildi.')).toBeVisible();
    await expect(page.locator('.leave-bulk')).toHaveCount(0);
    await expect(page.getByLabel(`${name(b)} seç`)).not.toBeChecked();
  });

  test('süzgeçte gizli satırdaki hata: Kaydet süzgeci açar ve hatalı alana odaklanır', async ({ page }, info) => {
    await page.goto('/yonetim/izinler');
    const [a, b] = await twoPeople(page);
    await find(page, a);
    await daysField(page, a).fill('12,3');
    await find(page, b);
    await daysField(page, b).fill('4');
    await press(page, info, page.getByRole('button', { name: 'Kaydet (2 değişiklik)' }));
    await expect(search(page)).toHaveValue('');
    await expect(daysField(page, a)).toBeFocused();
    await expect(page.getByText('0 ile 365 arasında, yarım gün adımlı olmalı')).toBeVisible();
    expect((await api<Balance[]>(page, 'GET', '/api/leave-balances')).body).toEqual([]);
  });

  test('düzenlerken arka planda yeniden okuma araya gireni ezdirmez (409); okuma hata verirse taslak kalır', async ({ page, context }, info) => {
    await page.goto('/yonetim/izinler');
    const [a] = await twoPeople(page);
    await find(page, a);
    await daysField(page, a).fill('5');
    const w = await api(page, 'PUT', '/api/people-leave', { rows: [{ personId: a.id, leave: { value: { days: 7, asOf: '2026-12-01' }, expectedUpdatedAt: null } }] });
    expect(w.status).toBe(200);
    // bağlantı kopup gelince sorgular yeniden okunur (TanStack refetchOnReconnect)
    const refetched = page.waitForResponse((r) => r.url().includes('/api/leave-balances'));
    await context.setOffline(true);
    await context.setOffline(false);
    await refetched;
    await expect(daysField(page, a)).toHaveValue('5');
    await press(page, info, page.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await expect(page.getByText('Başka bir yönetici bu kişilerden birini bu sırada değiştirdi.', { exact: false })).toBeVisible();
    expect((await api<Balance[]>(page, 'GET', '/api/leave-balances')).body.map((x) => x.days)).toEqual([7]);

    // yeniden okuma hata verirse düzenleyici ve taslak yerinde kalır, uyarı görünür
    await page.route('**/api/leave-balances', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
    await context.setOffline(true);
    await context.setOffline(false);
    await expect(page.getByText('Güncel izin bilgileri alınamadı', { exact: false })).toBeVisible({ timeout: 10_000 });
    await expect(daysField(page, a)).toHaveValue('5');
    await page.unroute('**/api/leave-balances');
  });

  test.describe('kullanıcı', () => {
    test.use({ role: 'user' });
    test('tabloyu görür, alan ve Kaydet yok', async ({ page }) => {
      await page.goto('/yonetim/izinler');
      await expect(page.getByRole('heading', { name: 'İzinler ve işe giriş tarihleri' })).toBeVisible();
      await expect(page.getByText('Salt okunur: izin bilgilerini yalnız yönetici değiştirir.')).toBeVisible();
      await expect(page.locator('.leave-table tbody tr').first()).toBeVisible();
      await expect(page.locator('.leave-table input')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Kaydet/ })).toHaveCount(0);
    });
  });
});
