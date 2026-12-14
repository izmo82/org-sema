// Dağıtım ekranında kaynak seçimi (2026-12-14: kaynaklar onay kutulu kartlar, birden çok seçilir; "Dağıt" yok, sonuç
// seçimle kendiliğinden güncellenir). Yalnız istenen hastaneler seçili kalır; dokunmatik projelerde dokunarak.
import type { Page, TestInfo } from '@playwright/test';
import { expect, press } from './fixtures.ts';

/** Kartı adıyla bulur (ad tam eşleşir). */
export const sourceCard = (page: Page, name: string) =>
  page.locator('.alloc-card').filter({ has: page.locator('.alloc-card__name', { hasText: new RegExp(`^${name}$`) }) });

/** Yalnız verilen kaynak hastaneler seçili olsun: önce istenenleri işaretler, sonra diğerlerini kaldırır. */
export async function onlySources(page: Page, info: TestInfo, names: readonly string[]): Promise<void> {
  await page.locator('.alloc-card').first().waitFor();
  for (const name of names) {
    const box = sourceCard(page, name).locator('.alloc-card__pick > input');
    if (!(await box.isChecked())) await press(page, info, box);
    await expect(box).toBeChecked();
  }
  for (const card of await page.locator('.alloc-card').all()) {
    const name = (await card.locator('.alloc-card__name').innerText()).trim();
    if (names.includes(name)) continue;
    const box = card.locator('.alloc-card__pick > input');
    if (await box.isChecked()) await press(page, info, box);
    await expect(box).not.toBeChecked();
  }
}
