// Şema kare hızı ölçümü (elle çalıştırılır; vitest'e dahil değil). Gerçek Chromium'da (Playwright) /sema açılır,
// requestAnimationFrame ile kare aralıkları örneklenirken betikli kaydırma (sürükleme) ve tekerlek yakınlaştırması
// yapılır. Ön koşul: `NODE_ENV=development pnpm dev:api` + `pnpm dev:web` çalışıyor, büyük tohum yüklü
// (`pnpm db:seed --force`), `pnpm exec playwright install chromium` yapılmış.
//
//   node tests/perf/chart-fps.ts [http://localhost:5380]
//
// 6. ölçüm (Task 12) filtre uygulanmış şemadır: ?departman= ile açılır, kamera eşleşenlere gider, ardından kaydırma ve
// tekerlek. 5. ölçüm (Task 11) senaryoda kart sürüklemedir: ölçüm için geçici bir senaryo açılır, kişi kartı şemanın üzerinde geniş
// bir yol boyunca (kenara yaklaşıp otomatik kaydırmayı da tetikleyerek) sürüklenir, Esc ile iptal edilir (işlem
// yazılmaz) ve senaryo sonunda arşivlenir.
//
// Çıktı: senaryo başına ortalama fps (1000 / ortalama kare aralığı), p95 kare süresi, 33 ms'yi aşan kare sayısı,
// ölçüm sırasında aynı anda çizilen en çok düğüm/çizgi, bitişteki ayrıntı düzeyi ve kamera ölçeği.
// Maaş/maliyet değeri yazdırılmaz.
import { chromium, type Page } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:5380';
const EMAIL = process.env.CHART_FPS_EMAIL ?? 'gelistirme.yonetici@ornek.local';
/** CPU yavaşlatma katsayısı (Chrome DevTools "CPU throttling"); 1 = yok. Örn. CHART_FPS_CPU=4 (orta sınıf dizüstü). */
const CPU = Number(process.env.CHART_FPS_CPU ?? '1');

interface Result { scenario: string; frames: number; avgFps: number; p95Ms: number; over33: number; maxNodes: number; maxEdges: number; detail: string; scale: number }

async function startSampling(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __fps?: { t: number[]; on: boolean; maxNodes: number; maxEdges: number } };
    const run = { t: [] as number[], on: true, maxNodes: 0, maxEdges: 0 };
    w.__fps = run;
    const tick = (ts: number) => {
      if (!run.on) return;
      run.t.push(ts);
      if (run.t.length % 6 === 0) {
        run.maxNodes = Math.max(run.maxNodes, document.querySelectorAll('.node').length);
        run.maxEdges = Math.max(run.maxEdges, document.querySelectorAll('.chart__edges path').length);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopSampling(page: Page, scenario: string): Promise<Result> {
  return page.evaluate((name) => {
    const w = window as unknown as { __fps: { t: number[]; on: boolean; maxNodes: number; maxEdges: number } };
    w.__fps.on = false;
    const t = w.__fps.t;
    const d = t.slice(1).map((x, i) => x - t[i]!);
    const mean = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
    const sorted = [...d].sort((a, b) => a - b);
    return {
      scenario: name,
      frames: d.length,
      avgFps: Math.round((1000 / mean) * 10) / 10,
      p95Ms: Math.round((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 10) / 10,
      over33: d.filter((x) => x > 33.4).length,
      maxNodes: w.__fps.maxNodes,
      maxEdges: w.__fps.maxEdges,
      detail: (document.querySelector('.chart') as HTMLElement | null)?.dataset.detail ?? '',
      scale: Number(/scale\(([\d.]+)\)/.exec((document.querySelector('.chart__layer') as HTMLElement | null)?.style.transform ?? '')?.[1] ?? 1),
    };
  }, scenario);
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, steps: number, ms: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + (by.x * i) / steps, from.y + (by.y * i) / steps);
    await page.waitForTimeout(ms / steps);
  }
  await page.mouse.up();
}

async function wheel(page: Page, at: { x: number; y: number }, dy: number, count: number, ms: number) {
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < count; i++) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(ms / count);
  }
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${BASE}/giris`);
  await page.fill('input[type=email]', EMAIL);
  await page.press('input[type=email]', 'Enter');
  await page.waitForURL('**/sema');
  await page.waitForSelector('.node');
  await page.waitForTimeout(800);
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const box = (await page.locator('.chart').boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const results: Result[] = [];

  // 1. Genel bakışta kaydırma
  await startSampling(page);
  await drag(page, mid, { x: -500, y: -150 }, 90, 1500);
  await drag(page, { x: mid.x - 500, y: mid.y - 150 }, { x: 500, y: 150 }, 90, 1500);
  await page.waitForTimeout(300);
  results.push(await stopSampling(page, 'kaydırma (genel bakış)'));

  // 2. Yakınlaştır/uzaklaştır: eşiklerden geçerek (departman → birim → kişi → geri)
  await page.keyboard.press('0');
  await page.waitForTimeout(900);
  await startSampling(page);
  await wheel(page, mid, -60, 40, 2000);
  await page.waitForTimeout(400);
  await wheel(page, mid, 60, 40, 2000);
  await page.waitForTimeout(600);
  results.push(await stopSampling(page, 'tekerlek yakınlaştırma (ayrıntı geçişleriyle)'));

  // 3. Kişi ayrıntısında, bandın alt ucuna yakın ölçekte kaydırma (ekranda en çok kart)
  await page.keyboard.press('/');
  await page.keyboard.type('koordinatör');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.fill('.chart-search__input', '');
  await page.mouse.click(box.x + box.width - 20, mid.y);
  await wheel(page, mid, 40, 4, 300);
  await page.waitForTimeout(1200);
  await startSampling(page);
  for (let i = 0; i < 3; i++) {
    await drag(page, mid, { x: -600, y: -200 }, 80, 1300);
    await drag(page, { x: mid.x - 600, y: mid.y - 200 }, { x: 600, y: 200 }, 80, 1300);
  }
  await page.waitForTimeout(300);
  results.push(await stopSampling(page, 'kaydırma (kişi ayrıntısı)'));

  // 4. Kişi ayrıntısından başlayan tekerlek yakınlaştırma (uzaklaşırken birim eşiğini geçebilir)
  await startSampling(page);
  await wheel(page, mid, -30, 25, 1200);
  await wheel(page, mid, 30, 25, 1200);
  await page.waitForTimeout(300);
  results.push(await stopSampling(page, 'tekerlek yakınlaştırma (kişi ayrıntısından)'));

  // 6. Filtre uygulanmış şema (Task 12): bir departman seçilir (URL ?departman=), uymayan kartlar soluklaşır, kamera
  // eşleşenlere gider; sonra aynı kaydırma ve tekerlek yakınlaştırması. Sınıf değişimi ve kamera hareketi de örneklenir.
  const depId = await page.evaluate(async () => {
    const org = (await (await fetch('/api/org')).json()) as { departments: { id: string; name: string }[] };
    return (org.departments.find((d) => d.name === 'Hasta Hizmetleri') ?? org.departments[0]!).id;
  });
  await page.goto(`${BASE}/sema?departman=${encodeURIComponent(depId)}`);
  await page.waitForSelector('.node');
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await startSampling(page);
  await page.waitForTimeout(1200);
  await drag(page, mid, { x: -500, y: -150 }, 90, 1500);
  await drag(page, { x: mid.x - 500, y: mid.y - 150 }, { x: 500, y: 150 }, 90, 1500);
  await wheel(page, mid, -60, 30, 1500);
  await wheel(page, mid, 60, 30, 1500);
  await page.waitForTimeout(400);
  const dimmed = await page.evaluate(() => document.querySelectorAll('.node__body.is-dimmed').length);
  const filtered = await stopSampling(page, 'filtreli şema: kamera odağı, kaydırma, tekerlek');
  results.push({ ...filtered, scenario: `${filtered.scenario} (soluk düğüm ${dimmed})` });

  // 5. Senaryoda kart sürükleme (200 kişi): hedef geçerliliği sürükleme başında bir kez hesaplanır; karede yalnız kart
  // konumu, hedef sınıfı ve (kenarda) kamera değişir
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const scenarioId = await page.evaluate(async () => {
    const s = (await (await fetch('/api/auth/me')).json()) as { csrf: string };
    const years = (await (await fetch('/api/payroll-params')).json()) as { year: number }[];
    const year = Math.max(...years.map((y) => y.year));
    const r = await fetch('/api/scenarios', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': s.csrf },
      body: JSON.stringify({ name: 'Kare hızı ölçümü', raisePct: 0, paramsYear: year }),
    });
    return ((await r.json()) as { id: string }).id;
  });
  await page.goto(`${BASE}/sema?senaryo=${encodeURIComponent(scenarioId)}`);
  await page.waitForSelector('.scenario-head .diff-strip');
  await page.waitForSelector('.node');
  await page.waitForTimeout(800);
  await page.keyboard.press('/');
  await page.keyboard.type('koordinatör');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.fill('.chart-search__input', '');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(600);
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const cbox = (await page.locator('.chart').boundingBox())!;
  const src = await page.evaluate((c) => {
    const els = [...document.querySelectorAll('[data-node-id^="per:"].is-draggable')] as HTMLElement[];
    const pts = els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })
      .filter((p) => p.x > c.x + 80 && p.x < c.x + c.width - 80 && p.y > c.y + 80 && p.y < c.y + c.height - 80);
    pts.sort((a, b) => Math.hypot(a.x - c.x - c.width / 2, a.y - c.y - c.height / 2) - Math.hypot(b.x - c.x - c.width / 2, b.y - c.y - c.height / 2));
    return pts[0] ?? null;
  }, cbox);
  if (src) {
    await startSampling(page);
    await page.mouse.move(src.x, src.y);
    await page.mouse.down();
    // eşiği geç, sonra şema boyunca: sola, sağ kenara (otomatik kaydırma), aşağı ve geri
    const path = [
      { x: src.x + 12, y: src.y + 8 },
      { x: cbox.x + 120, y: src.y + 40 },
      { x: cbox.x + cbox.width - 20, y: src.y - 60 },
      { x: cbox.x + cbox.width / 2, y: cbox.y + cbox.height - 120 },
      { x: src.x, y: src.y },
    ];
    let cur = { x: src.x, y: src.y };
    for (const p of path) {
      const steps = 60;
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(cur.x + ((p.x - cur.x) * i) / steps, cur.y + ((p.y - cur.y) * i) / steps);
        await page.waitForTimeout(16);
      }
      cur = p;
    }
    const dragged = await page.evaluate(() => document.documentElement.dataset.dragging === '1');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(600);
    const r = await stopSampling(page, 'senaryoda kart sürükleme (200 kişi)');
    results.push(dragged ? r : { ...r, scenario: `${r.scenario} — SÜRÜKLEME BAŞLAMADI` });
  }
  await page.evaluate(async (id) => {
    const s = (await (await fetch('/api/auth/me')).json()) as { csrf: string };
    await fetch(`/api/scenarios/${encodeURIComponent(id)}/archive`, { method: 'POST', headers: { 'x-csrf-token': s.csrf } });
  }, scenarioId);

  await browser.close();
  console.log(JSON.stringify({ viewport: '1280x800', people: 200, cpuThrottle: CPU, results }, null, 2));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'hata');
  process.exit(1);
});
