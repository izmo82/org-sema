// Ekran parçasının yüklenme durumları (Task 17 fix round 1, R6). Ekranlar ayrı parçalarda (App.tsx `page()`): parça
// gecikirse ana alanda "Yükleniyor…", ray ve başlık yerinde; parça yüklenemezse ana alanda ağ hatası ve "Yeniden dene",
// tıklanınca sayfa yüklenir. Yükleniyor/hata bloğu ana alanın içinde tam ekran yüksekliği kullanmaz (kod incelemesi M8).
// Ekran görüntüleri yalnız ENVANTER=1 ile (docs/evidence/envanter/admin-<genişlik>-38/39-*.png).
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, Route, TestInfo } from '@playwright/test';
import { openChart } from './support/chart.ts';
import { ROOT } from './support/env.ts';
import { expect, isPhone, press, seedOnce, test } from './support/fixtures.ts';

const OUT = join(ROOT, 'docs/evidence/envanter');
async function capture(page: Page, info: TestInfo, name: string): Promise<void> {
  if (process.env.ENVANTER !== '1') return;
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `admin-${info.project.use.viewport?.width ?? 1280}-${name}.png`) });
}

/** Liste ekranının parçası (geliştirme sunucusunda kaynak modül; derlenmiş pakette ListPage-*.js). */
const LIST_CHUNK = /\/src\/pages\/ListPage\.tsx(\?|$)|\/assets\/ListPage-[^/]+\.js$/;

/** Raydaki "Liste" girişi (telefonda raydaki sekme). */
async function goList(page: Page, info: TestInfo): Promise<void> {
  await press(page, info, page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('link', { name: 'Liste' }));
}

/** Ana alandaki blok ana alanın içinde ve tam ekran yüksekliğinde değil; ray ve başlık görünür. */
async function shellIntact(page: Page): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Ana gezinme' })).toBeVisible();
  await expect(page.locator('header.title-block')).toBeVisible();
  const box = await page.locator('main#main .boot').boundingBox();
  const vh = page.viewportSize()!.height;
  expect(box, 'blok ana alanda').toBeTruthy();
  expect(box!.height, 'blok tam ekran yüksekliğinde değil').toBeLessThan(vh * 0.6);
}

test.describe('ekran parçası yükleme durumları', () => {
  seedOnce('small');

  test('parça gecikirse ana alanda "Yükleniyor…", ray ve başlık yerinde; sonra ekran gelir', async ({ page }, info) => {
    await openChart(page);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(LIST_CHUNK, async (route: Route) => { await gate; await route.continue(); });
    await goList(page, info);
    const loading = page.locator('main#main').getByRole('status').filter({ hasText: 'Yükleniyor…' });
    await expect(loading).toBeVisible();
    await shellIntact(page);
    await page.waitForTimeout(400);
    await capture(page, info, '38-ekran-yukleniyor');
    release();
    await expect(page.getByRole('heading', { name: 'Personel listesi' })).toBeVisible();
    await expect(loading).toHaveCount(0);
    await page.unroute(LIST_CHUNK);
  });

  test('parça yüklenemezse ağ hatası ve "Yeniden dene"; tıklayınca ekran yüklenir', async ({ page }, info) => {
    await openChart(page);
    await page.route(LIST_CHUNK, (route) => route.abort('internetdisconnected'));
    await goList(page, info);
    const main = page.locator('main#main');
    await expect(main.getByRole('alert')).toHaveText('Sunucuya ulaşılamadı. Bağlantınızı denetleyip yeniden deneyin.');
    const retry = main.getByRole('button', { name: 'Yeniden dene' });
    await expect(retry).toBeVisible();
    await shellIntact(page);
    await capture(page, info, '39-ekran-yuklenemedi-yeniden-dene');
    await page.unroute(LIST_CHUNK);
    await press(page, info, retry);
    await expect(page).toHaveURL(/\/liste$/);
    await expect(page.getByRole('heading', { name: 'Personel listesi' })).toBeVisible();
    if (isPhone(info)) await expect(page.getByRole('navigation', { name: 'Ana gezinme' })).toBeVisible();
  });
});
