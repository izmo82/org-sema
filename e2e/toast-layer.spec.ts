// Bildirim katmanı kalıcı iletişim kutusunun üstündedir (Task 17 fix round 2 Z7; envanter admin-1280-ise-giris-hastane-
// eklendi-geri-donus: "…si eklendi." bildirimi açılan kutunun perdesi altında kalıyordu). Bildirim görünürken kutu açılır:
// bildirimin ekrandaki görüntüsü kutu açılmadan önceki ile piksel piksel aynıdır (perde ya da kutu örtmez). Kalıcı kutu
// açıkken sayfanın geri kalanı etkisiz (inert) olduğundan isabet testi (elementFromPoint) burada kullanılamaz.
import type { Locator, Page, TestInfo } from '@playwright/test';
import { query } from './support/db.ts';
import { expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';

test.describe('bildirim kalıcı kutunun üstünde', () => {
  seedEach('large');

  test('hastane eklenince bildirim; hemen ardından açılan kutu bildirimi örtmez', async ({ page }, info) => {
    test.skip(isPhone(info), 'telefonda "Hastane ekle" menüde; katman kuralı aynı (üst katman), 1280 ve 768 yeter');
    await page.goto('/hastaneler');
    await page.locator('.hosp-col').first().waitFor();
    const add = page.getByRole('button', { name: 'Hastane ekle' }).first();
    await press(page, info, add);
    let dlg = page.locator('dialog[open]');
    await dlg.getByLabel('Ad', { exact: true }).fill('Katman Hastanesi');
    await dlg.getByLabel('Kısa ad', { exact: true }).fill('KAT');
    await press(page, info, dlg.getByRole('button', { name: 'Hastaneyi ekle' }));
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const toast = page.locator('.toast').filter({ hasText: 'Katman Hastanesi eklendi.' });
    await expect(toast).toBeVisible();
    await page.waitForTimeout(500); // giriş yayı biter
    // köşeler dışarıda: yuvarlak köşelerin dışındaki sayfa pikselleri perdeyle değişir, kıyas bildirimin iç alanında
    const b = (await toast.boundingBox())!;
    const box = { x: b.x + 10, y: b.y + 4, width: b.width - 20, height: b.height - 8 };
    const before = await page.screenshot({ clip: box, animations: 'disabled' });
    await press(page, info, add);
    dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Hastane ekle' })).toBeVisible();
    await page.waitForTimeout(500); // kutu ve perde yayı biter
    await expect(toast).toBeVisible();
    const after = await page.screenshot({ clip: box, animations: 'disabled' });
    expect(before.equals(after), 'kutu açıkken bildirim aynı görünür (perde ya da kutu örtmez)').toBe(true);
  });
});

// Task 17 fix round 3 N1: kalıcı kutu açıkken bildirim kutunun üstüne çizilip etkisiz kalıyordu (envanter admin-*-ise-giris-
// hastane-eklendi-geri-donus): işe giriş kutusunun birincil düğmesini örtüyor, × perdeye düşüp kutuyu kapatıyor, gövdeye
// dokunuş alttaki düğmeye geçiyordu. Kural: kutu açıkken bildirim kutunun kutusuyla kesişmez, × (işaretçi ve klavye) çalışır,
// bildirime dokunuş alttaki bir denetime ya da perdeye ulaşmaz.
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box): Box | null => {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width), btm = Math.min(a.y + a.height, b.y + b.height);
  return r > x && btm > y ? { x, y, width: r - x, height: btm - y } : null;
};

async function barAction(page: Page, info: TestInfo, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('button', { name: 'İşlemler', exact: true });
  await expect(btn.first().or(menu).first()).toBeVisible();
  if (await btn.first().isVisible()) { await press(page, info, btn.first()); return; }
  await press(page, info, menu);
  await press(page, info, page.getByRole('menuitem', { name }));
}

/** Envanterdeki durum: hastane yokken işe giriş → "Hastane ekle" → geri dönüş; "…eklendi." bildirimi açıkken işe giriş kutusu. */
async function hireWithToast(page: Page, info: TestInfo): Promise<{ dlg: Locator; toast: Locator }> {
  for (const sql of ['delete from scenario_ops', 'delete from scenarios', 'delete from people', 'delete from hospitals', 'update org_meta set version = version + 1']) await query(sql);
  await page.goto('/liste');
  await page.locator('main').first().waitFor();
  await barAction(page, info, 'Yeni kişi (işe giriş)');
  let dlg = page.locator('dialog[open]');
  await press(page, info, dlg.getByRole('button', { name: 'Hastane ekle' }));
  dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('heading', { name: 'Hastane ekle' })).toBeVisible();
  await dlg.getByLabel('Ad', { exact: true }).fill('Katman Hastanesi');
  await dlg.getByLabel('Kısa ad', { exact: true }).fill('KAT');
  await press(page, info, dlg.getByRole('button', { name: 'Hastaneyi ekle' }));
  const toast = page.locator('.toast').filter({ hasText: 'Katman Hastanesi eklendi.' });
  await expect(toast).toBeVisible();
  // Final fix wave Z-C1 (eski adım değişti, gerekçe): hastane eklenince işe giriş kutusu artık kendiliğinden geri gelir;
  // eskiden kutu kapanır, işe giriş elle yeniden açılırdı. Sınanan durum aynı: bildirim açıkken açık işe giriş kutusu.
  dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' })).toBeVisible();
  await expect(dlg.getByLabel('Kadro hastanesi', { exact: true })).toContainText('Katman Hastanesi');
  await page.waitForTimeout(500); // kutu yayı biter
  await expect(toast).toBeVisible();
  return { dlg, toast };
}

async function tapAt(page: Page, info: TestInfo, x: number, y: number): Promise<void> {
  if (isTouch(info)) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
}

test.describe('kalıcı kutu açıkken bildirim (N1)', () => {
  seedEach('small');

  test('bildirim açık kutunun kutusuyla kesişmez', async ({ page }, info) => {
    const { dlg, toast } = await hireWithToast(page, info);
    const d = (await dlg.boundingBox())!;
    const b = (await toast.boundingBox())!;
    expect(overlap(d, b), `bildirim ${JSON.stringify(b)} kutu ${JSON.stringify(d)} ile kesişmez`).toBeNull();
    const vp = page.viewportSize()!;
    expect(b.y >= 0 && b.y + b.height <= vp.height && b.x >= 0 && b.x + b.width <= vp.width, 'bildirim ekranda').toBe(true);
    await expect(dlg.getByRole('button', { name: 'İşe girişi kaydet' })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Vazgeç' })).toBeVisible();
  });

  test('× bildirimi kapatır; kutu ve yazılanlar yerinde', async ({ page }, info) => {
    const { dlg, toast } = await hireWithToast(page, info);
    await dlg.getByLabel('Ad', { exact: true }).fill('Deneme');
    const x = (await toast.getByRole('button', { name: 'Bildirimi kapat' }).boundingBox())!;
    const p = { x: x.x + x.width / 2, y: x.y + x.height / 2 };
    // bildirim kendiliğinden de kapanır (4 sn): önce dokunuşun ×'e düştüğü, sonra hemen kapandığı sınanır
    const onX = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null, p);
    expect(onX, 'dokunuş × düğmesine düşer').toBe('Bildirimi kapat');
    await tapAt(page, info, p.x, p.y);
    await expect(toast).toHaveCount(0, { timeout: 1000 });
    await expect(page.locator('dialog[open]'), 'kutu açık kalır').toHaveCount(1);
    await expect(dlg.getByLabel('Ad', { exact: true })).toHaveValue('Deneme');
  });

  test('× klavyeyle de kapatır', async ({ page }, info) => {
    const { dlg, toast } = await hireWithToast(page, info);
    const x = toast.getByRole('button', { name: 'Bildirimi kapat' });
    await x.focus();
    await expect(x, 'kutu açıkken × odaklanabilir').toBeFocused({ timeout: 1000 });
    await page.keyboard.press('Enter');
    await expect(toast).toHaveCount(0, { timeout: 1000 });
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' })).toBeVisible();
  });

  test('bildirime dokunuş alttaki denetime ya da perdeye geçmez', async ({ page }, info) => {
    const { dlg, toast } = await hireWithToast(page, info);
    await dlg.getByLabel('Ad', { exact: true }).fill('Deneme');
    const b = (await toast.locator('.toast__text').boundingBox())!;
    const save = (await dlg.getByRole('button', { name: 'İşe girişi kaydet' }).boundingBox())!;
    // bildirim birincil düğmeyi örtüyorsa örtülen yere, örtmüyorsa metnin ortasına
    const o = overlap(b, save) ?? b;
    const p = { x: o.x + o.width / 2, y: o.y + o.height / 2 };
    const onToast = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.toast')), p);
    expect(onToast, 'dokunuş bildirimin kendisine düşer').toBe(true);
    await tapAt(page, info, p.x, p.y);
    await page.waitForTimeout(300);
    await expect(page.locator('dialog[open]'), 'kutu açık kalır').toHaveCount(1);
    await expect(dlg.getByLabel('Ad', { exact: true })).toHaveValue('Deneme');
    await expect(dlg.locator('[aria-invalid="true"]'), 'kaydet basılmadı (doğrulama uyarısı yok)').toHaveCount(0);
    expect((await query<{ n: string }>('select count(*)::text as n from people'))[0]?.n, 'kişi yazılmadı').toBe('0');
  });
});

// Task 17 fix round 3 Z12: yeni bildirim gelince yığın yeniden en üste alınırken odaktaki × odağını <body>'ye kaybediyordu.
test.describe('yeni bildirim odağı korur (Z12)', () => {
  seedEach('large');

  test('odak bir bildirimin × düğmesindeyken yeni bildirim gelir; odak yerinde kalır', async ({ page }, info) => {
    test.skip(isTouch(info), 'klavye odağı; masaüstü 1280');
    await page.goto('/liste');
    const exp = page.getByRole('button', { name: /^Excel'e aktar/ }).first();
    await expect(exp).toBeVisible();
    await Promise.all([page.waitForEvent('download'), exp.click()]);
    const first = page.locator('.toast').first();
    await expect(first).toBeVisible();
    const x = first.getByRole('button', { name: 'Bildirimi kapat' });
    await x.focus();
    await expect(x).toBeFocused();
    // ikinci bildirim odağı taşımadan (programla tıklama)
    await Promise.all([page.waitForEvent('download'), page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((e) => e.textContent?.startsWith("Excel'e aktar"));
      b?.click();
    })]);
    await expect(page.locator('.toast')).toHaveCount(2);
    await expect(x, 'odak ilk bildirimin × düğmesinde kalır').toBeFocused();
  });
});

// Final fix wave F-T1 (Task 17 toast M1 + M2): kutunun bildirim şeridi payı (--toast-reserve) (1) yığın boşalınca ya da
// yığın başka kutuya taşınınca kalmaz; (2) üstten sınırlıdır (en çok 25dvh): kısa yatay ekranda üç bildirim varken de
// açılan kutunun başlığı ve eylemleri kutunun içinde, ekranda ve bütün görünür (yalnız gövde kayar).
test.describe('bildirim şeridi payı (F-T1)', () => {
  seedEach('large');

  const reserve = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--toast-reserve').trim());

  async function exportToast(page: Page): Promise<void> {
    const exp = page.getByRole('button', { name: /^Excel'e aktar/ }).first();
    await expect(exp).toBeVisible();
    await Promise.all([page.waitForEvent('download'), exp.click()]);
  }

  test('son bildirim kapanırken kutu açılırsa pay kalmaz; sonraki kutular tam boyda', async ({ page }, info) => {
    test.skip(isTouch(info), 'masaüstü 1280: zamanlama aynı motor kuralı');
    await page.goto('/liste');
    await exportToast(page);
    const toast = page.locator('.toast').first();
    await expect(toast).toBeVisible();
    await page.waitForTimeout(400); // giriş yayı biter, pay ölçülür
    expect(await reserve(page), 'bildirim varken pay ayarlı').not.toBe('');
    // aynı işlemede: bildirimi kapat (çıkış yayı ~160 ms) ve hemen işe giriş kutusunu aç (yığın kutuya taşınır)
    await page.evaluate(() => {
      document.querySelector<HTMLButtonElement>('.toast button[aria-label="Bildirimi kapat"]')!.click();
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Yeni kişi (işe giriş)')!.click();
    });
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' })).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator('.toast')).toHaveCount(0);
    expect(await reserve(page), 'bildirim kalmadı: pay kaldırılır').toBe('');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(await reserve(page), 'kutu kapandıktan sonra da pay yok').toBe('');
  });

  test('kısa yatay ekranda üç bildirim: açılan kutunun başlığı ve eylemleri kutuda ve ekranda', async ({ page }, info) => {
    test.skip(isTouch(info), 'masaüstü projelerde 812×375 görünüm alanıyla');
    await page.setViewportSize({ width: 812, height: 375 });
    await page.goto('/liste');
    for (let i = 0; i < 3; i++) await exportToast(page);
    await expect(page.locator('.toast')).toHaveCount(3);
    await barAction(page, info, 'Yeni kişi (işe giriş)');
    const dlg = page.locator('dialog[open]');
    await page.waitForTimeout(500); // kutu yayı biter
    await expect(page.locator('.toast')).toHaveCount(3);
    const box = (await dlg.boundingBox())!;
    const parts = [
      ['başlık', dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' })],
      ['Vazgeç', dlg.getByRole('button', { name: 'Vazgeç' })],
      ['İşe girişi kaydet', dlg.getByRole('button', { name: 'İşe girişi kaydet' })],
    ] as const;
    for (const [name, l] of parts) {
      const b = await l.boundingBox();
      expect(b, `${name} çizildi`).not.toBeNull();
      const inside = b!.y >= box.y - 0.5 && b!.y + b!.height <= box.y + box.height + 0.5 && b!.y >= -0.5 && b!.y + b!.height <= 375.5;
      expect(inside, `${name} kutunun içinde ve ekranda (kesilmez)`).toBe(true);
    }
    const fit = await dlg.evaluate((d) => {
      const head = d.querySelector('.dialog__head')!.getBoundingClientRect().height;
      const act = d.querySelector('.dialog__actions')!.getBoundingClientRect().height;
      return d.getBoundingClientRect().height + 0.5 >= head + act;
    });
    expect(fit, 'kutu başlık + eylemler kadar yüksek').toBe(true);
  });
});
