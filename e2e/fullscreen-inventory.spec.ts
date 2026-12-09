// Tam ekran envanteri (docs/superpowers/specs/2026-12-09-tam-ekran-design.md): beş çalışma ekranında, canlı ve taslak
// senaryoda, yönetici ve kullanıcı rolüyle tam ekran görüntüsü. Yalnız ENVANTER=1 ile (envanter-* projeleri):
// `ENVANTER=1 npx playwright test -c e2e/playwright.config.ts e2e/fullscreen-inventory.spec.ts --project 'envanter-*'`.
// Görüntüler docs/evidence/envanter/tam-ekran-<rol>-<genişlik>-<ekran>-<kip>.png (dosya adında tutar yok). Ayrı dosya:
// inventory.spec.ts'in afterAll'u filtreli koşuda önceki envanter kaydını üzerine yazardı.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { ROOT } from './support/env.ts';
import { api, expect, press, seedOnce, test } from './support/fixtures.ts';

const OUT = join(ROOT, 'docs/evidence/envanter');
const WORK: [string, string][] = [['/sema', 'sema'], ['/liste', 'liste'], ['/hastane-ozeti', 'hastane-ozeti'], ['/hastaneler', 'hastaneler'], ['/dagitim', 'dagitim']];
const width = (info: TestInfo) => info.project.use.viewport?.width ?? 1280;

async function shot(page: Page, info: TestInfo, role: string, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, `tam-ekran-${role}-${width(info)}-${name}.png`) });
}

async function walk(page: Page, info: TestInfo, role: string, scenarioId: string | null) {
  const kip = scenarioId ? 'senaryo' : 'canli';
  for (const [path, name] of WORK) {
    await page.goto(scenarioId ? `${path}?senaryo=${scenarioId}` : path);
    await page.waitForLoadState('networkidle');
    const toggle = page.locator('.fullscreen-toggle');
    await expect(toggle).toHaveAccessibleName('Tam ekran');
    if (name === 'sema' && !scenarioId) await shot(page, info, role, `${name}-${kip}-once`);
    await press(page, info, toggle);
    await expect(page.locator('.shell')).toHaveAttribute('data-fullscreen', '1');
    await shot(page, info, role, `${name}-${kip}`);
    await press(page, info, toggle);
    await expect(page.locator('.shell')).not.toHaveAttribute('data-fullscreen');
    if (name === 'sema' && !scenarioId) await shot(page, info, role, `${name}-${kip}-sonra`);
  }
}

test.describe('tam ekran envanteri', () => {
  seedOnce('large');

  test('yönetici: canlı ve taslak senaryo', async ({ page }, info) => {
    await page.goto('/sema');
    const id = (await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'Envanter tam ekran', raisePct: 0, paramsYear: 2026 })).body.id;
    await walk(page, info, 'admin', null);
    await walk(page, info, 'admin', id);
  });

  test.describe('kullanıcı rolü', () => {
    test.use({ role: 'user' });
    test('kullanıcı: canlı', async ({ page }, info) => {
      await walk(page, info, 'user', null);
    });
  });
});
