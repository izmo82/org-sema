// Hastane kadro ekranı kare hızı ölçümü (Task 13; elle çalıştırılır, vitest'e dahil değil). Yöntem chart-fps.ts ile aynı:
// gerçek Chromium (Playwright), requestAnimationFrame ile kare aralıkları örneklenir, CDP ile CPU yavaşlatılabilir.
// Ön koşul: `NODE_ENV=development pnpm dev:api` + `pnpm dev:web` çalışıyor, büyük tohum yüklü (`pnpm db:seed --force`).
//
//   node tests/perf/hospitals-fps.ts [http://localhost:5380]       (HOSP_FPS_CPU=4 ile 4× yavaşlatma)
//
// Ölçüm için geçici bir senaryo açılır, bütün birim grupları açılır (200 satırın hepsi çizili), bir kişi satırı dört
// sütun boyunca ileri geri ve aşağı yukarı sürüklenir (her sütun değişiminde hedef işareti, etiket ve kopyanın yeri
// değişir), Esc ile iptal edilir (işlem yazılmaz); ardından bir birim grubu başlığı da aynı yolla sürüklenir. Senaryo
// sonunda arşivlenir. Çıktı: ortalama fps (1000 / ortalama kare aralığı), p95 kare süresi, 33 ms'yi aşan kare sayısı,
// çizili satır sayısı. Maaş/maliyet değeri yazdırılmaz.
import { chromium, type Page } from '@playwright/test';

const BASE = process.argv[2] ?? 'http://localhost:5380';
const EMAIL = process.env.HOSP_FPS_EMAIL ?? 'gelistirme.yonetici@ornek.local';
const CPU = Number(process.env.HOSP_FPS_CPU ?? '1');

interface Result { scenario: string; frames: number; avgFps: number; p95Ms: number; over33: number; rows: number; dragged: boolean }

async function startSampling(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __fps?: { t: number[]; on: boolean } };
    const run = { t: [] as number[], on: true };
    w.__fps = run;
    const tick = (ts: number) => { if (!run.on) return; run.t.push(ts); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}

async function stopSampling(page: Page, scenario: string, dragged: boolean): Promise<Result> {
  return page.evaluate(({ name, dragged }) => {
    const w = window as unknown as { __fps: { t: number[]; on: boolean } };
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
      rows: document.querySelectorAll('.roster-row').length,
      dragged,
    };
  }, { name: scenario, dragged });
}

async function dragPath(page: Page, from: { x: number; y: number }, path: { x: number; y: number }[]) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  let cur = from;
  for (const p of path) {
    const steps = 50;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(cur.x + ((p.x - cur.x) * i) / steps, cur.y + ((p.y - cur.y) * i) / steps);
      await page.waitForTimeout(16);
    }
    cur = p;
  }
  const dragged = await page.evaluate(() => document.documentElement.dataset.dragging === '1');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(800);
  return dragged;
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${BASE}/giris`);
  await page.fill('input[type=email]', EMAIL);
  await page.press('input[type=email]', 'Enter');
  await page.waitForURL('**/sema');
  const scenarioId = await page.evaluate(async () => {
    const s = (await (await fetch('/api/auth/me')).json()) as { csrf: string };
    const years = (await (await fetch('/api/payroll-params')).json()) as { year: number }[];
    const year = Math.max(...years.map((y) => y.year));
    const r = await fetch('/api/scenarios', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': s.csrf },
      body: JSON.stringify({ name: 'Kare hızı ölçümü (hastaneler)', raisePct: 0, paramsYear: year }),
    });
    return ((await r.json()) as { id: string }).id;
  });
  await page.goto(`${BASE}/hastaneler?senaryo=${encodeURIComponent(scenarioId)}`);
  await page.waitForSelector('.hosp-col .roster-group__head[data-draggable]');
  await page.getByRole('button', { name: 'Tümünü aç' }).first().click();
  await page.waitForTimeout(1000);
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const cols = await page.locator('.hosp-col').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y, bottom: r.bottom }; }));
  const results: Result[] = [];
  const path = (y: number) => [
    { x: cols[1]!.x, y: y + 20 },
    { x: cols[2]!.x, y: y + 160 },
    { x: cols[3]!.x, y: y - 80 },
    { x: cols[3]!.x, y: cols[3]!.bottom - 60 },
    { x: cols[0]!.x, y: cols[0]!.top + 200 },
    { x: cols[2]!.x, y },
  ];

  const row = (await page.locator('.hosp-col').first().locator('.roster-row').nth(3).boundingBox())!;
  const rowAt = { x: row.x + 60, y: row.y + row.height / 2 };
  await startSampling(page);
  const d1 = await dragPath(page, rowAt, path(rowAt.y));
  results.push(await stopSampling(page, 'kişi satırı sürükleme (200 satır açık, 4 sütun)', d1));

  const head = (await page.locator('.hosp-col').first().locator('.roster-group__head[data-draggable]').nth(1).boundingBox())!;
  const headAt = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
  await startSampling(page);
  const d2 = await dragPath(page, headAt, path(headAt.y));
  results.push(await stopSampling(page, 'birim grubu sürükleme (200 satır açık, 4 sütun)', d2));

  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 1 });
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
