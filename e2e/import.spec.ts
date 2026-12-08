// İçe aktarma: hatalı dosya → hata tablosu, "İçe al" kapalı; doğru dosya → önizleme (3 eklenecek) → İçe al → sonuç →
// "Şemaya git": yeni kişiler şemada aranıp bulunur. Dosyalar tests/fixtures/ (makeImportFixtures.ts ile üretilmiş,
// uydurma adlar; fotoğraf yok).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { nodeById, openChart, searchPerson } from './support/chart.ts';
import { ROOT } from './support/env.ts';
import { expect, press, seedEach, test } from './support/fixtures.ts';
import { org } from './support/scenario.ts';
import { buildBook, readBook, sheetRows } from '../tests/helpers/xlsx.ts';

const fixture = (name: string) => join(ROOT, 'tests/fixtures', name);

async function choose(page: Page, info: TestInfo, button: string, file: string) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, info, page.getByRole('button', { name: button }))]);
  await chooser.setFiles(fixture(file));
}

test.describe('içe aktarma, büyük tohum', () => {
  seedEach('large');

  test('hatalı dosya hata tablosu verir; doğru dosya içe alınır ve şemada görünür', async ({ page }, info) => {
    await page.goto('/yonetim/ice-aktar');
    const before = await org(page);
    await expect(page.getByRole('button', { name: 'Şablonu indir' })).toBeVisible();

    // 1) Hatalı dosya
    await choose(page, info, 'Dosya seç', 'import-errors.xlsx');
    await expect(page.getByText(/^Dosyada \d+ hata var$/)).toBeVisible();
    const table = page.getByRole('table', { name: 'Hata satırları' }).or(page.getByRole('region', { name: 'Hata satırları' }).getByRole('table'));
    await expect(table.first()).toBeVisible();
    const rows = table.first().locator('tbody tr');
    expect(await rows.count()).toBeGreaterThanOrEqual(7); // boş ad, tutar, hastane, yinelenen sicil, döngü, tarih, efor
    await expect(table.first()).toContainText('Personel');
    await expect(page.getByRole('button', { name: 'İçe al', exact: true })).toBeDisabled();
    expect((await org(page)).version, 'hatalı önizleme canlıyı değiştirmez').toBe(before.version);

    // 2) Doğru dosya ("Başka dosya seç")
    await choose(page, info, 'Başka dosya seç', 'import-ok.xlsx');
    await expect(page.getByText(/^Dosyada \d+ hata var$/)).toHaveCount(0);
    const add = page.locator('.import-figure--add .import-figure__n');
    await expect(add).toHaveText('3');
    await expect(page.locator('.import-structure')).toContainText('Hastane: 1 yeni');
    const commit = page.getByRole('button', { name: 'İçe al', exact: true });
    await expect(commit).toBeEnabled();
    await press(page, info, commit);
    await expect(page.getByRole('heading', { name: 'İçe aktarma tamamlandı' })).toBeVisible();
    await expect(page.locator('.import-result__body')).toContainText('3 yeni');

    const after = await org(page);
    expect(after.version).toBeGreaterThan(before.version);
    const added = after.people.filter((p) => ['Deneme Birinci', 'Örnek İkinci', 'Sınama Üçüncü'].includes(`${p.firstName} ${p.lastName}`));
    expect(added).toHaveLength(3);
    expect(after.hospitals.some((h) => h.name === 'Deneme Polikliniği')).toBe(true);

    // 3) Şemaya git: yeni kişiler aranır, kartı şemada
    await press(page, info, page.getByRole('link', { name: 'Şemaya git' }));
    await expect(page).toHaveURL(/\/sema/);
    await openChart(page, '/sema');
    const boss = added.find((p) => p.firstName === 'Deneme')!;
    await searchPerson(page, info, 'Deneme Birinci', /^Deneme Birinci/);
    await expect(nodeById(page, `per:${boss.id}`)).toBeVisible();
    await expect(nodeById(page, `per:${boss.id}`)).toHaveAttribute('aria-label', /^Deneme Birinci, Birim Sorumlusu \(yıllık maliyet ₺/);
    const dept = after.departments.find((d) => d.name === 'Deneme Departmanı');
    expect(dept, 'yeni departman').toBeTruthy();
  });
});

// Final fix wave F-C1 (spec §7: satır ve sütun bazlı hata raporu "ekranda ve indirilebilir"). Ekran en çok 500 hata
// satırı gösterir ve bunu yazar; "Hata raporunu indir" bütün hataları (sayfa, satır, sütun, sorun; tutar yok) Excel
// dosyası olarak verir.
test.describe('içe aktarma hata raporu (F-C1)', () => {
  seedEach('small');

  test('500\'den çok hata: ekranda ilk 500 ve sınır yazılı; indirilen rapor bütün hataları içerir', async ({ page }, info) => {
    const file = info.outputPath('cok-hatali.xlsx');
    // her satırda yalnız sicil: her satır birkaç "zorunlu alan boş" hatası verir
    writeFileSync(file, await buildBook({ Personel: Array.from({ length: 100 }, (_, i) => [`H-${1000 + i}`]) }));
    await page.goto('/yonetim/ice-aktar');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, info, page.getByRole('button', { name: 'Dosya seç' }))]);
    await chooser.setFiles(file);
    const title = page.getByText(/^Dosyada [\d.]+ hata var$/);
    await expect(title).toBeVisible();
    const total = Number((await title.innerText()).replace(/\D/g, ''));
    expect(total, 'hata sayısı ekran sınırından büyük').toBeGreaterThan(500);
    await expect(page.getByText(/İlk 500 hata gösteriliyor/), 'sınır ekranda yazılı').toBeVisible();
    await expect(page.getByText(/hata raporunda/), 'tümünün raporda olduğu yazılı').toBeVisible();
    const table = page.getByRole('table', { name: 'Hata satırları' });
    await expect(table.locator('tbody tr')).toHaveCount(500);

    const [dl] = await Promise.all([page.waitForEvent('download'), press(page, info, page.getByRole('button', { name: 'Hata raporunu indir' }))]);
    expect(dl.suggestedFilename()).toMatch(/^hata-raporu-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const rows = sheetRows(await readBook(readFileSync((await dl.path())!)), 'Hatalar');
    expect(rows[0], 'başlık').toEqual(['Sayfa', 'Satır', 'Sütun', 'Sorun']);
    expect(rows.length - 1, 'raporda bütün hatalar').toBe(total);
    expect(rows.slice(1).every((r) => r[0] === 'Personel' && typeof r[1] === 'number' && typeof r[3] === 'string' && (r[3] as string).length > 0), 'her satır dolu').toBe(true);
  });

  // Final fix wave (F-A2'nin yan etkisi, envanter yeniden çekiminde görüldü): tutar iletisi tavanı da söyleyince uzadı;
  // masaüstünde "Sorun" hücresi sarmadığı için tablo kartın sağından taşıyordu. Tablo hata kutusunun genişliğinde kalır.
  test('hata tablosu kartın içinde kalır; uzun ileti sarar', async ({ page }, info) => {
    await page.goto('/yonetim/ice-aktar');
    await choose(page, info, 'Dosya seç', 'import-errors.xlsx');
    const table = page.getByRole('table', { name: 'Hata satırları' });
    await expect(table.locator('tbody tr').first()).toBeVisible();
    await expect(table).toContainText('en çok 1.000.000.000,00');
    const [t, box] = await Promise.all([table.boundingBox(), page.locator('.import-errors').boundingBox()]);
    expect(t!.x + t!.width, 'tablo hata kutusunun sağından taşmaz').toBeLessThanOrEqual(box!.x + box!.width + 1);
  });

  test('az hatalı dosyada da rapor ekrandaki satırların aynısı', async ({ page }, info) => {
    await page.goto('/yonetim/ice-aktar');
    await choose(page, info, 'Dosya seç', 'import-errors.xlsx');
    const table = page.getByRole('table', { name: 'Hata satırları' });
    await expect(table.locator('tbody tr').first()).toBeVisible();
    await expect(page.getByText(/İlk 500 hata gösteriliyor/)).toHaveCount(0);
    const shown = await table.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.lastChild?.textContent ?? '').trim())));
    const [dl] = await Promise.all([page.waitForEvent('download'), press(page, info, page.getByRole('button', { name: 'Hata raporunu indir' }))]);
    const rows = sheetRows(await readBook(readFileSync((await dl.path())!)), 'Hatalar').slice(1);
    expect(rows.map((r) => [String(r[0]), String(r[1]), String(r[2] || '—'), String(r[3])])).toEqual(shown);
  });
});
