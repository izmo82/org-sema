// Dağıtım: kaynak Genel Müdürlük + kapsam Bilgi Teknolojileri → "Dağıt" (tek tık) → matrisin satır ve sütun toplamları
// genel toplamı verir, genel toplam "Dağıtılan" rakamıdır ve Dağıtılan + Kaynakta kalan + Dağıtılamayan = Kaynak toplam
// (kuruşu kuruşuna). "Excel'e aktar" indirilir; dosyadaki toplamlar ekrandakiyle aynı.
// Not: matris yalnız hedef hastanelere dağıtılanı gösterir; kaynakta kalan pay ve eforu girilmemiş kişilerin tutarı
// ayrı rakamlardadır (AllocationMatrix.tsx tfoot = view.distributed).
import ExcelJS from 'exceljs';
import type { Locator } from '@playwright/test';
import { expect, press, seedOnce, test } from './support/fixtures.ts';

/** "₺1.234.567,89" → kuruş (tamsayı). Boş hücre (—) 0. */
const kurus = (s: string): number => {
  const m = /(−|-)?₺?([\d.]+),(\d{2})/.exec(s.replace(/\s/g, ''));
  if (!m) return 0;
  return (m[1] ? -1 : 1) * (Number(m[2]!.replace(/\./g, '')) * 100 + Number(m[3]));
};
const cellKurus = async (l: Locator) => kurus(await l.innerText());
/** Toplam karşılaştırması: başarısızlıkta değer yazılmaz. */
const same = (a: number, b: number, what: string) => expect(a === b, `${what} eşit`).toBe(true);

test.describe('dağıtım, büyük tohum', () => {
  seedOnce('large');

  test('Genel Müdürlük + BT → Dağıt → toplamlar tutar; Excel indirilir', async ({ page }, info) => {
    await page.goto('/dagitim');
    await page.locator('.alloc-setup').first().waitFor();
    // Kaynak: Genel Müdürlük (dağıtıcı); kartlarda ya da seçicide
    const card = page.locator('.alloc-card', { hasText: 'Genel Müdürlük' });
    if (await card.isVisible()) await press(page, info, card);
    else {
      const sel = page.getByLabel('Kaynak hastane');
      await sel.selectOption((await sel.locator('option', { hasText: 'Genel Müdürlük' }).getAttribute('value'))!);
    }
    await page.getByLabel('Departman', { exact: true }).selectOption({ label: 'Bilgi Teknolojileri' });
    await press(page, info, page.getByRole('button', { name: 'Dağıt', exact: true }));
    const matrix = page.getByRole('table', { name: 'Dağıtım matrisi: satırlar departman ve birim, sütunlar hedef hastaneler' });
    await expect(matrix).toBeVisible();
    await page.waitForTimeout(1500); // sayaçlar (CountUp) oturur

    const fig = (name: string) => page.locator('.alloc-fig').filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd.num');
    const total = await cellKurus(fig('Kaynak toplam'));
    const distributed = await cellKurus(fig('Dağıtılan'));
    const retained = await cellKurus(fig('Kaynakta kalan'));
    const undist = await cellKurus(fig('Dağıtılamayan \\(efor girilmemiş\\)'));
    expect(total).toBeGreaterThan(0);
    same(distributed + retained + undist, total, 'dağıtılan + kalan + dağıtılamayan ile kaynak toplam');

    const foot = matrix.locator('tfoot tr');
    const footCells = foot.locator('td');
    const n = await footCells.count();
    const grand = await cellKurus(footCells.nth(n - 1));
    same(grand, distributed, 'matris genel toplamı ile Dağıtılan');
    let colSum = 0;
    for (let i = 0; i < n - 1; i++) colSum += await cellKurus(footCells.nth(i));
    same(colSum, grand, 'sütun toplamları ile genel toplam');
    // Departman satırı (birimlerin toplamı) ve satır toplamları
    const deptRows = matrix.locator('tbody tr.alloc-matrix__dept');
    expect(await deptRows.count()).toBe(1);
    await expect(deptRows.first().locator('th')).toContainText('Bilgi Teknolojileri');
    same(await cellKurus(deptRows.first().locator('td.alloc-matrix__sum')), grand, 'departman satırı ile genel toplam');
    let unitSum = 0;
    for (const r of await matrix.locator('tbody tr.alloc-matrix__line td.alloc-matrix__sum').all()) unitSum += await cellKurus(r);
    same(unitSum, grand, 'birim satırları ile genel toplam');

    // Excel
    const [dl] = await Promise.all([page.waitForEvent('download'), press(page, info, page.getByRole('button', { name: /^Excel'e aktar/ }).first())]);
    expect(dl.suggestedFilename()).toMatch(/\.xlsx$/);
    expect(dl.suggestedFilename()).not.toMatch(/\d{4,}[.,]\d{2}/); // dosya adında tutar yok
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(await dl.path());
    const ws = wb.getWorksheet('Dağıtım');
    expect(ws, 'Dağıtım sayfası').toBeTruthy();
    const rows: unknown[][] = [];
    ws!.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
    const k = (v: unknown) => Math.round(Number(v) * 100);
    const row = (label: string) => rows.find((r) => r[0] === label);
    // Özet satırları: [etiket, boş, tutar (TL)]
    same(k(row('Kaynak toplam')?.[2]), total, 'Excel kaynak toplam ile ekran');
    same(k(row('Dağıtılan')?.[2]), distributed, 'Excel dağıtılan ile ekran');
    same(k(row('Kaynakta kalan')?.[2]), retained, 'Excel kaynakta kalan ile ekran');
    same(k(row('Dağıtılamayan (efor girilmemiş)')?.[2]), undist, 'Excel dağıtılamayan ile ekran');
    const totalRow = rows.find((r) => r[0] === 'Toplam' && r.length > 3);
    same(k(totalRow?.[totalRow.length - 1]), grand, 'Excel matris toplamı ile ekran');
    expect(rows.some((r) => r[0] === 'Departman' && r[1] === 'Bilgi Teknolojileri')).toBe(true);
  });
});
