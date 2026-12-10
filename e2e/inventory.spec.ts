// Envanter yürüyüşü (Task 17 adım 3): kullanıcının ilk isteğindeki her madde gerçek tarayıcıda (Chromium) yürünür, her
// adımda ekran görüntüsü docs/evidence/envanter/<rol>-<genişlik>-<nn>-<madde>.png olarak yazılır (dosya adında tutar yok)
// ve adımın gördüğü şey doğrulanır. Yalnız ENVANTER=1 ile: `ENVANTER=1 pnpm e2e --project 'envanter-*'` (1280 fare,
// 768 dokunmatik, 375 dokunmatik). Büyük (200 kişi) ve küçük (8 kişi) tohum; yönetici ve kullanıcı rolü.
// Adım listesi (madde → dosya) task-17-evidence/envanter-<proje>.json dosyasına yazılır.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { dragTo, edgeDragTo, nodeById, nodes, openChart, searchPerson, settle, showCard } from './support/chart.ts';
import { query } from './support/db.ts';
import { ROOT } from './support/env.ts';
import { WRITE, visibleWriteControls } from './support/write-controls.ts';
import { BASE } from './support/env.ts';
import { expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';
import {
  changesCount, closeChanges, createScenario, drawnPeople, edgePair, framePair, fullName, movePairs, openChanges, org, scenarioCommand, toDepartmentBoundary,
} from './support/scenario.ts';

const OUT = join(ROOT, 'docs/evidence/envanter');
const EVIDENCE = join(ROOT, '.superpowers/sdd/2026-12-07-organizasyon-semasi/task-17-evidence');
const steps: { item: string; file: string; checked: string }[] = [];

const width = (info: TestInfo) => info.project.use.viewport?.width ?? 1280;
const roleOf = (info: TestInfo) => (info.titlePath.some((x) => x.includes('kullanıcı')) ? 'user' : 'admin');

/** Ekran görüntüsü + adım kaydı. `checked`: bu adımda doğrulanan (tutar değil). */
async function shot(page: Page, info: TestInfo, name: string, item: string, checked: string, full = false): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const file = `${roleOf(info)}-${width(info)}-${name}.png`;
  await page.waitForTimeout(300);
  // Sayaçlar (CountUp) son değerine oturmuş olmalı: görünen metin ekran okuyucu metniyle (tam biçimli değer) aynı
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.count-up')].every((c) =>
    (c.querySelector('[aria-hidden="true"]')?.textContent ?? '') === (c.querySelector('.sr-only')?.textContent ?? ''))), { message: 'sayaçlar oturdu', timeout: 5000 }).toBe(true);
  // Tam sayfa görüntü sayfanın başından alınır (Task 17 fix round 2 F5: kaydırılmışken alınan tam sayfa görüntüde yapışkan
  // ray ortada, sayfa başlığı dışarıda, üstte boş bant kalıyordu)
  if (full) {
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: join(OUT, file), fullPage: full });
  steps.push({ item, file: `docs/evidence/envanter/${file}`, checked });
}

test.use({ actionTimeout: 20_000 });

test.afterAll(async ({}, info) => {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, `envanter-${info.project.name}.json`), JSON.stringify(steps, null, 2));
});

/**
 * Kişi ayrıntısına iner, aramayı temizler ve departmanlar arası taşınabilir bir çifti tuvalde birlikte gösterir (fark
 * şeridinin "Departmana göre" kırılımında kaynakta −, hedefte +). Departmanlar arası çift bulunamazsa yürüyüş düşer
 * (Task 17 fix round 2 Z10: aynı departmana geri düşüp not düşmek 11b'nin departman kırılımı denetimini atlatıyordu).
 */
async function crossMove(page: Page, info: TestInfo) {
  const o = await org(page);
  const byId = new Map(o.people.map((p) => [p.id, p]));
  await toDepartmentBoundary(page, info, o);
  const all = movePairs(o, await drawnPeople(page));
  const cross = all.filter((x) => x.cross).map((x) => ({ a: x.src.pid, b: x.dst.pid }));
  // Önce iki kartı da tuvalde bütün görünen çift (Z5 sonrası 768'de antet 12 px uzadı, tuval kısaldı; kenarda yarım
  // görünen kartlar arasındaki dokunmatik sürükleme bırakmaya varmıyordu); yoksa önceki gibi herhangi bir çift
  const fp = (await framePair(page, info, cross, true)) ?? (await framePair(page, info, cross));
  expect(fp, 'tuvalde departmanlar arası taşınabilir kişi ve hedef').toBeTruthy();
  const move = { src: fp!.a, dst: fp!.b, cross: byId.get(fp!.a.pid)!.departmentId !== byId.get(fp!.b.pid)!.departmentId };
  expect(move.cross, 'çift departmanlar arası').toBe(true);
  return { o, byId, move };
}

/** Bilgi kartı açık değil (koddan gelen odak kart açmaz, R1; kapatmak için Escape gerekmez). */
async function noCard(page: Page): Promise<void> {
  await settle(page, 400);
  await expect(page.locator('[role="tooltip"]').filter({ visible: true })).toHaveCount(0);
}

/** Bildirim kendiliğinden kapanana dek bekler (ekran görüntüsünde kalan bildirim olmasın). */
async function toastGone(page: Page): Promise<void> {
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
}

/** Fark şeridi ayrıntısı: "Departmana göre" tablosunda kaynak departman azalır, hedef artar. */
async function deptDeltas(page: Page, from: string, to: string): Promise<void> {
  const g = page.getByRole('region', { name: 'Senaryo farkı' }).locator('.diff-strip__group').filter({ hasText: 'Departmana göre' });
  await expect(g).toBeVisible();
  const row = (name: string) => g.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${name}$`) }) });
  await expect(row(from).locator('.delta--down')).toBeVisible();
  await expect(row(to).locator('.delta--up')).toBeVisible();
}

/** Telefonda "İşlemler" menüsündeki, genişte görünür düğme. */
async function barAction(page: Page, info: TestInfo, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true });
  const menu = page.getByRole('button', { name: 'İşlemler', exact: true });
  await expect(btn.first().or(menu).first()).toBeVisible(); // ekran yüklendi
  if (await btn.first().isVisible()) { await press(page, info, btn.first()); return; }
  await press(page, info, menu);
  await press(page, info, page.getByRole('menuitem', { name }));
}

/** Satır menüsünden öğe: veri yenilenince menü kapanabilir (satırlar yeniden çizilir); o durumda yeniden açılır. */
async function rowMenu(page: Page, info: TestInfo, row: () => Promise<Locator>, who: string, item: string): Promise<void> {
  for (let i = 0; ; i++) {
    const r = await row();
    await press(page, info, r.getByRole('button', { name: `${who}: işlemler` }));
    const it = page.getByRole('menuitem', { name: item });
    try {
      await (info.project.use.hasTouch ? it.tap({ timeout: 5000 }) : it.click({ timeout: 5000 }));
      return;
    } catch (e) {
      if (i >= 2) throw e;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
  }
}

/** Etkin birim filtresi: genişte çip ("Birim: ad"), dar ekranda sayılı "Filtre" düğmesi. */
const filterShown = (page: Page, unit: string) => page.getByText(`Birim: ${unit}`).filter({ visible: true })
  .or(page.getByRole('button', { name: /^Filtre\W*1 seçili$/ }).filter({ visible: true })).first();

const hospCol = (page: Page, id: string) => page.locator(`.hosp-col[data-column-id="${id}"]`);

/** Hastaneler: kişinin satırını görünür yapar (telefonda sütun seçilir, kapalı birim grubu açılır). */
async function rosterRow(page: Page, info: TestInfo, o: Awaited<ReturnType<typeof org>>, p: Awaited<ReturnType<typeof org>>['people'][number]): Promise<Locator> {
  const c = hospCol(page, p.payrollHospitalId);
  const picker = page.getByRole('radiogroup', { name: 'Gösterilen hastane' }).or(page.getByRole('combobox', { name: 'Gösterilen hastane' }));
  if (!(await c.isVisible()) && (await picker.isVisible())) {
    const h = o.hospitals.find((x) => x.id === p.payrollHospitalId)!;
    if ((await picker.getAttribute('role')) === 'radiogroup') await press(page, info, picker.getByRole('radio', { name: new RegExp(h.name) }));
    else await picker.selectOption({ label: h.name });
  }
  const row = c.locator('.roster-row').filter({ has: page.locator('.roster-row__name', { hasText: new RegExp(`^${fullName(p)}$`) }) }).first();
  if (!(await row.isVisible())) {
    const unit = o.units.find((u) => u.id === p.unitId);
    await press(page, info, c.locator('.roster-group').filter({ hasText: unit?.name ?? 'Birimsiz' }).locator('.roster-group__toggle').first());
  }
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

test.describe('envanter, büyük tohum (200 kişi), yönetici', () => {
  seedEach('large');

  test('ilk ekran şema; departman, birim ve kişi bilgi kartları; baş harf rozetleri', async ({ page }, info) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/sema$/);
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await shot(page, info, '01-sema-ilk-ekran', 'İlk ekran organizasyon şeması (200 kişi)', 'adres /sema; şema çizildi');

    const dept = (await nodes(page)).find((n) => n.kind === 'department' && n.hit)!;
    expect(dept, 'tuvalde departman kartı').toBeTruthy();
    let card = await showCard(page, info, nodeById(page, dept.id));
    await expect(card.locator('.ncard__kind')).toHaveText('Departman');
    await expect(card).toContainText('Hizmet verilen hastaneler');
    await expect(card).toContainText('Yıllık maliyet (12 ay)');
    await expect(card).toContainText(/Departman sorumlusu|Sorumlu/);
    await shot(page, info, '02-departman-bilgi-karti', 'Departman üzerine gelince: görev, hizmet verilen hastaneler, maliyet', 'Departman türü, sorumlu, hizmet verilen hastaneler, Yıllık maliyet (12 ay)');
    await page.keyboard.press('Escape');

    const o = await org(page);
    const lead = o.people.find((x) => x.active && x.unitId && x.title === 'Birim Yöneticisi')!;
    await searchPerson(page, info, fullName(lead), new RegExp(`^${fullName(lead)}`));
    await page.keyboard.press('Escape');
    await nodeById(page, `unit:${lead.unitId}`).focus();
    await settle(page);
    await page.keyboard.press('Escape');
    card = await showCard(page, info, nodeById(page, `unit:${lead.unitId}`));
    await expect(card.locator('.ncard__kind')).toContainText('Birim');
    await expect(card).toContainText('Hizmet verilen hastaneler');
    await expect(card).toContainText('Yıllık maliyet (12 ay)');
    await shot(page, info, '03-birim-bilgi-karti', 'Birim üzerine gelince: aynı bilgiler', 'Birim türü, hizmet verilen hastaneler, Yıllık maliyet (12 ay)');
    await page.keyboard.press('Escape');

    const p = o.people.find((x) => x.active && x.title === 'Departman Müdürü')!;
    await searchPerson(page, info, fullName(p), new RegExp(`^${fullName(p)}`));
    await page.keyboard.press('Escape');
    await page.mouse.move(1, 1);
    await settle(page);
    await expect(page.locator('.chart')).toHaveAttribute('data-detail', 'people');
    expect(await page.locator('.chart .node .avatar[data-initials]').count(), 'kişi kartlarında baş harf rozeti').toBeGreaterThan(0);
    await expect(page.locator('.chart .node img')).toHaveCount(0); // örnek veride fotoğraf yok
    await shot(page, info, '04-kisi-kartlari-bas-harf', 'Kişi kartları baş harf rozetiyle (fotoğraf yok)', 'kişi ayrıntısı; baş harf rozeti var; img yok');
    card = await showCard(page, info, nodeById(page, `per:${p.id}`));
    await expect(card).toContainText(fullName(p));
    await expect(card).toContainText(p.title);
    await expect(card).toContainText('Yıllık maliyet (12 ay)');
    await expect(card).toContainText('İşe başlama');
    await expect(card).toContainText(/\d+ yıl( \d+ ay)?|\d+ ay/);
    await shot(page, info, '05-kisi-bilgi-karti', 'Kişi üzerine gelince: unvan, maliyet, başlangıç tarihi', 'ad, unvan, Yıllık maliyet (12 ay), İşe başlama, kıdem');
  });

  test('birim filtresi ve liste', async ({ page }, info) => {
    await page.goto('/sema');
    await page.locator('.chart .node').first().waitFor();
    const o = await org(page);
    const unit = o.units.find((u) => o.people.filter((p) => p.active && p.unitId === u.id).length >= 3)!;
    await page.goto(`/sema?birim=${unit.id}`);
    await page.locator('.chart .node').first().waitFor();
    await settle(page, 600);
    await expect(filterShown(page, unit.name)).toBeVisible();
    await shot(page, info, '06-sema-birim-filtresi', 'Birim filtresi (şemada)', 'filtre çipi "Birim: <birim>" (dar ekranda Filtre 1); eşleşenler vurgulu');
    await page.goto('/liste');
    await page.locator('.list-table').first().waitFor();
    await expect(page.getByRole('table', { name: 'Personel listesi, birime göre gruplu' })).toBeVisible();
    await shot(page, info, '07-liste-birime-gore', 'Personel listesi (birime göre gruplu)', 'tablo "Personel listesi, birime göre gruplu"');
    await page.goto(`/liste?birim=${unit.id}`);
    await page.locator('.list-table').first().waitFor();
    await expect(filterShown(page, unit.name)).toBeVisible();
    const n = o.people.filter((p) => p.active && p.unitId === unit.id).length;
    await expect(page.getByText(`${n} kişi`).filter({ visible: true }).first()).toBeVisible();
    await shot(page, info, '08-liste-birim-filtresi', 'Birim filtresiyle liste', `filtre çipi; ${n} kişi`);
  });

  test('senaryo: sürükle-bırak taşıma, "Taşı…", kişi ekleme (net → yıllık maliyet önizlemesi), özet, ücret artışı, onay', async ({ page }, info) => {
    // Her genişlikte büyük tohum (200 kişi). Telefonda (375×256 tuval) kaynak ve hedef birlikte görünmez: hedef tuvalin
    // dışında, parmak kenara götürülüp kenar kaydırmasıyla ulaşılır (R5a, 10b). Sürükleme kare hızı tests/perf/chart-fps.ts.
    await openChart(page);
    const id = await createScenario(page, info, 'Envanter senaryosu');
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (0)');
    await shot(page, info, '09-senaryo-taslak', 'Senaryo modu: taslak açıldı', 'adreste senaryo; Değişiklikler (0)');
    // 1280'de değişiklik paneli yan panel: taşımadan önce kapatılır (10 taşıma, 11 panel açık: iki ayrı görüntü, M9)
    const changesBtn = changesCount(page);
    if ((await changesBtn.getAttribute('aria-expanded')) === 'true') await closeChanges(page, info);
    if ((await changesBtn.getAttribute('aria-expanded')) === 'true') await press(page, info, changesBtn);
    await expect(changesBtn).toHaveAttribute('aria-expanded', 'false');
    await settle(page);

    const strip = page.getByRole('region', { name: 'Senaryo farkı' });
    const before = await strip.innerText();
    const o = await org(page);
    const byId = new Map(o.people.map((p) => [p.id, p]));
    let srcPid: string;
    let dstPid: string;
    if (isPhone(info)) {
      await toDepartmentBoundary(page, info, o);
      const pair = await edgePair(page, o);
      expect(pair, 'tuvalde kaynak, tuval dışında hedef').toBeTruthy();
      expect(pair!.cross, 'çift departmanlar arası (Z10: aynı departmana düşmek yürüyüşü düşürür)').toBe(true);
      expect(await edgeDragTo(page, { x: pair!.src.cx, y: pair!.src.cy }, pair!.dst.id), 'kenar kaydırmasıyla hedefe ulaşıldı').toBe(true);
      [srcPid, dstPid] = [pair!.src.pid, pair!.dst.pid];
    } else {
      const m = await crossMove(page, info);
      await dragTo(page, info, { x: m.move.src.cx, y: m.move.src.cy }, { x: m.move.dst.cx, y: m.move.dst.cy });
      [srcPid, dstPid] = [m.move.src.pid, m.move.dst.pid];
    }
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    const [src, dst] = [byId.get(srcPid)!, byId.get(dstPid)!];
    const deptName = (d: string) => o.departments.find((x) => x.id === d)!.name;
    const cross = src.departmentId !== dst.departmentId;
    // taşınan kişi yeni yerinde "Taşındı" etiketiyle ekranda (bırakınca kamera gösterir)
    await settle(page, 600);
    await expect(nodeById(page, `per:${srcPid}`).locator('.node__diff--moved')).toBeInViewport();
    await noCard(page);
    const moveText = `${fullName(src)} → ${fullName(dst)} altına (${deptName(src.departmentId)} → ${deptName(dst.departmentId)}); Değişiklikler (1); "Taşındı" ekranda`;
    if (isPhone(info)) await shot(page, info, '10b-buyuk-tohum-kenar-kaydirma', 'Telefonda 200 kişi: tuval dışındaki karta kenar kaydırmasıyla sürükle-bırak', moveText);
    else await shot(page, info, '10-senaryo-surukle-birak-tasima', 'Sürükle-bırak ile taşıma; özet yeniden hesaplandı', moveText);
    await openChanges(page, info);
    await expect(page.getByRole('list', { name: 'Senaryodaki değişiklikler, sırayla' })).toBeVisible();
    await shot(page, info, '11-senaryo-degisiklik-listesi', 'Değişiklik listesi', 'değişiklik listesi 1 öğe');
    await closeChanges(page, info);
    await press(page, info, strip.getByRole('button', { name: 'Ayrıntı' }));
    // 11b departman kırılımı her zaman denetlenir (Z10): çift yukarıda departmanlar arası olmak zorunda
    expect(cross, 'taşıma departmanlar arası').toBe(true);
    await deptDeltas(page, deptName(src.departmentId), deptName(dst.departmentId));
    await shot(page, info, '11b-senaryo-fark-ozeti', 'Özet revizyonu: fark şeridi ayrıntısı (departman kırılımı)',
      `"Departmana göre": ${deptName(src.departmentId)} −, ${deptName(dst.departmentId)} +`);
    await press(page, info, strip.getByRole('button', { name: 'Ayrıntı' }));

    // "Taşı…" (R5b): tek işaretçiyle taşıma; telefonda "Düzenle" → "Taşı…"
    const heads = new Set([...o.departments.map((d) => d.headPersonId), ...o.units.map((u) => u.headPersonId)]);
    const p2 = o.people.find((x) => x.active && x.unitId && x.managerId && !heads.has(x.id) && x.id !== srcPid && x.id !== dstPid && !o.people.some((y) => y.managerId === x.id))!;
    const to2 = o.departments.find((d) => d.id !== p2.departmentId && d.headPersonId)!;
    await scenarioCommand(page, info, 'Taşı…');
    const mdlg = page.locator('dialog[open]');
    await expect(mdlg.getByRole('heading', { name: 'Kişiyi taşı' })).toBeVisible();
    await mdlg.getByLabel('Taşınacak kişi', { exact: true }).selectOption({ label: `${fullName(p2)} · ${p2.title}` });
    await mdlg.getByLabel('Hedef departman', { exact: true }).selectOption({ label: to2.name });
    await expect(mdlg.locator('.move__result')).toHaveText(`Yeni yer: ${to2.name} · yönetici: ${fullName(byId.get(to2.headPersonId!)!)}`);
    await shot(page, info, '10c-senaryo-tasi-iletisim', '"Taşı…": sürüklemeye tek işaretçili seçenek (kişi, hedef departman/birim/yönetici)', `${fullName(p2)} → ${to2.name}; sonuç satırı`);
    const submit = mdlg.getByRole('button', { name: 'Taşı', exact: true });
    if (isTouch(info)) await submit.tap(); else { await submit.focus(); await page.keyboard.press('Enter'); }
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (2)');
    await toastGone(page);
    await expect(nodeById(page, `per:${p2.id}`).locator('.node__diff--moved')).toBeInViewport();
    await noCard(page);
    await shot(page, info, '10d-senaryo-tasi-sonuc', '"Taşı…" sonucu: kişi yeni yerinde "Taşındı"', `${fullName(p2)} "Taşındı"; Değişiklikler (2)`);

    // Kişi ekleme: net ücret girilince "Tahmini yıllık maliyet (12 ay)" (işveren maliyeti ×12) önizlemesi
    await scenarioCommand(page, info, 'Kişi ekle');
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Senaryoya kişi ekle');
    await dlg.getByLabel('Ad', { exact: true }).fill('Envanter');
    await dlg.getByLabel('Soyad', { exact: true }).fill('Denemesi');
    await dlg.getByLabel('Unvan', { exact: true }).fill('Uzman');
    await dlg.getByLabel('Sicil no', { exact: true }).fill('ENV-0001');
    await dlg.getByLabel('İşe başlama', { exact: true }).fill('01.03.2026');
    await press(page, info, dlg.getByRole('radio', { name: 'Net bordrolu' }));
    await dlg.getByLabel('Aylık net ücret', { exact: true }).fill('45.000,00');
    const preview = dlg.locator('.cost-preview');
    await expect(preview).toContainText('Tahmini yıllık maliyet (12 ay)');
    await expect(preview.locator('.cost-preview__value')).toContainText('₺');
    await expect(preview).toContainText('Aylık ortalama');
    await preview.scrollIntoViewIfNeeded();
    await shot(page, info, '12-senaryo-kisi-ekle-net-maliyet', 'Net ücret → işveren maliyeti ×12 önizlemesi', 'Tahmini yıllık maliyet (12 ay) ve aylık ortalama görünür');
    // masaüstünde klavyeyle gönderilir (imleç şemada kalırsa üzerine gelme kartı haklı olarak açar)
    const addBtn = dlg.getByRole('button', { name: 'Senaryoya ekle' });
    if (isTouch(info)) await addBtn.tap(); else { await addBtn.focus(); await page.keyboard.press('Enter'); }
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (3)');
    expect(await strip.innerText(), 'fark şeridi değişti').not.toBe(before);
    // odak eklenen kişide, bilgi kartı kendiliğinden açılmaz (R1); fark şeridi ve Onayla ekranda
    await expect.poll(() => page.evaluate(() => ((document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? '').split(',')[0])).toBe('Envanter Denemesi');
    await noCard(page);
    await toastGone(page);
    await expect(strip).toBeInViewport();
    await expect(page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla', exact: true })).toBeInViewport();
    await shot(page, info, '13-senaryo-kisi-eklendi', 'Kişi ekleme; özet yeniden hesaplandı; odak yeni kişide, bilgi kartı kapalı', 'Değişiklikler (3); kart yok; şerit ve Onayla görünür');

    // Yıllık ücret artışı
    if (isPhone(info)) {
      await scenarioCommand(page, info, /^Ücret artışı/);
      const d2 = page.locator('dialog[open]');
      await d2.getByLabel('Ücret artışı (%)').fill('10');
      await shot(page, info, '14a-senaryo-ucret-artisi-alani', 'Yıllık ücret artışı alanı (telefonda iletişim kutusu)', 'Ücret artışı (%) alanı');
      await press(page, info, d2.getByRole('button', { name: 'Kaydet' }));
    } else {
      const f = page.locator('.scenario-switch').getByRole('textbox', { name: 'Ücret artışı' });
      await f.fill('10');
      await f.press('Enter');
    }
    await expect(strip).toContainText('Ücret artışı %10 dahil');
    await shot(page, info, '14-senaryo-ucret-artisi', 'Yıllık ücret artışı senaryoya dahil', '"Ücret artışı %10 dahil"');

    // Onay
    await noCard(page);
    await scenarioCommand(page, info, 'Onayla');
    const ok = page.locator('dialog[open]');
    await expect(ok).toContainText('Senaryoyu onayla');
    await shot(page, info, '15-senaryo-onay-iletisim', 'Taslak → onay iletişim kutusu', '"Senaryoyu onayla"');
    await press(page, info, ok.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    await expect(page.locator('.toast').filter({ hasText: 'onaylandı; canlı yapı güncellendi.' })).toBeVisible();
    const live = await org(page);
    expect(live.people.find((p) => p.id === srcPid)!.managerId).toBe(dstPid);
    expect(live.people.find((p) => p.id === p2.id)!.departmentId).toBe(to2.id);
    expect(live.people.some((p) => p.firstName === 'Envanter' && p.lastName === 'Denemesi')).toBe(true);
    // imleç onay düğmesinin yerinde, tuvalin üstünde kalıyordu; açılan departman kartı iki departmanı örtüyordu
    // (fix round 3 Z16): imleç yan menünün boş alanına çekilir, kart kapanır
    if (!isTouch(info)) await page.mouse.move(8, page.viewportSize()!.height - 120);
    await noCard(page);
    await shot(page, info, '16-senaryo-onaylandi-canli', 'Onaydan sonra canlı şema', 'adreste senaryo yok; taşınan kişinin yöneticisi hedef; eklenen kişi canlıda');
    expect(id).toBeTruthy();
  });

  test('hastaneler: kadro listesi, hastaneler arası taşıma, efor yüzdesi, hastane maliyeti, dağıtıcı (tek tık)', async ({ page }, info) => {
    await page.goto('/hastaneler');
    await page.locator('.hosp-col').first().waitFor();
    await expect(page.locator('.hosp-fig').first()).toContainText('₺');
    await shot(page, info, '17-hastaneler-kadro-maliyet', 'Hastane kadro listesi ve hastane maliyeti', 'hastane sütunları; kadro maliyeti tutarı');
    const o = await org(page);
    await press(page, info, page.getByRole('button', { name: 'Yeni senaryo' }).first());
    const nd = page.locator('dialog[open]');
    await nd.getByLabel('Ad', { exact: true }).fill('Envanter hastane');
    await press(page, info, nd.getByRole('button', { name: 'Oluştur' }));
    await expect(page).toHaveURL(/senaryo=/);
    if (!/\/hastaneler/.test(page.url())) await page.goto(`/hastaneler?senaryo=${new URL(page.url()).searchParams.get('senaryo')}`);
    await page.locator('.hosp-col').first().waitFor();
    await page.waitForTimeout(600);

    const regular = o.hospitals.filter((h) => !h.isDistributor);
    const p = o.people.find((x) => x.active && x.unitId && regular.some((h) => h.id === x.payrollHospitalId) && x.effort.length === 1 && x.managerId)!;
    const to = regular.find((h) => h.id !== p.payrollHospitalId)!;
    await rowMenu(page, info, () => rosterRow(page, info, o, p), fullName(p), 'Başka hastaneye taşı…');
    const mv = page.locator('dialog[open]');
    await press(page, info, mv.getByRole('radio', { name: new RegExp(to.name) }));
    await shot(page, info, '18-hastane-tasima-iletisim', 'Hastaneler arası taşıma', `"Başka hastaneye taşı" → ${to.name}`);
    await press(page, info, mv.getByRole('button', { name: 'Taşı' }));
    await expect(page.locator('.toast').first()).toBeVisible();
    // hedef hastanenin sütunu (telefonda sekmesi) seçilir; taşınan kişi orada "Taşındı" rozetiyle, üstünde bildirim yok (R3)
    await toastGone(page);
    const movedRow = await rosterRow(page, info, o, { ...p, payrollHospitalId: to.id });
    await expect(movedRow.locator('.roster-badge--moved')).toHaveText('Taşındı');
    await movedRow.scrollIntoViewIfNeeded();
    await expect(movedRow).toBeInViewport();
    await shot(page, info, '19-hastane-tasindi', 'Taşıma sonrası sütun sayıları ve maliyetler', `${to.name}: ${fullName(p)} "Taşındı"; bildirim kapandı`);

    const q = o.people.find((x) => x.active && x.id !== p.id && x.effort.length === 3)!;
    await page.waitForLoadState('networkidle');
    await rowMenu(page, info, () => rosterRow(page, info, o, q), fullName(q), 'Efor ve ARGE…'); // Task 2b: menü adı birleşik düzenleyici için değişti
    const ef = page.locator('dialog[open]');
    await expect(ef).toContainText(`Efor dağılımı: ${fullName(q)}`);
    await press(page, info, ef.getByRole('button', { name: 'Eşit böl' }));
    await expect(ef.locator('.effort__total')).toContainText('Tam %100');
    await shot(page, info, '20-efor-yuzdesi-hastane-basina', 'Kişi başına hastane efor yüzdeleri', '"Eşit böl" → Tam %100');
    await press(page, info, ef.getByRole('button', { name: 'Kaydet' }));
    await expect(page.locator('.toast').filter({ hasText: 'efor dağılımı senaryoya eklendi' })).toBeVisible();

    await page.goto('/dagitim');
    await page.locator('.alloc-setup').first().waitFor();
    await shot(page, info, '21-dagitim-kurulum', 'Dağıtıcı (Genel Müdürlük) maliyet dağıtımı: kaynak seçimi', 'dağıtım kurulumu');
    const cardSel = page.locator('.alloc-card', { hasText: 'Genel Müdürlük' });
    if (await cardSel.isVisible()) await press(page, info, cardSel);
    else {
      const sel = page.getByLabel('Kaynak hastane');
      await sel.selectOption((await sel.locator('option', { hasText: 'Genel Müdürlük' }).getAttribute('value'))!);
    }
    await press(page, info, page.getByRole('button', { name: 'Dağıt', exact: true }));
    await expect(page.getByRole('table', { name: /^Dağıtım matrisi/ })).toBeVisible();
    await shot(page, info, '22-dagitim-sonuc-tek-tik', 'Tek tıkla dağıtım sonucu (hastane başına)', 'Dağıtım matrisi tablosu');
  });

  test('hastane özeti: matris (kadro × hizmet), kişi × hastane tablosu, senaryoda yüzde ve kadro yeri düzenleme', async ({ page }, info) => {
    await page.goto('/hastane-ozeti');
    await page.locator('.sum-grid__table').waitFor();
    const o = await org(page);
    await expect(page.locator('.sum-matrix tbody th')).toHaveCount(o.hospitals.length);
    await expect(page.locator('.sum-grid__table').locator('input, select')).toHaveCount(0);
    await shot(page, info, '40-hastane-ozeti-matris', 'Hastane özeti: matris, bütün hastaneler süzgeçsiz; canlı salt okunur', 'satır = kadro yeri, sütun = hizmet verilen; satır/sütun/genel toplam; giriş alanı yok', true);
    // Matris hücresi tabloyu süzer
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const other = o.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
    await press(page, info, page.getByRole('button', { name: new RegExp(`^${own.name} kadrosundan ${own.name} hastanesine:`) }));
    await expect(page.locator('.sum-filters .filter-chip')).toBeVisible();
    await shot(page, info, '41-hastane-ozeti-tablo-suzulmus', 'Hastane özeti: matris hücresine dokununca kişi × hastane tablosu süzülür', 'süzgeç çipi; alt satır "Süzülen N kişi için"');
    await press(page, info, page.locator('.sum-filters .filter-chip'));
    // Senaryoda yüzde ve kadro yeri düzenleme
    await press(page, info, page.getByRole('button', { name: 'Yeni senaryo' }).first());
    const nd = page.locator('dialog[open]');
    await nd.getByLabel('Ad', { exact: true }).fill('Envanter hastane özeti');
    await press(page, info, nd.getByRole('button', { name: 'Oluştur' }));
    await expect(page).toHaveURL(/senaryo=/);
    if (!/\/hastane-ozeti/.test(page.url())) await page.goto(`/hastane-ozeti?senaryo=${new URL(page.url()).searchParams.get('senaryo')}`);
    await page.locator('.sum-grid__table input').first().waitFor();
    await page.getByRole('searchbox', { name: 'Ad ara' }).fill(fullName(p));
    await page.getByRole('textbox', { name: `${fullName(p)}, ${own.name} yüzdesi`, exact: true }).fill('70');
    await page.getByRole('textbox', { name: `${fullName(p)}, ${other.name} yüzdesi`, exact: true }).fill('30');
    await page.getByRole('searchbox', { name: 'Ad ara' }).focus();
    await expect(changesCount(page)).toHaveText(/\(1\)/);
    await expect(page.locator('.sum-grid__table td.is-changed')).toHaveCount(2);
    // Görüntü alanı (tam sayfa değil): telefon emülasyonunda tam sayfa yakalama kayan kaptaki yapışkan sütunu bozuk çiziyor
    await page.locator('.sum-grid-scroll').scrollIntoViewIfNeeded();
    await shot(page, info, '42-hastane-ozeti-senaryo-duzenleme', 'Hastane özeti (senaryo): yüzde yazılıp satırdan çıkınca senaryoya eklenir; matris ve alt satırda fark', 'Değişiklikler (1); değişen hücreler işaretli; toplam %100');
  });

  test('bordro parametreleri (net → işveren maliyeti) ve Excel içe aktarma', async ({ page }, info) => {
    await page.goto('/yonetim/parametreler');
    await page.locator('main').first().waitFor();
    await expect(page.getByText('SGK işveren payı').first()).toBeVisible();
    await shot(page, info, '23-bordro-parametreleri', 'Net → işveren maliyeti hesabının parametreleri (yıl başına)', 'SGK işveren payı vb. alanlar');

    await page.goto('/yonetim/ice-aktar');
    await expect(page.getByRole('button', { name: 'Şablonu indir' })).toBeVisible();
    await shot(page, info, '24-ice-aktar-baslangic', 'Excel içe aktarma ekranı', '"Şablonu indir", "Dosya seç"');
    const choose = async (button: string, file: string) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, info, page.getByRole('button', { name: button }))]);
      await chooser.setFiles(join(ROOT, 'tests/fixtures', file));
    };
    await choose('Dosya seç', 'import-errors.xlsx');
    await expect(page.getByText(/^Dosyada \d+ hata var$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'İçe al', exact: true })).toBeDisabled();
    await shot(page, info, '25-ice-aktar-hatalar', 'Hatalı dosya: hata satırları, İçe al kapalı', '"Dosyada N hata var"; İçe al devre dışı', true);
    await choose('Başka dosya seç', 'import-ok.xlsx');
    await expect(page.locator('.import-figure--add .import-figure__n')).toHaveText('3');
    await shot(page, info, '26-ice-aktar-onizleme', 'Doğru dosya: önizleme (3 eklenecek)', '3 eklenecek; Hastane: 1 yeni', true);
    await press(page, info, page.getByRole('button', { name: 'İçe al', exact: true }));
    await expect(page.getByRole('heading', { name: 'İçe aktarma tamamlandı' })).toBeVisible();
    await shot(page, info, '27-ice-aktar-tamamlandi', 'İçe aktarma tamamlandı', '"İçe aktarma tamamlandı"; 3 yeni');
  });

  test('işe giriş: hastane yokken ve departman+hastane yokken; "Hastane ekle" hastane iletişim kutusunu açar ve geri döner', async ({ page }, info) => {
    // Hastane yok (departman ve birimler duruyor): kişiler, senaryolar ve hastaneler silinir (yalnız test veritabanı)
    for (const sql of ['delete from scenario_ops', 'delete from scenarios', 'delete from people', 'delete from hospitals', 'update org_meta set version = version + 1']) await query(sql);
    await page.goto('/liste');
    await page.locator('main').first().waitFor();
    await barAction(page, info, 'Yeni kişi (işe giriş)');
    let dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Önce bir hastane gerekir');
    await expect(dlg.getByRole('button', { name: 'İşe girişi kaydet' })).toBeDisabled();
    await shot(page, info, 'ise-giris-hastane-yok', 'İşe giriş: hastane yok', '"Önce bir hastane gerekir"; kaydet kapalı; Hastane ekle + Excel içe aktarma yolları');
    // Final fix wave Z-C1: geri dönüşte yazılanların korunduğu da sınansın diye önce ad yazılır.
    await dlg.getByLabel('Ad', { exact: true }).fill('Envanter');
    await press(page, info, dlg.getByRole('button', { name: 'Hastane ekle' }));
    dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Hastane ekle' })).toBeVisible();
    await shot(page, info, 'ise-giris-hastane-ekle-iletisim', '"Hastane ekle" yolu hastane ekleme kutusunu açar', 'başlık "Hastane ekle"');
    await dlg.getByLabel('Ad', { exact: true }).fill('Envanter Hastanesi');
    await dlg.getByLabel('Kısa ad', { exact: true }).fill('ENV');
    await press(page, info, dlg.getByRole('button', { name: 'Hastaneyi ekle' }));
    await expect(page.locator('.toast').filter({ hasText: 'Envanter Hastanesi eklendi.' })).toBeVisible();
    // Final fix wave Z-C1 (eski test değişti, gerekçe): eskiden hastane eklenince kutu kapanıyor, test işe girişi elle yeniden
    // açıyordu; bu, istenen geri dönüşü değil elle yeniden açmayı kanıtlıyordu. Artık işe giriş kutusu kendiliğinden geri
    // gelir; test geri dönüşü, yazılan adın korunduğunu ve yeni hastanenin seçili olduğunu sınar (ek dokunuş yok).
    dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Yeni kişi (işe giriş)' })).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page).toHaveURL(/\/liste/);
    await expect(dlg).not.toContainText('Önce bir hastane gerekir');
    await expect(dlg.getByLabel('Ad', { exact: true })).toHaveValue('Envanter');
    await expect(dlg.getByLabel('Kadro hastanesi', { exact: true }).locator('option:checked')).toHaveText('Envanter Hastanesi');
    await shot(page, info, 'ise-giris-hastane-eklendi-geri-donus', 'Hastane eklendikten sonra işe giriş', 'işe giriş kutusuna kendiliğinden dönüldü; yazılan ad korundu; yeni hastane seçili; engel kalktı');
    await page.keyboard.press('Escape');

    // Departman ve hastane yok
    for (const sql of ['delete from units', 'delete from departments', 'delete from hospitals', 'update org_meta set version = version + 1']) await query(sql);
    await page.goto('/liste');
    await page.locator('main').first().waitFor();
    await barAction(page, info, 'Yeni kişi (işe giriş)');
    dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Önce bir departman ve bir hastane gerekir');
    await expect(dlg.getByRole('button', { name: 'Hastane ekle' })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Senaryo aç' })).toBeVisible();
    await shot(page, info, 'ise-giris-departman-hastane-yok', 'İşe giriş: departman ve hastane yok', '"Önce bir departman ve bir hastane gerekir"; Senaryo aç, Excel içe aktarma, Hastane ekle');
  });
});

test.describe('envanter, küçük tohum (8 kişi), yönetici', () => {
  seedEach('small');
  test('küçük tohumda şema ve bilgi kartı', async ({ page }, info) => {
    await openChart(page);
    const all = await nodes(page);
    if (!isPhone(info)) expect(all.filter((n) => n.kind === 'person')).toHaveLength(8);
    await shot(page, info, '28-sema-kucuk-tohum', 'Şema 5–10 kişiyle (küçük tohum, 8 kişi)', isPhone(info) ? 'telefonda departman düzeyi' : '13 kart, kişi ayrıntısı');
    const per = all.find((n) => (n.kind === 'person' || n.kind === 'department') && n.hit)!;
    await showCard(page, info, nodeById(page, per.id));
    await expect(page.locator('.hovercard--node')).toContainText('Yıllık maliyet (12 ay)');
    await shot(page, info, '29-kucuk-tohum-bilgi-karti', 'Küçük tohumda bilgi kartı', 'Yıllık maliyet (12 ay)');
  });
});

/** Kullanıcı ekranında görünen yazma denetimleri (roles.spec.ts ile ortak liste: support/write-controls.ts). */
const writeControls = visibleWriteControls;

test.describe('envanter, kullanıcı rolü', () => {
  test.use({ role: 'user' });
  test.describe('büyük tohum', () => {
    seedEach('large');
    test('her şeyi görür, hiçbir şeyi değiştiremez', async ({ page, playwright, authFile }, info) => {
      // Kullanıcının salt okunur göreceği senaryo (R4): tohumdan sonra yönetici oturumuyla bir taslak ve bir taşıma işlemi
      const req = await playwright.request.newContext({ baseURL: BASE, storageState: await authFile('admin') });
      const me = await (await req.get('/api/auth/me')).json() as { csrf: string };
      const headers = { origin: BASE, 'x-csrf-token': me.csrf };
      const cr = await req.post('/api/scenarios', { data: { name: 'Envanter salt okunur', raisePct: 0, paramsYear: 2026 }, headers });
      expect(cr.status()).toBe(201);
      const sc = await cr.json() as { id: string; revision: number };
      const lo = await (await req.get('/api/org')).json() as Awaited<ReturnType<typeof org>>;
      const lheads = new Set([...lo.departments.map((d) => d.headPersonId), ...lo.units.map((u) => u.headPersonId)]);
      const mp = lo.people.find((x) => x.active && x.unitId && x.managerId && !lheads.has(x.id))!;
      const md = lo.departments.find((d) => d.id !== mp.departmentId && d.headPersonId)!;
      const op = await req.post(`/api/scenarios/${sc.id}/ops`, { data: { revision: sc.revision, body: { kind: 'movePerson', personId: mp.id, toDepartmentId: md.id, toUnitId: null, toManagerId: md.headPersonId } }, headers });
      expect(op.status(), 'senaryo işlemi yazıldı').toBeLessThan(300);
      await req.dispose();

      await openChart(page);
      const dept = (await nodes(page)).find((n) => n.kind === 'department' && n.hit)!;
      const card = await showCard(page, info, nodeById(page, dept.id));
      await expect(card).toContainText('Yıllık maliyet (12 ay)');
      await expect(card.locator('.ncard__actions')).toHaveCount(0);
      expect(await writeControls(page)).toEqual([]);
      await shot(page, info, '30-sema-bilgi-karti', 'Kullanıcı: şema ve bilgi kartı (eylem yok)', 'kartta eylem yok; yazma denetimi yok');
      await page.keyboard.press('Escape');
      const pages: [string, string, string, string][] = [
        ['/liste', '.list-table', '31-liste', 'Kullanıcı: liste'],
        ['/hastaneler', '.hosp-col', '32-hastaneler', 'Kullanıcı: hastaneler'],
        ['/hastane-ozeti', '.sum-grid__table', '38-hastane-ozeti', 'Kullanıcı: hastane özeti (salt okunur, giriş alanı yok)'],
        ['/dagitim', '.alloc-setup', '33-dagitim', 'Kullanıcı: dağıtım (görür)'],
        ['/senaryolar', 'main', '34-senaryolar', 'Kullanıcı: senaryolar (salt okunur)'],
        ['/yonetim/parametreler', 'main', '35-parametreler-salt-okunur', 'Kullanıcı: parametreler (salt okunur)'],
      ];
      for (const [path, ready, name, item] of pages) {
        await page.goto(path);
        await page.locator(ready).first().waitFor();
        await page.waitForLoadState('networkidle');
        expect(await writeControls(page), `${path}: yazma denetimi`).toEqual([]);
        if (path === '/senaryolar') {
          // yöneticinin açtığı taslak listede; satırda yazma eylemi yok
          await expect(page.getByText('Envanter salt okunur').first()).toBeVisible();
          await expect(page.getByRole('menuitem')).toHaveCount(0);
          await shot(page, info, name, item, 'taslak satırı görünür; satırda yazma eylemi yok');
          continue;
        }
        if (path === '/hastaneler' && isPhone(info)) {
          // telefonda "İşlemler" menüsü açık: yalnız görüntüleme öğeleri (R4)
          const menu = page.getByRole('button', { name: 'İşlemler', exact: true });
          await expect(menu).toBeVisible();
          await press(page, info, menu);
          const items = page.getByRole('menuitem');
          await expect(items.first()).toBeVisible();
          const names = (await items.allInnerTexts()).map((x) => x.trim());
          expect(names.filter((n) => WRITE.test(n)), 'menüde yazma öğesi').toEqual([]);
          await shot(page, info, name, `${item}; "İşlemler" menüsü açık`, `menü: ${names.join(', ')}; yazma öğesi yok`);
          await page.keyboard.press('Escape');
          continue;
        }
        await shot(page, info, name, item, 'yazma denetimi yok');
      }
      // Aynı taslak şemada: fark şeridi var; Kişi ekle, Birim ekle, Taşı…, Onayla, Arşivle yok; tutma (⠿) yok; ücret artışı
      // düzenlenemez (R4)
      await page.goto(`/sema?senaryo=${sc.id}`);
      await page.locator('.chart .node').first().waitFor();
      await settle(page);
      await expect(page.getByRole('region', { name: 'Senaryo farkı' })).toBeVisible();
      expect(await writeControls(page), 'senaryo şemasında yazma denetimi').toEqual([]);
      await expect(page.locator('.chart [data-draggable="true"]')).toHaveCount(0);
      await expect(page.locator('.chart .node__grip')).toHaveCount(0);
      const raise = page.getByRole('textbox', { name: 'Ücret artışı' });
      if (await raise.count()) await expect(raise).not.toBeEditable();
      await shot(page, info, '34b-senaryo-salt-okunur', 'Kullanıcı: senaryo şemada salt okunur', 'fark şeridi var; Kişi ekle/Birim ekle/Taşı…/Onayla/Arşivle yok; tutma yok; ücret artışı düzenlenemez');
      await page.goto('/yonetim/kullanicilar');
      await expect(page.getByText('Bu ekran yalnız yöneticilere açık')).toBeVisible();
      await shot(page, info, '36-yonetim-ret', 'Kullanıcı: yönetici ekranı reddedilir', '"Bu ekran yalnız yöneticilere açık"');
      // Doğrudan yazma denemesi 403
      const st = await page.evaluate(async () => {
        const me = await (await fetch('/api/auth/me')).json() as { csrf?: string };
        return (await fetch('/api/scenarios', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf ?? '' }, body: JSON.stringify({ name: 'x', raisePct: 0, paramsYear: 2026 }) })).status;
      });
      expect(st).toBe(403);
    });
  });
  test.describe('küçük tohum', () => {
    seedEach('small');
    test('küçük tohumda şema', async ({ page }, info) => {
      await openChart(page);
      expect(await writeControls(page)).toEqual([]);
      await shot(page, info, '37-sema-kucuk-tohum', 'Kullanıcı: küçük tohumda şema', 'yazma denetimi yok');
    });
  });
});
