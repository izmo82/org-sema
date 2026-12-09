// Tam ekran çalışma (docs/superpowers/specs/2026-12-09-tam-ekran-design.md): beş çalışma ekranında "Tam ekran"
// düğmesi; gereksiz alanlar gizlenir, komutlar kalır; Esc ve "Tam ekrandan çık" ile çıkılır; tercih hatırlanır.
import type { Page, TestInfo } from '@playwright/test';
import { announcement, settle, showCard } from './support/chart.ts';
import { api, engine, expect, isPhone, press, seedOnce, test } from './support/fixtures.ts';
import { fullName, org } from './support/scenario.ts';

const WORK = ['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim'];
const shell = (page: Page) => page.locator('.shell');
const toggle = (page: Page) => page.locator('.fullscreen-toggle');

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.title-block')).toBeVisible();
}
async function enter(page: Page, info: TestInfo) {
  await expect(toggle(page)).toHaveAccessibleName('Tam ekran');
  await press(page, info, toggle(page));
  await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
}
async function newScenario(page: Page, name: string): Promise<string> {
  return (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body.id;
}

test.describe('tam ekran: giriş, çıkış, Esc, hatırlama', () => {
  seedOnce('small');

  test('Tam ekran düğmesi yalnız çalışma ekranlarında', async ({ page }) => {
    for (const p of WORK) {
      await open(page, p);
      await expect(toggle(page), p).toBeVisible();
      await expect(toggle(page), p).toHaveAccessibleName('Tam ekran');
    }
    for (const p of ['/senaryolar', '/yonetim/parametreler']) {
      await open(page, p);
      await expect(toggle(page), p).toHaveCount(0);
    }
  });

  test('giriş ve çıkış aynı düğmeyle; odak düğmede kalır', async ({ page }, info) => {
    await open(page, '/liste');
    await enter(page, info);
    await expect(toggle(page)).toHaveAccessibleName('Tam ekrandan çık');
    await press(page, info, toggle(page));
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    // klavyeyle: aynı düğme kalır, odak kaybolmaz (WebKit fareyle tıklanan düğmeye odak vermez; bu yüzden klavye)
    await toggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await expect(toggle(page)).toBeFocused();
    await expect(toggle(page)).toHaveAccessibleName('Tam ekrandan çık');
    await page.keyboard.press('Enter');
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await expect(toggle(page)).toHaveAccessibleName('Tam ekran');
  });

  test('Esc tam ekrandan çıkar (beş ekran)', async ({ page }, info) => {
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await page.locator('#main').focus();
      await page.keyboard.press('Escape');
      await expect(shell(page), p).not.toHaveAttribute('data-fullscreen');
    }
  });

  test('Esc açık menüyü kapatır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/liste');
    await enter(page, info);
    if (isPhone(info)) {
      await press(page, info, page.getByRole('button', { name: 'İşlemler' }));
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toBeHidden();
    } else {
      // klavyeyle açılır (WebKit fareyle tıklanan düğmeye odak vermez; Esc o zaman menüye hiç ulaşmaz — tam ekrandan önce de böyle)
      const btn = page.locator('.filter-menu__button').first();
      await btn.focus();
      await page.keyboard.press('Enter');
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
    }
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc bilgi kartını kapatır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/sema');
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await enter(page, info);
    await settle(page);
    const node = page.locator('.chart .node').first();
    const card = page.locator('.hovercard--node');
    if (!(await card.isVisible())) await showCard(page, info, node);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc yazı alanında çıkmaz', async ({ page }, info) => {
    await open(page, '/hastane-ozeti');
    await enter(page, info);
    const box = page.getByRole('searchbox', { name: 'Ad ara' });
    await box.fill('xyz');
    await box.press('Escape');
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc yüzde taslağını geri alır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E tam ekran taslak');
    await open(page, `/hastane-ozeti?senaryo=${id}`);
    await enter(page, info);
    await page.getByRole('searchbox', { name: 'Ad ara' }).fill(fullName(p));
    const input = page.getByRole('textbox', { name: `${fullName(p)}, ${own.name} yüzdesi`, exact: true });
    await input.scrollIntoViewIfNeeded();
    await input.fill('95');
    await input.press('Escape');
    await expect(input).toHaveValue('100');
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc klavye sürüklemesini iptal eder, tam ekran sürer', async ({ page }, info) => {
    test.skip(isPhone(info), 'telefonda şema yalnız okunur (sürükleme yok)');
    await open(page, '/sema');
    const id = await newScenario(page, 'E2E tam ekran sürükleme');
    await open(page, `/sema?senaryo=${id}`);
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await enter(page, info);
    await settle(page);
    const node = page.locator('.chart .node[data-node-id^="per:"]').first();
    await node.focus();
    // bilgi kartında Esc ayrı testte; burada yalnız sürükleme iptali
    await page.keyboard.press('Space');
    await expect.poll(() => announcement(page)).toContain('kaldırıldı');
    await page.keyboard.press('Escape');
    await expect.poll(() => announcement(page)).not.toContain('kaldırıldı');
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('yenilemede ve ekran geçişinde hatırlanır', async ({ page }, info) => {
    await open(page, '/hastaneler');
    await enter(page, info);
    expect(await page.evaluate(() => localStorage.getItem('orgSema.tamEkran'))).toBe('1');
    await page.reload();
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await open(page, '/senaryolar');
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await expect(page.locator('.rail')).toBeVisible();
    await open(page, '/liste');
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await press(page, info, toggle(page));
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    expect(await page.evaluate(() => localStorage.getItem('orgSema.tamEkran'))).toBe('0');
  });

  test('Keyboard Lock yoksa tarayıcı tam ekranı istenmez, uygulama içi tam ekran açılır', async ({ page }, info) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'keyboard', { value: undefined, configurable: true }); });
    await open(page, '/liste');
    await enter(page, info);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  });

  test('tarayıcı tam ekranından çıkış uygulamayı da çıkarır', async ({ page }, info) => {
    test.skip(engine(info) !== 'chromium', 'Fullscreen API denetimi yalnız Chromium');
    await open(page, '/liste');
    await enter(page, info);
    const browserFs = await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null), { timeout: 2000 }).toBe(true).then(() => true, () => false);
    if (!browserFs) {
      info.annotations.push({ type: 'tarayıcı tam ekranı', description: 'headless tarayıcı tam ekranı vermedi; yalnız uygulama içi kip doğrulandı' });
      await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
      return;
    }
    await page.evaluate(() => document.exitFullscreen());
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
  });
});

test.describe('tam ekran: kullanıcı rolü', () => {
  seedOnce('small');
  test.use({ role: 'user' });

  test('düğme görünür; giriş ve çıkış aynı', async ({ page }, info) => {
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await press(page, info, toggle(page));
      await expect(shell(page), p).not.toHaveAttribute('data-fullscreen');
    }
  });
});
