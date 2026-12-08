// Envanter yürüyüşü (Task 17 adım 3): kullanıcının ilk isteğindeki her madde gerçek tarayıcıda (Chromium) yürünür, her
// adımda ekran görüntüsü docs/evidence/envanter/<rol>-<genişlik>-<nn>-<madde>.png olarak yazılır (dosya adında tutar yok)
// ve adımın gördüğü şey doğrulanır. Yalnız ENVANTER=1 ile: `ENVANTER=1 pnpm e2e --project 'envanter-*'` (1280 fare,
// 768 dokunmatik, 375 dokunmatik). Büyük (200 kişi) ve küçük (8 kişi) tohum; yönetici ve kullanıcı rolü.
// Adım listesi (madde → dosya) task-17-evidence/envanter-<proje>.json dosyasına yazılır.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { dragTo, nodeById, nodes, openChart, searchPerson, settle, showCard } from './support/chart.ts';
import { query, seed } from './support/db.ts';
import { ROOT } from './support/env.ts';
import { expect, isPhone, press, seedEach, test } from './support/fixtures.ts';
import {
  changesCount, closeChanges, createScenario, drawnPeople, framePair, fullName, movePairs, openChanges, org, peopleInCanvas, pickMove, scenarioCommand, toPeopleLevel,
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
  await page.screenshot({ path: join(OUT, file), fullPage: full });
  steps.push({ item, file: `docs/evidence/envanter/${file}`, checked });
}

test.use({ actionTimeout: 20_000 });

test.afterAll(async ({}, info) => {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, `envanter-${info.project.name}.json`), JSON.stringify(steps, null, 2));
});

/** Kişi ayrıntısına iner ve tuvalde taşınabilir bir çift bulur (telefonda kamera dokunarak kaydırılır). */
async function findMove(page: Page, info: TestInfo) {
  const o = await org(page);
  const byId = new Map(o.people.map((p) => [p.id, p]));
  const head = byId.get(o.departments[0]!.headPersonId!)!;
  await toPeopleLevel(page, info, fullName(head));
  let move = pickMove(o, await peopleInCanvas(page));
  if (!move) {
    const fp = await framePair(page, info, movePairs(o, await drawnPeople(page)).map((x) => ({ a: x.src.pid, b: x.dst.pid })));
    if (fp) move = { src: fp.a, dst: fp.b, cross: false };
  }
  expect(move, 'tuvalde taşınabilir kişi ve hedef').toBeTruthy();
  return { o, byId, move: move! };
}

/** Odakla açılan bilgi kartını kapatır (iletişim kutusu kapanınca odak düğüme döner; telefonda kart komutların üstünde). */
async function dismissCard(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(page.locator('.hovercard--node')).toHaveCount(0);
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

  test('senaryo: sürükle-bırak taşıma, kişi ekleme (net → yıllık maliyet önizlemesi), özet, ücret artışı, onay', async ({ page }, info) => {
    // Telefonda (375×256 tuval) büyük tohumda birlikte görünen taşınabilir çift bulunamadı: küçük tohumla yürünür
    // (scenario.spec.ts ile aynı). 200 kişide sürükleme 1280 ve 768 dokunmatikte yürünür; kare hızı tests/perf/chart-fps.ts.
    if (isPhone(info)) { seed('small'); test.info().annotations.push({ type: 'telefon', description: 'küçük tohum (8 kişi)' }); }
    await openChart(page);
    const id = await createScenario(page, info, 'Envanter senaryosu');
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (0)');
    await shot(page, info, '09-senaryo-taslak', 'Senaryo modu: taslak açıldı', 'adreste senaryo; Değişiklikler (0)');
    await closeChanges(page, info);

    const { byId, move } = await findMove(page, info);
    const strip = page.getByRole('region', { name: 'Senaryo farkı' });
    const before = await strip.innerText();
    await dragTo(page, info, { x: move.src.cx, y: move.src.cy }, { x: move.dst.cx, y: move.dst.cy });
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    await shot(page, info, '10-senaryo-surukle-birak-tasima', 'Sürükle-bırak ile taşıma; özet yeniden hesaplandı', `${fullName(byId.get(move.src.pid)!)} → ${fullName(byId.get(move.dst.pid)!)} altına; Değişiklikler (1)`);
    await openChanges(page, info);
    await expect(page.getByRole('list', { name: 'Senaryodaki değişiklikler, sırayla' })).toBeVisible();
    await shot(page, info, '11-senaryo-degisiklik-listesi', 'Değişiklik listesi', 'değişiklik listesi 1 öğe');
    await closeChanges(page, info);
    await press(page, info, strip.getByRole('button', { name: 'Ayrıntı' }));
    await expect(strip.locator('.diff-strip__group').filter({ hasText: 'Departmana göre' })).toBeVisible();
    await shot(page, info, '11b-senaryo-fark-ozeti', 'Özet revizyonu: fark şeridi ayrıntısı (departman kırılımı)', 'fark şeridi ayrıntısı "Departmana göre"');
    await press(page, info, strip.getByRole('button', { name: 'Ayrıntı' }));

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
    await press(page, info, dlg.getByRole('button', { name: 'Senaryoya ekle' }));
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (2)');
    await shot(page, info, '13-senaryo-kisi-eklendi', 'Kişi ekleme; özet yeniden hesaplandı', 'Değişiklikler (2)');
    expect(await strip.innerText(), 'fark şeridi değişti').not.toBe(before);
    // eklenen kişiye odak döner ve bilgi kartı açılır: kapatılır (telefonda kart komut menüsünün üstünde kalır)
    await dismissCard(page);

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
    await dismissCard(page);
    await scenarioCommand(page, info, 'Onayla');
    const ok = page.locator('dialog[open]');
    await expect(ok).toContainText('Senaryoyu onayla');
    await shot(page, info, '15-senaryo-onay-iletisim', 'Taslak → onay iletişim kutusu', '"Senaryoyu onayla"');
    await press(page, info, ok.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    await expect(page.locator('.toast').filter({ hasText: 'onaylandı; canlı yapı güncellendi.' })).toBeVisible();
    const live = await org(page);
    expect(live.people.find((p) => p.id === move.src.pid)!.managerId).toBe(move.dst.pid);
    expect(live.people.some((p) => p.firstName === 'Envanter' && p.lastName === 'Denemesi')).toBe(true);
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
    await shot(page, info, '19-hastane-tasindi', 'Taşıma sonrası sütun sayıları ve maliyetler', 'senaryo işlemi yazıldı (bildirim)');

    const q = o.people.find((x) => x.active && x.id !== p.id && x.effort.length === 3)!;
    await page.waitForLoadState('networkidle');
    await rowMenu(page, info, () => rosterRow(page, info, o, q), fullName(q), 'Eforu düzenle…');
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
    await press(page, info, dlg.getByRole('button', { name: 'Hastane ekle' }));
    dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Hastane ekle' })).toBeVisible();
    await shot(page, info, 'ise-giris-hastane-ekle-iletisim', '"Hastane ekle" yolu hastane ekleme kutusunu açar', 'başlık "Hastane ekle"');
    await dlg.getByLabel('Ad', { exact: true }).fill('Envanter Hastanesi');
    await dlg.getByLabel('Kısa ad', { exact: true }).fill('ENV');
    await press(page, info, dlg.getByRole('button', { name: 'Hastaneyi ekle' }));
    await expect(page.locator('.toast').filter({ hasText: 'Envanter Hastanesi eklendi.' })).toBeVisible();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page).toHaveURL(/\/liste/);
    await barAction(page, info, 'Yeni kişi (işe giriş)');
    dlg = page.locator('dialog[open]');
    await expect(dlg).not.toContainText('Önce bir hastane gerekir');
    await expect(dlg.getByLabel('Kadro hastanesi', { exact: true })).toContainText('Envanter Hastanesi');
    await shot(page, info, 'ise-giris-hastane-eklendi-geri-donus', 'Hastane eklendikten sonra işe giriş', 'aynı ekrana dönüldü; engel kalktı; kadro hastanesi seçilebilir');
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

/** Kullanıcı ekranında görünen yazma denetimleri (roles.spec.ts ile aynı liste). */
const WRITE = /^(Yeni senaryo|Kişi ekle|Birim ekle|Onayla|Arşivle|Düzenle|Hastane ekle|İşe giriş|Kaydet|Kullanıcı ekle|Dosya seç|Geri al.*|Başka hastaneye taşı…|Eforu düzenle…|Fotoğraf.*|Ayrılış.*|Yeni kişi \(işe giriş\))$/;
async function writeControls(page: Page): Promise<string[]> {
  const names = await page.getByRole('button').evaluateAll((els) => els
    .filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; })
    .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
  return names.filter((n) => WRITE.test(n));
}

test.describe('envanter, kullanıcı rolü', () => {
  test.use({ role: 'user' });
  test.describe('büyük tohum', () => {
    seedEach('large');
    test('her şeyi görür, hiçbir şeyi değiştiremez', async ({ page }, info) => {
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
        ['/dagitim', '.alloc-setup', '33-dagitim', 'Kullanıcı: dağıtım (görür)'],
        ['/senaryolar', 'main', '34-senaryolar', 'Kullanıcı: senaryolar (salt okunur)'],
        ['/yonetim/parametreler', 'main', '35-parametreler-salt-okunur', 'Kullanıcı: parametreler (salt okunur)'],
      ];
      for (const [path, ready, name, item] of pages) {
        await page.goto(path);
        await page.locator(ready).first().waitFor();
        await page.waitForLoadState('networkidle');
        expect(await writeControls(page), `${path}: yazma denetimi`).toEqual([]);
        await shot(page, info, name, item, 'yazma denetimi yok');
      }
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
