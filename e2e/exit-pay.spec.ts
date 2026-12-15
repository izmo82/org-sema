// Çıkışta ödenecek yasal haklar ve maliyet–fayda (2026-12-15): /cikislar tablosu kişi kartlarının toplamıdır; net fayda
// = tasarruf − ödeme; parametreler /yonetim/cikis-haklari'dan gelir (yönetici değiştirince ekran yeni kuralla hesaplar;
// doğrulanınca uyarı kalkar); parametresi olmayan yılda hiçbir tutar gösterilmez. Kullanıcı rolü görür, değiştiremez.
import type { Page, TestInfo } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';

const kurus = (s: string | null) => {
  const neg = (s ?? '').includes('-');
  const n = Number((s ?? '').replace(/\D/g, ''));
  return neg ? -n : n;
};
interface P { id: string; firstName: string; lastName: string; active: boolean; payType: string; startDate: string | null }

/** 2019'dan önce başlamış, brütü bilinen iki etkin kişi (kıdem, 8 hafta ihbar, 20 gün izin). */
async function veterans(page: Page): Promise<[P, P]> {
  const o = (await api<{ people: P[] }>(page, 'GET', '/api/org')).body;
  const out = o.people.filter((p) => p.active && p.payType !== 'direct' && p.startDate !== null && p.startDate < '2019-01-01').slice(0, 2);
  expect(out).toHaveLength(2);
  return out as [P, P];
}

async function exitScenario(page: Page, ids: string[]): Promise<void> {
  const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name: 'E2E haklar', raisePct: 0, paramsYear: 2026 })).body;
  let revision = sc.revision;
  for (const personId of ids) {
    const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision, body: { kind: 'setCostZero', personId, on: true } });
    expect(r.status).toBe(201);
    revision = r.body.revision;
  }
}

/** Çıkış hakları parametrelerini okur / yazar (yönetici oturumu; PUT revizyon başlığıyla). Test, düzenlediği satırı geri yazar. */
async function exitParams(page: Page, write?: unknown): Promise<{ year: number; revision: number; params: unknown }> {
  return page.evaluate(async (write) => {
    const me = (await (await fetch('/api/auth/me')).json()) as { csrf: string };
    const rows = (await (await fetch('/api/exit-params')).json()) as { year: number; revision: number; params: unknown }[];
    const cur = rows.find((r) => r.year === 2026)!;
    if (write === undefined) return cur;
    const r = await fetch('/api/exit-params/2026', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf, 'x-params-revision': String(cur.revision) },
      body: JSON.stringify(write),
    });
    if (r.status !== 200) throw new Error(`geri yazılamadı: ${r.status}`);
    return cur;
  }, write);
}

const dateField = (page: Page) => page.getByLabel('Çıkış (fesih) tarihi');
const totalRow = (page: Page) => page.locator('.exits-pay__table tfoot tr');
const col = (page: Page, header: string) => page.locator('.exits-pay__table thead th').filter({ hasText: header });

async function totalCell(page: Page, header: string): Promise<string> {
  const headers = await page.locator('.exits-pay__table thead th').allTextContents();
  const i = headers.indexOf(header);
  expect(i, header).toBeGreaterThan(0);
  return (await totalRow(page).locator('th, td').nth(i).textContent()) ?? '';
}

async function setDate(page: Page, text: string): Promise<void> {
  await dateField(page).fill(text);
  await dateField(page).blur();
}

async function adminFlow(page: Page, info: TestInfo): Promise<void> {
  const [a, b] = await veterans(page);
  await exitScenario(page, [a.id, b.id]);
  await page.reload();
  await setDate(page, '15.12.2026');

  await expect(page.getByRole('heading', { name: 'Çıkışta ödenecek yasal haklar ve maliyet–fayda' })).toBeVisible();
  await expect(page.getByText('2026 çıkış hakları parametreleri henüz doğrulanmadı')).toBeVisible();
  await expect(col(page, 'Kıdem tazminatı')).toHaveCount(1);
  await expect(totalRow(page).locator('th')).toHaveText('Toplam');

  // toplam ödeme = kartlardaki "Toplam ödeme" toplamı; her kartta kıdem + ihbar + izin = toplam
  const cards = page.locator('.exit-card__rights');
  await expect(cards).toHaveCount(2);
  let sum = 0;
  let sev = 0;
  for (const c of await cards.all()) {
    const v = (await c.locator('dd').allTextContents()).map(kurus);
    expect(v[0]! + v[1]! + v[2]!).toBe(v[3]);
    expect(v[0], 'kıdem var').toBeGreaterThan(0);
    sum += v[3]!;
    sev += v[0]!;
  }
  const total = kurus(await totalCell(page, 'Ödenecek toplam'));
  expect(total).toBe(sum);
  const saving = kurus(await totalCell(page, 'Yıllık tasarruf (12 ay)'));
  expect(kurus(await totalCell(page, 'İlk yıl net fayda'))).toBe(saving - total);
  expect(kurus(await totalCell(page, 'Kıdem tazminatı'))).toBe(sev);

  // yönetici kıdem gününü 30 → 60 yapar ve doğrular: kıdem iki katı (±1 kuruş yuvarlama), uyarı kalkar
  await page.goto('/yonetim/cikis-haklari');
  await page.getByLabel('Her tam yıl için gün').fill('60');
  await page.getByRole('switch', { name: 'Doğrulandı' }).check();
  await press(page, info, page.getByRole('button', { name: 'Kaydet' }));
  await expect(page.locator('.toast').getByText('2026 çıkış hakları parametreleri kaydedildi.')).toBeVisible();
  await press(page, info, page.getByRole('link', { name: 'Çıkışlar' }));
  await setDate(page, '15.12.2026');
  await expect(page.getByText('60 günlük brüt ücret', { exact: false })).toBeVisible();
  const sev2 = kurus(await totalCell(page, 'Kıdem tazminatı'));
  expect(Math.abs(sev2 - 2 * sev)).toBeLessThanOrEqual(2);
  await expect(page.getByText('çıkış hakları parametreleri henüz doğrulanmadı')).toHaveCount(0);

  // parametresi olmayan yıl: kırmızı uyarı, tutar yok
  await setDate(page, '15.01.2027');
  await expect(page.getByText('2027 için çıkış hakları parametresi tanımlı değil')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Çıkış hakları parametrelerine git' })).toHaveAttribute('href', '/yonetim/cikis-haklari?yil=2027');
  expect(await totalCell(page, 'Ödenecek toplam')).toBe('—');
  await expect(page.locator('.exit-card__rights')).toHaveCount(0);
  await expect(page.locator('.exit-card__rights-missing')).toHaveCount(2);

  // geçersiz gün: alan yazılanı korur, hata gösterilir
  await setDate(page, '31.02.2026');
  await expect(dateField(page)).toHaveValue('31.02.2026');
  await expect(dateField(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Geçerli bir gün yazın')).toBeVisible();
}

test.describe('çıkışta yasal haklar', () => {
  seedEach('large');

  test('yönetici: tablo = kartlar; net fayda; kural değişince yeniden hesap; doğrulanınca uyarı kalkar; parametresiz yıl', async ({ page }, info) => {
    await page.goto('/cikislar');
    const original = (await exitParams(page)).params;
    try {
      await adminFlow(page, info);
    } finally {
      // sonraki projeler tohumdaki (doğrulanmamış) hâli görsün: tohum yöneticinin düzenlediği satırı ezmez
      await exitParams(page, original);
    }
  });

  test('parametre ucu hata verirse çıkış özeti (kartlar, listeler) yine görünür; hata yalnız haklar bölümünde', async ({ page }) => {
    await page.goto('/cikislar');
    const [a] = await veterans(page);
    await exitScenario(page, [a.id]);
    await page.route('**/api/exit-params', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
    await page.reload();
    await expect(page.locator('.exit-card')).toHaveCount(1);
    await expect(page.locator('.exits-fig').first().locator('dd.num')).toHaveText('1 kişi');
    await expect(page.getByText('Yasal haklar yüklenemedi.')).toBeVisible();
    await expect(page.locator('.exit-card__rights, .exit-card__rights-missing')).toHaveCount(0);
    await page.unroute('**/api/exit-params');
    await page.getByRole('button', { name: 'Yeniden dene' }).last().click();
    await expect(page.locator('.exit-card__rights')).toHaveCount(1);
  });

  // 2026-12-15 (izin girişi): kalan günü girilmiş kişide kart "girilen" der; girildiği tarihten sonra yıldönümü varsa uyarı.
  test('kalan izin günü girilen kişi: kartta "girilen", kurallarda satır; yıldönümü geçtiyse uyarı ve not', async ({ page }) => {
    await page.goto('/cikislar');
    const [a] = await veterans(page);
    await exitScenario(page, [a.id]);
    const put = async (value: { days: number; asOf: string } | null) => {
      const cur = (await api<{ personId: string; updatedAt: string }[]>(page, 'GET', '/api/leave-balances')).body.find((b) => b.personId === a.id);
      const r = await api(page, 'PUT', '/api/people-leave', { rows: [{ personId: a.id, leave: { value, expectedUpdatedAt: cur?.updatedAt ?? null } }] });
      expect(r.status).toBe(200);
    };
    try {
      await put({ days: 3, asOf: '2026-12-15' });
      await page.reload();
      await setDate(page, '15.12.2026');
      await expect(page.locator('.exit-card__rights').getByText('İzin (3 gün, girilen)')).toBeVisible();
      await expect(page.getByText('Kalan izin günü girilmiş kişilerde girilen gün kullanılır (Yönetim > İzinler).')).toBeVisible();
      await expect(page.locator('.exit-card__leave-stale')).toHaveCount(0);
      // sayfa yatayda taşmaz: gerçek veride (uzun tutar ve adlar) maliyet–fayda tablosu 1280'de 17 px taşıyordu; örnek
      // veriyle aynı durum masaüstü bandının dar ucunda (1100) görülür. Tablo kendi kabında kaymalı.
      const vp = page.viewportSize();
      if (vp && vp.width >= 1280) await page.setViewportSize({ width: 1100, height: vp.height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (vp) await page.setViewportSize(vp);

      await put({ days: 3, asOf: '2025-12-15' });
      await page.reload();
      await setDate(page, '15.12.2026');
      await expect(page.locator('.exit-card__leave-stale')).toHaveText('Girildiği tarihten sonra yıldönümü var; yeni izin hakkı eklenmedi.');
      await expect(page.getByText('1 kişide kalan gün girildikten sonra yıldönümü var; yeni hak eklenmedi.')).toBeVisible();
    } finally {
      await put(null);
    }
  });

  test('kalan izin ucu hata verirse kartlar yine görünür; hata yalnız haklar bölümünde', async ({ page }) => {
    await page.goto('/cikislar');
    const [a] = await veterans(page);
    await exitScenario(page, [a.id]);
    await page.route('**/api/leave-balances', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }));
    await page.reload();
    await expect(page.locator('.exit-card')).toHaveCount(1);
    await expect(page.getByText('Yasal haklar yüklenemedi.')).toBeVisible();
    await page.unroute('**/api/leave-balances');
    await page.getByRole('button', { name: 'Yeniden dene' }).last().click();
    await expect(page.locator('.exit-card__rights')).toHaveCount(1);
  });

  test.describe('kullanıcı', () => {
    test.use({ role: 'user' });
    test('tabloyu ve kuralları görür; parametre ekranı salt okunur', async ({ page, playwright, authFile }) => {
      // yönetici bir kişiyi çıkış olarak işaretler (kullanıcı yazamaz; çıkış yoksa bölüm gösterilmez)
      await page.goto('/cikislar');
      const [a] = await veterans(page);
      const admin = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const csrf = ((await (await admin.get('/api/auth/me')).json()) as { csrf: string }).csrf;
      const h = { origin: BASE, 'x-csrf-token': csrf };
      const sc = (await (await admin.post('/api/scenarios', { data: { name: 'E2E haklar kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: h })).json()) as { id: string; revision: number };
      const op = await admin.post(`/api/scenarios/${sc.id}/ops`, { data: { revision: sc.revision, body: { kind: 'setCostZero', personId: a.id, on: true } }, headers: h });
      expect(op.status()).toBe(201);
      await admin.dispose();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Çıkışta ödenecek yasal haklar ve maliyet–fayda' })).toBeVisible();
      await expect(dateField(page)).toBeEditable();
      await expect(page.getByRole('heading', { name: 'Uygulanan kurallar (2026)' })).toBeVisible();
      await page.goto('/yonetim/cikis-haklari');
      await expect(page.getByText('Salt okunur: çıkış hakları parametrelerini yalnız yönetici değiştirir.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
      await expect(page.locator('main input')).toHaveCount(0);
    });
  });
});
