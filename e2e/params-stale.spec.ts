// Final fix wave F-A1: bordro parametresi kaydı gördüğü sürümü taşır. Yönetici düzenlerken başka bir oturum aynı yılı
// kaydederse kayıt reddedilir (409 paramsStale; üzerine sessizce yazılmaz), değişiklikler korunur ve mevcut "başka bir
// yönetici güncelledi" uyarısı açılır. Uyarıyı gördükten sonra yönetici isterse bilerek yeniden kaydeder.
import type { Page } from '@playwright/test';
import { expect, seedEach, test } from './support/fixtures.ts';

const YEAR = 2026;

type Row = { year: number; revision: number; params: Record<string, unknown> & { sourceNote: string } };

const rowOf = (page: Page) => page.evaluate(async (year) => {
  const rows = await (await fetch('/api/payroll-params')).json() as Row[];
  return rows.find((r) => r.year === year)!;
}, YEAR);

/** Başka bir oturumun kaydı: aynı yılı o anki sürümle yazar (sayfanın önbelleği bundan habersiz). */
const otherSessionSave = (page: Page, sourceNote: string) => page.evaluate(async ({ year, sourceNote }) => {
  const me = await (await fetch('/api/auth/me')).json() as { csrf?: string };
  const rows = await (await fetch('/api/payroll-params')).json() as Row[];
  const row = rows.find((r) => r.year === year)!;
  const r = await fetch(`/api/payroll-params/${year}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf ?? '', 'x-params-revision': String(row.revision) },
    body: JSON.stringify({ ...row.params, sourceNote }),
  });
  return r.status;
}, { year: YEAR, sourceNote });

test.describe('bordro parametreleri: eşzamanlı kayıt (F-A1)', () => {
  seedEach('small');

  test('başka oturum kaydettiyse kayıt reddedilir, değişiklik korunur, uyarı açılır; uyarıdan sonra bilerek kaydedilir', async ({ page }) => {
    await page.goto('/yonetim/parametreler');
    const note = page.getByLabel('Kaynak notu');
    await expect(note).toBeVisible();
    await note.fill('Benim notum');

    expect(await otherSessionSave(page, 'Başka oturumun notu')).toBe(200);

    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
    const dlg = page.locator('dialog[open]');
    await dlg.getByRole('button', { name: 'Kaydet ve yeniden hesapla' }).click();
    await expect(page.locator('.toast').getByText(/kaydınız yazılmadı/), 'ret iletisi').toBeVisible();
    await expect(page.getByText(/başka bir yönetici tarafından güncellendi/).first(), 'mevcut çakışma uyarısı').toBeVisible();
    await expect(note, 'yazılan değer korunur').toHaveValue('Benim notum');
    expect((await rowOf(page)).params.sourceNote, 'başkasının kaydı yerinde').toBe('Başka oturumun notu');

    // uyarıyı gören yönetici bilerek yeniden kaydeder
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Kaydet ve yeniden hesapla' }).click();
    await expect(page.locator('.toast').getByText(`${YEAR} parametreleri kaydedildi; maliyetler yeniden hesaplandı.`)).toBeVisible();
    expect((await rowOf(page)).params.sourceNote).toBe('Benim notum');
  });
});
