// "Tablet genişliğinde tam" (CLAUDE.md; Task 17 fix round 2: F2, F3, F4, Z5, Z6). 768'de görünen her tutar ve metin
// bütün: sütun kesilmez, hücre taşmaz, bilgi kartı içeriği kısılmaz; hiçbir sütun düşürülmez (sığdırılır, sarılır ya da
// bütün sütunlar halinde kayar ve kaydırma ipucu görünür). F2 ve F4 375'te de, Z5 1280'de de koşar.
import { join } from 'node:path';
import type { Browser, Locator, Page, TestInfo } from '@playwright/test';
import { openChart, searchPerson, showCard } from './support/chart.ts';
import { BASE, ROOT } from './support/env.ts';
import { api, expect, isPhone, press, seedEach, test } from './support/fixtures.ts';
import { fullName, org } from './support/scenario.ts';

const width = (info: TestInfo) => info.project.use.viewport?.width ?? 1280;
const isTablet = (info: TestInfo) => width(info) > 720 && width(info) <= 1024;
const SC_NAME = 'Envanter salt okunur';

/** Öğe yatayda bütün: kendi içeriği taşmıyor; kırpan kabın görünen alanında ya tamamen ya hiç (kenarda kesik değil). */
async function cutList(ls: Locator, clip?: Locator, own = true): Promise<string[]> {
  const clipEl = clip ? await clip.elementHandle() : null;
  return ls.evaluateAll((els, [c, own]) => {
    const box = (c as Element | null)?.getBoundingClientRect() ?? { left: 0, right: innerWidth };
    const bad: string[] = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const overflow = own && el.scrollWidth > el.clientWidth + 1;
      const visible = r.right > box.left + 1 && r.left < box.right - 1;
      const cut = visible && (r.left < box.left - 1 || r.right > box.right + 1);
      // tutarlar test çıktısına yazılmaz: yalnız sıra ve öğe türü
      if (overflow || cut) bad.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]}#${els.indexOf(el)}${overflow ? ' içerik taşıyor' : ''}${cut ? ' kenarda kesik' : ''}`);
    }
    return bad;
  }, [clipEl, own] as const);
}

async function noSideScroll(l: Locator): Promise<boolean> {
  return l.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
}

/** Yönetici oturumuyla senaryo açar (kullanıcı rolü yazamaz). */
async function adminScenario(browser: Browser, authFile: (r: 'admin') => Promise<string>, name: string): Promise<string> {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: await authFile('admin') });
  const p = await ctx.newPage();
  await p.goto('/');
  const r = await api<{ id: string }>(p, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 });
  await ctx.close();
  expect(r.status).toBe(201);
  return r.body.id;
}

async function hospitalsWhole(page: Page, label: string): Promise<void> {
  await page.locator('.hosp-col').first().waitFor();
  const board = page.locator('.hosp-board');
  if ((await page.locator('.hosp-col').count()) > 2) await expect(page.locator('.hosp-scroll-hint'), `${label}: kaydırma ipucu`).toBeVisible();
  // sütun kutusu kabın görünen alanında ya bütün ya hiç; başlıktaki tutar ve kişi sayısı kendi kutusuna sığar
  expect(await cutList(page.locator('.hosp-col'), board, false), `${label}: sütunlar bütün (başta)`).toEqual([]);
  expect(await cutList(page.locator('.hosp-col .hosp-fig dd, .hosp-col .hosp-col__count'), board), `${label}: tutarlar kesilmez`).toEqual([]);
  await board.evaluate((b) => b.scrollTo({ left: b.scrollWidth / 2, behavior: 'instant' }));
  await page.waitForTimeout(800); // yakalama yerleşir
  expect(await cutList(page.locator('.hosp-col'), board, false), `${label}: sütunlar bütün (ortada bırakınca)`).toEqual([]);
}

async function listFits(page: Page, label: string): Promise<void> {
  const table = page.locator('.list-table');
  await table.waitFor();
  const heads = await table.locator('thead th').allInnerTexts();
  for (const h of ['Kişi', 'Görev', 'Birim', 'Kadro hastanesi', 'Ücret tipi', 'Yıllık maliyet (12 ay)']) {
    expect(heads.map((x) => x.replace(/\s+/g, ' ')).some((x) => x.includes(h)), `${label}: "${h}" sütunu var`).toBe(true);
  }
  expect(await noSideScroll(page.locator('.page--list .table-wrap')), `${label}: liste yana kaymadan sığar`).toBe(true);
  expect(await cutList(table.locator('thead th')), `${label}: başlıklar bütün`).toEqual([]);
  expect(await cutList(table.locator('tbody td.num, tfoot .num')), `${label}: tutarlar bütün`).toEqual([]);
}

/** Sağa yaslı (sayısal) başlıklarda sıralama simgesi etiketin solunda (soldaki komşu başlığın yanında) olanlar (Z15). */
function iconSide(page: Page, sel: string): Promise<string[]> {
  return page.evaluate((sel) => [...document.querySelectorAll(`${sel} thead th.num`)].map((th) => {
    const btn = th.querySelector('.sort-button')!;
    const icon = btn.querySelector('.sort-button__icon')!.getBoundingClientRect();
    const r = document.createRange();
    const text = [...btn.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!;
    r.selectNodeContents(text);
    const label = r.getBoundingClientRect();
    return { name: (th.textContent ?? '').trim(), ok: icon.left >= label.left - 1 && icon.right <= th.getBoundingClientRect().right + 1 };
  }).filter((x) => !x.ok).map((x) => x.name), sel);
}

async function scenariosFit(page: Page, label: string): Promise<void> {
  await page.goto('/senaryolar');
  await page.locator('.scenarios-table tbody tr').first().waitFor();
  expect(await noSideScroll(page.locator('.scenarios-table').locator('xpath=ancestor::*[contains(@class,"table-wrap")][1]')), `${label}: senaryolar yana kaymadan sığar`).toBe(true);
  expect(await cutList(page.locator('.scenarios-table thead th')), `${label}: başlıklar bütün (eylem sütunu örtmez)`).toEqual([]);
}

/**
 * Antetteki senaryo adı: tamamı görünür ya da adın en az 12 karakteri görünür (ön ek "Senaryo: " sayılmaz; tek satırda
 * "…" ile, tablette iki satırda kesilebilir) ve tam ad title'dadır. Görünen karakter: kutusu ad öğesinin kırpma kutusunun
 * içinde kalan karakter; "…" ile değişebilecek son iki karakter sayılmaz.
 */
async function nameReadable(page: Page, label: string): Promise<void> {
  const cell = page.locator('.title-cell--context.is-scenario');
  await expect(cell).toBeVisible();
  const nameEl = cell.locator('.title-cell__name');
  // sayfa içeriği (eylem yuvaları, katlama) yerleşene dek yeniden ölçülür: son durum sayılır
  await expect.poll(async () => (await nameEl.evaluate((el, name) => {
    if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) return name.length;
    const box = el.getBoundingClientRect();
    const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE) as Text | undefined;
    if (!node) return 0;
    const at = Math.max(0, (node.textContent ?? '').indexOf(name));
    const r = document.createRange();
    let n = 0;
    for (let i = at; i < at + name.length; i++) {
      r.setStart(node, i); r.setEnd(node, i + 1);
      const c = r.getBoundingClientRect();
      if (c.width > 0 && c.right <= box.right + 0.5 && c.bottom <= box.bottom + 0.5 && c.top >= box.top - 0.5) n++;
      else break;
    }
    return Math.max(0, n - 2);
  }, SC_NAME)) >= Math.min(12, SC_NAME.length), { message: `${label}: senaryo adının en az 12 karakteri görünür`, timeout: 5000 }).toBe(true);
  expect(await cell.locator('.title-cell__value').getAttribute('title'), `${label}: tam ad title'da`).toContain(SC_NAME);
}

test.describe('tablet genişliğinde tam (yönetici)', () => {
  seedEach('large');

  test('F2: 4 hastaneli kişinin bilgi kartı tuvalde kalır, her efor satırı (gerekirse kaydırılarak) bütün görünür', async ({ page }, info) => {
    test.skip(width(info) > 1024, 'tablet ve telefon');
    await openChart(page);
    const o = await org(page);
    // envanter 05 ile aynı yol: departman müdürü (4 hastane) aranır, arama kapanır, fare kenara
    const p = o.people.find((x) => x.active && x.title === 'Departman Müdürü' && x.effort.length >= 4);
    expect(p, '4 hastaneli departman müdürü').toBeTruthy();
    await searchPerson(page, info, fullName(p!), new RegExp(`^${fullName(p!)}`));
    await page.keyboard.press('Escape');
    if (!isPhone(info)) await page.mouse.move(1, 1);
    const card = await showCard(page, info, page.locator(`.chart .node[data-node-id="per:${p!.id}"]`));
    const rows = card.locator('.ncard__list li');
    expect(await rows.count(), 'efor satırları').toBeGreaterThanOrEqual(4);
    // Kart tuvalin içinde kalır: tuvalin üstündeki komut satırını ve sayfa başlığını örtmez (örtseydi dokunmatikte
    // "Değişiklikler" gibi düğmelere ulaşmak için önce kartı kapatmak gerekirdi). Sığmıyorsa içi kayar, görünür kaydırma
    // ipucu taşır ve her efor satırı kaydırılarak bütün görünür (kartın yapışkan alt bölümü örtmez).
    const geo = await card.evaluate(async (c) => {
      const cr = c.getBoundingClientRect();
      const chart = document.querySelector('.chart')!.getBoundingClientRect();
      const seen = (li: Element, x: number, y: number) => { const hit = document.elementFromPoint(x, y); return !!hit && (hit === li || li.contains(hit)); };
      const whole = (li: Element) => {
        const r = li.getBoundingClientRect();
        const x = r.left + Math.min(20, r.width / 2);
        return r.top >= cr.top - 0.5 && r.bottom <= cr.bottom + 0.5 && seen(li, x, r.top + 2) && seen(li, x, r.bottom - 2);
      };
      const scrolls = c.scrollHeight > c.clientHeight + 1;
      const cueAtTop = !scrolls || c.classList.contains('hovercard--more');
      const lis = [...c.querySelectorAll('.ncard__list li')];
      const ok = new Set<Element>();
      const max = c.scrollHeight - c.clientHeight;
      for (let y = 0; ; y = Math.min(max, y + 12)) {
        c.scrollTop = y;
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        for (const li of lis) if (whole(li)) ok.add(li);
        if (y >= max) break;
      }
      const cueGoneAtEnd = !scrolls || !c.classList.contains('hovercard--more');
      c.scrollTop = 0;
      return {
        inside: ok.size === lis.length, scrolls, cueAtTop, cueGoneAtEnd,
        inCanvas: cr.top >= chart.top - 0.5 && cr.bottom <= chart.bottom + 0.5,
        inViewport: cr.top >= -0.5 && cr.bottom <= innerHeight + 0.5 && cr.left >= -0.5 && cr.right <= innerWidth + 0.5,
      };
    });
    // telefonda tuval ≈256 px: kart tasarım gereği (önceki turlardan) rayın altında pencere çerçevesinde açılır
    if (!isPhone(info)) expect(geo.inCanvas, 'kart tuvalin içinde (komut satırını örtmez)').toBe(true);
    expect(geo.inside, 'her efor satırı kartın görünen alanında bütün görünür (gerekirse kartın içi kaydırılarak)').toBe(true);
    expect(geo.cueAtTop, 'içi kayan kartta kaydırma ipucu').toBe(true);
    expect(geo.cueGoneAtEnd, 'sona gelince ipucu kalkar').toBe(true);
    expect(geo.inViewport, 'kart ekranda').toBe(true);
  });

  test('F3: hastaneler 768 (canlı ve senaryo): görünen sütunlar bütün, tutarlar kesilmez, kaydırma ipucu', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await page.goto('/hastaneler');
    await hospitalsWhole(page, 'canlı');
    const r = await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: SC_NAME, raisePct: 0, paramsYear: 2026 });
    await page.goto(`/hastaneler?senaryo=${r.body.id}`);
    await hospitalsWhole(page, 'senaryo');
  });

  test('Z6: liste 768: yana kaymadan sığar, sütun düşmez, Kadro hastanesi başlığı ve tutarlar bütün', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await page.goto('/liste');
    await listFits(page, 'yönetici');
  });

  test('Z6: senaryolar 768: eylem sütunu başlık örtmez', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await page.goto('/senaryolar');
    await api(page, 'POST', '/api/scenarios', { name: SC_NAME, raisePct: 0, paramsYear: 2026 });
    await scenariosFit(page, 'yönetici');
  });

  test('Z5: antette senaryo adı okunur (768 ve 1280; Hastaneler, Şema, Liste)', async ({ page }, info) => {
    test.skip(isPhone(info), 'telefonda ad iki satırda');
    await page.goto('/');
    const r = await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: SC_NAME, raisePct: 0, paramsYear: 2026 });
    for (const path of ['/hastaneler', '/sema', '/liste']) {
      await page.goto(`${path}?senaryo=${r.body.id}`);
      await nameReadable(page, `${path} ${width(info)}`);
    }
  });

  test('F4: içe aktarma "Sorun" sütunundaki her hata metni bütün (768 ve 375)', async ({ page }, info) => {
    test.skip(width(info) > 1024, 'tablet ve telefon');
    await page.goto('/yonetim/ice-aktar');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page, info, page.getByRole('button', { name: 'Dosya seç' }))]);
    await chooser.setFiles(join(ROOT, 'tests/fixtures', 'import-errors.xlsx'));
    await expect(page.getByText(/^Dosyada \d+ hata var$/)).toBeVisible();
    const msgs = page.locator('.import-error-table .import-error-table__msg');
    expect(await msgs.count()).toBeGreaterThan(0);
    const wrap = page.locator('.import-error-table').locator('xpath=ancestor::*[contains(@class,"table-wrap")][1]');
    expect(await cutList(msgs, (await wrap.count()) ? wrap : undefined), 'hata metinleri bütün').toEqual([]);
  });

  // Task 17 fix round 3 Z15 (tasarım B, 768): dar listede yan yana kısa değerler birleşik okunuyordu ("AkreditasyonGM"),
  // "Yıllık maliyet (12 ay)" başlığı "(12 / ay)" diye bölünüyordu, sağa yaslı sayısal başlıklarda sıralama simgesi soldaki
  // komşu başlığın yanına düşüyordu ("Durum ⇕ ⇕ Sürüm"). Hiçbir sütun düşmez (Z6 sığma denetimi aynen geçer).
  test('Z15: liste ve senaryolar 768: sütun arası, "(12 ay)" bölünmez, sayısal başlığın simgesi kendi sütununda', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await page.goto('/liste');
    await page.locator('.list-table tbody td').first().waitFor();
    const list = await page.evaluate(() => {
      // hücrede görünen metnin yatay kapsamı (ekran okuyucu metni ve gizli öğeler hariç)
      const textBox = (el: Element) => {
        let left = Infinity, right = -Infinity;
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const p = n.parentElement;
          if (!n.textContent?.trim() || !p || p.closest('.sr-only') || !p.checkVisibility()) continue;
          const r = document.createRange(); r.selectNodeContents(n);
          for (const q of r.getClientRects()) { if (q.width > 0) { left = Math.min(left, q.left); right = Math.max(right, q.right); } }
        }
        // tutar test çıktısına yazılmaz: sayısal hücre yalnız "(tutar)" diye anılır
        const text = el.classList.contains('num') || /₺|\d/.test(el.textContent ?? '') ? '(tutar)' : (el.textContent ?? '').trim().slice(0, 20);
        return right > left ? { left, right, text } : null;
      };
      let minGap = Infinity;
      let where = '';
      const rows = [...document.querySelectorAll('.list-table tbody tr')].filter((tr) => tr.querySelectorAll('td').length >= 6);
      for (const tr of rows) {
        const cells = [...tr.children].map(textBox);
        for (let i = 0; i + 1 < cells.length; i++) {
          const a = cells[i], b = cells[i + 1];
          if (a && b && b.left - a.right < minGap) { minGap = b.left - a.right; where = `${a.text} | ${b.text}`; }
        }
      }
      // "(12 ay)": "12" ile "ay" aynı satırda
      const th = [...document.querySelectorAll('.list-table thead th')].find((x) => /Yıllık maliyet/.test(x.textContent ?? ''));
      let sameLine = false;
      const walker = th ? document.createTreeWalker(th, NodeFilter.SHOW_TEXT) : null;
      for (let n = walker?.nextNode(); n; n = walker!.nextNode()) {
        const t = n.textContent ?? '';
        const i = t.indexOf('12'), j = t.indexOf('ay)');
        if (i < 0 || j < 0) continue;
        const r1 = document.createRange(); r1.setStart(n, i); r1.setEnd(n, i + 2);
        const r2 = document.createRange(); r2.setStart(n, j); r2.setEnd(n, j + 3);
        sameLine = Math.abs(r1.getBoundingClientRect().top - r2.getBoundingClientRect().top) < 2;
      }
      return { rows: rows.length, minGap, where, sameLine };
    });
    expect(list.rows, 'satırlar ölçüldü').toBeGreaterThan(5);
    expect.soft(list.minGap >= 8, `liste: komşu hücre metinleri arası en az 8 px (en dar ${Math.round(list.minGap)} px: ${list.where})`).toBe(true);
    expect.soft(list.sameLine, '"(12 ay)" bölünmez').toBe(true);
    expect.soft(await iconSide(page, '.list-table'), 'liste: simge etiketin solunda (komşu başlığın yanında) değil').toEqual([]);
    await api(page, 'POST', '/api/scenarios', { name: SC_NAME, raisePct: 0, paramsYear: 2026 });
    await page.goto('/senaryolar');
    await page.locator('.scenarios-table tbody tr').first().waitFor();
    expect.soft(await iconSide(page, '.scenarios-table'), 'senaryolar: simge etiketin solunda (komşu başlığın yanında) değil').toEqual([]);
    await scenariosFit(page, 'yönetici (Z15)');
  });
});

test.describe('tablet genişliğinde tam (kullanıcı)', () => {
  test.use({ role: 'user' });
  seedEach('large');

  test('F3 + Z6 + Z5: kullanıcı 768: hastaneler, liste, senaryolar ve antet', async ({ page, browser, authFile }, info) => {
    test.skip(isPhone(info), 'tablet ve masaüstü');
    const id = await adminScenario(browser, authFile, SC_NAME);
    if (isTablet(info)) {
      await page.goto('/hastaneler');
      await hospitalsWhole(page, 'kullanıcı');
      await page.goto('/liste');
      await listFits(page, 'kullanıcı');
      await scenariosFit(page, 'kullanıcı');
    }
    for (const path of ['/hastaneler', '/sema', '/liste']) {
      await page.goto(`${path}?senaryo=${id}`);
      await nameReadable(page, `kullanıcı ${path} ${width(info)}`);
    }
  });

  test('Z15: kullanıcı 768: sayısal başlığın sıralama simgesi kendi sütununda (senaryolar, liste)', async ({ page, browser, authFile }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await adminScenario(browser, authFile, SC_NAME);
    await page.goto('/senaryolar');
    await page.locator('.scenarios-table tbody tr').first().waitFor();
    expect.soft(await iconSide(page, '.scenarios-table'), 'senaryolar: simge etiketin solunda (komşu başlığın yanında) değil').toEqual([]);
    await scenariosFit(page, 'kullanıcı (Z15)');
    await page.goto('/liste');
    await page.locator('.list-table tbody td').first().waitFor();
    expect.soft(await iconSide(page, '.list-table'), 'liste: simge etiketin solunda (komşu başlığın yanında) değil').toEqual([]);
    await listFits(page, 'kullanıcı (Z15)');
  });
});

// Final fix wave Z-R1: "Hizmet verdiği hastaneler" hücresinde "·" ayırıcısı kendinden önceki öğeye yapışık: satır
// başına ya da tek başına bir satıra düşmez (768'de 4 hastaneli kişi: "GM %25 · / MRK %25 / · KZY %25" gibi kırılıyordu).
/** Ayırıcısı kendinden önceki metinle aynı satırda olmayanlar (yalnız sayı: ad ve tutar yazılmaz). */
function strandedSeparators(page: Page): Promise<{ checked: number; bad: number }> {
  return page.evaluate(() => {
    let checked = 0, bad = 0;
    for (const sep of document.querySelectorAll('.list-table .list-served__sep')) {
      const sr = sep.getClientRects()[0];
      // ayırıcıdan önce gelen son görünür metin parçası
      const w = document.createTreeWalker(sep.closest('td')!, NodeFilter.SHOW_TEXT);
      let prev: Text | null = null;
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (sep.contains(n)) break;
        if (n.textContent?.trim() && !n.parentElement?.closest('.sr-only')) prev = n as Text;
      }
      if (!sr || !prev) continue;
      const r = document.createRange();
      r.setStart(prev, Math.max(0, prev.length - 1)); r.setEnd(prev, prev.length);
      const pr = r.getClientRects();
      const last = pr[pr.length - 1];
      if (!last) continue;
      checked++;
      if (Math.abs(last.top - sr.top) > 2) bad++;
    }
    return { checked, bad };
  });
}

// Final fix wave Z-744: tablet sığma denetimleri (Z6, Z15) 744 px'te de (768 ile telefon sınırı 720 arası; iPad mini dikey).
async function listGapAt(page: Page): Promise<{ rows: number; minGap: number }> {
  return page.evaluate(() => {
    const textBox = (el: Element) => {
      let left = Infinity, right = -Infinity;
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const p = n.parentElement;
        if (!n.textContent?.trim() || !p || p.closest('.sr-only') || !p.checkVisibility()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        for (const q of r.getClientRects()) { if (q.width > 0) { left = Math.min(left, q.left); right = Math.max(right, q.right); } }
      }
      return right > left ? { left, right } : null;
    };
    let minGap = Infinity;
    const rows = [...document.querySelectorAll('.list-table tbody tr')].filter((tr) => tr.querySelectorAll('td').length >= 6);
    for (const tr of rows) {
      const cells = [...tr.children].map(textBox);
      for (let i = 0; i + 1 < cells.length; i++) {
        const a = cells[i], b = cells[i + 1];
        if (a && b) minGap = Math.min(minGap, b.left - a.right);
      }
    }
    return { rows: rows.length, minGap };
  });
}

test.describe('liste ayırıcı ve 744 px (yönetici)', () => {
  seedEach('large');

  test('Z-R1: 768 liste: "·" ayırıcısı kendinden önceki hastaneye yapışık', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet');
    await page.goto('/liste');
    await page.locator('.list-table tbody td').first().waitFor();
    const r = await strandedSeparators(page);
    expect(r.checked, 'ayırıcılar ölçüldü').toBeGreaterThan(0);
    expect(r.bad, 'satır başına düşen "·" ayırıcısı').toBe(0);
  });

  test('Z-744: liste 744 px: yana kaymadan sığar, sütun düşmez, başlık ve tutarlar bütün, komşu hücreler arası ≥ 8 px, ayırıcı yapışık', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet projelerinde (dokunmatik, 744 px)');
    await page.setViewportSize({ width: 744, height: 1024 });
    await page.goto('/liste');
    await listFits(page, 'yönetici 744');
    const g = await listGapAt(page);
    expect(g.rows, 'satırlar ölçüldü').toBeGreaterThan(5);
    expect(g.minGap >= 8, `komşu hücre metinleri arası en az 8 px (en dar ${Math.round(g.minGap)} px)`).toBe(true);
    expect((await strandedSeparators(page)).bad, '"·" ayırıcısı yapışık').toBe(0);
  });
});

test.describe('liste 744 px (kullanıcı)', () => {
  test.use({ role: 'user' });
  seedEach('large');

  test('Z-744: kullanıcı liste 744 px: yana kaymadan sığar, başlık ve tutarlar bütün, komşu hücreler arası ≥ 8 px', async ({ page }, info) => {
    test.skip(!isTablet(info), 'yalnız tablet projelerinde (dokunmatik, 744 px)');
    await page.setViewportSize({ width: 744, height: 1024 });
    await page.goto('/liste');
    await listFits(page, 'kullanıcı 744');
    const g = await listGapAt(page);
    expect(g.rows).toBeGreaterThan(5);
    expect(g.minGap >= 8, `komşu hücre metinleri arası en az 8 px (en dar ${Math.round(g.minGap)} px)`).toBe(true);
  });
});
