// Şema: ilk ekran, departman / birim / kişi bilgi kartları, kişi arama; küçük tohumda kartların görünür alanda olması.
import { nodeById, nodes, openChart, searchPerson, settle, showCard } from './support/chart.ts';
import { api, expect, isPhone, seedOnce, test } from './support/fixtures.ts';

interface Org {
  hospitals: { id: string; name: string }[];
  departments: { id: string; name: string; description: string }[];
  units: { id: string; name: string; description: string; departmentId: string }[];
  people: { id: string; firstName: string; lastName: string; title: string; startDate: string; unitId: string | null; active: boolean }[];
}
const MONEY = /₺\d{1,3}(\.\d{3})*,\d{2}/;
const costOf = (label: string) => /yıllık maliyet (₺[\d.]+,\d{2})/.exec(label)?.[1] ?? '';
/** Tutar karşılaştırması: başarısızlık iletisine maaş/maliyet değeri yazılmaz (yalnız evet/hayır). */
async function sameMoney(l: import('@playwright/test').Locator, want: string, what: string) {
  expect(want, `${what}: etikette tutar var`).toMatch(MONEY);
  await expect.poll(async () => (await l.innerText()).trim() === want, { message: `${what} etiketteki tutarla aynı` }).toBe(true);
}
async function hasMoney(l: import('@playwright/test').Locator, want: string, what: string) {
  expect(want, `${what}: etikette tutar var`).toMatch(MONEY);
  await expect.poll(async () => (await l.innerText()).includes(want), { message: `${what} kartta` }).toBe(true);
}

test.describe('şema, büyük tohum (200 kişi)', () => {
  seedOnce('large');

  test('ilk ekran şemadır; departman kartı açıklama, hastaneler ve maliyet gösterir', async ({ page }, info) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/sema$/);
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    const org = (await api<Org>(page, 'GET', '/api/org')).body;
    const dept = (await nodes(page)).find((n) => n.kind === 'department' && n.inCanvas);
    expect(dept, 'tuvalde en az bir departman kartı').toBeTruthy();
    const d = org.departments.find((x) => x.name === dept!.name)!;
    const card = await showCard(page, info, nodeById(page, dept!.id));
    await expect(card.locator('.ncard__kind')).toHaveText('Departman');
    await expect(card.locator('.ncard__title')).toHaveText(d.name);
    await expect(card.locator('.ncard__desc')).toHaveText(d.description);
    await expect(card).toContainText('Hizmet verilen hastaneler');
    const listed = await card.locator('.ncard__list-name').allInnerTexts();
    expect(listed.length).toBeGreaterThan(0);
    for (const h of listed) expect(org.hospitals.map((x) => x.name)).toContain(h);
    await expect(card).toContainText('Yıllık maliyet (12 ay)');
    await sameMoney(card.locator('.ncard__stat', { hasText: 'Yıllık maliyet (12 ay)' }).locator('[aria-hidden="true"]'), costOf(dept!.label), 'departman yıllık maliyeti');
  });

  test('birim kartı açıklama, hastaneler ve maliyet gösterir', async ({ page }, info) => {
    await openChart(page);
    const org = (await api<Org>(page, 'GET', '/api/org')).body;
    // Birim ayrıntısına inmek için bir birim sorumlusuna gidilir; birim kartına klavye odağı verilir (kamera onu gösterir).
    const p = org.people.find((x) => x.active && x.unitId && x.title === 'Birim Yöneticisi')!;
    await searchPerson(page, info, `${p.firstName} ${p.lastName}`, new RegExp(`^${p.firstName} ${p.lastName}`));
    await page.keyboard.press('Escape');
    await nodeById(page, `unit:${p.unitId}`).focus();
    await settle(page);
    await page.keyboard.press('Escape'); // odakla açılan kart kapanır; aşağıda üzerine gelme/dokunma ile açılır
    const unit = (await nodes(page)).find((n) => n.id === `unit:${p.unitId}`);
    expect(unit?.inCanvas, 'birim kartı tuvalde').toBe(true);
    const u = org.units.find((x) => x.id === p.unitId)!;
    const card = await showCard(page, info, nodeById(page, unit!.id));
    await expect(card.locator('.ncard__title')).toHaveText(u.name);
    await expect(card.locator('.ncard__kind')).toContainText('Birim');
    await expect(card.locator('.ncard__desc')).toHaveText(u.description);
    await expect(card).toContainText('Hizmet verilen hastaneler');
    expect(await card.locator('.ncard__list-name').count()).toBeGreaterThan(0);
    await sameMoney(card.locator('.ncard__stat', { hasText: 'Yıllık maliyet (12 ay)' }).locator('[aria-hidden="true"]'), costOf(unit!.label), 'birim yıllık maliyeti');
  });

  test('arama ile kişiye gidilir; kişi kartı görev, maliyet ve kıdem gösterir', async ({ page }, info) => {
    await openChart(page);
    const org = (await api<Org>(page, 'GET', '/api/org')).body;
    const p = org.people.find((x) => x.active && x.title === 'Departman Müdürü')!;
    const name = `${p.firstName} ${p.lastName}`;
    await searchPerson(page, info, name, new RegExp(`^${name}`));
    const n = (await nodes(page)).find((x) => x.id === `per:${p.id}`);
    expect(n, 'aranan kişi çizildi').toBeTruthy();
    expect(n!.inCanvas, 'aranan kişi tuvalde görünür').toBe(true);
    await expect(page.locator('.chart')).toHaveAttribute('data-detail', 'people');
    const card = await showCard(page, info, nodeById(page, `per:${p.id}`));
    await expect(card).toContainText(name);
    await expect(card).toContainText(p.title);
    await expect(card).toContainText('Yıllık maliyet (12 ay)');
    await hasMoney(card, costOf(n!.label), 'kişi yıllık maliyeti');
    // Kıdem: işe başlama tarihi (gün ay yıl) ve süre ("N yıl M ay")
    await expect(card).toContainText('İşe başlama');
    const [y, m, d] = p.startDate.split('-').map(Number);
    const long = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, m! - 1, d!)));
    await expect(card).toContainText(long);
    await expect(card).toContainText(/\d+ yıl( \d+ ay)?|\d+ ay/);
  });
});

test.describe('şema, küçük tohum (8 kişi)', () => {
  seedOnce('small');

  test('tüm kartlar görünür alanda', async ({ page }, info) => {
    await openChart(page);
    const all = await nodes(page);
    if (!isPhone(info)) {
      // ≥768: 1 kök + 2 departman + 2 birim + 8 kişi, kişi ayrıntısında, hepsi tuvalin içinde
      expect(all.length).toBe(13);
      await expect(page.locator('.chart')).toHaveAttribute('data-detail', 'people');
      expect(all.filter((n) => !n.inCanvas).map((n) => n.name)).toEqual([]);
      return;
    }
    // Telefon (≤720): tasarım kararı (web/src/chart/viewport.ts chooseFit `departmentsFloor`): departman kartları okunur
    // boyda kalır, sığmayan dikey yığın üste yaslanır ve kaydırılır. Burada: düzey departman, her kart yatayda tuvalde,
    // ilk kart tuvalde; kaydırınca (dokunarak) son kart da tuvale girer.
    await expect(page.locator('.chart')).toHaveAttribute('data-detail', 'departments');
    expect(all.filter((n) => !n.inCanvasX).map((n) => n.name)).toEqual([]);
    expect(all[0]!.inCanvas).toBe(true);
    const hidden = all.filter((n) => !n.inCanvas);
    test.info().annotations.push({ type: 'telefon', description: `ilk ekranda tuval dışında: ${hidden.map((n) => n.name).join(', ') || 'yok'}` });
    if (hidden.length) {
      const chart = await page.locator('.chart').boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const x = chart!.x + 30;
      const y0 = chart!.y + chart!.height - 40;
      const pt = (y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0) });
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 - i * 15) }); await page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await settle(page);
      const after = await nodes(page);
      for (const h of hidden) expect(after.find((n) => n.id === h.id)?.inCanvas, `${h.name} kaydırınca görünür`).toBe(true);
    }
  });
});
