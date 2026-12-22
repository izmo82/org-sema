// Uçtan uca testler: `pnpm e2e`. Üç sunucu açılır (geliştirme portlarından ayrı; 4380/5380'deki bir geliştirme oturumu
// bozulmaz):
//   - API geliştirme kipinde 127.0.0.1:4390 (dev-login açık), Vite 5390 (/api → 4390),
//   - API üretim kipinde 127.0.0.1:4391: derlenmiş web/dist, gerçek CSP, giriş yalnız Entra (sahte sağlayıcı).
// Veritabanı org_sema_e2e (e2e'nin kendi veritabanı; vitest org_sema_test'i kullanır, ikisi aynı anda koşabilir): sunucular
// açılmadan önce bu yapılandırma onu açar ve göç uygular (e2e/support/e2e-db.ts), koşu bitip sunucular durunca siler
// (E2E_REUSE=1 iken korunur). Tek işçi, testler sırayla. Her spec dosyası gereken tohumu (`small` 8 kişi, `large` 200 kişi) kendisi yükler;
// e2e/support/global-setup.ts kullanıcıları hazırlar.
// Projeler: masaüstü Chromium 1280; Chromium 768 ve 375 dokunmatik; WebKit 1280 ve 768 dokunmatik; Firefox 1280;
// azaltılmış hareket (Chromium); üretim paketi + CSP (Chromium).
// Envanter yürüyüşü (ekran görüntüleri docs/evidence/envanter/) yalnız ENVANTER=1 ile: `ENVANTER=1 pnpm e2e --project 'envanter-*'`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices, firefox } from '@playwright/test';
import { API_PORT, BASE, DB_URL, PROD_BASE, PROD_PORT, ROOT, WEB_PORT } from './support/env.ts';

const reuse = process.env.E2E_REUSE === '1';

/**
 * Firefox yoklaması: Playwright'ın Firefox'u başsız, boş profille bir kez açılır. Açılamazsa (bu makinede macOS 27 +
 * Firefox 159: "Could not find profile folder") Firefox projesindeki testler nedeniyle birlikte atlanır (fixtures.ts).
 */
function probeFirefox(): string {
  if (process.env.E2E_FIREFOX_BROKEN !== undefined) return process.env.E2E_FIREFOX_BROKEN;
  const dir = mkdtempSync(join(tmpdir(), 'e2e-ff-'));
  try {
    const r = spawnSync(firefox.executablePath(), ['-no-remote', '-headless', '-profile', dir, '--screenshot', join(dir, 'p.png'), 'about:blank'], { encoding: 'utf8', timeout: 30_000 });
    if (r.status === 0) return '';
    return (r.stderr || r.error?.message || `çıkış ${r.status}`).split('\n').filter((l) => l.trim() && !l.includes('headless mode')).join(' ').slice(0, 200);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
process.env.E2E_FIREFOX_BROKEN = probeFirefox();

/**
 * e2e veritabanı (org_sema_e2e) sunucular açılmadan önce hazır olmalı: Playwright webServer'ları globalSetup'tan önce
 * başlatır, API açılışta veritabanına bağlanır. Yalnız ana süreçte bir kez (işçiler yapılandırmayı yeniden yükler; ortam
 * değişkeni onlara geçer).
 */
if (process.env.E2E_DB_READY !== '1') {
  const r = spawnSync(process.execPath, ['e2e/support/e2e-db.ts', 'create', ...(reuse ? ['--keep'] : [])], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`e2e veritabanı açılamadı: ${(r.stderr || r.error?.message || '').slice(0, 400)}`);
  process.env.E2E_DB_READY = '1';
  // Koşu bitince (sunucular durduktan sonra; global-teardown'da sunucular hâlâ bağlıdır) silinir. E2E_REUSE=1 iken korunur.
  if (!reuse) process.on('exit', () => { spawnSync(process.execPath, ['e2e/support/e2e-db.ts', 'drop'], { cwd: ROOT, stdio: 'ignore' }); });
}
const common = { locale: 'tr-TR', timezoneId: 'Europe/Istanbul', baseURL: BASE, deviceScaleFactor: 1 } as const;

/** Her tarayıcı projesinde koşan çekirdek: şema, senaryo (fare/dokunma + klavye), hastaneler, roller. */
const CORE = ['chart.spec.ts', 'fullscreen.spec.ts', 'scenario.spec.ts', 'hospitals.spec.ts', 'roles.spec.ts', 'quiet-focus.spec.ts', 'move-dialog.spec.ts', 'drop-reveal.spec.ts', 'tablet-fit.spec.ts', 'toast-layer.spec.ts', 'live-edits.spec.ts', 'hospital-summary.spec.ts', 'arge.spec.ts', 'budget.spec.ts', 'cost-zero.spec.ts', 'arge-teknopark.spec.ts', 'backup.spec.ts', 'department-scope.spec.ts', 'exits.spec.ts', 'exit-pay.spec.ts', 'leave.spec.ts'];
/**
 * Dağıtım (Excel indirme) ve içe aktarma (dosya yükleme) tarayıcıdan bağımsız sunucu yollarını sınar: masaüstü Chromium,
 * WebKit ve Firefox 1280. Dokunmatik projelerde koşmaz (aynı akış; düzen 15b yürüyüşlerinde 768/375'te görüldü).
 * Erişilebilirlik (axe): Chromium 1280 ve 375 (düzen farklı); axe kuralları motor bağımsız.
 */
const DESKTOP = [...CORE, 'allocation.spec.ts', 'import.spec.ts', 'manual-split.spec.ts'];

export default defineConfig({
  testDir: '.',
  outputDir: '../test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['json', { outputFile: '../test-results/e2e-results.json' }]],
  globalSetup: './support/global-setup.ts',
  use: { ...common, trace: 'retain-on-failure', screenshot: 'only-on-failure', acceptDownloads: true },
  projects: [
    { name: 'chromium-1280', testMatch: [...DESKTOP, 'a11y.spec.ts', 'lazy-route.spec.ts', 'approve-summary.spec.ts', 'title.spec.ts', 'params-stale.spec.ts', 'exits-pdf.spec.ts'], use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 1280, height: 800 } } },
    { name: 'chromium-768-touch', testMatch: CORE, use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true } },
    { name: 'chromium-375-touch', testMatch: [...CORE, 'a11y.spec.ts', 'lazy-route.spec.ts', 'edge-scroll.spec.ts', 'approve-summary.spec.ts', 'exits-pdf.spec.ts'], use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { name: 'webkit-1280', testMatch: DESKTOP, use: { ...devices['Desktop Safari'], ...common, viewport: { width: 1280, height: 800 } } },
    { name: 'webkit-768-touch', testMatch: CORE, use: { ...devices['Desktop Safari'], ...common, viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true } },
    { name: 'firefox-1280', testMatch: DESKTOP, use: { ...devices['Desktop Firefox'], ...common, viewport: { width: 1280, height: 800 } } },
    { name: 'reduced-motion', testMatch: ['motion.spec.ts', 'hospital-summary.spec.ts'], use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' } },
    { name: 'prod-dist', testMatch: ['csp.spec.ts'], use: { ...devices['Desktop Chrome'], ...common, baseURL: PROD_BASE, viewport: { width: 1280, height: 800 } } },
    ...(process.env.ENVANTER === '1'
      ? [
        { name: 'envanter-1280', testMatch: ['inventory.spec.ts', 'fullscreen-inventory.spec.ts', 'lazy-route.spec.ts'], timeout: 300_000, use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 1280, height: 800 } } },
        { name: 'envanter-768-touch', testMatch: ['inventory.spec.ts', 'fullscreen-inventory.spec.ts'], timeout: 300_000, use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true } },
        { name: 'envanter-375-touch', testMatch: ['inventory.spec.ts', 'fullscreen-inventory.spec.ts', 'lazy-route.spec.ts'], timeout: 300_000, use: { ...devices['Desktop Chrome'], ...common, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
      ]
      : []),
  ],
  webServer: [
    {
      name: 'api',
      command: 'node server/src/main.ts',
      cwd: ROOT,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: reuse,
      timeout: 60_000,
      // TRUST_PROXY_HOPS=1 yalnız bu e2e API'sinde: her test kendi X-Forwarded-For adresiyle gelir (fixtures.ts), genel hız
      // sınırı (300/dk/IP) tek makineden ardışık koşan testleri birbirine bağlamaz. Ürün varsayılanı (0) değişmez.
      env: { NODE_ENV: 'development', PORT: String(API_PORT), DATABASE_URL: DB_URL, PUBLIC_URL: BASE, PAY_ENC_KEY: '', WEB_DIST_DIR: '', FRONT_DOOR_ID: '', TRUST_PROXY_HOPS: '1' },
    },
    {
      name: 'web',
      command: `pnpm --filter ./web exec vite --port ${WEB_PORT} --strictPort --bypass-lock`,
      cwd: ROOT,
      url: BASE,
      reuseExistingServer: reuse,
      timeout: 60_000,
      env: { E2E_API_PORT: String(API_PORT) },
    },
    {
      name: 'prod',
      // Paket her koşuda yeniden derlenir: CSP denetimi güncel kodla yapılır.
      command: 'pnpm --filter ./web build && node e2e/support/prod-server.ts',
      cwd: ROOT,
      url: `http://127.0.0.1:${PROD_PORT}/api/health`,
      reuseExistingServer: reuse,
      timeout: 120_000,
      env: { NODE_ENV: 'production' },
    },
  ],
});
