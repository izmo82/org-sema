// Maliyeti sıfırla (senaryoda çıkış): yönetici taslak senaryoda Hastane özeti ya da Hastane kadrolarındaki kutuyla kişinin
// maliyetini 0 yapar; özet "Sıfırlanan maliyet" satırı ve hastane toplamı değişir, kişi kadro sayısında kalır, kartta
// "Çıkış (senaryo)" rozeti çıkar, değişiklik listesi "… maliyet sıfırlandı (çıkış)" der; onayda kişi canlıdan çıkar.
// `user` rozeti ve satırı görür, kutuyu görmez. Kutu 40 px dokunma alanlıdır, yapışkan kişi sütununu genişletmez,
// etiketten başlayan sürükleme kutuyu değiştirmez ve komşu denetimin tıklamasını çalmaz.
// Tutarlar sayfadan okunur (title = tam tutar); koda gömülü para yok.
import type { Locator, Page, TestInfo } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, isTouch, press, seedEach, test } from './support/fixtures.ts';
import { changesCount, closeChanges, fullName, openChanges, org, scenarioCommand, type OrgLite } from './support/scenario.ts';

type Person = OrgLite['people'][number];

const grid = (page: Page) => page.locator('.sum-grid__table');
const rowOf = (page: Page, p: Person) => grid(page).locator(`tbody tr[data-person="${p.id}"]`);
const boxName = (p: Person) => `Maliyeti sıfırla: ${fullName(p)}`;
const boxOf = (scope: Page | Locator, p: Person) => scope.getByRole('checkbox', { name: boxName(p), exact: true });
/** Onay kutusunun etiketi (dokunma alanı bu öğedir). */
const labelOf = (box: Locator) => box.locator('xpath=ancestor::label[1]');
const kurus = (s: string | null) => Number((s ?? '').replace(/\D/g, ''));
const zeroedRow = (page: Page) => page.locator('.sum-matrix tfoot tr.sum-matrix__zeroed');
const col = (page: Page, id: string) => page.locator(`.hosp-col[data-column-id="${id}"]`);

/** Hastane (ad) matriste kaçıncı sütun: tablo başlığındaki düğme title'ından. */
async function colIndex(page: Page, hospitalName: string): Promise<number> {
  const titles = await page.locator('.sum-matrix thead .sum-head').evaluateAll((xs) => xs.map((x) => x.getAttribute('title')));
  const i = titles.indexOf(hospitalName);
  expect(i, `matriste ${hospitalName} sütunu`).toBeGreaterThanOrEqual(0);
  return i;
}
/** Matrisin "Toplam" satırında hastane sütununun tam tutarı (kuruş). */
const colTotal = async (page: Page, i: number) => kurus(await page.locator('.sum-matrix tfoot tr').first().locator('td').nth(i).getAttribute('title'));

async function openSummary(page: Page, scenarioId?: string) {
  await page.goto(scenarioId ? `/hastane-ozeti?senaryo=${scenarioId}` : '/hastane-ozeti');
  await grid(page).waitFor();
  await page.waitForTimeout(300);
}
async function openHospitals(page: Page, scenarioId?: string) {
  await page.goto(scenarioId ? `/hastaneler?senaryo=${scenarioId}` : '/hastaneler');
  await page.locator('.hosp-col').first().waitFor();
  await page.waitForTimeout(500);
}

async function newScenario(page: Page, name: string): Promise<{ id: string; revision: number }> {
  return (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body;
}

/** Kadro hastanesinde tek hastaneye %100 çalışan, birimi olan, dağıtıcı olmayan aktif kişi (tutarı tek sütuna düşer). */
function pick(o: OrgLite, skip: string[] = []): Person {
  const regular = new Set(o.hospitals.filter((h) => !h.isDistributor).map((h) => h.id));
  const p = o.people.find((x) => x.active && x.unitId && !skip.includes(x.id) && regular.has(x.payrollHospitalId) && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId);
  expect(p, 'uygun kişi').toBeTruthy();
  return p!;
}

/** Ada göre tabloyu süzer (kişinin satırı görünür olsun; telefon dahil). */
async function findRow(page: Page, p: Person): Promise<Locator> {
  await page.getByRole('searchbox', { name: 'Ad ara' }).fill(fullName(p));
  const row = rowOf(page, p);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

/** Kişinin kadro satırını görünür yapar: telefonda sütunu seçer, birim grubu kapalıysa açar (hospitals.spec ile aynı). */
async function showRow(page: Page, info: TestInfo, o: OrgLite, p: Person): Promise<Locator> {
  const c = col(page, p.payrollHospitalId);
  const picker = page.getByRole('radiogroup', { name: 'Gösterilen hastane' }).or(page.getByRole('combobox', { name: 'Gösterilen hastane' }));
  if (!(await c.isVisible()) && (await picker.isVisible())) {
    const h = o.hospitals.find((x) => x.id === p.payrollHospitalId)!;
    if ((await picker.getAttribute('role')) === 'radiogroup') await press(page, info, picker.getByRole('radio', { name: new RegExp(h.name) }));
    else await picker.selectOption({ label: h.name });
  }
  await expect(c).toBeVisible();
  const unit = o.units.find((u) => u.id === p.unitId);
  const row = c.locator('.roster-row').filter({ has: page.locator('.roster-row__name', { hasText: new RegExp(`^${fullName(p)}$`) }) }).first();
  if (!(await row.isVisible())) {
    const toggle = c.locator('.roster-group').filter({ hasText: unit?.name ?? 'Birimsiz' }).locator('.roster-group__toggle').first();
    await press(page, info, toggle);
  }
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

test.describe('maliyeti sıfırla, yönetici', () => {
  seedEach('large');

  test('Hastane özeti: kutu → "Sıfırlanan maliyet" satırı (1 kişi, hastanenin tutarı), hastane toplamı o kadar düşer, kişi kadro sayısında kalır', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const sc = await newScenario(page, 'E2E maliyeti sıfırla özet');
    await openSummary(page, sc.id);
    const i = await colIndex(page, own.name);
    const row = await findRow(page, p);
    const costCell = row.locator('td.sum-grid__cost');
    const orig = kurus(await costCell.getAttribute('title'));
    expect(orig, 'kişinin yıllık maliyeti sayfada görünür').toBeGreaterThan(0);
    const totalBefore = await colTotal(page, i);
    const headBefore = await page.locator('.sum-matrix thead .sum-head__meta').nth(i).innerText();
    await expect(zeroedRow(page)).toHaveCount(0);
    await expect(row.locator('.costzero-badge')).toHaveCount(0);

    const box = boxOf(row, p);
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(changesCount(page)).toHaveText(/\(1\)/);

    // Sıfırlanan maliyet satırı: "1 kişi" ve hastanenin tutarı = kişinin özgün maliyeti
    const z = zeroedRow(page);
    await expect(z).toBeVisible();
    await expect(z.locator('th')).toContainText('Sıfırlanan maliyet');
    await expect(z.locator('th')).toContainText('1 kişi');
    expect(kurus(await z.locator('td').nth(i).getAttribute('title'))).toBe(orig);
    expect(kurus(await z.locator('td').last().getAttribute('title')), 'satır toplamı').toBe(orig);
    // Hastane toplamı o kadar düşer; kadro sayısı değişmez
    await expect.poll(() => colTotal(page, i)).toBe(totalBefore - orig);
    expect(await page.locator('.sum-matrix thead .sum-head__meta').nth(i).innerText(), 'kişi kadro sayısında kalır').toBe(headBefore);
    // Kişi satırı: rozet, 0 maliyet, "sıfırlandı" notu, kutu işaretli
    await expect(row).toBeVisible();
    await expect(row.locator('.costzero-badge')).toHaveText('Çıkış (senaryo)');
    await expect(costCell.locator('.costzero-was')).toContainText('sıfırlandı');
    await expect(box).toBeChecked();
    void info;
  });

  test('uçtan uca: özette işaretle → kadrolarda rozet ve işaretli kutu → kaldırınca satır gider (geri alındı yok) → yeniden işaretle → liste → onay → canlıda kişi yok', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const sc = await newScenario(page, 'E2E maliyeti sıfırla akış');
    await openSummary(page, sc.id);
    const row = await findRow(page, p);
    await boxOf(row, p).check();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(zeroedRow(page)).toBeVisible();

    // Hastane kadroları: rozet + işaretli kutu
    await openHospitals(page, sc.id);
    const r1 = await showRow(page, info, o, p);
    await expect(r1.locator('.costzero-badge')).toHaveText('Çıkış (senaryo)');
    await expect(boxOf(r1, p)).toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    // Sütun başlıklarında "Sıfırlanan maliyet" satırı (kullanıcı 2026-12-11): her sütunda, en az birinde eksi tutar, kırmızı
    const zFigs = page.locator('.hosp-col .hosp-fig--zeroed');
    await expect(zFigs).toHaveCount(o.hospitals.length);
    await expect(zFigs.first().locator('dt')).toHaveText('Sıfırlanan maliyet');
    const zNeg = zFigs.locator('dd').filter({ hasText: /^[-−]/ });
    await expect(zNeg.first()).toBeVisible();
    const colors = await zNeg.first().evaluate((dd) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--danger)';
      document.body.append(probe);
      const danger = getComputedStyle(probe).color;
      probe.remove();
      return { dd: getComputedStyle(dd).color, danger };
    });
    expect(colors.dd).toBe(colors.danger);
    // Kadro hastanesinde (kullanıcı 2026-12-14): eksi yalnız kişinin kadro hastanesi sütununda; orada önceki − sıfırlanan = kalan.
    // Efor payı maliyeti satırı yok (kullanıcı 2026-12-14: kafa karıştırıyor).
    const fig = (id: string, label: string) => col(page, id).locator('.hosp-fig').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd');
    for (const h of o.hospitals) {
      if (h.id === own.id) await expect(fig(h.id, 'Sıfırlanan maliyet')).toHaveText(/^[-−]/);
      else await expect(fig(h.id, 'Sıfırlanan maliyet'), `${h.name}: kadrosunda çıkış yok`).not.toHaveText(/^[-−]/);
    }
    const full = async (l: Locator) => kurus(await l.locator('.sr-only').textContent());
    const zeroedAmt = kurus(await fig(own.id, 'Sıfırlanan maliyet').textContent());
    expect(zeroedAmt).toBeGreaterThan(0);
    await expect.poll(async () => (await full(fig(own.id, 'Kadro maliyeti \\(12 ay\\)'))) - zeroedAmt).toBe(await full(fig(own.id, 'Kalan kadro maliyeti \\(12 ay\\)')));
    await expect(page.locator('.hosp-col .hosp-fig dt', { hasText: 'Efor payı' })).toHaveCount(0);

    // Kaldır → rozet gider, değişiklik listesi boş ("geri alındı" satırı doğmaz), özette satır yok
    await boxOf(r1, p).uncheck();
    await expect(r1.locator('.costzero-badge')).toHaveCount(0);
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    await expect(page.locator('.hosp-col .hosp-fig--zeroed'), 'kimse sıfırlanmadıysa satır yok').toHaveCount(0);
    await expect(page.locator('.hosp-col .hosp-fig--net'), 'kimse sıfırlanmadıysa kalan satırı yok').toHaveCount(0);
    await openChanges(page, info);
    await expect(page.getByText('Henüz değişiklik yok.')).toBeVisible();
    await expect(page.getByText('geri alındı', { exact: false })).toHaveCount(0);
    await openSummary(page, sc.id);
    await expect(zeroedRow(page)).toHaveCount(0);
    const back = await findRow(page, p);
    await expect(boxOf(back, p)).not.toBeChecked();
    await expect(back.locator('.costzero-badge')).toHaveCount(0);

    // Yeniden işaretle (kadrolardan) → liste "… maliyet sıfırlandı (çıkış)"
    await openHospitals(page, sc.id);
    const r2 = await showRow(page, info, o, p);
    await boxOf(r2, p).check();
    await expect(r2.locator('.costzero-badge')).toBeVisible();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await openChanges(page, info);
    const list = page.getByRole('list', { name: 'Senaryodaki değişiklikler, sırayla' });
    // Değişiklik listesi kısa ad yazar ("Ad S.")
    await expect(list.getByRole('listitem').filter({ hasText: `${p.firstName} ${p.lastName.charAt(0)}.: maliyet sıfırlandı (çıkış)` })).toHaveCount(1);

    // Onay → canlıda kişi çıkmış; canlı görünümde kutu ve rozet yok
    await closeChanges(page, info);
    await scenarioCommand(page, info, 'Onayla');
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Senaryoyu onayla');
    await press(page, info, dlg.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    await expect(page.locator('.toast').filter({ hasText: 'onaylandı; canlı yapı güncellendi.' })).toBeVisible();
    const live = await org(page);
    const left = live.people.find((x) => x.id === p.id);
    expect(!left || !left.active, 'kişi canlıdan çıktı').toBe(true);

    await openSummary(page);
    await expect(rowOf(page, p)).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Maliyeti sıfırla/ })).toHaveCount(0);
    await expect(page.locator('.costzero-badge')).toHaveCount(0);
    await expect(zeroedRow(page)).toHaveCount(0);
    await openHospitals(page);
    await expect(page.locator('.roster-row__name', { hasText: new RegExp(`^${fullName(p)}$`) })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /^Maliyeti sıfırla/ })).toHaveCount(0);
    await expect(page.locator('.costzero-badge')).toHaveCount(0);
    expect(own.id).toBeTruthy();
  });

  test('kadro kutusu: etiket metninden başlayan sürükleme bırakılınca kutuyu değiştirmez; düz tıklama değiştirir', async ({ page }, info) => {
    test.skip(isTouch(info), 'sürükleme koruması fare içindir (dokunmatikte sürükleme uzun basışla başlar)');
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const sc = await newScenario(page, 'E2E maliyeti sıfırla sürükleme');
    await openHospitals(page, sc.id);
    const row = await showRow(page, info, o, p);
    await expect(row).toHaveAttribute('data-draggable', 'true');
    const box = boxOf(row, p);
    const text = labelOf(box).locator('span').first();
    const b = (await text.boundingBox())!;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    // Eşik (6 px) aşılır, imleç başlangıç noktasına döner ve orada bırakılır: tarayıcı etiket üzerinde tıklama üretir
    for (const [dx, dy] of [[10, 0], [0, 0]] as const) await page.mouse.move(x + dx, y + dy, { steps: 1 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expect(box).not.toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(0\)/);

    // Kontrol: sürüklemeden sonra (koruma süresi geçince) düz tıklama kutuyu değiştirir
    await text.click();
    await expect(box).toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
  });

  test('kadro satırında kutu etiketinin sağındaki boş alana dokunmak kutuyu değiştirmez (etiket sütun boyu uzanmaz)', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const sc = await newScenario(page, 'E2E maliyeti sıfırla boş alan');
    await openHospitals(page, sc.id);
    const row = await showRow(page, info, o, p);
    const box = boxOf(row, p);
    const label = (await labelOf(box).boundingBox())!;
    const main = (await row.locator('.roster-row__main').boundingBox())!;
    // Etiket yalnız içeriği kadar geniş: satır ana alanının sağ kenarına kadar uzanmaz
    expect(label.x + label.width).toBeLessThan(main.x + main.width - 8);
    const y = label.y + label.height / 2;
    const x = main.x + main.width - 4;
    if (isTouch(info)) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForTimeout(400);
    await expect(box).not.toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(0\)/);
  });

  test('dokunma alanı ≥40 px, dokunuşla değişir; işaretlemek yapışkan kişi sütununu genişletmez (özet)', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const sc = await newScenario(page, 'E2E maliyeti sıfırla geometri');
    await openSummary(page, sc.id);
    // Süzmeden: sütun genişliği bütün satırların en genişine göre belirlenir (süzülmüş tek satırda rozet en geniş olabilir)
    const row = rowOf(page, p);
    await row.scrollIntoViewIfNeeded();
    const box = boxOf(row, p);
    const label = labelOf(box);
    await label.scrollIntoViewIfNeeded();
    await expect(label).toBeVisible();
    const hit = (await label.boundingBox())!;
    expect(hit.height, 'etiket dokunma alanı yüksekliği').toBeGreaterThanOrEqual(39.5);
    const person = row.locator('th.sum-grid__person');
    const head = grid(page).locator('thead th').first();
    const w0 = { head: (await head.boundingBox())!.width, person: (await person.boundingBox())!.width };
    const others = await grid(page).locator('tbody th.sum-grid__person').evaluateAll((xs) => xs.map((x) => x.getBoundingClientRect().width));
    expect(Math.max(...others) - Math.min(...others), 'kutu varken satırların kişi sütunu aynı genişlikte').toBeLessThan(1);

    // Dokunuşla (dokunmatik projede) / tıklayarak işaretle
    if (isTouch(info)) await label.tap(); else await label.click();
    await expect(box).toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(row.locator('.costzero-badge')).toBeVisible();
    const w1 = { head: (await head.boundingBox())!.width, person: (await person.boundingBox())!.width };
    expect(Math.abs(w1.head - w0.head), 'başlık hücresi genişliği').toBeLessThan(1);
    expect(Math.abs(w1.person - w0.person), 'kişi sütunu genişliği, kutu işaretlenince').toBeLessThan(1);
    expect(Math.abs(w1.person - w1.head), 'satırdaki hücre başlıkla aynı genişlik').toBeLessThan(1);
    // Rozet sütunu taşırmaz: metni sütunun içinde kalır
    const badge = (await row.locator('.costzero-badge').boundingBox())!;
    const pb = (await person.boundingBox())!;
    expect(badge.x + badge.width).toBeLessThanOrEqual(pb.x + pb.width + 1);
  });

  test('40 px dokunma alanı komşu denetimin tıklamasını çalmaz: alt alta iki kutu, kadro satırında menü düğmesi', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const sc = await newScenario(page, 'E2E maliyeti sıfırla komşu');
    await openSummary(page, sc.id);

    // Özet: alt alta iki satırın kutuları. Üstteki etiketin alt kenarına ve alttakinin üst kenarına tıklanır; her tıklama
    // yalnız kendi kutusunu değiştirir (Playwright tıklanan noktada başka bir öğe varsa hata verir).
    const rows = grid(page).locator('tbody tr[data-person]');
    const a = labelOf(rows.nth(0).getByRole('checkbox'));
    const b = labelOf(rows.nth(1).getByRole('checkbox'));
    await a.scrollIntoViewIfNeeded();
    const [ba, bb] = [(await a.boundingBox())!, (await b.boundingBox())!];
    expect(ba.y + ba.height, 'alt alta kutuların dokunma alanları üst üste binmez').toBeLessThanOrEqual(bb.y + 0.5);
    await a.click({ position: { x: 4, y: ba.height - 1 } });
    await expect(rows.nth(0).getByRole('checkbox')).toBeChecked();
    await expect(rows.nth(1).getByRole('checkbox')).not.toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await b.click({ position: { x: 4, y: 1 } });
    await expect(rows.nth(1).getByRole('checkbox')).toBeChecked();
    await expect(rows.nth(0).getByRole('checkbox')).toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(2\)/);

    // Kadro satırı: satır menüsü düğmesinin kutuya en yakın (sol) kenarı ve kutunun hemen altı/üstü
    const p = pick(o);
    const sc2 = await newScenario(page, 'E2E maliyeti sıfırla komşu kadro');
    await openHospitals(page, sc2.id);
    const row = await showRow(page, info, o, p);
    const box = boxOf(row, p);
    const label = labelOf(box);
    const menu = row.getByRole('button', { name: `${fullName(p)}: işlemler` });
    const [lb, mb] = [(await label.boundingBox())!, (await menu.boundingBox())!];
    expect(lb.x + lb.width, 'kutu etiketi menü düğmesinin üstüne taşmaz').toBeLessThanOrEqual(mb.x + 0.5);
    const y = Math.min(Math.max(lb.y + lb.height / 2, mb.y + 2), mb.y + mb.height - 2);
    await menu.click({ position: { x: 2, y: y - mb.y } });
    await expect(page.getByRole('menuitem', { name: 'Efor ve ARGE…' })).toBeVisible(); // Task 2b: menü adı değişti
    await expect(box).not.toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    await page.keyboard.press('Escape');
    // Kutunun kendi tıklaması yine çalışır
    await label.click({ position: { x: 4, y: lb.height / 2 } });
    await expect(box).toBeChecked();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
  });
});

test.describe('maliyeti sıfırla, kullanıcı', () => {
  seedEach('large');
  test.use({ role: 'user' });

  test('taslak senaryoda rozet ve "Sıfırlanan maliyet" satırı görünür; kutu Hastane özetinde de kadrolarda da yok', async ({ page, playwright, authFile }, info) => {
    // Yönetici bir taslak açıp bir kişinin maliyetini sıfırlar (kullanıcı yazamaz)
    const admin = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
    await page.goto('/hastane-ozeti');
    const o = await org(page);
    const p = pick(o);
    const csrf = ((await (await admin.get('/api/auth/me')).json()) as { csrf: string }).csrf;
    const h = { origin: BASE, 'x-csrf-token': csrf };
    const sc = (await (await admin.post('/api/scenarios', { data: { name: 'E2E maliyeti sıfırla kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: h })).json()) as { id: string; revision: number };
    const op = await admin.post(`/api/scenarios/${sc.id}/ops`, { data: { revision: sc.revision, body: { kind: 'setCostZero', personId: p.id, on: true } }, headers: h });
    expect(op.status(), 'yönetici işlemi yazdı').toBe(201);
    await admin.dispose();

    await openSummary(page, sc.id);
    const row = await findRow(page, p);
    await expect(row.locator('.costzero-badge')).toHaveText('Çıkış (senaryo)');
    await expect(row.locator('.costzero-was')).toContainText('sıfırlandı');
    await expect(zeroedRow(page)).toBeVisible();
    await expect(zeroedRow(page).locator('th')).toContainText('1 kişi');
    await expect(page.getByRole('checkbox', { name: /^Maliyeti sıfırla/ })).toHaveCount(0);
    await expect(page.getByText('Maliyeti sıfırla', { exact: true })).toHaveCount(0);

    await openHospitals(page, sc.id);
    const r = await showRow(page, info, o, p);
    await expect(r.locator('.costzero-badge')).toHaveText('Çıkış (senaryo)');
    await expect(page.getByRole('checkbox', { name: /^Maliyeti sıfırla/ })).toHaveCount(0);
    await expect(page.getByText('Maliyeti sıfırla', { exact: true })).toHaveCount(0);
  });
});
