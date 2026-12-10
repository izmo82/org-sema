// ARGE süresi (%): kişi başına ayrı oran. Yönetici kişi düzenleme penceresinden girer; liste (≥1536 px'te sütun, daha dar
// ekranda görev hücresinde rozet), şema kartları (kişi, departman) ve Hastane özeti (ARGE payı satırı, CEO cümlesi) gösterir.
// Hastane eforu ve maliyet hücreleri ARGE'den etkilenmez. `user` değerleri görür, düzenleyemez.
// Task 2b (Kural A, kullanıcı 2026-12-10: hastane eforu + ARGE = %100): test 3'ün API isteği ARGE'yi eforla birlikte yazar
// (yalnız { rdBp } artık 400).
// Task 3: kişi penceresinde ARGE süresi salt okunur; yanındaki "Efor ve ARGE'yi düzenle" düğmesi birleşik düzenleyiciyi
// pencerenin üstünde açar (pencere ve yazılan alanlar korunur). Eskiden (Task 2b) ARGE alanına yazıp Kaydet'e basınca sunucu
// her zaman `effortSum` diyordu ve aynı kayıttaki ad/görev değişiklikleri de kaybolurdu. Test 1 bu yüzden yeni yolu yürür
// (ARGE düzenleyicide girilir, yazılmış unvan değişikliği kaybolmadan ayrıca kaydedilir); test 2'nin 101 denetimi alan artık
// düzenleyicide olduğu için orada yapılır (aynı rd.invalid metni, Kaydet kapalı, değer yazılmaz).
import type { Page, TestInfo } from '@playwright/test';
import { frame, nodes, openChart, searchPerson, showCard } from './support/chart.ts';
import { query } from './support/db.ts';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';
import { fullName, org, type OrgLite } from './support/scenario.ts';

type Person = OrgLite['people'][number];

async function pickPerson(page: Page): Promise<Person> {
  if (page.url() === 'about:blank') await page.goto('/liste');
  const o = await org(page);
  return o.people.find((p) => p.active)!;
}

/** Hastane özeti matrisinin ARGE satırı hariç metni (maliyet hücreleri; konum sırasıyla). */
async function matrixCostText(page: Page): Promise<string> {
  return page.locator('.sum-matrix').evaluate((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    c.querySelectorAll('.sum-matrix__rd').forEach((x) => x.remove());
    return c.innerText;
  });
}

async function openSummary(page: Page): Promise<void> {
  await page.goto('/hastane-ozeti');
  await page.locator('.sum-matrix').waitFor();
  await page.waitForTimeout(300);
}

async function openEdit(page: Page, info: TestInfo, p: Person) {
  await page.goto('/liste');
  await page.locator('.list-table').first().waitFor();
  await press(page, info, page.getByRole('button', { name: `${fullName(p)}: düzenle`, exact: true }));
  const dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('heading', { name: `Kişiyi düzenle: ${fullName(p)}` })).toBeVisible();
  return dlg;
}

test.describe('ARGE süresi, yönetici', () => {
  seedEach('small');

  test('yönetici ARGE %40 girer → liste ARGE % ve maliyeti, şema kişi kartı, departman kartı kişi-yıl, Hastane özeti ARGE payı ve CEO cümlesi görünür', async ({ page }, info) => {
    const p = await pickPerson(page);
    const dlg = await openEdit(page, info, p);
    // ARGE süresi salt okunur; unvan alanına yazılan değişiklik düzenleyiciye gidip dönünce kaybolmaz
    await expect(dlg.locator('.live-edit__rd-value')).toHaveText('%0');
    await expect(dlg.getByRole('textbox', { name: 'ARGE süresi (%)' })).toHaveCount(0);
    const title = `${p.title} (ARGE)`;
    await dlg.getByLabel('Unvan', { exact: true }).fill(title);
    await press(page, info, dlg.getByRole('button', { name: "Efor ve ARGE'yi düzenle", exact: true }));
    const ed = page.locator('dialog[open]');
    await expect(ed.getByRole('heading', { name: `Efor dağılımı: ${fullName(p)}` })).toBeVisible();
    await expect(ed).toContainText('Değişiklik canlı yapıya hemen yazılır');
    await ed.getByLabel('ARGE yüzdesi', { exact: true }).fill('40');
    await expect(ed.locator('.effort__total-value')).toHaveText('%140');
    await expect(ed.getByRole('button', { name: 'Kaydet', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await press(page, info, ed.getByRole('button', { name: 'Eşit böl', exact: true }));
    await expect(ed.locator('.effort__total-value')).toHaveText('%100');
    await press(page, info, ed.getByRole('button', { name: 'Kaydet', exact: true }));
    await expect.poll(async () => (await query<{ rd_bp: number }>('select rd_bp from people where id = $1', [p.id]))[0]!.rd_bp).toBe(4000);
    // kişi penceresine dönülür: yeni ARGE değeri görünür, yazılan unvan duruyor; Kaydet unvanı yazar (ARGE'ye dokunmaz)
    const back = page.locator('dialog[open]');
    await expect(back.getByRole('heading', { name: `Kişiyi düzenle: ${fullName(p)}` })).toBeVisible();
    await expect(back.locator('.live-edit__rd-value')).toHaveText('%40');
    await expect(back.getByLabel('Unvan', { exact: true })).toHaveValue(title);
    await press(page, info, back.getByRole('button', { name: 'Kaydet', exact: true }));
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect.poll(async () => (await query<{ title: string; rd_bp: number }>('select title, rd_bp from people where id = $1', [p.id]))[0])
      .toEqual({ title, rd_bp: 4000 });

    // Liste: dar ekranda görev hücresinde rozet
    const row = page.locator('.list-table tbody tr').filter({ hasText: fullName(p) });
    await expect(row.first()).toContainText('ARGE %40');
    // Geniş ekranda (≥1536 px) sütunlar: ARGE % ve ARGE maliyeti; satırda %40 ve bir tutar
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect(page.getByRole('columnheader', { name: 'ARGE %' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'ARGE maliyeti' })).toBeVisible();
    const wide = page.locator('.list-table tbody tr').filter({ hasText: fullName(p) }).first();
    await expect(wide.locator('td.num').nth(2)).toHaveText('%40');
    await expect(wide.locator('td.num').nth(3)).not.toHaveText('—');
    await expect(page.locator('.list-table tfoot')).toContainText('0,4 kişi-yıl');
    await page.setViewportSize(info.project.use.viewport ?? { width: 1280, height: 720 });

    // Şema: kişi kartı ARGE satırı, departman kartı ARGE kişi-yıl
    await openChart(page);
    await searchPerson(page, info, p.lastName, new RegExp(p.lastName));
    const person = (await nodes(page)).find((n) => n.kind === 'person' && n.name === fullName(p));
    expect(person, 'kişi düğümü şemada').toBeTruthy();
    const pcard = await showCard(page, info, page.locator(`.chart .node[data-node-id="${person!.id}"]`));
    await expect(pcard).toContainText('ARGE: %40');
    const dept = (await org(page)).departments.find((d) => d.id === p.departmentId)!;
    const dnode = (await nodes(page)).find((n) => n.kind === 'department' && n.name === dept.name);
    expect(dnode, 'departman düğümü şemada').toBeTruthy();
    // kişi kartı kapanır (telefonda kart düğmenin üstünü örter)
    if (info.project.use.hasTouch) await page.keyboard.press('Escape'); else await page.mouse.move(0, 0);
    await expect(page.locator('.hovercard--node')).toHaveCount(0);
    await frame(page, info, [dnode!.id]); // dar tuvalde kamera departmana kayar
    const dcard = await showCard(page, info, page.locator(`.chart .node[data-node-id="${dnode!.id}"]`));
    await expect(dcard).toContainText('ARGE kişi-yıl');
    await expect(dcard).toContainText('0,4');

    // Hastane özeti: ARGE payı satırı ve CEO cümlesi
    await openSummary(page);
    await expect(page.locator('.sum-matrix tfoot').getByRole('rowheader', { name: 'ARGE payı' })).toBeVisible();
    const head = page.locator('.sum-rd-headline');
    await expect(head).toBeVisible();
    await expect(head).toHaveText(/^BT kadrosunda ARGE payı .+: 0,4 kişi-yıl, .+\.$/);
  });

  test('geçersiz giriş (101) kaydedilmez, rd.invalid metni görünür', async ({ page }, info) => {
    const p = await pickPerson(page);
    const dlg = await openEdit(page, info, p);
    // Task 3: ARGE kişi penceresinden açılan birleşik düzenleyicide girilir
    await press(page, info, dlg.getByRole('button', { name: "Efor ve ARGE'yi düzenle", exact: true }));
    const ed = page.locator('dialog[open]');
    await ed.getByLabel('ARGE yüzdesi', { exact: true }).fill('101');
    await expect(ed).toContainText('0 ile 100 arasında, en çok bir ondalıklı bir yüzde girin.');
    await expect(ed.getByRole('button', { name: 'Kaydet', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await press(page, info, ed.getByRole('button', { name: 'Vazgeç', exact: true }));
    // kişi penceresine dönülür
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page.locator('dialog[open]').getByRole('heading', { name: `Kişiyi düzenle: ${fullName(p)}` })).toBeVisible();
    const stored = await query<{ rd_bp: number }>('select rd_bp from people where id = $1', [p.id]);
    expect(stored[0]!.rd_bp, 'değer kaydedilmedi').toBe(0);
  });

  test('ARGE girilmemiş veride Hastane özetinde CEO cümlesi yok ve maliyet hücreleri önceki değerlerle aynı', async ({ page }, info) => {
    await openSummary(page);
    await expect(page.locator('.sum-rd-headline')).toHaveCount(0);
    await expect(page.locator('.sum-matrix tfoot').getByRole('rowheader', { name: 'ARGE payı' })).toHaveCount(0);
    const before = await matrixCostText(page);
    expect(before.length).toBeGreaterThan(0);

    // ARGE girilince (yönetici, API) maliyet hücreleri aynı kalır; yalnız ARGE satırı ve cümle eklenir.
    // Kural A (Task 2b): ARGE eforla birlikte yazılır; tek hastaneli kişide kadro %60 + ARGE %40 (oranlar değişmez)
    const p = (await org(page)).people.find((x) => x.active && x.effort.length === 1)!;
    const r = await api(page, 'PATCH', `/api/people/${encodeURIComponent(p.id)}`, { rdBp: 4000, effort: [{ hospitalId: p.effort[0]!.hospitalId, bp: 6000 }] });
    expect(r.status).toBe(200);
    await openSummary(page);
    await expect(page.locator('.sum-rd-headline')).toBeVisible();
    expect(await matrixCostText(page), 'maliyet hücreleri ARGE girişinden etkilenmez').toBe(before);
    void info;
  });
});

test.describe('ARGE süresi, kullanıcı', () => {
  seedEach('small');
  test.use({ role: 'user' });

  test('user rolü ARGE değerlerini görür, düzenleme penceresine erişemez', async ({ page }) => {
    const p = await pickPerson(page);
    await query('update people set rd_bp = 4000 where id = $1', [p.id]);
    await query('update org_meta set version = version + 1');
    await page.goto('/liste');
    await page.locator('.list-table').first().waitFor();
    await expect(page.locator('.list-table tbody tr').filter({ hasText: fullName(p) }).first()).toContainText('ARGE %40');
    await expect(page.getByRole('button', { name: `${fullName(p)}: düzenle`, exact: true })).toHaveCount(0);
    expect(await api(page, 'PATCH', `/api/people/${encodeURIComponent(p.id)}`, { rdBp: 1000 }).then((r) => r.status)).toBe(403);
    await openSummary(page);
    await expect(page.locator('.sum-rd-headline')).toBeVisible();
  });
});
