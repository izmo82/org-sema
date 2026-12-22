// Elle dağıtım (2026-12-22): özet şeridinde "Dağıtılan · {dağıtıcı}" hücresi; yönetici taslakta payları düzenler,
// "Manuel dağıtım uygulandı" etiketi başlıkta görünür; otomatiğe dönüş; onaydan sonra canlıda ve Bütçe'de etiket;
// okuyucu rolü yalnız salt okunur ayrıntıyı görür.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, seedEach, test } from './support/fixtures.ts';
import { openChanges } from './support/scenario.ts';

const CELL = 'Dağıtılan · Genel Müdürlük';
const BADGE = 'Manuel dağıtım uygulandı';
const cell = (page: Page) => page.locator('.split-cell').filter({ hasText: CELL });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Genel Müdürlük: dağıtım payları' });
const share = (page: Page, name: string) => dialog(page).getByRole('textbox', { name: `${name} payı`, exact: true });

async function newScenario(page: Page): Promise<string> {
  if (!page.url().startsWith(BASE)) await page.goto('/');
  return (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'Elle dağıtım', raisePct: 0, paramsYear: 2026 })).body.id;
}
async function openHospitals(page: Page, id?: string) {
  await page.goto(id ? `/hastaneler?senaryo=${id}` : '/hastaneler');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test.describe('elle dağıtım', () => {
  seedEach('large');

  test('yönetici: düzenle → eksik uyarısı → kaydet → etiket ve değişiklik; otomatiğe dön; axe', async ({ page }) => {
    const id = await newScenario(page);
    await openHospitals(page, id);
    await expect(cell(page)).toBeVisible();
    const before = (await cell(page).locator('.split-cell__shares').textContent()) ?? '';
    await expect(page.getByRole('button', { name: BADGE })).toHaveCount(0);

    await cell(page).getByRole('button', { name: 'Düzenle' }).click();
    await expect(dialog(page)).toBeVisible();
    await share(page, 'Merkez Hastanesi').fill('40');
    await share(page, 'Kuzey Tıp Merkezi').fill('30');
    await share(page, 'Güney Hastanesi').fill('20');
    await expect(dialog(page).getByRole('status')).toContainText('eksik');
    await expect(dialog(page).getByRole('button', { name: 'Kaydet' })).toBeDisabled();
    await share(page, 'Güney Hastanesi').fill('30');
    await expect(dialog(page).getByRole('status')).toContainText('Toplam %100');
    const axe = await new AxeBuilder({ page }).include('dialog[open]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
    await dialog(page).getByRole('button', { name: 'Kaydet' }).click();
    await expect(dialog(page)).toHaveCount(0);

    await expect(page.getByRole('button', { name: BADGE })).toBeVisible();
    await expect(cell(page).locator('.split-cell__shares')).toHaveText(/MRK\s*%40.*KZY\s*%30.*GNY\s*%30/s);
    await openChanges(page, test.info());
    await expect(page.getByText('Manuel dağıtım: Genel Müdürlük')).toBeVisible();

    // Maliyet dağıtımı ve hastane özeti ekranlarında da etiket
    await page.goto(`/dagitim?senaryo=${id}`);
    await expect(page.getByRole('button', { name: BADGE })).toBeVisible();
    await page.goto(`/hastane-ozeti?senaryo=${id}`);
    await expect(page.getByRole('button', { name: BADGE })).toBeVisible();
    await expect(page.getByText(/Manuel dağıtım uygulandı: Genel Müdürlük kadrosundaki tutarlar/)).toBeVisible();

    // Otomatiğe dön: etiket kalkar, paylar eski haline döner
    await openHospitals(page, id);
    await cell(page).getByRole('button', { name: 'Düzenle' }).click();
    await dialog(page).getByRole('button', { name: 'Otomatiğe dön' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: BADGE })).toHaveCount(0);
    await expect(cell(page).locator('.split-cell__shares')).toHaveText(before);
  });

  test('onaydan sonra canlıda etiket ve salt okunur ayrıntı; Bütçe başlığında etiket; şerit yatay taşmaz', async ({ page }) => {
    const id = await newScenario(page);
    const o = (await api<{ hospitals: { id: string; code: string }[] }>(page, 'GET', '/api/org')).body;
    const h = (code: string) => o.hospitals.find((x) => x.code === code)!.id;
    const add = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${id}/ops`, {
      body: { kind: 'setManualSplit', hospitalId: h('GM'), split: [{ hospitalId: h('MRK'), bp: 10000 }] }, revision: 0,
    });
    expect(add.status).toBe(201);
    expect((await api(page, 'POST', `/api/scenarios/${id}/approve`, { revision: add.body.revision })).status).toBe(200);

    await openHospitals(page);
    const badge = page.getByRole('button', { name: BADGE });
    await expect(badge).toBeVisible();
    await badge.focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
    const first = dialog(page).getByRole('row', { name: /Merkez Hastanesi.*%100/ });
    await expect(first).toBeVisible();
    // İlk satır başlığın altında kalmaz (genel .table th yapışkan top: 56px, pencere gövdesinde satırı örtüyordu; yürüyüş 2026-12-22)
    expect(await first.evaluate((row) => {
      const r = row.getBoundingClientRect();
      return row.contains(document.elementFromPoint(r.left + 20, r.top + r.height / 2));
    })).toBe(true);
    await dialog(page).getByRole('button', { name: 'Kapat' }).last().click();
    await expect(dialog(page)).toBeHidden();
    await expect(badge).toBeFocused();

    await page.goto('/butce');
    await expect(page.locator('.budget-head').getByRole('button', { name: BADGE })).toBeVisible();

    // Senaryoda şerit: 1100 px ve tablet genişliğinde sayfa yatay taşmaz
    const id2 = await newScenario(page);
    for (const width of [1100, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await openHospitals(page, id2);
      await expect(cell(page)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('elle dağıtım: okuyucu', () => {
  seedEach('large');
  test.use({ role: 'user' });

  test('user: hücrede "Düzenle" yok, "Ayrıntı" salt okunur', async ({ page, browser, authFile }) => {
    const ctx = await browser.newContext({ baseURL: BASE, storageState: await authFile('admin') });
    const adminPage = await ctx.newPage();
    await adminPage.goto('/');
    const id = await newScenario(adminPage);
    await ctx.close();

    await openHospitals(page, id);
    await expect(cell(page)).toBeVisible();
    await expect(cell(page).getByRole('button', { name: 'Düzenle' })).toHaveCount(0);
    // Klavyeyle açılır (Safari fare tıklamasında düğmeye odak vermez; odak dönüşü klavye kullanıcısı için)
    await cell(page).getByRole('button', { name: 'Ayrıntı' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
    // Kapanınca odak açan düğmeye döner (son inceleme)
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(cell(page).getByRole('button', { name: 'Ayrıntı' })).toBeFocused();
  });
});
