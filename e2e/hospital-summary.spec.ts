// Hastane özeti (/hastane-ozeti): matris (kadro yeri × hizmet verilen hastane) ve kişi × hastane efor tablosu.
// Canlıda salt okunur; senaryoda (yönetici) yüzde ve kadro yeri düzenlenir. Toplam %100 değilken işlem gönderilmez, Esc
// taslağı geri alır; işlem başarısız olursa hücre görünüm değerine döner. Menü ve iki yönlü bağlantılar senaryoyu taşır.
import type { Locator, Page, TestInfo } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';
import { changesCount, fullName, openChanges, org, type OrgLite } from './support/scenario.ts';

type Person = OrgLite['people'][number];

const grid = (page: Page) => page.locator('.sum-grid__table');
const rowOf = (page: Page, p: Person) => grid(page).locator(`tbody tr[data-person="${p.id}"]`);
const pctInput = (page: Page, p: Person, hospital: string) => page.getByRole('textbox', { name: `${fullName(p)}, ${hospital} yüzdesi`, exact: true });
const totalCell = (row: Locator) => row.locator('td').nth(-2);
/** Alt satırda bir hastanenin tutarı (tam tutar title'da); sütun sırası tablo başlığından. */
async function footOf(page: Page, hospitalName: string): Promise<string | null> {
  const heads = await grid(page).locator('thead th').evaluateAll((xs) => xs.map((x) => x.getAttribute('title')));
  const i = heads.indexOf(hospitalName) - 3;
  return grid(page).locator('tfoot td.num').nth(i).getAttribute('title');
}

async function openSummary(page: Page, scenarioId?: string) {
  await page.goto(scenarioId ? `/hastane-ozeti?senaryo=${scenarioId}` : '/hastane-ozeti');
  await grid(page).waitFor();
  await page.waitForTimeout(300);
}

async function newScenario(page: Page, name: string): Promise<string> {
  const sc = (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body;
  return sc.id;
}

/** Ada göre tabloyu süzer (kişinin satırı görünür olsun; telefon dahil). */
async function findRow(page: Page, p: Person): Promise<Locator> {
  await page.getByRole('searchbox', { name: 'Ad ara' }).fill(fullName(p));
  const row = rowOf(page, p);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

/** Odak satırdan çıkar (satır dışındaki arama kutusuna). */
async function leaveRow(page: Page) {
  await page.getByRole('searchbox', { name: 'Ad ara' }).focus();
}

const hospitalCode = (o: OrgLite, id: string) => (o.hospitals.find((h) => h.id === id) as unknown as { code: string }).code;

test.describe('hastane özeti, büyük tohum', () => {
  seedEach('large');

  test('canlı: matris bütün hastaneleri gösterir, toplamlar Hastaneler panosuyla aynı, giriş alanı yok', async ({ page }) => {
    const o = await (async () => { await page.goto('/hastane-ozeti'); return org(page); })();
    await grid(page).waitFor();
    const rowHeads = page.locator('.sum-matrix tbody th');
    await expect(rowHeads).toHaveCount(o.hospitals.length);
    await expect(page.locator('.sum-matrix thead .sum-matrix__col')).toHaveCount(o.hospitals.length);
    await expect(grid(page).locator('input, select')).toHaveCount(0);
    await expect(page.getByText('Canlı yapı salt okunur.', { exact: false })).toBeVisible();
    const active = o.people.filter((p) => p.active).length;
    await expect(page.locator('.sum-filters__count')).toHaveText(`${active} kişi`);

    // İlk hastanenin kadro maliyeti: matris satır toplamı (title = tam tutar) ile Hastaneler sütun başlığı aynı
    const first = o.hospitals[0]!;
    const rowTotal = await page.locator('.sum-matrix tbody tr').first().locator('.sum-matrix__total').getAttribute('title');
    await page.goto('/hastaneler');
    const col = page.locator(`.hosp-col[data-column-id="${first.id}"]`);
    await col.locator('.hosp-fig').first().waitFor();
    const payroll = (await col.locator('.hosp-fig').first().locator('dd').textContent())?.trim();
    // Hastaneler'deki dd görünen tutarla birlikte ekran okuyucu metni de taşır; tam tutar içinde geçmeli
    expect(rowTotal).toBeTruthy();
    expect(payroll).toContain(rowTotal!);
  });

  test('senaryo: yüzde değiştir → satırdan çık → matris, alt satır ve değişiklik listesi değişir; geri al → eski hal', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const other = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet yüzde');
    await openSummary(page, id);
    const row = await findRow(page, p);
    const footBefore = await footOf(page, other.name);

    await pctInput(page, p, own.name).fill('60');
    await pctInput(page, p, other.name).fill('40');
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    await leaveRow(page);
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(totalCell(row)).toHaveText('%100');
    await expect(row.locator('td.is-changed')).toHaveCount(2);
    await expect(pctInput(page, p, other.name)).toHaveValue('40');
    const footAfter = await footOf(page, other.name);
    expect(footAfter).not.toBe(footBefore);
    await expect(grid(page).locator('tfoot .sum-cell__delta').first()).toBeVisible();
    // Matris: kadro yeri → diğer hastane hücresinde senaryo farkı
    const cell = page.locator('.sum-cell__btn', { has: page.locator('.sum-cell__delta') }).first();
    await expect(cell).toBeVisible();

    await openChanges(page, info);
    await press(page, info, page.getByRole('button', { name: /^Geri al:/ }).first());
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    await expect(pctInput(page, p, other.name)).toHaveValue('');
    await expect(row.locator('td.is-changed')).toHaveCount(0);
  });

  test('senaryo: toplam %95 iken işlem gönderilmez, uyarı görünür; Esc geri alır', async ({ page }) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet %95');
    await openSummary(page, id);
    const row = await findRow(page, p);
    const input = pctInput(page, p, own.name);
    await input.fill('95');
    await expect(totalCell(row)).toContainText('%95');
    await expect(totalCell(row)).toContainText('%100 olmalı');
    await leaveRow(page);
    await page.waitForTimeout(300);
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    await expect(page.locator('.sum-grid p.sr-only[aria-live]')).toContainText('Değişiklik gönderilmedi');
    await input.focus();
    await input.press('Escape');
    await expect(input).toHaveValue('100');
    await expect(totalCell(row)).toHaveText('%100');
  });

  test('senaryo: varsayılan eforlu kişinin kadro yeri değişince efor taşınır, hücreler işaretli', async ({ page }) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const to = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet kadro');
    await openSummary(page, id);
    const row = await findRow(page, p);
    await row.getByRole('combobox', { name: `${fullName(p)}, kadro yeri` }).selectOption(to.id);
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(pctInput(page, p, to.name)).toHaveValue('100');
    await expect(row.locator('td.is-changed')).toHaveCount(3);
    await expect(page.locator('.page--summary > p[aria-live]')).toHaveText(`${fullName(p)}: kadro yeri ${hospitalCode(o, to.id)}.`);
  });

  test('senaryo: dağıtılmış eforlu kişinin kadro yeri değişince efor korunur, duyuru söyler', async ({ page }) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length > 1)!;
    const to = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet efor korunur');
    await openSummary(page, id);
    const row = await findRow(page, p);
    const before = await row.locator('input').evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value));
    await row.getByRole('combobox', { name: `${fullName(p)}, kadro yeri` }).selectOption(to.id);
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(page.locator('.page--summary > p[aria-live]')).toContainText('Efor dağılımı korunuyor');
    expect(await row.locator('input').evaluateAll((xs) => xs.map((x) => (x as HTMLInputElement).value))).toEqual(before);
  });

  test('matris hücresine tıkla → tablo süzülür; çipten kaldır', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    await grid(page).waitFor();
    const active = o.people.filter((p) => p.active).length;
    const p = o.people.find((x) => x.active && x.effort.some((e) => e.hospitalId !== x.payrollHospitalId))!;
    const served = p.effort.find((e) => e.hospitalId !== p.payrollHospitalId)!.hospitalId;
    const r = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const c = o.hospitals.find((h) => h.id === served)!;
    const cell = page.getByRole('button', { name: new RegExp(`^${r.name} kadrosundan ${c.name} hastanesine:`) });
    await press(page, info, cell);
    await expect(cell).toHaveAttribute('aria-pressed', 'true');
    const expected = o.people.filter((x) => x.active && x.payrollHospitalId === r.id && x.effort.some((e) => e.hospitalId === c.id && e.bp > 0)).length;
    await expect(grid(page).locator('tbody tr[data-person]')).toHaveCount(expected);
    await expect(page.locator('.sum-grid__foot-label')).toHaveText(`Süzülen ${expected} kişi için`);
    await press(page, info, page.locator('.sum-filters .filter-chip'));
    await expect(grid(page).locator('tbody tr[data-person]')).toHaveCount(active);
    await expect(cell).toHaveAttribute('aria-pressed', 'false');
  });

  test('işlem başarısız olursa (409) hücre görünüm değerine döner ve hata görünür', async ({ page }) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const other = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet 409');
    await openSummary(page, id);
    await page.route(`**/api/scenarios/${id}/ops`, (route) => (route.request().method() === 'POST'
      ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'invalidOp', message: 'Sınama hatası' }) })
      : route.continue()));
    await findRow(page, p);
    await pctInput(page, p, own.name).fill('50');
    await pctInput(page, p, other.name).fill('50');
    await leaveRow(page);
    await expect(page.getByRole('region', { name: 'Bildirimler' }).getByText('Değişiklik kaydedilemedi ve geri alındı.', { exact: false })).toBeVisible();
    await expect(pctInput(page, p, own.name)).toHaveValue('100');
    await expect(pctInput(page, p, other.name)).toHaveValue('');
    await expect(changesCount(page)).toHaveText(/\(0\)/);
  });

  test('menü: Hastane özeti Hastaneler\'in üstünde; iki sayfa arasında bir tıkla geçilir, senaryo taşınır', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const id = await newScenario(page, 'E2E özet gezinme');
    const hrefs = await page.locator('.rail__list a').evaluateAll((xs) => xs.map((x) => new URL((x as HTMLAnchorElement).href).pathname));
    expect(hrefs.indexOf('/hastane-ozeti')).toBeGreaterThanOrEqual(0);
    expect(hrefs.indexOf('/hastane-ozeti')).toBe(hrefs.indexOf('/hastaneler') - 1);

    await openSummary(page, id);
    await press(page, info, page.getByRole('link', { name: 'Hastane kadroları' }));
    await expect(page).toHaveURL(new RegExp(`/hastaneler\\?senaryo=${id}`));
    await press(page, info, page.locator('.hosp-page__summary'));
    await expect(page).toHaveURL(new RegExp(`/hastane-ozeti\\?senaryo=${id}`));
  });

  /** Noktadaki en üst öğe verilen öğenin içinde mi (yapışkan sütun/başlık/alt satır altında kalmamış). */
  const onTop = (l: Locator) => l.evaluate((el) => {
    const b = el.getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return Boolean(top && (el === top || el.contains(top)));
  });

  test('alt satır: yatay kaydırınca hastane toplamları yapışkan etiketin altında kalmaz (F-I1)', async ({ page }) => {
    await openSummary(page);
    const o = await org(page);
    const scroller = page.locator('.sum-grid-scroll');
    await scroller.scrollIntoViewIfNeeded();
    // İlk hastane sütununun gövde hücresi yapışkan kişi sütununun hemen sağına gelecek kadar kaydır
    await scroller.evaluate((el) => {
      const th = el.querySelector('tbody th')!.getBoundingClientRect();
      const firstHosp = el.querySelector('thead th.sum-grid__hosp')!.getBoundingClientRect();
      el.scrollLeft += firstHosp.left - th.right;
    });
    await page.waitForTimeout(200);
    const foot = grid(page).locator('tfoot td.num').first();
    await expect(foot).toHaveAttribute('title', /₺/);
    expect(await onTop(foot), `${o.hospitals[0]!.name} alt toplamı görünür`).toBe(true);
  });

  test('klavye: satırda Shift+Tab ile geri gelinen alan yapışkan sütunun altında kalmaz (F-I2)', async ({ page }) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet klavye');
    await openSummary(page, id);
    await findRow(page, p);
    const last = o.hospitals[o.hospitals.length - 1]!;
    await pctInput(page, p, last.name).focus();
    const select = page.getByRole('combobox', { name: `${fullName(p)}, kadro yeri` });
    for (let i = 0; i < o.hospitals.length + 2; i++) {
      await page.keyboard.press('Shift+Tab');
      if (await select.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(select).toBeFocused();
    await page.waitForTimeout(200);
    expect(await onTop(select), 'kadro seçici görünür').toBe(true);
  });

  test('gönderilmemiş taslak varken "Hastane kadroları", senaryo seçici ve Onayla önce uyarır (F-I3)', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet çıkış');
    await openSummary(page, id);
    await findRow(page, p);
    await pctInput(page, p, own.name).fill('95');
    await leaveRow(page);
    const dlg = page.locator('dialog[open]');
    const cancel = async () => {
      await expect(dlg).toContainText('Gönderilmemiş yüzde değişikliği');
      await press(page, info, dlg.getByRole('button', { name: 'Vazgeç' }));
      await expect(dlg).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/hastane-ozeti\\?senaryo=${id}`));
      await expect(pctInput(page, p, own.name)).toHaveValue('95');
    };
    await press(page, info, page.getByRole('link', { name: 'Hastane kadroları' }));
    await cancel();
    await page.getByRole('combobox', { name: /^Senaryo/ }).first().selectOption({ label: 'Canlı yapı' });
    await cancel();
    await press(page, info, page.getByRole('link', { name: 'Canlıya dön' }));
    await cancel();
    await press(page, info, page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla', exact: true }));
    await cancel();
  });

  test('değişiklik listesinde "Şemada göster" kişiyi tabloda gösterir (F-I4)', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const other = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E özet göster');
    await openSummary(page, id);
    await findRow(page, p);
    await pctInput(page, p, own.name).fill('50');
    await pctInput(page, p, other.name).fill('50');
    await leaveRow(page);
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await page.getByRole('searchbox', { name: 'Ad ara' }).fill('zzzz-yok');
    await expect(rowOf(page, p)).toHaveCount(0);
    await openChanges(page, info);
    await press(page, info, page.getByRole('button', { name: /^Şemada göster:/ }).first());
    await expect(rowOf(page, p)).toBeVisible();
    await expect(rowOf(page, p)).toBeInViewport();
  });

  test.describe('kullanıcı (user)', () => {
    test.use({ role: 'user' });
    test('senaryo açıkken de giriş alanı yok', async ({ page, playwright, authFile }) => {
      // Senaryoyu yönetici oluşturur (kullanıcı yazamaz)
      const req = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const me = await (await req.get('/api/auth/me')).json() as { csrf: string };
      const r = await req.post('/api/scenarios', { data: { name: 'E2E özet kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: { origin: BASE, 'x-csrf-token': me.csrf } });
      expect(r.status()).toBe(201);
      const id = (await r.json() as { id: string }).id;
      await req.dispose();
      await openSummary(page, id);
      await expect(grid(page).locator('input, select')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Onayla' })).toHaveCount(0);
    });
  });
});
