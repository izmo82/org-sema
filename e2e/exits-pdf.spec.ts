// Çıkışlar PDF karar raporu (2026-12-22): "PDF raporu indir" düğmesi raporu tarayıcıda üretir; dosya adı tarih (tek
// senaryoda sade ad) taşır, içerik gerçek PDF'tir; her indirme denetime "Rapor indirildi" olarak yazılır (iki rol).
// İçerikteki tutarlar okunmaz/yazdırılmaz: yalnız biçim (imza, sayfa sayısı, boyut) sınanır.
import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { BASE, USERS } from './support/env.ts';
import { api, expect, seedEach, test } from './support/fixtures.ts';

interface P { id: string; active: boolean }
const BUTTON = 'PDF raporu indir';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const button = (page: Page) => page.getByRole('button', { name: /^PDF raporu indir$|^PDF hazırlanıyor|^Fotoğraflar hazırlanıyor/ });

async function activePeople(page: Page, n: number): Promise<string[]> {
  const o = (await api<{ people: P[] }>(page, 'GET', '/api/org')).body;
  const ids = o.people.filter((p) => p.active).slice(0, n).map((p) => p.id);
  expect(ids).toHaveLength(n);
  return ids;
}

async function scenario(page: Page, name: string, ids: string[]): Promise<void> {
  const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body;
  let revision = sc.revision;
  for (const personId of ids) {
    const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision, body: { kind: 'setCostZero', personId, on: true } });
    expect(r.status).toBe(201);
    revision = r.body.revision;
  }
}

async function download(page: Page): Promise<{ dl: Download; bytes: Buffer }> {
  const [dl] = await Promise.all([page.waitForEvent('download'), button(page).click()]);
  const path = await dl.path();
  return { dl, bytes: await readFile(path!) };
}

const pageCount = (b: Buffer) => (b.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;

async function lastExport(page: Page): Promise<{ actorEmail: string | null; action: string; detail: { kind: string; rows: number } } | undefined> {
  const r = await api<{ items: { actorEmail: string | null; action: string; detail: { kind: string; rows: number } }[] }>(page, 'GET', '/api/audit?action=report.export&limit=1');
  return r.body.items[0];
}

test.describe('Çıkışlar PDF raporu', () => {
  seedEach('small');

  test('kimse yokken düğme yok', async ({ page }) => {
    await page.goto('/cikislar');
    await expect(page.getByText('Çıkışı planlanan kimse yok')).toBeVisible();
    await expect(button(page)).toHaveCount(0);
  });

  test('yönetici: iki taslakla PDF iner; ad cikis-plani-<bugün>.pdf, %PDF ile başlar, > 20 kB; denetimde "Rapor indirildi"', async ({ page }) => {
    await page.goto('/cikislar');
    const [a, b, c] = await activePeople(page, 3);
    await scenario(page, 'E2E rapor A', [a!, b!]);
    await scenario(page, 'E2E rapor B', [b!, c!]);
    await page.reload();
    await expect(page.locator('.exit-card')).toHaveCount(3);

    const { dl, bytes } = await download(page);
    expect(dl.suggestedFilename()).toBe(`cikis-plani-${today()}.pdf`);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(20_000);
    await expect(page.getByText(`PDF raporu indirildi: cikis-plani-${today()}.pdf`).first()).toBeVisible();
    await expect(button(page)).toBeEnabled();

    await expect.poll(async () => (await lastExport(page))?.detail).toEqual({ kind: 'exitsPdf', rows: 3 });
    expect((await lastExport(page))!.actorEmail).toBe(USERS.admin.email);
    await page.goto('/yonetim/denetim');
    await expect(page.locator('main table').getByText('Rapor indirildi', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Rapor · Çıkış planı PDF raporu · 3 kişi').first()).toBeVisible();
  });

  test('tek senaryoya daraltınca dosya adında senaryonun sade adı', async ({ page }) => {
    await page.goto('/cikislar');
    const [a, b] = await activePeople(page, 2);
    await scenario(page, 'Şubat İşten Çıkış / Öneri', [a!]);
    await scenario(page, 'Diğer', [b!]);
    await page.reload();
    await page.getByLabel('Senaryo', { exact: true }).selectOption({ label: 'Şubat İşten Çıkış / Öneri · 1 kişi' });
    await expect(page.locator('.exit-card')).toHaveCount(1);
    const { dl } = await download(page);
    expect(dl.suggestedFilename()).toBe(`cikis-plani-subat-isten-cikis-oneri-${today()}.pdf`);
  });

  test('indirilen PDF en az 3 sayfa (/Type /Page sayımı) ve 1 MB\'tan küçük', async ({ page }) => {
    await page.goto('/cikislar');
    await scenario(page, 'E2E rapor boyut', await activePeople(page, 8));
    await page.reload();
    const { bytes } = await download(page);
    expect(pageCount(bytes)).toBeGreaterThanOrEqual(3);
    expect(bytes.length).toBeLessThan(1_000_000);
  });

  test('üretim sürerken düğme meşgul ve ilerleme metni okunur; bitince yeniden etkin', async ({ page }) => {
    await page.goto('/cikislar');
    await scenario(page, 'E2E rapor meşgul', await activePeople(page, 2));
    await page.reload();
    // yazı tipi isteğini bekleterek üretimi uzat
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route('**/*.ttf', async (route) => { await gate; await route.continue(); });
    const dlP = page.waitForEvent('download');
    await button(page).click();
    const busy = page.getByRole('button', { name: 'PDF hazırlanıyor…' });
    await expect(busy).toBeDisabled();
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'PDF hazırlanıyor…' })).toHaveCount(1);
    release();
    await dlP;
    await expect(page.getByRole('button', { name: BUTTON })).toBeEnabled();
    await expect(page.getByRole('button', { name: BUTTON })).not.toHaveAttribute('aria-busy');
  });

  test('haklar yüklenirken düğme pasif (rapor "yüklenemedi" demesin); gelince etkin', async ({ page }) => {
    await page.goto('/cikislar');
    await scenario(page, 'E2E rapor bekleme', await activePeople(page, 1));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route('**/api/exit-params**', async (route) => { await gate; await route.continue(); });
    await page.reload();
    await expect(page.locator('.exit-card')).toHaveCount(1);
    await expect(page.getByRole('button', { name: BUTTON })).toBeDisabled();
    release();
    await expect(page.getByRole('button', { name: BUTTON })).toBeEnabled();
  });

  test.describe('kullanıcı', () => {
    test.use({ role: 'user' });
    test('kullanıcı rolü de indirir; denetim satırının aktörü kullanıcı', async ({ page, playwright, authFile }) => {
      await page.goto('/cikislar');
      const admin = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const csrf = ((await (await admin.get('/api/auth/me')).json()) as { csrf: string }).csrf;
      const h = { origin: BASE, 'x-csrf-token': csrf };
      const [a] = await activePeople(page, 1);
      const sc = (await (await admin.post('/api/scenarios', { data: { name: 'E2E rapor kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: h })).json()) as { id: string; revision: number };
      expect((await admin.post(`/api/scenarios/${sc.id}/ops`, { data: { revision: sc.revision, body: { kind: 'setCostZero', personId: a, on: true } }, headers: h })).status()).toBe(201);
      await page.reload();
      const { bytes } = await download(page);
      expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      await expect(page.locator('.exits-report__note')).toHaveCount(1);
      await expect(page.getByText('Rapor indirildi; indirme kaydı yazılamadı.')).toHaveCount(0);
      await expect.poll(async () => {
        const r = await admin.get('/api/audit?action=report.export&limit=1');
        const it = ((await r.json()) as { items: { actorEmail: string | null }[] }).items[0];
        return it?.actorEmail ?? null;
      }).toBe(USERS.user.email);
      await admin.dispose();
    });
  });
});
