// Dağıtım: kaynak Genel Müdürlük + kapsam Bilgi Teknolojileri → (2026-12-14: "Dağıt" kalktı, sonuç seçimle gelir) matrisin satır ve sütun toplamları
// genel toplamı verir, genel toplam "Dağıtılan" rakamıdır ve Dağıtılan + Kaynakta kalan + Dağıtılamayan = Kaynak toplam
// (kuruşu kuruşuna). "Excel'e aktar" indirilir; dosyadaki toplamlar ekrandakiyle aynı.
// Not: matris yalnız hedef hastanelere dağıtılanı gösterir; kaynakta kalan pay ve eforu girilmemiş kişilerin tutarı
// ayrı rakamlardadır (AllocationMatrix.tsx tfoot = view.distributed).
import ExcelJS from 'exceljs';
import type { Locator } from '@playwright/test';
import { onlySources } from './support/allocation.ts';
import { api, expect, press, seedOnce, test } from './support/fixtures.ts';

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

  test('Genel Müdürlük + BT → toplamlar tutar; Excel indirilir', async ({ page }, info) => {
    await page.goto('/dagitim');
    await page.locator('.alloc-setup').first().waitFor();
    // Kaynak: yalnız Genel Müdürlük (dağıtıcı). 2026-12-14: kartlar onay kutulu, "Dağıt" yok; sonuç seçimle güncellenir
    await onlySources(page, info, ['Genel Müdürlük']);
    await page.getByLabel('Departman', { exact: true }).selectOption({ label: 'Bilgi Teknolojileri' });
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

  /** Üst rakam (kuruş): sayaçlar oturana dek bekler. */
  const figure = async (page: import('@playwright/test').Page, name: string) => {
    const l = page.locator('.alloc-fig').filter({ has: page.locator('dt', { hasText: new RegExp(`^${name}$`) }) }).locator('dd.num');
    await page.waitForTimeout(1500);
    return cellKurus(l);
  };

  test('çoklu kaynak (2026-12-14): varsayılan bütün dağıtıcılar, "Dağıt" yok; seçtikçe güncellenir; iki kaynak = toplamları', async ({ page }, info) => {
    await page.goto('/dagitim');
    await page.locator('.alloc-card').first().waitFor();
    const org = (await api<{ hospitals: { name: string; isDistributor: boolean }[] }>(page, 'GET', '/api/org')).body;
    const dist = org.hospitals.filter((h) => h.isDistributor).map((h) => h.name).sort();
    const checked: string[] = [];
    for (const card of await page.locator('.alloc-card').all()) {
      if (await card.locator('.alloc-card__pick > input').isChecked()) checked.push((await card.locator('.alloc-card__name').innerText()).trim());
    }
    expect(checked.sort()).toEqual(dist);
    await expect(page.getByRole('button', { name: 'Dağıt', exact: true })).toHaveCount(0);
    const matrix = page.getByRole('table', { name: /^Dağıtım matrisi/ });
    await expect(matrix).toBeVisible(); // hiçbir düğmeye basmadan

    await onlySources(page, info, ['Genel Müdürlük']);
    const a = { total: await figure(page, 'Kaynak toplam'), distributed: await figure(page, 'Dağıtılan') };
    await onlySources(page, info, ['Merkez Hastanesi']);
    const b = { total: await figure(page, 'Kaynak toplam'), distributed: await figure(page, 'Dağıtılan') };
    expect(a.total).toBeGreaterThan(0);
    expect(b.total).toBeGreaterThan(0);
    await onlySources(page, info, ['Genel Müdürlük', 'Merkez Hastanesi']);
    const both = {
      total: await figure(page, 'Kaynak toplam'), distributed: await figure(page, 'Dağıtılan'),
      retained: await figure(page, 'Kaynakta kalan'), undist: await figure(page, 'Dağıtılamayan \\(efor girilmemiş\\)'),
    };
    same(both.total, a.total + b.total, 'iki kaynağın toplamı');
    same(both.distributed, a.distributed + b.distributed, 'iki kaynağın dağıtılanı');
    same(both.total, both.distributed + both.retained + both.undist, 'özdeşlik');
    await expect(page.locator('.alloc-flow__name').first()).toHaveText('Kaynak: Genel Müdürlük ve Merkez Hastanesi');
    // Matris sütunları: iki kaynakta bütün hastaneler (+ satır başlığı ve Toplam)
    await expect(matrix.locator('thead tr').last().locator('th')).toHaveCount(org.hospitals.length + 2);

    // Hiç kaynak yoksa sonuç yerine açıklama
    await onlySources(page, info, []);
    await expect(page.getByText('Kaynak hastane seçilmedi')).toBeVisible();
    await expect(matrix).toHaveCount(0);
  });

  test('Hastaneler (2026-12-14): dağıtıcıda fatura edilebilir = Dağıtılan; gelecek faturaların toplamı = kesilenler; işaretle anında', async ({ page }, info) => {
    await page.goto('/dagitim');
    await onlySources(page, info, ['Genel Müdürlük']);
    const gmOut = await figure(page, 'Dağıtılan');
    await onlySources(page, info, ['Merkez Hastanesi']);
    const mrkOut = await figure(page, 'Dağıtılan');

    await page.goto('/hastaneler');
    await page.locator('.hosp-col').first().waitFor();
    const col = (name: string) => page.locator('.hosp-col').filter({ has: page.locator('h2.hosp-col__name', { hasText: new RegExp(`^${name}$`) }) });
    const fig = (name: string, label: string) => col(name).locator('.hosp-fig').filter({ has: page.locator('dt', { hasText: label }) }).locator('dd');
    const amount = async (l: Locator) => kurus((await l.textContent()) ?? '');
    const names = await page.locator('h2.hosp-col__name').allTextContents();
    await page.waitForTimeout(1500);
    same(await amount(fig('Genel Müdürlük', 'Fatura edilebilir tutar')), gmOut, 'GM fatura edilebilir ile Dağıtılan');
    await expect(fig('Merkez Hastanesi', 'Fatura edilebilir tutar')).toHaveCount(0); // dağıtıcı değil
    await expect(fig('Genel Müdürlük', 'Gelecek fatura tutarı')).toHaveCount(0); // başka dağıtıcı yok
    let incoming = 0;
    for (const n of names) if (n !== 'Genel Müdürlük') incoming += await amount(fig(n, 'Gelecek fatura tutarı'));
    same(incoming, gmOut, 'gelecek faturaların toplamı ile kesilen');

    // Merkez'i dağıtıcı işaretle: satırlar onay sonrası hemen gelir (sayfa yenilenmeden)
    const mark = async (name: string, item: RegExp, confirm: string) => {
      await press(page, info, page.getByRole('button', { name: `${name}: hastane işlemleri` }));
      await press(page, info, page.getByRole('menuitem', { name: item }));
      await press(page, info, page.locator('dialog[open]').getByRole('button', { name: confirm }));
      await expect(page.locator('dialog[open]')).toHaveCount(0);
    };
    await mark('Merkez Hastanesi', /^Dağıtıcı olarak işaretle/, 'İşaretle');
    await expect(fig('Merkez Hastanesi', 'Fatura edilebilir tutar')).toHaveCount(1);
    await expect(fig('Genel Müdürlük', 'Gelecek fatura tutarı')).toHaveCount(1);
    await page.waitForTimeout(1500);
    same(await amount(fig('Merkez Hastanesi', 'Fatura edilebilir tutar')), mrkOut, 'Merkez fatura edilebilir ile Dağıtılan');
    let incoming2 = 0;
    for (const n of names) incoming2 += await amount(fig(n, 'Gelecek fatura tutarı'));
    same(incoming2, gmOut + mrkOut, 'iki dağıtıcıda gelecek faturaların toplamı');
    // eski hâline
    await mark('Merkez Hastanesi', /^Dağıtıcı işaretini kaldır/, 'İşareti kaldır');
    await expect(fig('Merkez Hastanesi', 'Fatura edilebilir tutar')).toHaveCount(0);
  });
});
