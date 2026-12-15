// Erişilebilirlik (axe-core, WCAG 2.0/2.1/2.2 A ve AA kuralları): her ekranda "serious" ve "critical" ihlal sayısı 0.
// Yönetici ve kullanıcı rolüyle; canlı ve senaryo kipinde; açık bilgi kartı, iletişim kutusu ve dağıtım sonucu dahil.
// Özet (kural kimliği, etki, düğüm sayısı; tutar yok) task-17-evidence/a11y-<proje>.json dosyasına yazılır.
import { onlySources } from './support/allocation.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { nodeById, nodes, openChart, searchPerson, showCard } from './support/chart.ts';
import { org } from './support/scenario.ts';
import { ROOT } from './support/env.ts';
import { api, expect, press, seedOnce, test } from './support/fixtures.ts';

const EVIDENCE = join(ROOT, '.superpowers/sdd/2026-12-07-organizasyon-semasi/task-17-evidence');
interface Finding { page: string; role: string; violations: { id: string; impact: string | null; nodes: number }[]; passes: number }
const findings: Finding[] = [];

async function audit(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400); // giriş animasyonları
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  findings.push({
    page: name, role: String(info.project.name) + '/' + (test.info().titlePath.find((x) => x.includes('rol')) ?? ''),
    violations: r.violations.map((v) => ({ id: v.id, impact: v.impact ?? null, nodes: v.nodes.length })), passes: r.passes.length,
  });
  // Hata iletisinde yalnız kural kimliği ve seçici (öğe metni değil: maaş tutarı içerebilir)
  expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`), `${name}: ciddi/kritik axe ihlali`).toEqual([]);
}

test.afterAll(async ({}, info) => {
  mkdirSync(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `a11y-${info.project.name}.json`);
  let prev: Finding[] = [];
  try { prev = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8')) as Finding[]; } catch { /* ilk yazım */ }
  const keep = prev.filter((p) => !findings.some((f) => f.page === p.page && f.role === p.role));
  writeFileSync(file, JSON.stringify([...keep, ...findings], null, 2));
});

const LIVE = ['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/butce', '/senaryolar', '/senaryolar/karsilastir', '/cikislar', '/yonetim/parametreler', '/yonetim/cikis-haklari', '/yonetim/izinler', '/olmayan-sayfa'];
// 2026-12-15: '/yonetim/cikis-haklari' eklendi (yeni ekran; iki rol açar), başka değişiklik yok
// 2026-12-15: '/yonetim/izinler' eklendi (yeni ekran; iki rol açar), başka değişiklik yok
const ADMIN = ['/yonetim/kullanicilar', '/yonetim/ice-aktar', '/yonetim/denetim', '/yonetim/ayarlar', '/yonetim/yedekleme'];

test.describe('erişilebilirlik (axe)', () => {
  seedOnce('large');

  test.describe('oturumsuz', () => {
    test.use({ role: null });
    test('giriş ekranı', async ({ page }, info) => {
      await page.goto('/giris');
      await expect(page.getByRole('heading').first()).toBeVisible();
      await audit(page, info, '/giris');
    });
  });

  test.describe('yönetici rolü', () => {
    test.use({ role: 'admin' });

    test('canlı ekranlar ve yönetim ekranları', async ({ page }, info) => {
      for (const path of [...LIVE, ...ADMIN]) {
        await page.goto(path);
        await page.locator('main').first().waitFor();
        await audit(page, info, path);
      }
    });

    test('senaryo kipi, bilgi kartı, iletişim kutusu, dağıtım sonucu', async ({ page }, info) => {
      const sc = (await (async () => { await page.goto('/sema'); return api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'Erişilebilirlik', raisePct: 5, paramsYear: 2026 }); })()).body;
      await openChart(page, `/sema?senaryo=${sc.id}`);
      await audit(page, info, '/sema?senaryo');
      const dept = (await nodes(page)).find((n) => n.kind === 'department' && n.inCanvas)!;
      await showCard(page, info, nodeById(page, dept.id));
      await audit(page, info, '/sema bilgi kartı');
      await page.keyboard.press('Escape');
      // Kişi düzeyi (kişi kartları, baş harf rozetleri, birim kartları)
      const someone = (await org(page)).people.find((p) => p.active && p.unitId)!;
      await searchPerson(page, info, `${someone.firstName} ${someone.lastName}`, new RegExp(`^${someone.firstName} ${someone.lastName}`));
      await page.keyboard.press('Escape');
      await expect(page.locator('.chart')).toHaveAttribute('data-detail', 'people');
      await audit(page, info, '/sema?senaryo kişi düzeyi');
      await page.goto(`/hastaneler?senaryo=${sc.id}`);
      await page.locator('.hosp-col').first().waitFor();
      await audit(page, info, '/hastaneler?senaryo');
      await page.goto('/sema');
      await press(page, info, page.getByRole('button', { name: 'Yeni senaryo' }).first());
      await expect(page.locator('dialog[open]')).toBeVisible();
      await audit(page, info, '/sema yeni senaryo iletişim kutusu');
      await page.keyboard.press('Escape');
      await page.goto('/dagitim');
      await page.locator('.alloc-setup').first().waitFor();
      // 2026-12-14: kaynaklar onay kutulu kartlar, "Dağıt" yok (sonuç seçimle gelir)
      await onlySources(page, info, ['Genel Müdürlük']);
      await expect(page.getByRole('table', { name: /^Dağıtım matrisi/ })).toBeVisible();
      await audit(page, info, '/dagitim sonuç');
    });
  });

  test.describe('kullanıcı rolü', () => {
    test.use({ role: 'user' });
    test('canlı ekranlar ve yönetici ekranının ret durumu', async ({ page }, info) => {
      for (const path of [...LIVE, '/yonetim/kullanicilar']) {
        await page.goto(path);
        await page.locator('main').first().waitFor();
        await audit(page, info, path);
      }
    });
  });
});
