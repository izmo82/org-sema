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
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await barAction(page, info, 'Yeni kişi (işe giriş)');
  dlg = page.locator('dialog[open]');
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
