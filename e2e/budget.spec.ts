// Bütçe yönetimi (/butce): yükleme sihirbazı, Pano, dağıtım, tasarruf, yeniden yükleme, roller, boş durum. Dosyalar sentetik
// (e2e/support/budget.ts, tests/helpers/budgetXlsx.ts); beklenen tutarlar girdilerden hesaplanır, arayüzden okunmaz.
// Her test kendi verisini kurar (küçük tohum + testte eklenen hastaneler + sentetik yüklemeler); sıradan bağımsız.
import type { Page, TestInfo } from '@playwright/test';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';
import { visibleWriteControls } from './support/write-controls.ts';
import {
  CAPEX_ROWS, OPEX_ROWS, YEAR, addHospitals, answerQuestions, capexTotal, chooseFile, commit, budgetFiles, itemIds, itemRow, moneyIn,
  opexAnnual, opexTotal, parseMoney, previewTotal, switchRole, titleMoney, upload, type Decisions, type HospitalIds,
} from './support/budget.ts';

const row = (name: string) => OPEX_ROWS.find((r) => r.name === name)!;
const tile = (page: Page, name: string) => page.getByRole('region', { name, exact: true }).locator('.budget-card__value');
/** Kalem paneli dar ekranda sağdan örtü olur (sekme çubuğunu kapatır): sekme değiştirmeden önce "Kapat" ile kapatılır (her genişlikte çalışır). */
const closePanel = async (page: Page, info: TestInfo): Promise<void> => {
  await press(page, info, page.locator('.budget-item-panel').getByRole('button', { name: 'Kapat', exact: true }));
  await expect(page.locator('.budget-item-panel')).toHaveCount(0);
};
const listTotal = (page: Page) => page.locator('.budget-summary__money strong');

/** Her türden bir sürüm: OPEX'te iki fark sorusu da "Excel TL"; CAPEX sorusuz. */
async function seedBoth(page: Page, info: TestInfo, decisions: Decisions = {}): Promise<{ ids: HospitalIds; opex: number; capex: number }> {
  const ids = await addHospitals(page);
  const opex = await upload(page, info, 'OPEX', ids, decisions);
  const capex = await upload(page, info, 'CAPEX', ids);
  return { ids, opex, capex };
}

test.describe('bütçe yönetimi', () => {
  seedEach('small');

  test('yönetici sentetik OPEX yükler, fark sorusunu elle tutarla cevaplar, onaylar; pano toplamı önizleme toplamına eşit', async ({ page }, info) => {
    const ids = await addHospitals(page);
    const files = await budgetFiles();
    // Elle tutar: "Güvenlik duvarı bakımı" yıllık 30.000 TL; öbür fark sorusu Excel TL
    const decisions: Decisions = { 'Güvenlik duvarı bakımı': { manual: '30.000', kurus: 3_000_000 } };

    await page.goto('/butce');
    await expect(page.getByRole('heading', { level: 1, name: 'Bütçe' })).toBeVisible();
    await press(page, info, page.getByRole('tab', { name: 'Yükleme ve sürümler' }));
    await expect(page.getByRole('heading', { name: 'Bütçe dosyası yükle' })).toBeVisible();
    await expect(page.getByText('Bu yıl için sürüm yok.').first()).toBeVisible();

    await chooseFile(page, 'OPEX', files.opex);
    // AH ve KUH önekleri koddan öneri aldığı için sorulmaz (otomatik eşlenir); yalnız iki fark sorusu kalır; hepsi cevaplanana kadar onay kapalı
    await expect(page.getByText('Otomatik eşlenen sayfalar: AH → Ana Hastane, KUH → Kuzey Üniversite.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Onayla ve yeni sürüm oluştur' })).toBeDisabled();
    expect(await answerQuestions(page, info, { hospitals: ids, decisions })).toBe(2);

    const expected = opexTotal(decisions);
    const shown = await previewTotal(page);
    expect(shown).toBe(expected);
    await commit(page, info);

    // Pano: OPEX kutusu önizleme toplamına eşit; toplam kutusu = OPEX + CAPEX(0) + personel
    await press(page, info, page.getByRole('tab', { name: 'Pano', exact: true }));
    const opexTile = await titleMoney(tile(page, 'OPEX'));
    expect(opexTile).toBe(shown);
    expect(await titleMoney(tile(page, 'CAPEX'))).toBe(0);
    const personnel = await tile(page, 'Personel').getAttribute('title');
    expect(personnel, 'Personel kutusunun title değeri').not.toBeNull();
    const total = await titleMoney(tile(page, 'Toplam BT bütçesi'));
    expect(total).toBe(opexTile + parseMoney(personnel!));

    // OPEX listesinin süzülmüş toplamı da aynı sayı
    await press(page, info, page.getByRole('tab', { name: 'OPEX', exact: true }));
    expect(await titleMoney(listTotal(page))).toBe(shown);
    await expect(page.getByText('5 kalem').first()).toBeVisible();

    // Sürümler: bir güncel OPEX sürümü, toplamı aynı
    await press(page, info, page.getByRole('tab', { name: 'Yükleme ve sürümler' }));
    const versions = page.getByRole('table', { name: 'Bütçe sürümleri' });
    await expect(versions.locator('tbody tr')).toHaveCount(1);
    await expect(versions).toContainText('Güncel');
    expect(moneyIn(await versions.locator('tbody td.num').innerText())).toBe(shown);
  });

  test('altı CEO sorusu: kategori, firma, en maliyetli, tasarruf, OPEX/CAPEX, hastane; her biri panodan ≤2 tıklama', async ({ page }, info) => {
    const { ids } = await seedBoth(page, info);
    const items = await itemIds(page);
    // Tasarruf hedefi (Güvenlik duvarı bakımı: 10.000 TL) ve dağıtım (Hasta kayıt sistemi: %60 Ana, %40 Kuzey) kurulumu
    expect((await api(page, 'PUT', `/api/budget/items/${items['Güvenlik duvarı bakımı']}/saving`, { mode: 'amount', value: 1_000_000 })).status).toBe(200);
    expect((await api(page, 'PUT', `/api/budget/items/${items['Hasta kayıt sistemi']}/allocation`, { shares: [{ hospitalId: ids.AH, bp: 6000 }, { hospitalId: ids.KUH, bp: 4000 }] })).status).toBe(200);

    /** Panodan başlar; tıklamalar sayılır. */
    const fromPano = async (): Promise<(l: ReturnType<Page['locator']>) => Promise<void>> => {
      await page.goto('/butce');
      await expect(tile(page, 'OPEX')).toBeVisible();
      let n = 0;
      return async (l) => { n++; expect(n, 'tıklama sayısı').toBeLessThanOrEqual(2); await press(page, info, l); };
    };

    // 1) Kategori: "Yazılım" OPEX = Hasta kayıt sistemi + Radyoloji lisansı
    {
      const click = await fromPano();
      const want = opexAnnual(row('Hasta kayıt sistemi')) + opexAnnual(row('Radyoloji lisansı'));
      const bar = page.getByRole('list', { name: 'Kategoriye göre: OPEX (Tip 1)' }).getByRole('button', { name: /^Yazılım: / });
      expect(moneyIn((await bar.getAttribute('aria-label'))!)).toBe(want);
      await click(bar);
      await expect(page).toHaveURL(/sekme=opex/);
      await expect(page).toHaveURL(/tip1=Yaz/);
      expect(await titleMoney(listTotal(page))).toBe(want);
    }

    // 2) Firma: "Acme Yazılım" OPEX parçası = Hasta kayıt + Bulut depolama + Yedekleme hizmeti
    {
      const click = await fromPano();
      const want = ['Hasta kayıt sistemi', 'Bulut depolama', 'Yedekleme hizmeti'].reduce((s, n) => s + opexAnnual(row(n)), 0);
      const seg = page.getByRole('list', { name: 'Firmaya göre ilk 10' }).getByRole('button', { name: /^Acme Yazılım · OPEX: / });
      expect(moneyIn((await seg.getAttribute('aria-label'))!)).toBe(want);
      await click(seg);
      await expect(page).toHaveURL(/sekme=opex/);
      await expect(page).toHaveURL(/firma=Acme/);
      expect(await titleMoney(listTotal(page))).toBe(want);
    }

    // 3) En maliyetli: "Sunucu yenileme" (CAPEX 600.000 TL) ilk satır; tıklayınca kalem paneli
    {
      const click = await fromPano();
      const want = capexTotal([CAPEX_ROWS[0]!]);
      const link = page.getByRole('table', { name: 'En maliyetli 10 kalem' }).locator('tbody tr').first().getByRole('button');
      await expect(link).toHaveAttribute('aria-label', /^Sunucu yenileme: /);
      expect(moneyIn((await link.getAttribute('aria-label'))!)).toBe(want);
      await click(link);
      await expect(page).toHaveURL(/sekme=capex/);
      const panel = page.locator('.budget-item-panel');
      await expect(panel).toContainText('Sunucu yenileme');
      expect(moneyIn(await panel.locator('.budget-fact', { hasText: 'Yıllık maliyet' }).locator('dd').innerText())).toBe(want);
    }

    // 4) Tasarruf: kutu hedefe eşit; Tasarruf sekmesinde aynı toplam; anahtar toplamı hedef kadar düşürür
    {
      const click = await fromPano();
      const target = 1_000_000;
      expect(await titleMoney(tile(page, 'Tasarruf senaryosu'))).toBe(target);
      const before = await titleMoney(tile(page, 'Toplam BT bütçesi'));
      await click(page.getByRole('switch', { name: 'Mevcut / Tasarruflu' }));
      await expect.poll(() => titleMoney(tile(page, 'Toplam BT bütçesi'))).toBe(before - target);
      await page.goto('/butce');
      const click2 = await fromPano();
      await click2(page.getByRole('tab', { name: 'Tasarruf', exact: true }));
      await expect(page.getByRole('heading', { name: 'Tasarruf hedefleri' })).toBeVisible();
      expect(moneyIn(await page.locator('.save-tab__figs .budget-card').first().innerText())).toBe(target);
    }

    // 5) OPEX / CAPEX: kutular girdilerin toplamı; sekme listesinin toplamı kutuya eşit
    {
      const click = await fromPano();
      expect(await titleMoney(tile(page, 'OPEX'))).toBe(opexTotal());
      expect(await titleMoney(tile(page, 'CAPEX'))).toBe(capexTotal());
      await click(page.getByRole('tab', { name: 'CAPEX', exact: true }));
      expect(await titleMoney(listTotal(page))).toBe(capexTotal());
      await page.goto('/butce');
      const click2 = await fromPano();
      await click2(page.getByRole('tab', { name: 'OPEX', exact: true }));
      expect(await titleMoney(listTotal(page))).toBe(opexTotal());
    }

    // 6) Hastane: Kuzey Üniversite çubuğu (dağıtımdan gelen dahil); tıkla → pano o hastaneye daralır, toplam kutusu çubuğa eşit
    {
      const click = await fromPano();
      const kuhOpex = opexAnnual(row('Radyoloji lisansı')) + opexAnnual(row('Yedekleme hizmeti')) + Math.round(opexAnnual(row('Hasta kayıt sistemi')) * 0.4);
      const kuhCapex = capexTotal([CAPEX_ROWS[1]!]);
      const bar = page.getByRole('list', { name: 'Hastane başına' }).getByRole('button', { name: /^Kuzey Üniversite: / });
      const label = (await bar.getAttribute('aria-label'))!;
      expect(moneyIn(/OPEX (₺[\d.]+,\d{2})/.exec(label)![1]!)).toBe(kuhOpex);
      expect(moneyIn(/CAPEX (₺[\d.]+,\d{2})/.exec(label)![1]!)).toBe(kuhCapex);
      const barTotal = moneyIn(label);
      await click(bar);
      await expect(page).toHaveURL(new RegExp(`hastane=${ids.KUH}`));
      await expect.poll(() => titleMoney(tile(page, 'Toplam BT bütçesi'))).toBe(barTotal);
      expect(await titleMoney(tile(page, 'OPEX'))).toBe(kuhOpex);
      await click(page.getByRole('tab', { name: 'OPEX', exact: true }));
      await expect(page).toHaveURL(new RegExp(`hastane=${ids.KUH}`));
      expect(await titleMoney(listTotal(page))).toBe(kuhOpex);
    }
  });

  test('dağıtım editörü yazarken hastane payı anlık değişir; kaydedince hastane süzgeci dağıtım sonrası toplamı gösterir', async ({ page }, info) => {
    const ids = await addHospitals(page);
    await upload(page, info, 'OPEX', ids);
    const item = row('Hasta kayıt sistemi');
    const annual = opexAnnual(item);

    await page.goto('/butce?sekme=dagitim');
    await expect(page.getByText('Dağıtılan kalem yok.', { exact: false }).first()).toBeVisible();
    await press(page, info, page.getByRole('button', { name: 'Kalem ekle' }).first());
    const pick = page.locator('dialog[open]');
    await pick.getByRole('searchbox', { name: 'Kalem, firma ya da ürün ara' }).fill('Hasta kayıt');
    await press(page, info, pick.getByRole('button', { name: /^Hasta kayıt sistemi, Ana Hastane, OPEX/ }));

    const ed = page.locator('dialog[open]');
    await expect(ed.getByRole('heading', { name: 'Dağıtım: Hasta kayıt sistemi' })).toBeVisible();
    const ah = ed.getByRole('textbox', { name: 'Ana Hastane payı (%)' });
    const kuh = ed.getByRole('textbox', { name: 'Kuzey Üniversite payı (%)' });
    // kaynak hastane %100 ile başlar; Kaydet'in nedeni yazılı (kayıtlıyla aynı)
    await expect(ah).toHaveValue('100');
    const rowOf = (name: string) => ed.locator('.alloc-ed__row', { hasText: name });
    expect(moneyIn(await rowOf('Ana Hastane').locator('.alloc-ed__share').innerText())).toBe(annual);

    // yazarken pay TL'si anında değişir (kaydetmeden)
    await ah.fill('60');
    await expect.poll(async () => moneyIn(await rowOf('Ana Hastane').locator('.alloc-ed__share').innerText())).toBe(Math.round(annual * 0.6));
    await expect(ed.locator('.alloc-ed__status')).toContainText('eksik');
    await ed.getByRole('checkbox', { name: 'Dağıtıma dahil: Kuzey Üniversite' }).check();
    await kuh.fill('40');
    await expect.poll(async () => moneyIn(await rowOf('Kuzey Üniversite').locator('.alloc-ed__share').innerText())).toBe(Math.round(annual * 0.4));
    await expect(ed.locator('.alloc-ed__status')).toContainText('Toplam tam %100');
    // önce → sonra: Kuzey Üniversite'nin sonrası = kendi kalemleri + %40 pay
    const kuhDirect = opexAnnual(row('Radyoloji lisansı')) + opexAnnual(row('Yedekleme hizmeti'));
    const kuhAfter = kuhDirect + Math.round(annual * 0.4);
    const pv = ed.getByRole('table', { name: 'Dağıtımın hastane toplamlarına etkisi' });
    expect(moneyIn(await pv.locator('tbody tr', { hasText: 'Kuzey Üniversite' }).locator('td').nth(0).innerText())).toBe(kuhDirect);
    expect(moneyIn(await pv.locator('tbody tr', { hasText: 'Kuzey Üniversite' }).locator('td').nth(1).innerText())).toBe(kuhAfter);

    await press(page, info, ed.getByRole('button', { name: 'Kaydet' }));
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Dağıtılan kalemler' })).toContainText('Hasta kayıt sistemi');
    await expect(page.getByRole('table', { name: 'Dağıtılan kalemler' })).toContainText(/Kuzey Üniversite\s*%\s*40/);

    // Dağıtım sekmesi hastane özeti: sonra = beklenen; toplam sonra = toplam doğrudan
    const summary = page.getByRole('table', { name: 'Hastane başına dağıtım özeti' });
    const kuhRow = summary.locator('tbody tr', { hasText: 'Kuzey Üniversite' });
    expect(moneyIn(await kuhRow.locator('td').nth(1).innerText())).toBe(Math.round(annual * 0.4)); // gelen
    expect(moneyIn(await kuhRow.locator('td').nth(3).innerText())).toBe(kuhAfter);

    // Hastane süzgeci (seçici) → OPEX listesi dağıtım sonrası toplamı gösterir
    await press(page, info, page.getByRole('tab', { name: 'OPEX', exact: true }));
    const all = opexTotal();
    expect(await titleMoney(listTotal(page))).toBe(all);
    await press(page, info, page.getByRole('button', { name: /^Hastane seçimi/ }));
    await press(page, info, page.getByRole('checkbox', { name: 'Kuzey Üniversite' })); // URL'den kontrollü: check() durum değişimini beklerdi
    await expect(page).toHaveURL(new RegExp(`hastane=${ids.KUH}`));
    await expect.poll(() => titleMoney(listTotal(page))).toBe(kuhAfter);
    await expect(page.getByText('dağıtımdan gelen payları dahil', { exact: false }).or(page.getByText('Dağıtımdan gelen paylar dahil.'))).toBeVisible();
    // öbür hastane: kalemin %60'ı kalır
    await page.goto(`/butce?sekme=opex&hastane=${ids.AH}`);
    const ahAfter = OPEX_ROWS.filter((r) => r.hospital === 'AH').reduce((s, r) => s + opexAnnual(r), 0) - Math.round(annual * 0.4);
    await expect.poll(() => titleMoney(listTotal(page))).toBe(ahAfter);
  });

  test('tasarruf hedefi → Mevcut/Tasarruflu anahtarı toplamı değiştirir', async ({ page }, info) => {
    const { opex } = await seedBoth(page, info);
    const target = 2_000_000; // 20.000 TL
    const item = row('Hasta kayıt sistemi');

    // hedef yokken anahtar ve kutu yok
    await page.goto('/butce');
    await expect(tile(page, 'OPEX')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Mevcut / Tasarruflu' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Tasarruf senaryosu', exact: true })).toHaveCount(0);

    // hedef kalem panelinden girilir
    await page.goto('/butce?sekme=opex');
    await press(page, info, itemRow(page, item.name));
    const panel = page.locator('.budget-item-panel');
    await expect(panel).toContainText(item.name);
    const form = panel.locator('.budget-form', { has: page.getByLabel('Hedef değeri') });
    await form.getByLabel('Hedef değeri').fill('20.000');
    await press(page, info, form.getByRole('button', { name: 'Kaydet' }));
    await expect(panel.locator('.budget-fact', { hasText: 'Hedef' }).first()).toContainText('₺20.000,00');
    await closePanel(page, info);

    // Pano: kutu hedefe eşit; liste her zaman mevcut tutarları gösterir
    await press(page, info, page.getByRole('tab', { name: 'Pano', exact: true }));
    expect(await titleMoney(tile(page, 'Tasarruf senaryosu'))).toBe(target);
    const totalBefore = await titleMoney(tile(page, 'Toplam BT bütçesi'));
    expect(await titleMoney(tile(page, 'OPEX'))).toBe(opex);
    const sw = page.getByRole('switch', { name: 'Mevcut / Tasarruflu' });
    await expect(sw).not.toBeChecked();
    await expect(page.getByText('Gösterilen: mevcut tutarlar')).toBeVisible();

    await press(page, info, sw);
    await expect(sw).toBeChecked();
    await expect(page.getByText('Gösterilen: tasarruflu tutarlar')).toBeVisible();
    await expect.poll(() => titleMoney(tile(page, 'OPEX'))).toBe(opex - target);
    expect(await titleMoney(tile(page, 'Toplam BT bütçesi'))).toBe(totalBefore - target);
    expect(await titleMoney(tile(page, 'CAPEX'))).toBe(capexTotal());

    // Tasarruf sekmesi ve geri dönüş: anahtar korunur, listeler mevcut tutarda kalır
    await press(page, info, page.getByRole('tab', { name: 'Tasarruf', exact: true }));
    await expect(page.getByRole('table', { name: 'Tasarruf hedefi olan kalemler' })).toContainText(item.name);
    expect(moneyIn(await page.locator('.save-tab__figs .budget-card').first().innerText())).toBe(target);
    await press(page, info, page.getByRole('tab', { name: 'OPEX', exact: true }));
    expect(await titleMoney(listTotal(page))).toBe(opex);
    await press(page, info, page.getByRole('tab', { name: 'Pano', exact: true }));
    await expect(page.getByRole('switch', { name: 'Mevcut / Tasarruflu' })).toBeChecked();
    await press(page, info, page.getByRole('switch', { name: 'Mevcut / Tasarruflu' }));
    await expect.poll(() => titleMoney(tile(page, 'OPEX'))).toBe(opex);
  });

  test('yeniden yükleme firma ve dağıtımı korur', async ({ page }, info) => {
    const { ids, opex } = await seedBoth(page, info);
    const items = await itemIds(page);

    // firma arayüzden, dağıtım uçtan (editör ayrı testte)
    await page.goto('/butce?sekme=opex');
    await press(page, info, itemRow(page, 'Bulut depolama'));
    const panel = page.locator('.budget-item-panel');
    const classify = panel.locator('.budget-form', { has: page.getByLabel('Firma', { exact: true }) });
    await classify.getByLabel('Firma', { exact: true }).fill('Yeni Firma Ltd');
    await press(page, info, classify.getByRole('button', { name: 'Kaydet' }));
    await expect(itemRow(page, 'Bulut depolama')).toContainText('Yeni Firma Ltd');
    expect((await api(page, 'PUT', `/api/budget/items/${items['Hasta kayıt sistemi']}/allocation`, { shares: [{ hospitalId: ids.AH, bp: 7000 }, { hospitalId: ids.KUH, bp: 3000 }] })).status).toBe(200);

    // aynı dosya yeniden: eşleşen kalemlerin düzenlemeleri korunur, yeni soru çıkmaz
    const files = await budgetFiles();
    await page.goto('/butce?sekme=yukleme');
    await expect(page.getByText(/^Güncel sürüm: /).first()).toBeVisible();
    await chooseFile(page, 'OPEX', files.opex);
    await expect(page.getByText('5 kalem değişmedi', { exact: false })).toBeVisible();
    expect(await answerQuestions(page, info, { hospitals: ids })).toBe(0);
    await expect(page.getByRole('button', { name: 'Onayla ve yeni sürüm oluştur' })).toBeEnabled();
    expect(await previewTotal(page)).toBe(opex);
    await commit(page, info);
    const count = (label: string) => page.locator('.budget-done .budget-fact', { hasText: label }).locator('dd');
    await expect(count('Toplam kalem')).toHaveText('5');
    await expect(count('Değişmeyen')).toHaveText('5');
    await expect(count('Yeni')).toHaveText('0');
    await expect(count('Kaldırılan')).toHaveText('0');

    // iki sürüm var, fark yok
    await expect(page.getByRole('table', { name: 'Bütçe sürümleri' }).locator('tbody tr')).toHaveCount(3);

    // firma ve dağıtım yerinde
    await page.goto('/butce?sekme=opex');
    await expect(itemRow(page, 'Bulut depolama')).toContainText('Yeni Firma Ltd');
    expect(await titleMoney(listTotal(page))).toBe(opex);
    await page.goto('/butce?sekme=dagitim');
    const list = page.getByRole('table', { name: 'Dağıtılan kalemler' });
    await expect(list).toContainText('Hasta kayıt sistemi');
    await expect(list).toContainText(/Ana Hastane\s*%\s*70/);
    await expect(list).toContainText(/Kuzey Üniversite\s*%\s*30/);
  });

  test('user rolü: Bütçe\'yi görür, düzenleme/yükleme denetimi yok, sürümleri görür', async ({ page }, info) => {
    const { ids, opex, capex } = await seedBoth(page, info);
    const items = await itemIds(page);
    expect((await api(page, 'PUT', `/api/budget/items/${items['Güvenlik duvarı bakımı']}/saving`, { mode: 'amount', value: 1_000_000 })).status).toBe(200);
    expect((await api(page, 'PUT', `/api/budget/items/${items['Hasta kayıt sistemi']}/allocation`, { shares: [{ hospitalId: ids.AH, bp: 6000 }, { hospitalId: ids.KUH, bp: 4000 }] })).status).toBe(200);

    await switchRole(page, 'user');
    const budgetResponse = page.waitForResponse((r) => r.url().endsWith(`/api/budget/${YEAR}`) && r.request().method() === 'GET');
    await page.goto('/butce');
    expect((await budgetResponse).headers()['cache-control'] ?? '').toContain('no-store');
    await expect(page.getByRole('heading', { level: 1, name: 'Bütçe' })).toBeVisible();
    await expect(page).toHaveTitle('Bütçe · Organizasyon şeması');
    // kenar çubuğunda Bütçe girişi
    await expect(page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('link', { name: 'Bütçe', exact: true })).toBeVisible();
    // altı sekmenin hepsi
    for (const name of ['Pano', 'OPEX', 'CAPEX', 'Dağıtım', 'Tasarruf', 'Yükleme ve sürümler']) {
      await expect(page.getByRole('tab', { name, exact: true })).toBeVisible();
    }

    // Pano: sayılar var, "Artış %" ve yazma denetimi yok
    expect(await titleMoney(tile(page, 'OPEX'))).toBe(opex);
    expect(await titleMoney(tile(page, 'CAPEX'))).toBe(capex);
    await expect(page.getByLabel('Artış %')).toHaveCount(0);
    expect(await visibleWriteControls(page)).toEqual([]);

    // OPEX: kalem listesi var; onay kutusu, toplu işlem, firma yönetimi yok; panel salt okunur
    await press(page, info, page.getByRole('tab', { name: 'OPEX', exact: true }));
    await expect(page.getByRole('table', { name: 'OPEX kalemleri' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /^Seç: / })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Görünen bütün kalemleri seç' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Firmaları yönet' })).toHaveCount(0);
    await press(page, info, itemRow(page, 'Güvenlik duvarı bakımı'));
    const panel = page.locator('.budget-item-panel');
    await expect(panel).toContainText('Güvenlik duvarı bakımı');
    await expect(panel.getByRole('textbox')).toHaveCount(0);
    await expect(panel.getByRole('combobox')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^Dağıtıma al|^Dağıtımı düzenle/ })).toHaveCount(0);
    await expect(panel).toContainText('₺10.000,00'); // tasarruf hedefi görünür, düzenlenemez
    expect(await visibleWriteControls(page)).toEqual([]);
    await closePanel(page, info);

    // Dağıtım ve Tasarruf: içerik var, yazma denetimi yok
    await press(page, info, page.getByRole('tab', { name: 'Dağıtım', exact: true }));
    await expect(page.getByRole('table', { name: 'Dağıtılan kalemler' })).toContainText('Hasta kayıt sistemi');
    await expect(page.getByRole('button', { name: 'Kalem ekle' })).toHaveCount(0);
    await press(page, info, page.getByRole('button', { name: 'Aç: Hasta kayıt sistemi' }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Dağıtım (salt okunur): Hasta kayıt sistemi' })).toBeVisible();
    await expect(dlg.getByRole('textbox')).toHaveCount(0);
    await expect(dlg.getByRole('checkbox')).toHaveCount(0);
    await expect(dlg.getByRole('button', { name: /^Kaydet|^Eşit böl|^Dağıtımı kaldır/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await press(page, info, page.getByRole('tab', { name: 'Tasarruf', exact: true }));
    await expect(page.getByRole('table', { name: 'Tasarruf hedefi olan kalemler' })).toContainText('Güvenlik duvarı bakımı');
    await expect(page.getByRole('button', { name: 'Tasarrufları temizle' })).toHaveCount(0);

    // Yükleme ve sürümler: yükleme kartı yok, sürümler tablosu var
    await press(page, info, page.getByRole('tab', { name: 'Yükleme ve sürümler' }));
    await expect(page.getByRole('heading', { name: 'Sürümler', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bütçe dosyası yükle' })).toHaveCount(0);
    await expect(page.getByLabel('OPEX Excel dosyası (.xlsx)')).toHaveCount(0);
    await expect(page.getByLabel('CAPEX Excel dosyası (.xlsx)')).toHaveCount(0);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    const versions = page.getByRole('table', { name: 'Bütçe sürümleri' });
    await expect(versions.locator('tbody tr')).toHaveCount(2);
    const totals = (await versions.locator('tbody td.num').allInnerTexts()).map(parseMoney).sort((a, b) => a - b);
    expect(totals).toEqual([opex, capex].sort((a, b) => a - b));

    // süzgeç ve çubuk tıklamasından sonra URL'de tutar yok, localStorage'da bütçe tutarı yok (süzgeç son adımda: öbür adımları daraltmasın)
    await press(page, info, page.getByRole('tab', { name: 'Pano', exact: true }));
    await press(page, info, page.getByRole('list', { name: 'Hastane başına' }).getByRole('button', { name: /^Kuzey Üniversite: / }));
    await expect(page).toHaveURL(new RegExp(`hastane=${ids.KUH}`));
    const url = page.url();
    expect(url).not.toContain('₺');
    expect(url).not.toMatch(/\d{1,3}(\.\d{3})+/);
    expect(decodeURIComponent(url)).not.toMatch(/\d{1,3}(\.\d{3})+/);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toContain('₺');
    expect(stored).not.toMatch(/\d{1,3}(\.\d{3})+/);
    expect(stored).not.toContain(String(opex));

    // sunucu da reddeder (CSRF geçerli; ret rolden)
    const w = await api(page, 'PUT', `/api/budget/items/${items['Bulut depolama']}/saving`, { mode: 'amount', value: 100 });
    expect(w.status).toBe(403);
    const up = await api(page, 'POST', `/api/budget/${YEAR}/savings/clear`);
    expect(up.status).toBe(403);
  });

  test('bütçe yokken boş durum', async ({ page }, info) => {
    await page.goto('/butce');
    await expect(page.getByRole('heading', { level: 1, name: 'Bütçe' })).toBeVisible();
    // Pano: yalnız Personel kutusu ve boş durum
    await expect(page.getByText('Bu yıl için bütçe yüklenmedi.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Personel', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'OPEX', exact: true })).toHaveCount(0);
    for (const tab of ['OPEX', 'CAPEX', 'Dağıtım', 'Tasarruf']) {
      await press(page, info, page.getByRole('tab', { name: tab, exact: true }));
      await expect(page.getByText('Bu yıl için bütçe yüklenmedi.')).toBeVisible();
    }
    // yükleme sekmesi sürüm yokken de açılır: ilk yükleme buradan
    await press(page, info, page.getByRole('tab', { name: 'Yükleme ve sürümler' }));
    await expect(page.getByLabel('OPEX Excel dosyası (.xlsx)')).toBeEnabled();
    await expect(page.getByLabel('CAPEX Excel dosyası (.xlsx)')).toBeEnabled();
    await expect(page.getByText('Bu yıl için sürüm yok.')).toHaveCount(3); // iki kart + sürümler bölümü
    // user: aynı boş durum, yükleme kartı yok
    await switchRole(page, 'user');
    await page.goto('/butce?sekme=yukleme');
    await expect(page.getByRole('heading', { name: 'Sürümler', exact: true })).toBeVisible();
    await expect(page.getByText('Bu yıl için sürüm yok.')).toBeVisible();
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await page.goto('/butce');
    await expect(page.getByText('Bu yıl için bütçe yüklenmedi.')).toBeVisible();
  });
});
