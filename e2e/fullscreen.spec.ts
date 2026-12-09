// Tam ekran çalışma (docs/superpowers/specs/2026-12-09-tam-ekran-design.md): beş çalışma ekranında "Tam ekran"
// düğmesi; gereksiz alanlar gizlenir, komutlar kalır; Esc ve "Tam ekrandan çık" ile çıkılır; tercih hatırlanır.
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { announcement, settle, showCard } from './support/chart.ts';
import { api, engine, expect, isPhone, press, seedOnce, test } from './support/fixtures.ts';
import { fullName, org } from './support/scenario.ts';

const WORK = ['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim'];
const shell = (page: Page) => page.locator('.shell');
const toggle = (page: Page) => page.locator('.fullscreen-toggle');

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.title-block')).toBeVisible();
}
async function enter(page: Page, info: TestInfo) {
  await expect(toggle(page)).toHaveAccessibleName('Tam ekran');
  await press(page, info, toggle(page));
  await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
}
async function newScenario(page: Page, name: string): Promise<string> {
  return (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body.id;
}

test.describe('tam ekran: giriş, çıkış, Esc, hatırlama', () => {
  seedOnce('small');

  test('Tam ekran düğmesi yalnız çalışma ekranlarında', async ({ page }) => {
    for (const p of WORK) {
      await open(page, p);
      await expect(toggle(page), p).toBeVisible();
      await expect(toggle(page), p).toHaveAccessibleName('Tam ekran');
    }
    for (const p of ['/senaryolar', '/yonetim/parametreler']) {
      await open(page, p);
      await expect(toggle(page), p).toHaveCount(0);
    }
  });

  test('giriş ve çıkış aynı düğmeyle; odak düğmede kalır', async ({ page }, info) => {
    await open(page, '/liste');
    await enter(page, info);
    await expect(toggle(page)).toHaveAccessibleName('Tam ekrandan çık');
    await press(page, info, toggle(page));
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    // klavyeyle: aynı düğme kalır, odak kaybolmaz (WebKit fareyle tıklanan düğmeye odak vermez; bu yüzden klavye)
    await toggle(page).focus();
    await page.keyboard.press('Enter');
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await expect(toggle(page)).toBeFocused();
    await expect(toggle(page)).toHaveAccessibleName('Tam ekrandan çık');
    await page.keyboard.press('Enter');
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await expect(toggle(page)).toHaveAccessibleName('Tam ekran');
  });

  test('Esc tam ekrandan çıkar (beş ekran)', async ({ page }, info) => {
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await page.locator('#main').focus();
      await page.keyboard.press('Escape');
      await expect(shell(page), p).not.toHaveAttribute('data-fullscreen');
    }
  });

  test('Esc açık menüyü kapatır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/liste');
    await enter(page, info);
    if (isPhone(info)) {
      await press(page, info, page.getByRole('button', { name: 'İşlemler' }));
      await expect(page.getByRole('menu')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toBeHidden();
    } else {
      // klavyeyle açılır (WebKit fareyle tıklanan düğmeye odak vermez; Esc o zaman menüye hiç ulaşmaz — tam ekrandan önce de böyle)
      const btn = page.locator('.filter-menu__button').first();
      await btn.focus();
      await page.keyboard.press('Enter');
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
    }
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc bilgi kartını kapatır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/sema');
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await enter(page, info);
    await settle(page);
    const node = page.locator('.chart .node').first();
    const card = page.locator('.hovercard--node');
    if (!(await card.isVisible())) await showCard(page, info, node);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc yazı alanında çıkmaz', async ({ page }, info) => {
    await open(page, '/hastane-ozeti');
    await enter(page, info);
    const box = page.getByRole('searchbox', { name: 'Ad ara' });
    await box.fill('xyz');
    await box.press('Escape');
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc yüzde taslağını geri alır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/hastane-ozeti');
    const o = await org(page);
    const p = o.people.find((x) => x.active && x.effort.length === 1 && x.effort[0]!.hospitalId === x.payrollHospitalId)!;
    const own = o.hospitals.find((h) => h.id === p.payrollHospitalId)!;
    const id = await newScenario(page, 'E2E tam ekran taslak');
    await open(page, `/hastane-ozeti?senaryo=${id}`);
    await enter(page, info);
    await page.getByRole('searchbox', { name: 'Ad ara' }).fill(fullName(p));
    const input = page.getByRole('textbox', { name: `${fullName(p)}, ${own.name} yüzdesi`, exact: true });
    await input.scrollIntoViewIfNeeded();
    await input.fill('95');
    await input.press('Escape');
    await expect(input).toHaveValue('100');
    await page.waitForTimeout(100);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc klavye sürüklemesini iptal eder, tam ekran sürer', async ({ page }, info) => {
    test.skip(isPhone(info), 'telefonda şema yalnız okunur (sürükleme yok)');
    await open(page, '/sema');
    const id = await newScenario(page, 'E2E tam ekran sürükleme');
    await open(page, `/sema?senaryo=${id}`);
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await enter(page, info);
    await settle(page);
    const node = page.locator('.chart .node[data-node-id^="per:"]').first();
    await node.focus();
    // bilgi kartında Esc ayrı testte; burada yalnız sürükleme iptali
    await page.keyboard.press('Space');
    await expect.poll(() => announcement(page)).toContain('kaldırıldı');
    await page.keyboard.press('Escape');
    await expect.poll(() => announcement(page)).not.toContain('kaldırıldı');
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('yenilemede ve ekran geçişinde hatırlanır', async ({ page }, info) => {
    await open(page, '/hastaneler');
    await enter(page, info);
    expect(await page.evaluate(() => localStorage.getItem('orgSema.tamEkran'))).toBe('1');
    await page.reload();
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await open(page, '/senaryolar');
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await expect(page.locator('.rail')).toBeVisible();
    await open(page, '/liste');
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    await press(page, info, toggle(page));
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    expect(await page.evaluate(() => localStorage.getItem('orgSema.tamEkran'))).toBe('0');
  });

  test('Keyboard Lock yoksa tarayıcı tam ekranı istenmez, uygulama içi tam ekran açılır', async ({ page }, info) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'keyboard', { value: undefined, configurable: true }); });
    await open(page, '/liste');
    await enter(page, info);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  });

  test('tarayıcı tam ekranından çıkış uygulamayı da çıkarır', async ({ page }, info) => {
    test.skip(engine(info) !== 'chromium', 'Fullscreen API denetimi yalnız Chromium');
    await open(page, '/liste');
    await enter(page, info);
    const browserFs = await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null), { timeout: 2000 }).toBe(true).then(() => true, () => false);
    if (!browserFs) {
      info.annotations.push({ type: 'tarayıcı tam ekranı', description: 'headless tarayıcı tam ekranı vermedi; yalnız uygulama içi kip doğrulandı' });
      await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
      return;
    }
    await page.evaluate(() => document.exitFullscreen());
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
  });
});

test.describe('tam ekran: kullanıcı rolü', () => {
  seedOnce('small');
  test.use({ role: 'user' });

  test('düğme görünür; giriş ve çıkış aynı', async ({ page }, info) => {
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await press(page, info, toggle(page));
      await expect(shell(page), p).not.toHaveAttribute('data-fullscreen');
    }
  });
});

// --- Task 3: gizlenen ve kalan alanlar ---

const HIDDEN = ['.rail', '.params-band', '.scenario-switch', '.title-cell--session', '.title-cell--scope', '.title-block__hint', '.sum-head-bar__link', '.hosp-page__summary'];
const KEPT = ['.scenario-cmds', '.scenario-head', '.filter-bar', '.notice', '.title-block__actions'];
const ACTIONS: Record<string, RegExp | null> = {
  '/sema': /^Ekrana sığdır$/,
  '/liste': null,
  '/hastane-ozeti': null,
  '/hastaneler': /^Tümünü /,
  '/dagitim': null,
};

/** Seçicideki ilk öğe görünür mü (hiç yoksa false). */
async function anyVisible(page: Page, sel: string): Promise<boolean> {
  const l = page.locator(sel);
  const n = await l.count();
  for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return true;
  return false;
}

test.describe('tam ekran: gizlenen ve kalanlar', () => {
  seedOnce('small');

  for (const kind of ['canlı', 'senaryo'] as const) {
    test(`${kind}: gizlenenler görünmez, kalanlar görünür, çıkınca hepsi geri`, async ({ page }, info) => {
      let id = '';
      if (kind === 'senaryo') { await open(page, '/liste'); id = await newScenario(page, `E2E tam ekran ${info.project.name}`); }
      for (const p of WORK) {
        const url = id ? `${p}?senaryo=${id}` : p;
        await open(page, url);
        await page.waitForTimeout(300);
        const before = new Map<string, boolean>();
        for (const s of HIDDEN) before.set(s, await anyVisible(page, s));
        const action = ACTIONS[p] ? page.locator('.title-block__actions').getByRole('button', { name: ACTIONS[p]! }).first() : null;
        const actionBefore = action ? await action.isVisible() : false;
        const keptBefore = new Map<string, boolean>();
        for (const s of KEPT) keptBefore.set(s, await anyVisible(page, s));
        await enter(page, info);
        await page.waitForTimeout(200);
        for (const s of HIDDEN) expect(await anyVisible(page, s), `${url}: ${s} gizli`).toBe(false);
        // sayfa başlığı erişilebilirlik ağacında kalır, görünmez
        const h1 = page.getByRole('heading', { level: 1 });
        await expect(h1, url).toHaveCount(1);
        const box = await h1.boundingBox();
        expect((box?.width ?? 0) <= 1 && (box?.height ?? 0) <= 1, `${url}: başlık görsel olarak gizli`).toBe(true);
        // bağlam etiketi
        const ctx = page.locator('.title-cell--context .title-cell__value');
        await expect(ctx, url).toBeVisible();
        if (id) await expect(ctx, url).toContainText('Senaryo:'); else await expect(ctx, url).toContainText('Canlı yapı');
        await expect(page.locator('.title-cell--context .title-cell__label'), url).toBeHidden();
        // ekran eylemleri yuvası (varsa) görünür
        const actions = page.locator('.title-block__actions');
        if (await actions.evaluate((e) => !(e as HTMLElement).hidden)) await expect(actions, url).toBeVisible();
        if (action && actionBefore) await expect(action, url).toBeVisible();
        // tam ekrandan önce görünen her "kalan" öğe tam ekranda da görünür (senaryo komutları, fark kutusu, süzgeçler, bildirimler)
        for (const [s, was] of keptBefore) if (was) expect(await anyVisible(page, s), `${url}: ${s} kalır`).toBe(true);
        if (id && keptBefore.get('.scenario-cmds')) {
          const cmds = page.locator('.scenario-cmds');
          await expect(cmds.getByRole('button', { name: /^Değişiklikler/ }), url).toBeVisible();
          if (!isPhone(info)) await expect(cmds.getByRole('button', { name: 'Onayla' }), url).toBeVisible();
        }
        // çık: tam ekrandan önce görünen her şey geri
        await press(page, info, toggle(page));
        await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
        for (const [s, was] of before) expect(await anyVisible(page, s), `${url}: ${s} geri`).toBe(was);
        await expect(page.locator('.title-cell--context .title-cell__label'), url).toBeVisible();
      }
    });
  }

  test('senaryo komutları tam ekranda çalışır: Değişiklikler ve Onayla', async ({ page }, info) => {
    await open(page, '/hastaneler');
    const id = await newScenario(page, 'E2E tam ekran komut');
    await open(page, `/hastaneler?senaryo=${id}`);
    await enter(page, info);
    const changes = page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ });
    const was = await changes.getAttribute('aria-expanded');
    await press(page, info, changes);
    await expect(changes).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
    if (was !== 'true' && !isPhone(info)) await press(page, info, changes); // geniş ekranda yan panel düğmeyle kapanır
    else if (was !== 'true') {
      // telefonda liste tüm ekranı kaplar ve Esc ile kapanır; Esc'i panel kullandığı için tam ekran sürer
      await page.keyboard.press('Escape');
      await expect(changes).toHaveAttribute('aria-expanded', 'false');
      await page.waitForTimeout(100);
      await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    }
    await press(page, info, page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla' }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await press(page, info, dlg.getByRole('button', { name: 'Vazgeç' }));
    await expect(dlg).toHaveCount(0);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('tuval görüntü alanını doldurur (Şema, Hastaneler)', async ({ page }, info) => {
    for (const [p, sel] of [['/sema', '.page--chart'], ['/hastaneler', '.page--hospitals']] as const) {
      await open(page, p);
      await page.waitForTimeout(400);
      const gap = () => page.locator(sel).evaluate((e) => Math.abs(window.innerHeight - e.getBoundingClientRect().bottom));
      const base = await gap();
      await enter(page, info);
      await page.waitForTimeout(400);
      expect(await gap(), `${p} tam ekranda alt kenar`).toBeLessThanOrEqual(Math.max(2, base));
      await press(page, info, toggle(page));
      await page.waitForTimeout(400);
      expect(await gap(), `${p} çıkınca alt kenar`).toBeLessThanOrEqual(Math.max(2, base));
    }
  });

  test('gizli denetimlere Tab ile gidilmez', async ({ page }, info) => {
    test.skip(isPhone(info), 'klavye yürüyüşü geniş ekranda');
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await page.locator('body').focus();
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press('Tab');
        const bad = await page.evaluate(() => Boolean(document.activeElement?.closest('.rail, .scenario-switch, .title-cell--session, .params-band')));
        expect(bad, `${p}: Tab ${i + 1}`).toBe(false);
      }
      await press(page, info, toggle(page)); // tercih hatırlanır: sonraki ekran normal görünümde açılsın
    }
  });

  test('axe temiz (beş ekran)', async ({ page }, info) => {
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await page.waitForTimeout(400);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`), `${p}: ciddi/kritik axe ihlali`).toEqual([]);
      await press(page, info, toggle(page));
    }
  });

  test('şerit: telefonda en çok iki satır, tablette tek satır, yatay taşma yok', async ({ page }, info) => {
    const w = page.viewportSize()!.width;
    test.skip(w > 1024, 'dar ekran denetimi');
    for (const p of WORK) {
      await open(page, p);
      await enter(page, info);
      await page.waitForTimeout(200);
      const m = await page.locator('.title-block').evaluate((e) => {
        const rows = new Set<number>();
        for (const c of Array.from(e.querySelectorAll<HTMLElement>(':scope > *, :scope > .title-block__slot > *'))) {
          const cs = getComputedStyle(c);
          if (cs.display === 'none' || cs.display === 'contents' || c.hidden) continue;
          rows.add(Math.round(c.getBoundingClientRect().top));
        }
        return { rows: rows.size, over: e.scrollWidth - e.clientWidth };
      });
      expect(m.rows, `${p}: şerit satırı`).toBeLessThanOrEqual(w <= 720 ? 2 : 1);
      expect(m.over, `${p}: yatay taşma`).toBeLessThanOrEqual(0);
      await press(page, info, toggle(page));
    }
  });
});

// --- Dal incelemesi düzeltmeleri (final-review I1, I2, M1, M2) ---

/**
 * Tarayıcı tam ekranı ve Keyboard Lock taklidi (her motorda aynı): `__fs.el` belge tam ekran öğesi, `__fs.locked` Esc
 * kilidi. `deferred` açıkken requestFullscreen sözü `__fs.resolve()` çağrılana kadar bekler.
 */
async function stubBrowserFullscreen(page: Page, deferred = false) {
  await page.addInitScript((d) => {
    type FsState = { el: Element | null; locked: boolean; requests: number; deferred: boolean; resolve: (() => void) | null };
    const w = window as unknown as { __fs: FsState };
    w.__fs = { el: null, locked: false, requests: 0, deferred: d, resolve: null };
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => w.__fs.el });
    const request = function (this: Element) {
      w.__fs.requests++;
      return new Promise<void>((res) => {
        const done = () => { w.__fs.el = this; document.dispatchEvent(new Event('fullscreenchange')); res(); };
        if (w.__fs.deferred) w.__fs.resolve = done; else done();
      });
    };
    // WebKit'in dokunmatik taklidinde düz atama tutmuyor (özellik yok sayılıyor): defineProperty ile
    for (const proto of [Element.prototype, HTMLElement.prototype]) Object.defineProperty(proto, 'requestFullscreen', { configurable: true, writable: true, value: request });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true, writable: true,
      value: () => { w.__fs.el = null; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); },
    });
    Object.defineProperty(navigator, 'keyboard', {
      configurable: true,
      value: { lock: () => { w.__fs.locked = true; return Promise.resolve(); }, unlock: () => { w.__fs.locked = false; } },
    });
  }, deferred);
}
const fsState = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as { __fs: { el: Element | null; locked: boolean; requests: number } }).__fs;
  return { browser: s.el !== null, locked: s.locked, requests: s.requests };
});

test.describe('tam ekran: inceleme düzeltmeleri', () => {
  seedOnce('small');

  test('tarayıcı tam ekranı isteği çıkıştan sonra sonuçlanırsa geri alınır, Esc kilitli kalmaz', async ({ page }, info) => {
    await stubBrowserFullscreen(page, true);
    await open(page, '/liste');
    await enter(page, info);
    expect((await fsState(page)).requests).toBe(1);
    await press(page, info, toggle(page)); // istek sonuçlanmadan çık (çift tıklama, animasyon sırasında Esc)
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await page.evaluate(() => (window as unknown as { __fs: { resolve: () => void } }).__fs.resolve());
    await expect.poll(() => fsState(page)).toEqual({ browser: false, locked: false, requests: 1 });
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
  });

  test('çalışma ekranından ayrılınca tarayıcı tam ekranı ve Esc kilidi bırakılır; dönünce uygulama içi tam ekran sürer', async ({ page }, info) => {
    await stubBrowserFullscreen(page);
    await open(page, '/senaryolar');
    await press(page, info, page.locator('.rail').getByRole('link', { name: 'Liste' }));
    await expect(page).toHaveURL(/\/liste$/);
    await enter(page, info);
    await expect.poll(() => fsState(page)).toEqual({ browser: true, locked: true, requests: 1 });
    await page.goBack(); // tarayıcının geri düğmesi: Senaryolar'da tam ekran düğmesi yok
    await expect(page).toHaveURL(/\/senaryolar$/);
    await expect(shell(page)).not.toHaveAttribute('data-fullscreen');
    await expect.poll(() => fsState(page)).toEqual({ browser: false, locked: false, requests: 1 });
    await page.goForward();
    await expect(page).toHaveURL(/\/liste$/);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc açık pencereyi kapatır, tam ekran sürer (uygulama içi ve taklit tarayıcı tam ekranı)', async ({ page }, info) => {
    await stubBrowserFullscreen(page);
    await open(page, '/hastaneler');
    const id = await newScenario(page, 'E2E tam ekran pencere');
    await open(page, `/hastaneler?senaryo=${id}`);
    await enter(page, info);
    await press(page, info, page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla' }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    expect((await fsState(page)).browser).toBe(true);
  });

  test('Chromium tarayıcı tam ekranında Esc pencereyi kapatır, iki tam ekran da sürer', async ({ page }, info) => {
    test.skip(engine(info) !== 'chromium', 'Keyboard Lock yalnız Chromium');
    await open(page, '/hastaneler');
    const id = await newScenario(page, 'E2E tam ekran pencere gerçek');
    await open(page, `/hastaneler?senaryo=${id}`);
    await enter(page, info);
    const browserFs = await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null), { timeout: 2000 }).toBe(true).then(() => true, () => false);
    if (!browserFs) info.annotations.push({ type: 'tarayıcı tam ekranı', description: 'headless tarayıcı tam ekranı vermedi; yalnız uygulama içi kip doğrulandı' });
    await press(page, info, page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla' }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
    if (browserFs) expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  });

  test('Esc fark kutusu ayrıntısını kapatır, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/sema');
    const id = await newScenario(page, 'E2E tam ekran fark');
    await open(page, `/sema?senaryo=${id}`);
    await enter(page, info);
    const strip = page.locator('.diff-strip');
    const btn = strip.getByRole('button', { name: /^Ayrıntı/ });
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(strip).toHaveClass(/is-open/);
    await page.keyboard.press('Escape');
    await expect(strip).not.toHaveClass(/is-open/);
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('Esc değişiklik panelini kapatır, tam ekran sürer (1280 altı)', async ({ page }, info) => {
    test.skip((info.project.use.viewport?.width ?? 1280) >= 1280, '1280 ve üstünde panel yan sütun; düğmeyle kapanır');
    await open(page, '/hastaneler');
    const id = await newScenario(page, 'E2E tam ekran panel');
    await open(page, `/hastaneler?senaryo=${id}`);
    await enter(page, info);
    const changes = page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ });
    await changes.focus();
    await page.keyboard.press('Enter');
    await expect(changes).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(changes).toHaveAttribute('aria-expanded', 'false');
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });

  test('hareket azaltılmışken Esc bilgi kartını kapatır, tam ekran sürer', async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, '/sema');
    await page.locator('.chart .node').first().waitFor();
    await settle(page);
    await enter(page, info);
    await settle(page);
    const card = page.locator('.hovercard--node');
    if (!(await card.isVisible())) await showCard(page, info, page.locator('.chart .node').first());
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });
});

// Hastaneler'de sürükleme en az iki hastane ister (küçük tohumda tek hastane var)
/** Hastaneler sayfasının sürükle-bırak duyurusu (şemanınkinden ayrı canlı bölge). */
const hospitalAnnouncement = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.page--hospitals > p.sr-only[aria-live]')?.textContent ?? '');

test.describe('tam ekran: Hastaneler sürüklemesi', () => {
  seedOnce('large');

  test('Esc Hastaneler klavye sürüklemesini iptal eder, tam ekran sürer', async ({ page }, info) => {
    await open(page, '/hastaneler');
    const id = await newScenario(page, 'E2E tam ekran hastane sürükleme');
    await open(page, `/hastaneler?senaryo=${id}`);
    await enter(page, info);
    const group = page.locator('.page--hospitals [data-draggable="true"]').first();
    await expect(group).toBeVisible();
    await group.focus();
    await page.keyboard.press('Space');
    await expect.poll(() => hospitalAnnouncement(page)).toContain('kaldırıldı');
    await page.keyboard.press('Escape');
    await expect.poll(() => hospitalAnnouncement(page)).not.toContain('kaldırıldı');
    await page.waitForTimeout(150);
    await expect(shell(page)).toHaveAttribute('data-fullscreen', '1');
  });
});
