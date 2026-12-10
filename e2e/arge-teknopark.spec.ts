// ARGE payı Teknopark'ta, Hastaneler ekranı (Task 2): sütun sırası, ARGE hastanesi işareti, satır menüsünde ARGE süresi.
// - Yönetici sütun menüsündeki "Sola taşı" / "Sağa taşı" ile (klavye/dokunma) ya da başlıktaki tutamaçtan fareyle
//   sürükleyerek sütunların yerini değiştirir; sıra herkes için kaydedilir (yenileyince kalır), Hastane özeti matrisi de
//   aynı sırada. Kaydedilemezse sıra geri döner ve hata metni görünür. Tutamaç kişi sürüklemesiyle çakışmaz (senaryoda
//   tutamaçtan sürüklemek senaryoya işlem eklemez).
// - Hastane düzeltme penceresinde "ARGE hastanesi" anahtarı (en çok bir hastanede; başkasını açınca önceki kapanır);
//   sütun başlığında "ARGE" rozeti.
// - Task 2b (Kural A, kullanıcı 2026-12-10: hastane eforu + ARGE = %100): canlıda yöneticinin satır menüsünde yalnız
//   "Efor ve ARGE…" (birleşik düzenleyici): ARGE %40 + kadro %100 = %140 iken Kaydet kapalı; kadro %60 yapılınca
//   kaydedilir, ARGE payı ARGE hastanesinin başlığında artar. Senaryo taslağında aynı giriş değişiklik listesine tek
//   setEffort { effort, rdBp } işlemi ekler, canlı değişmez. (Task 2'nin ayrı "ARGE süresi…" penceresi kaldırıldı;
//   testler 5–6 bu yüzden yeni akışla yazıldı.)
// - Kullanıcı rolünde tutamaç, taşıma girişleri ve satır menüsü yok.
// Her test büyük tohumla başlar (sıra ve işaret testten teste taşınmaz). Tutarlar sayfadan okunur; koda gömülü para yok.
import type { Locator, Page, TestInfo } from '@playwright/test';
import { BASE } from './support/env.ts';
import { api, expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';
import { changesCount, fullName, openChanges, org, type OrgLite } from './support/scenario.ts';
import { visibleWriteControls } from './support/write-controls.ts';

type Person = OrgLite['people'][number] & { rdBp: number };
type Org = Omit<OrgLite, 'people' | 'hospitals'> & { people: Person[]; hospitals: { id: string; name: string; code: string; isDistributor: boolean; isRd?: boolean }[] };

const col = (page: Page, id: string) => page.locator(`.hosp-col[data-column-id="${id}"]`);
const boardOrder = (page: Page) => page.locator('.hosp-board .hosp-col').evaluateAll((xs) => xs.map((x) => (x as HTMLElement).dataset.columnId!));
const kurus = (s: string | null) => Number((s ?? '').replace(/\D/g, ''));
/** Sütun başlığındaki "ARGE payı" tutarı (kuruş; CountUp bitince). */
const rdOf = async (page: Page, id: string) => kurus(await col(page, id).locator('.hosp-fig').filter({ hasText: 'ARGE payı' }).locator('dd .sr-only').textContent());

async function full(page: Page): Promise<Org> {
  return (await api<Org>(page, 'GET', '/api/org')).body;
}
async function openHospitals(page: Page, scenarioId?: string) {
  await page.goto(scenarioId ? `/hastaneler?senaryo=${scenarioId}` : '/hastaneler');
  await page.locator('.hosp-col').first().waitFor();
  await page.waitForTimeout(500);
}
async function newScenario(page: Page, name: string): Promise<string> {
  return (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body.id;
}

/** Telefonda (tek sütun) sütunu seçiciden gösterir. */
async function showColumn(page: Page, info: TestInfo, o: Org, id: string): Promise<Locator> {
  const c = col(page, id);
  const picker = page.getByRole('radiogroup', { name: 'Gösterilen hastane' }).or(page.getByRole('combobox', { name: 'Gösterilen hastane' }));
  if (!(await c.locator('.hosp-col__head').isVisible()) || (isPhone(info) && (await picker.isVisible()))) {
    const h = o.hospitals.find((x) => x.id === id)!;
    if ((await picker.getAttribute('role')) === 'radiogroup') await press(page, info, picker.getByRole('radio', { name: new RegExp(h.name) }));
    else await picker.selectOption({ label: h.name });
    await page.waitForTimeout(400);
  }
  await c.locator('.hosp-col__head').scrollIntoViewIfNeeded();
  await expect(c.locator('.hosp-col__head')).toBeVisible();
  return c;
}

/** Sütun başlığı menüsünde bir giriş. */
async function columnMenu(page: Page, info: TestInfo, o: Org, id: string, item: string) {
  const c = await showColumn(page, info, o, id);
  const h = o.hospitals.find((x) => x.id === id)!;
  await press(page, info, c.getByRole('button', { name: `${h.name}: hastane işlemleri` }));
  await press(page, info, page.getByRole('menuitem', { name: item, exact: true }));
}

/** Kişinin kadro satırını görünür yapar (hospitals.spec ile aynı yol). */
async function showRow(page: Page, info: TestInfo, o: Org, p: Person): Promise<Locator> {
  const c = await showColumn(page, info, o, p.payrollHospitalId);
  const unit = o.units.find((u) => u.id === p.unitId);
  const row = c.locator('.roster-row').filter({ has: page.locator('.roster-row__name', { hasText: new RegExp(`^${fullName(p)}$`) }) }).first();
  if (!(await row.isVisible())) await press(page, info, c.locator('.roster-group').filter({ hasText: unit?.name ?? 'Birimsiz' }).locator('.roster-group__toggle').first());
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

/** ARGE'si 0, tek hastanede %100 çalışan, birimi olan, dağıtıcı olmayan hastanede kadrolu kişi. */
function pick(o: Org, notIn: string[] = []): Person {
  const regular = new Set(o.hospitals.filter((h) => !h.isDistributor && !notIn.includes(h.id)).map((h) => h.id));
  const p = o.people.find((x) => x.active && x.unitId && x.rdBp === 0 && regular.has(x.payrollHospitalId) && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId);
  expect(p, 'uygun kişi').toBeTruthy();
  return p!;
}

/** Hastane düzeltme penceresinde "ARGE hastanesi" anahtarını açar ve kaydeder. */
async function markRd(page: Page, info: TestInfo, o: Org, id: string, opts: { movesFrom?: string } = {}) {
  await columnMenu(page, info, o, id, 'Hastaneyi düzenle…');
  const dlg = page.locator('dialog[open]');
  const box = dlg.getByRole('switch', { name: 'ARGE hastanesi' });
  await expect(box).not.toBeChecked();
  await box.check();
  if (opts.movesFrom) await expect(dlg.getByRole('status').filter({ hasText: opts.movesFrom })).toContainText('kaydedince oradaki işaret kalkar');
  await press(page, info, dlg.getByRole('button', { name: 'Kaydet', exact: true }));
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

test.describe('ARGE hastanesi ve hastane sırası, yönetici', () => {
  seedEach('large');

  test('sütun menüsü "Sağa taşı" → sıra değişir, yenileyince kalır, Hastane özeti matrisi de aynı sırada; uçtaki giriş kapalı', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const before = o.hospitals.map((h) => h.id);
    expect(await boardOrder(page)).toEqual(before);
    // İlk sütunda "Sola taşı" kapalı
    const first = await showColumn(page, info, o, before[0]!);
    await press(page, info, first.getByRole('button', { name: `${o.hospitals[0]!.name}: hastane işlemleri` }));
    // Kapalı giriş nedenini de okutur (ad + not)
    await expect(page.getByRole('menuitem', { name: /^Sola taşı/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', { name: /^Sola taşı/ })).toContainText('Zaten en solda.');
    await page.keyboard.press('Escape');

    await columnMenu(page, info, o, before[0]!, 'Sağa taşı');
    const want = [before[1]!, before[0]!, ...before.slice(2)];
    await expect.poll(() => boardOrder(page)).toEqual(want);
    // Odak taşınan sütunun menü düğmesinde kalır (klavyeyle peş peşe taşınabilir)
    if (!isTouch(info)) await expect(col(page, before[0]!).getByRole('button', { name: `${o.hospitals[0]!.name}: hastane işlemleri` })).toBeFocused();
    await expect.poll(async () => (await full(page)).hospitals.map((h) => h.id), { message: 'sıra sunucuda' }).toEqual(want);
    // Taşınan sütun görünür kalır (telefonda seçili sütun odur)
    await expect(col(page, before[0]!).locator('.hosp-col__head')).toBeInViewport();

    await page.reload();
    await page.locator('.hosp-col').first().waitFor();
    expect(await boardOrder(page), 'yenileyince sıra kalır').toEqual(want);

    await page.goto('/hastane-ozeti');
    await page.locator('.sum-matrix').waitFor();
    const names = await page.locator('.sum-matrix thead .sum-head').evaluateAll((xs) => xs.map((x) => x.getAttribute('title')));
    expect(names, 'Hastane özeti matrisi aynı sırada').toEqual(want.map((id) => o.hospitals.find((h) => h.id === id)!.name));

    // "Sola taşı" geri alır
    await openHospitals(page);
    await columnMenu(page, info, o, before[0]!, 'Sola taşı');
    await expect.poll(() => boardOrder(page)).toEqual(before);
    await expect.poll(async () => (await full(page)).hospitals.map((h) => h.id)).toEqual(before);
  });

  test('kaydedilemeyen sıra geri döner ve hata metni görünür', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const before = o.hospitals.map((h) => h.id);
    await page.route('**/api/hospitals/order', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalidOrder' }) }));
    await columnMenu(page, info, o, before[1]!, 'Sağa taşı');
    await expect(page.locator('.toast').filter({ hasText: 'Hastane sırası kaydedilemedi' })).toBeVisible();
    await expect.poll(() => boardOrder(page)).toEqual(before);
    expect((await full(page)).hospitals.map((h) => h.id)).toEqual(before);
  });

  test('senaryoda fareyle başlık tutamacından sürükle-bırak: sıra değişir, senaryoya işlem eklenmez (kişi sürüklemesiyle çakışmaz)', async ({ page }, info) => {
    test.skip(isTouch(info), 'tutamaçtan sürükleme fareyle; dokunmatikte sütun menüsü (ilk test)');
    await openHospitals(page);
    const o = await full(page);
    const before = o.hospitals.map((h) => h.id);
    const sc = await newScenario(page, 'E2E sütun sürükleme');
    await openHospitals(page, sc);
    const last = before[before.length - 1]!;
    const grip = col(page, last).getByRole('button', { name: `${o.hospitals.find((h) => h.id === last)!.name} sütununu taşı` });
    await expect(grip).toBeVisible();
    const gb = (await grip.boundingBox())!;
    expect(gb.width, 'tutamaç dokunma alanı ≥40 px').toBeGreaterThanOrEqual(40);
    expect(gb.height, 'tutamaç dokunma alanı ≥40 px').toBeGreaterThanOrEqual(40);
    const target = (await col(page, before[1]!).locator('.hosp-col__head').boundingBox())!;
    const s = { x: gb.x + gb.width / 2, y: gb.y + gb.height / 2 };
    const e = { x: target.x + target.width / 3, y: target.y + target.height / 2 };
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(s.x + (e.x - s.x) * i / 20, s.y + (e.y - s.y) * i / 20); await page.waitForTimeout(20); }
    await expect(col(page, last)).toHaveAttribute('data-col-drag', 'true');
    await expect(col(page, before[1]!)).toHaveAttribute('data-col-drop', 'before');
    await page.mouse.up();
    const want = [before[0]!, last, ...before.slice(1, -1)];
    await expect.poll(() => boardOrder(page)).toEqual(want);
    await expect.poll(async () => (await full(page)).hospitals.map((h) => h.id)).toEqual(want);
    await expect(changesCount(page)).toHaveText(/\(0\)/);
    expect((await api<{ ops: unknown[] }>(page, 'GET', `/api/scenarios/${sc}`)).body.ops).toEqual([]);
    await expect(page.locator('[data-col-drag], [data-col-drop]')).toHaveCount(0);

    // Klavye: tutamaçta sağ ok bir adım sağa taşır, odak tutamaçta kalır
    await grip.focus();
    await page.keyboard.press('ArrowRight');
    const want2 = [before[0]!, before[1]!, last, ...before.slice(2, -1)];
    await expect.poll(() => boardOrder(page)).toEqual(want2);
    await expect(grip).toBeFocused();
    await expect.poll(async () => (await full(page)).hospitals.map((h) => h.id)).toEqual(want2);
    // Esc sürüklemeyi yazmadan bırakır
    const g2 = (await grip.boundingBox())!;
    await page.mouse.move(g2.x + 20, g2.y + 20);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(g2.x + 20 - i * 30, g2.y + 20); await page.waitForTimeout(20); }
    await expect(col(page, last)).toHaveAttribute('data-col-drag', 'true');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('[data-col-drag], [data-col-drop]')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await boardOrder(page)).toEqual(want2);
    expect((await full(page)).hospitals.map((h) => h.id)).toEqual(want2);
  });

  test('ARGE hastanesi işareti: düzeltme penceresinde anahtar, başlıkta rozet; başka hastanede açınca önceki kapanır', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const [a, b] = o.hospitals.filter((h) => !h.isDistributor);
    await expect(page.locator('.hosp-col__rd')).toHaveCount(0);
    await markRd(page, info, o, a!.id);
    await expect(col(page, a!.id).locator('.hosp-col__rd')).toHaveText(/ARGE/);
    await expect.poll(async () => (await full(page)).hospitals.filter((h) => h.isRd).map((h) => h.id)).toEqual([a!.id]);
    // Başka hastanede açınca pencere önceki ARGE hastanesini söyler; kayıttan sonra yalnız yenisinde rozet
    await markRd(page, info, o, b!.id, { movesFrom: a!.name });
    await expect(col(page, b!.id).locator('.hosp-col__rd')).toBeVisible();
    await expect(col(page, a!.id).locator('.hosp-col__rd')).toHaveCount(0);
    await expect.poll(async () => (await full(page)).hospitals.filter((h) => h.isRd).map((h) => h.id)).toEqual([b!.id]);
  });

  test('canlıda satır menüsünde yalnız "Efor ve ARGE…": ARGE %40 + kadro %100 = %140 kapalı; kadro %60 → kaydedilir, ARGE payı ARGE hastanesinin başlığında o kişinin ARGE tutarı kadar artar; 101 reddedilir', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const tp = o.hospitals.filter((h) => !h.isDistributor)[2]!;
    await markRd(page, info, o, tp.id);
    // Seed'de ARGE'li kişiler var: işaret açılınca bütün ARGE payı ARGE hastanesinde, diğerlerinde 0
    await expect.poll(() => rdOf(page, tp.id)).toBeGreaterThan(0);
    for (const h of o.hospitals.filter((x) => x.id !== tp.id)) await expect.poll(() => rdOf(page, h.id), { message: `${h.name} ARGE payı 0` }).toBe(0);
    await showColumn(page, info, o, tp.id);
    const rdBefore = await rdOf(page, tp.id);

    const p = pick(o, [tp.id]);
    const payroll = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const row = await showRow(page, info, o, p);
    const annual = kurus(await row.locator('.roster-row__cost').textContent());
    expect(annual).toBeGreaterThan(0);
    await press(page, info, row.getByRole('button', { name: `${fullName(p)}: işlemler` }));
    const items = page.getByRole('menu').getByRole('menuitem');
    await expect(items).toHaveText(['Efor ve ARGE…']);
    await press(page, info, items.first());
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: `Efor dağılımı: ${fullName(p)}` })).toBeVisible();
    await expect(dlg).toContainText('Değişiklik canlı yapıya hemen yazılır');
    await expect(dlg).toContainText(`ARGE maliyeti ${tp.name} hastanesine yazılır`);
    const rd = dlg.getByLabel('ARGE yüzdesi', { exact: true });
    const save = dlg.getByRole('button', { name: 'Kaydet', exact: true });
    await expect(rd).toHaveValue('0');
    await rd.fill('101');
    await expect(dlg.getByText('0 ile 100 arasında, en çok bir ondalıklı bir yüzde girin.')).toBeVisible();
    // Kaydet kapalı (aria-disabled; Playwright kapalı düğmeye basmaz): hiçbir şey yazılmaz
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    expect((await full(page)).people.find((x) => x.id === p.id)!.rdBp).toBe(0);
    // ARGE %40 + kadro %100: toplam %140, Kaydet kapalı ve nedeni yazılı
    await rd.fill('40');
    await expect(dlg.locator('.effort__total-value')).toHaveText('%140');
    await expect(dlg.locator('.effort__total')).toContainText('Toplam');
    await expect(dlg).toContainText('şu an %140');
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    // kadro %60: toplam tam %100, kaydedilir (tek PATCH { effort, rdBp })
    await dlg.getByLabel(`${payroll.name} efor yüzdesi`, { exact: true }).fill('60');
    await expect(dlg.locator('.effort__total-value')).toHaveText('%100');
    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
    await press(page, info, save);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('.toast').filter({ hasText: `${fullName(p)}: efor ve ARGE kaydedildi.` })).toBeVisible();
    await expect.poll(async () => { const x = (await full(page)).people.find((y) => y.id === p.id)!; return { rdBp: x.rdBp, effort: x.effort }; })
      .toEqual({ rdBp: 4000, effort: [{ hospitalId: payroll.id, bp: 6000 }] });

    await showColumn(page, info, o, tp.id);
    await expect.poll(() => rdOf(page, tp.id), { message: 'ARGE payı ARGE hastanesinde kişinin ARGE tutarı kadar artar' }).toBe(rdBefore + Math.round(annual * 0.4));
    await expect.poll(() => rdOf(page, p.payrollHospitalId)).toBe(0);
  });

  test('senaryo taslağında satır menüsünde "Efor ve ARGE…": değişiklik listesine tek setEffort { effort, rdBp } işlemi, canlı değişmez; sütun sırası senaryoda da değişir', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const p = pick(o);
    const payroll = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const sc = await newScenario(page, 'E2E ARGE senaryo');
    await openHospitals(page, sc);
    const row = await showRow(page, info, o, p);
    await press(page, info, row.getByRole('button', { name: `${fullName(p)}: işlemler` }));
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Başka hastaneye taşı…', 'Efor ve ARGE…']);
    await press(page, info, page.getByRole('menuitem', { name: 'Efor ve ARGE…' }));
    const dlg = page.locator('dialog[open]');
    await dlg.getByLabel('ARGE yüzdesi', { exact: true }).fill('25');
    await expect(dlg).toContainText('Senaryoya tek "Efor dağılımı" değişikliği olarak eklenir');
    await expect(dlg.locator('.effort__total-value')).toHaveText('%125');
    await dlg.getByLabel(`${payroll.name} efor yüzdesi`, { exact: true }).fill('75');
    await press(page, info, dlg.getByRole('button', { name: 'Kaydet', exact: true }));
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.locator('.toast').filter({ hasText: `${fullName(p)}: efor dağılımı senaryoya eklendi.` })).toBeVisible();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect.poll(async () => (await api<{ ops: { body: Record<string, unknown> }[] }>(page, 'GET', `/api/scenarios/${sc}`)).body.ops.map((x) => x.body))
      .toEqual([{ kind: 'setEffort', personId: p.id, effort: [{ hospitalId: payroll.id, bp: 7500 }], rdBp: 2500 }]);
    expect((await full(page)).people.find((x) => x.id === p.id)!.rdBp, 'canlı değişmez').toBe(0);
    await openChanges(page, info);
    await expect(page.locator('.panel--changes')).toContainText('Efor dağılımı değişti, ARGE süresi %25');

    // Sütun sırası hastane ana verisidir: senaryoda da değişir, senaryoya işlem eklenmez
    const before = o.hospitals.map((h) => h.id);
    await page.keyboard.press('Escape');
    await columnMenu(page, info, o, before[2]!, 'Sola taşı');
    await expect.poll(async () => (await full(page)).hospitals.map((h) => h.id)).toEqual([before[0]!, before[2]!, before[1]!, ...before.slice(3)]);
    await expect.poll(() => boardOrder(page)).toEqual([before[0]!, before[2]!, before[1]!, ...before.slice(3)]);
    await expect(changesCount(page)).toHaveText(/\(1\)/);
  });

  test('tutamaç ≥721 px\'te görünür ve 40 px; telefonda gizli (sütun menüsü yolu)', async ({ page }, info) => {
    await openHospitals(page);
    const o = await full(page);
    const grips = page.locator('.hosp-col__grip');
    await expect(grips).toHaveCount(o.hospitals.length);
    if (isPhone(info)) {
      await expect(grips.first()).toBeHidden();
    } else {
      const b = (await grips.first().boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(40);
    }
  });
});

test.describe('ARGE hastanesi ve hastane sırası, kullanıcı', () => {
  seedEach('large');
  test.use({ role: 'user' });

  test('kullanıcı rolünde tutamaç, taşıma girişleri ve satır menüsü yok (canlı ve senaryo)', async ({ page, playwright, authFile }) => {
    // Kullanıcının salt okunur göreceği taslak: yönetici oturumuyla açılır
    const req = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
    const me = await (await req.get('/api/auth/me')).json() as { csrf: string };
    const r = await req.post('/api/scenarios', { data: { name: 'E2E ARGE kullanıcı', raisePct: 0, paramsYear: 2026 }, headers: { origin: BASE, 'x-csrf-token': me.csrf } });
    expect(r.status()).toBe(201);
    const sc = (await r.json() as { id: string }).id;
    await req.dispose();

    for (const id of [undefined, sc]) {
      await openHospitals(page, id);
      await expect(page.locator('.hosp-col__grip')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /: hastane işlemleri$/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /: işlemler$/ })).toHaveCount(0);
      await expect(page.getByRole('menuitem')).toHaveCount(0);
      expect(await visibleWriteControls(page)).toEqual([]);
    }
    const o = await full(page);
    const res = await api(page, 'PUT', '/api/hospitals/order', { ids: [...o.hospitals.map((h) => h.id)].reverse() });
    expect(res.status).toBe(403);
  });
});
