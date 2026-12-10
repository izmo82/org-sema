// Hastaneler (senaryoda): kişiyi başka hastaneye taşı → iki sütunun kişi sayısı ve kadro maliyeti değişir; efor
// düzenleyicide "Eşit böl" → toplam tam %100, kaydedilince senaryoya setEffort işlemi.
// Taşıma: iki sütun da ekrandaysa sürükle-bırak (fare; Chromium dokunmatikte uzun basış), değilse (telefon tek sütun,
// 768'de yatay kayan pano) satır menüsündeki "Başka hastaneye taşı…".
import type { Locator, Page, TestInfo } from '@playwright/test';
import { api, engine, expect, isTouch, press, seedEach, test } from './support/fixtures.ts';
import { fullName, org, type OrgLite } from './support/scenario.ts';

type Person = OrgLite['people'][number];
const col = (page: Page, id: string) => page.locator(`.hosp-col[data-column-id="${id}"]`);
const countOf = async (page: Page, id: string) => Number(((await col(page, id).locator('.hosp-col__count').textContent()) ?? '').replace(/\D/g, ''));
const payrollOf = async (page: Page, id: string) => (await col(page, id).locator('.hosp-fig').first().locator('dd').textContent())?.trim() ?? '';

async function inViewport(page: Page, l: Locator): Promise<boolean> {
  const b = await l.boundingBox();
  const v = page.viewportSize()!;
  return Boolean(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + Math.min(b.height, 120) <= v.height);
}

/** Kişinin satırını görünür yapar: telefonda sütunu seçer, birim grubu kapalıysa açar. */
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

async function rowMenu(page: Page, info: TestInfo, row: Locator, p: Person, item: string) {
  await press(page, info, row.getByRole('button', { name: `${fullName(p)}: işlemler` }));
  await press(page, info, page.getByRole('menuitem', { name: item }));
}

test.describe('hastaneler, büyük tohum', () => {
  seedEach('large');

  test('kişiyi başka hastaneye taşır; iki sütun toplamı değişir; eforda eşit böl → %100', async ({ page }, info) => {
    await page.goto('/hastaneler');
    await page.locator('.hosp-col').first().waitFor();
    const o = await org(page);
    const sc = (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'E2E hastane taşıma', raisePct: 0, paramsYear: 2026 })).body;
    await page.goto(`/hastaneler?senaryo=${sc.id}`);
    await page.locator('.hosp-col').first().waitFor();
    await page.waitForTimeout(600);

    // Kaynak: dağıtıcı olmayan bir hastanenin kadrosunda, tek hastanede çalışan bir kişi; hedef: başka bir hastane
    const regular = o.hospitals.filter((h) => !h.isDistributor);
    const p = o.people.find((x) => x.active && x.unitId && regular.some((h) => h.id === x.payrollHospitalId) && x.effort.length === 1 && x.managerId)!;
    const from = p.payrollHospitalId;
    const to = regular.find((h) => h.id !== from)!.id;
    const [fromN, toN] = [await countOf(page, from), await countOf(page, to)];
    const [fromCost, toCost] = [await payrollOf(page, from), await payrollOf(page, to)];

    const row = await showRow(page, info, o, p);
    const target = col(page, to);
    const dragOk = (await inViewport(page, row)) && (await target.isVisible()) && (await inViewport(page, target.locator('.hosp-col__head')))
      && !(isTouch(info) && engine(info) !== 'chromium');
    test.info().annotations.push({ type: 'taşıma', description: dragOk ? (isTouch(info) ? 'dokunarak sürükleme (CDP)' : 'fareyle sürükleme') : '"Başka hastaneye taşı…" menüsü' });
    if (dragOk) {
      const a = (await row.boundingBox())!;
      const b = (await target.locator('.hosp-col__body').boundingBox())!;
      const s = { x: a.x + 24, y: a.y + a.height / 2 };
      const e = { x: b.x + b.width / 2, y: b.y + Math.min(200, b.height / 2) };
      if (isTouch(info)) {
        const cdp = await page.context().newCDPSession(page);
        const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(s.x, s.y) });
        await page.waitForTimeout(450);
        for (let i = 1; i <= 20; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(s.x + (e.x - s.x) * i / 20, s.y + (e.y - s.y) * i / 20) }); await page.waitForTimeout(25); }
        await page.waitForTimeout(300);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(s.x, s.y);
        await page.mouse.down();
        for (let i = 1; i <= 20; i++) { await page.mouse.move(s.x + (e.x - s.x) * i / 20, s.y + (e.y - s.y) * i / 20); await page.waitForTimeout(25); }
        await page.waitForTimeout(300);
        await page.mouse.up();
      }
    } else {
      await rowMenu(page, info, row, p, 'Başka hastaneye taşı…');
      const dlg = page.locator('dialog[open]');
      await expect(dlg).toContainText('Başka hastaneye taşı');
      const toName = o.hospitals.find((h) => h.id === to)!.name;
      await press(page, info, dlg.getByRole('radio', { name: new RegExp(toName) }));
      await press(page, info, dlg.getByRole('button', { name: 'Taşı' }));
    }
    await expect.poll(async () => (await api<{ ops: { body: { kind: string; hospitalId?: string; personIds?: string[] } }[] }>(page, 'GET', `/api/scenarios/${sc.id}`)).body.ops.map((x) => [x.body.kind, x.body.hospitalId, x.body.personIds?.join()]))
      .toEqual([['setPayrollHospital', to, p.id]]);
    await expect.poll(() => countOf(page, from)).toBe(fromN - 1);
    await expect.poll(() => countOf(page, to)).toBe(toN + 1);
    await expect.poll(async () => (await payrollOf(page, from)) !== fromCost, { message: 'kaynak sütunun kadro maliyeti değişti' }).toBe(true);
    await expect.poll(async () => (await payrollOf(page, to)) !== toCost, { message: 'hedef sütunun kadro maliyeti değişti' }).toBe(true);

    // Efor: birden çok hastanede eşit olmayan paylı bir kişi → Eşit böl → Tam %100 → Kaydet
    const q = o.people.find((x) => x.active && x.id !== p.id && x.effort.length === 3 && new Set(x.effort.map((e) => e.bp)).size > 1)!;
    const qrow = await showRow(page, info, o, q);
    await rowMenu(page, info, qrow, q, 'Efor ve ARGE…'); // Task 2b: menü adı birleşik düzenleyici için değişti
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText(`Efor dağılımı: ${fullName(q)}`);
    await press(page, info, dlg.getByRole('button', { name: 'Eşit böl' }));
    await expect(dlg.locator('.effort__total')).toContainText('Tam %100');
    const fields = dlg.getByRole('textbox', { name: / efor yüzdesi$/ });
    const vals = (await fields.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).filter((v) => v !== '' && v !== '0');
    expect(vals).toHaveLength(3);
    const sumBp = vals.reduce((s, v) => s + Math.round(Number(v.replace(',', '.')) * 100), 0);
    expect(sumBp).toBe(10000);
    await press(page, info, dlg.getByRole('button', { name: 'Kaydet' }));
    await expect(page.locator('.toast').filter({ hasText: 'efor dağılımı senaryoya eklendi' })).toBeVisible();
    const ops = (await api<{ ops: { body: { kind: string; personId?: string; effort?: { bp: number }[] } }[] }>(page, 'GET', `/api/scenarios/${sc.id}`)).body.ops;
    const eff = ops.find((x) => x.body.kind === 'setEffort')!;
    expect(eff.body.personId).toBe(q.id);
    expect(eff.body.effort!.reduce((s, e) => s + e.bp, 0)).toBe(10000);
    expect(new Set(eff.body.effort!.map((e) => e.bp)).size).toBeLessThanOrEqual(2); // 3334 / 3333 / 3333
  });
});
