// Sessiz odak (Task 17 fix round 1, R1): koddan taşınan odak (iletişim kutusu kapanınca, yeni düğüme gidiş) bilgi
// kartını açmaz. Odak halkası yeni düğümde kalır; kart yalnız kullanıcının kendi klavye hareketiyle (Tab, oklar) hemen,
// üzerine gelmeyle 120 ms sonra ya da dokunuşla açılır. Telefonda (≤720) fark şeridi ve komut satırı örtülmez.
import { openChart, settle } from './support/chart.ts';
import { expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';
import { changesCount, closeChanges, createScenario, scenarioCommand } from './support/scenario.ts';

/** Görünür bilgi kartı (role=tooltip) sayısı. */
const visibleTooltips = (page: import('@playwright/test').Page) => page.locator('[role="tooltip"]:visible').count();

test.describe('sessiz odak: senaryoya kişi ekleyince bilgi kartı kendiliğinden açılmaz', () => {
  seedEach('small');

  test('Senaryoya ekle → odak yeni kişide, kart kapalı, şerit ve Onayla görünür; ok tuşu kartı hemen açar', async ({ page }, info) => {
    await openChart(page);
    await createScenario(page, info, 'E2E sessiz odak');
    await closeChanges(page, info);

    await scenarioCommand(page, info, 'Kişi ekle');
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Senaryoya kişi ekle');
    await dlg.getByLabel('Ad', { exact: true }).fill('Odak');
    await dlg.getByLabel('Soyad', { exact: true }).fill('Denemesi');
    await dlg.getByLabel('Unvan', { exact: true }).fill('Uzman');
    await dlg.getByLabel('Sicil no', { exact: true }).fill('ODK-0001');
    await dlg.getByLabel('İşe başlama', { exact: true }).fill('01.03.2026');
    await press(page, info, dlg.getByRole('radio', { name: 'Net bordrolu' }));
    await dlg.getByLabel('Aylık net ücret', { exact: true }).fill('40.000,00');
    // masaüstünde klavyeyle gönderilir: imleç şemanın üstünde kalırsa üzerine gelme kartı haklı olarak açar; burada yalnız
    // koddan gelen odak sınanır (dokunmatikte dokunuş)
    const add = dlg.getByRole('button', { name: 'Senaryoya ekle' });
    if (isTouch(info)) await add.tap(); else { await add.focus(); await page.keyboard.press('Enter'); }
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');

    // Odak yeni kişinin düğümünde (halka korunur)
    await expect.poll(() => page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a?.dataset.nodeId?.startsWith('per:') ? (a.getAttribute('aria-label') ?? '').split(',')[0] : null;
    }), { timeout: 10_000 }).toBe('Odak Denemesi');
    // kamera oturur; kart açılacak olsaydı bu sürede açılırdı (yay + 120 ms gecikme)
    await settle(page, 800);
    expect(await visibleTooltips(page), 'koddan gelen odak bilgi kartı açmamalı').toBe(0);
    await page.waitForTimeout(600);
    expect(await visibleTooltips(page), 'bekledikten sonra da kart kapalı').toBe(0);

    // Fark şeridi ve Onayla ekranda (telefonda örtülmez)
    await expect(page.getByRole('region', { name: 'Senaryo farkı' })).toBeInViewport();
    await expect(page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla', exact: true })).toBeInViewport();
    if (isPhone(info)) {
      const covered = await page.evaluate(() => {
        const bar = document.querySelector('.scenario-head')!.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('[role="tooltip"]')].some((c) => {
          const r = c.getBoundingClientRect();
          return r.width > 0 && r.bottom > bar.top && r.top < bar.bottom;
        });
      });
      expect(covered, 'telefonda başlık ve komut satırı örtülmez').toBe(false);
    }

    // Kullanıcının kendi klavye hareketi: ok tuşuyla komşu düğüme geçince onun kartı hemen açılır
    const before = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.nodeId ?? '');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.nodeId ?? '')).not.toBe(before);
    await expect(page.locator('.hovercard--node')).toBeVisible({ timeout: 5_000 });

    // Tab ile şemadan çıkıp geri dönmek de (kendi klavye hareketi) kartı açar
    await page.keyboard.press('Escape');
    await expect(page.locator('.hovercard--node')).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => Boolean((document.activeElement as HTMLElement | null)?.dataset.nodeId))).toBe(true);
    await expect(page.locator('.hovercard--node')).toBeVisible({ timeout: 5_000 });
  });
});
