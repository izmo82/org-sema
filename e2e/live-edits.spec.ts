// Final fix wave Z-C1 (Task 15b'den taşınan istek): işe giriş kutusundaki "Hastane ekle" yolu hastane ekleme kutusunu
// açar; hastane eklenince (ya da vazgeçilince) işe giriş kutusuna kendiliğinden dönülür: yazılanlar korunur, yeni hastane
// kadro hastanesi olarak seçilidir. Ek dokunuş yok (eskiden işe giriş yeniden açılmalı ve form baştan doldurulmalıydı).
import type { Page, TestInfo } from '@playwright/test';
import { query } from './support/db.ts';
import { expect, press, seedEach, test } from './support/fixtures.ts';

async function barAction(page: Page, info: TestInfo, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('button', { name: 'İşlemler', exact: true });
  await expect(btn.first().or(menu).first()).toBeVisible();
  if (await btn.first().isVisible()) { await press(page, info, btn.first()); return; }
  await press(page, info, menu);
  await press(page, info, page.getByRole('menuitem', { name }));
}

async function hireWithoutHospital(page: Page, info: TestInfo) {
  for (const sql of ['delete from scenario_ops', 'delete from scenarios', 'delete from people', 'delete from hospitals', 'update org_meta set version = version + 1']) await query(sql);
  await page.goto('/liste');
  await page.locator('main').first().waitFor();
  await barAction(page, info, 'Yeni kişi (işe giriş)');
  const dlg = page.locator('dialog[open]');
  await expect(dlg).toContainText('Önce bir hastane gerekir');
  await dlg.getByLabel('Ad', { exact: true }).fill('Dönüş');
  await dlg.getByLabel('Soyad', { exact: true }).fill('Denemesi');
  await dlg.getByLabel('Sicil no', { exact: true }).fill('D-901');
  await press(page, info, dlg.getByRole('button', { name: 'Hastane ekle' }));
  const hd = page.locator('dialog[open]');
  await expect(hd.getByRole('heading', { name: 'Hastane ekle' })).toBeVisible();
  return hd;
}

async function expectHireKept(page: Page) {
  const dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' }), 'işe giriş kutusuna dönülür').toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(dlg.getByLabel('Ad', { exact: true }), 'yazılan ad korunur').toHaveValue('Dönüş');
  await expect(dlg.getByLabel('Soyad', { exact: true })).toHaveValue('Denemesi');
  await expect(dlg.getByLabel('Sicil no', { exact: true })).toHaveValue('D-901');
  return dlg;
}

test.describe('işe giriş → "Hastane ekle" → geri dönüş (Z-C1)', () => {
  seedEach('small');

  test('hastane eklenince işe giriş kutusu yazılanlarla geri gelir, yeni hastane seçili', async ({ page }, info) => {
    const hd = await hireWithoutHospital(page, info);
    await hd.getByLabel('Ad', { exact: true }).fill('Dönüş Hastanesi');
    await hd.getByLabel('Kısa ad', { exact: true }).fill('DNH');
    await press(page, info, hd.getByRole('button', { name: 'Hastaneyi ekle' }));
    const dlg = await expectHireKept(page);
    await expect(dlg).not.toContainText('Önce bir hastane gerekir');
    await expect(dlg.getByLabel('Kadro hastanesi', { exact: true }).locator('option:checked'), 'yeni hastane seçili').toHaveText('Dönüş Hastanesi');
    await expect(dlg.getByRole('button', { name: 'İşe girişi kaydet' })).toBeEnabled();
  });

  test('hastane kutusunda vazgeçilince de işe giriş kutusuna yazılanlarla dönülür', async ({ page }, info) => {
    const hd = await hireWithoutHospital(page, info);
    await press(page, info, hd.getByRole('button', { name: 'Vazgeç' }));
    const dlg = await expectHireKept(page);
    await expect(dlg).toContainText('Önce bir hastane gerekir');
  });
});
