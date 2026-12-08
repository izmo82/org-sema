// Azaltılmış hareket (prefers-reduced-motion: reduce; proje "reduced-motion"): yay/düzen animasyonları ≤120 ms ya da anlık.
// Ölçüm: requestAnimationFrame ile her karede kamera katmanının ve düğümlerin dönüşümü, sayaçların (CountUp) metni ve
// sürükleme kopyasının varlığı örneklenir; art arda değişen karelerin oluşturduğu en uzun "hareket koşusu" süresi alınır.
// Anlık geçiş tek karedir. Ölçümün boş olmadığını göstermek için aynı adım hareket tercihi olmayan bir bağlamda da
// ölçülür (denetim): orada koşu 120 ms'den uzun olmalı. Sayaçların son metni tam biçimli değerdir (sr-only ile aynı).
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { dragTo, openChart, settle } from './support/chart.ts';
import { BASE } from './support/env.ts';
import { expect, seedEach, test } from './support/fixtures.ts';
import { createScenario, org, peopleInCanvas, pickMove } from './support/scenario.ts';

const LIMIT_MS = 120;
/**
 * Örnekleme payı: değerler requestAnimationFrame karelerinde okunur (60 Hz'de ~16,7 ms). Ölçülen süre ilk değişen kare
 * ile son değişen kare arasıdır; gerçek geçişin başı ilk kareden önceki kare aralığındadır, sonu son karede ya da ondan
 * bir kare önce yazılmıştır. 120 ms'lik bir geçiş bu yüzden ölçümde bir kare uzun görünebilir. Pay tek kare.
 */
const FRAME_MS = 17;

async function startProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    // Her karede izlenen öğelerin değeri: anahtar → değer (konum: dönüşüm + opaklık; sayaç: metin; sürükleme kopyası)
    const w = window as unknown as { __mo?: { on: boolean; frames: { t: number; v: Record<string, string> }[] } };
    const run = { on: true, frames: [] as { t: number; v: Record<string, string> }[] };
    w.__mo = run;
    const snap = (): Record<string, string> => {
      const m: Record<string, string> = {};
      const layer = document.querySelector<HTMLElement>('.chart__layer');
      if (layer) m['pos:layer'] = layer.style.transform;
      for (const n of document.querySelectorAll<HTMLElement>('.chart .node')) m[`pos:${n.dataset.nodeId ?? n.getAttribute('aria-label') ?? '?'}`] = `${n.style.transform} ${n.style.opacity}`;
      document.querySelectorAll('.count-up > [aria-hidden="true"]').forEach((c, i) => { m[`text:count${i}`] = c.textContent ?? ''; });
      const dc = document.querySelector<HTMLElement>('.drag-card');
      // kopyanın konumu (bırakınca hedefe oturması); kaldırılması anlık (değer yok → koşu biter)
      if (dc) m['pos:dragcard'] = `${dc.style.transform} ${dc.style.opacity}`;
      return m;
    };
    const tick = (t: number) => {
      if (!run.on) return;
      run.frames.push({ t, v: snap() });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

interface Motion { longestMs: number; changedFrames: number; worst: string }

/**
 * En uzun hareket süresi (ms). Sayaç ve sürükleme kopyası: art arda değişen karelerin koşusu. Konum (dönüşüm): öğe
 * başına koşu; koşu içinde hız yeniden artarsa (yavaşlayan geçiş bitmeden yeni hedefe yeni geçiş başladıysa) yeni
 * parça sayılır. Böylece "bırak → iyimser düzen → sunucu onayıyla gelen düzen" gibi ardışık iki ayrı geçiş tek uzun
 * hareket sayılmaz; tek bir yay (denetim) ise yavaşlama evresinde yüzlerce ms tek parçadır.
 */
async function stopProbe(page: Page): Promise<Motion> {
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __mo: { on: boolean; frames: { t: number; v: Record<string, string> }[] } };
    w.__mo.on = false;
    return w.__mo.frames;
  });
  const keys = new Set(frames.flatMap((f) => Object.keys(f.v)));
  const nums = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  let longest = 0;
  let worst = '';
  let changedFrames = 0;
  for (let i = 1; i < frames.length; i++) if (Object.keys(frames[i]!.v).some((k) => frames[i]!.v[k] !== frames[i - 1]!.v[k])) changedFrames++;
  for (const k of keys) {
    let segStart: number | null = null;
    let lastSpeed = Infinity;
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]!.v[k];
      const b = frames[i]!.v[k];
      const t = frames[i]!.t;
      if (a === b || a === undefined || b === undefined) { segStart = null; lastSpeed = Infinity; continue; }
      let speed = 0;
      if (k.startsWith('pos:')) {
        const [x, y] = [nums(a), nums(b)];
        speed = Math.hypot(...x.map((v, j) => v - (y[j] ?? v)));
        if (segStart !== null && speed > lastSpeed * 1.5 + 0.01) segStart = null; // yeni geçiş
      }
      if (segStart === null) segStart = t;
      lastSpeed = speed;
      const len = t - segStart;
      if (len > longest) { longest = len; worst = k.replace(/[0-9a-f-]{36}/g, '…'); }
    }
  }
  return { longestMs: Math.round(longest), changedFrames, worst };
}

/** Her sayacın görünen son metni, ekran okuyucu metniyle (tam biçimli son değer) aynı. */
async function countersExact(page: Page): Promise<boolean> {
  return page.evaluate(() => [...document.querySelectorAll('.count-up')].every((c) => {
    const vis = c.querySelector('[aria-hidden="true"]')?.textContent ?? '';
    const sr = c.querySelector('.sr-only')?.textContent ?? '';
    return vis === sr;
  }));
}

/** Hareket tercihi olmayan (denetim) bağlam: aynı oturum, aynı görünüm. */
async function controlContext(browser: Browser, page: Page, info: TestInfo): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: BASE, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', viewport: page.viewportSize()!, deviceScaleFactor: 1,
    reducedMotion: 'no-preference', storageState: await page.context().storageState(),
    extraHTTPHeaders: { 'x-forwarded-for': `10.250.${info.workerIndex % 250}.${(info.repeatEachIndex + 7) % 250}` },
  });
}

async function raiseRun(page: Page): Promise<Motion & { exact: boolean }> {
  const field = page.locator('.scenario-switch').getByRole('textbox', { name: 'Ücret artışı' });
  await startProbe(page);
  await field.fill('25');
  await field.press('Enter');
  await expect(page.getByRole('region', { name: 'Senaryo farkı' })).toContainText('Ücret artışı %25 dahil');
  await page.waitForTimeout(2000); // denetimde sayaç ~700 ms yayla oturur
  const r = await stopProbe(page);
  return { ...r, exact: await countersExact(page) };
}

async function dropRun(page: Page, info: TestInfo): Promise<Motion> {
  const o = await org(page);
  const move = pickMove(o, await peopleInCanvas(page));
  expect(move, 'tuvalde taşınabilir çift').toBeTruthy();
  // Bırakmadan hemen önce ölçüm başlar: bırakma oturması, kopyanın kalkması, düzenin yeni yerine geçmesi, kamera
  let started = false;
  await dragTo(page, info, { x: move!.src.cx, y: move!.src.cy }, { x: move!.dst.cx, y: move!.dst.cy }, async () => { await startProbe(page); started = true; });
  expect(started).toBe(true);
  await expect(page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ })).toHaveAccessibleName('Değişiklikler (1)');
  await page.waitForTimeout(2000);
  return stopProbe(page);
}

test.describe('azaltılmış hareket, küçük tohum', () => {
  seedEach('small');

  test('sayaç (CountUp) anlık ve tam değerde; denetimde yayla sayar', async ({ page, browser }, info) => {
    await openChart(page);
    const id = await createScenario(page, info, 'Hareket ölçümü');
    await settle(page);
    const reduced = await raiseRun(page);
    test.info().annotations.push({ type: 'azaltılmış', description: `en uzun hareket ${reduced.longestMs} ms (${reduced.worst}), değişen kare ${reduced.changedFrames}` });
    expect(reduced.longestMs, `en uzun hareket: ${reduced.worst}`).toBeLessThanOrEqual(LIMIT_MS + FRAME_MS);
    expect(reduced.exact, 'sayaç metni tam biçimli son değer').toBe(true);

    // Denetim: aynı senaryo (artış sıfırlanır), hareket tercihi yok
    const ctx = await controlContext(browser, page, info);
    const p2 = await ctx.newPage();
    await openChart(p2, `/sema?senaryo=${id}`);
    const f = p2.locator('.scenario-switch').getByRole('textbox', { name: 'Ücret artışı' });
    await f.fill('0');
    await f.press('Enter');
    await p2.waitForTimeout(1500);
    const control = await raiseRun(p2);
    test.info().annotations.push({ type: 'denetim', description: `en uzun hareket ${control.longestMs} ms (${control.worst}), değişen kare ${control.changedFrames}` });
    expect(control.longestMs, 'denetimde sayaç yayla sayar (ölçüm boş değil)').toBeGreaterThan(LIMIT_MS);
    expect(control.exact, 'denetimde de sayaç tam değerde oturur').toBe(true);
    await ctx.close();
  });

  test('sürükle-bırak oturması anlık; denetimde yay', async ({ page, browser }, info) => {
    await openChart(page);
    await createScenario(page, info, 'Bırakma ölçümü');
    const reduced = await dropRun(page, info);
    test.info().annotations.push({ type: 'azaltılmış', description: `en uzun hareket ${reduced.longestMs} ms (${reduced.worst}), değişen kare ${reduced.changedFrames}` });
    expect(reduced.longestMs, `en uzun hareket: ${reduced.worst}`).toBeLessThanOrEqual(LIMIT_MS + FRAME_MS);

    const ctx = await controlContext(browser, page, info);
    const p2 = await ctx.newPage();
    await openChart(p2);
    await createScenario(p2, info, 'Bırakma ölçümü (denetim)');
    const control = await dropRun(p2, info);
    test.info().annotations.push({ type: 'denetim', description: `en uzun hareket ${control.longestMs} ms (${control.worst}), değişen kare ${control.changedFrames}` });
    expect(control.longestMs, 'denetimde bırakma yayla oturur (ölçüm boş değil)').toBeGreaterThan(LIMIT_MS);
    await ctx.close();
  });
});
