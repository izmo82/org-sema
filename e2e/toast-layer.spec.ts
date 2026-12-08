// Bildirim katmanı kalıcı iletişim kutusunun üstündedir (Task 17 fix round 2 Z7; envanter admin-1280-ise-giris-hastane-
// eklendi-geri-donus: "…si eklendi." bildirimi açılan kutunun perdesi altında kalıyordu). Bildirim görünürken kutu açılır:
// bildirimin ekrandaki görüntüsü kutu açılmadan önceki ile piksel piksel aynıdır (perde ya da kutu örtmez). Kalıcı kutu
// açıkken sayfanın geri kalanı etkisiz (inert) olduğundan isabet testi (elementFromPoint) burada kullanılamaz.
import { expect, isPhone, press, seedEach, test } from './support/fixtures.ts';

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
