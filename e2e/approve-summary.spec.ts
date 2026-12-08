// Onay iletişim kutusu canlıya yazılacak tutarı söyler (Task 17 fix round 2, F1). Ücret artışı senaryo parametresidir;
// canlı artışsızdır ("Artışlı görünüm" anahtarı). %10 artışlı bir taslakta (taşıma + çıkarma) iletişim kutusunun
// "canlıya yazılacak" yıllık maliyet farkı, onaydan sonraki canlı toplam − önceki canlı toplamla kuruşuna dek aynıdır;
// artışın etkisi ayrı satırda, canlıya yazılmadığı yazılı olarak durur. Chromium 1280 ve 375.
import type { Page, TestInfo } from '@playwright/test';
import { openChart, settle } from './support/chart.ts';
import { api, expect, press, seedEach, test } from './support/fixtures.ts';
import { closeChanges, openChanges, org, scenarioCommand } from './support/scenario.ts';

/** "₺1.234,56" / "+₺1.234,56" / "−₺1.234,56" → kuruş. */
function kurus(s: string): number {
  const neg = /^[−-]/.test(s.trim());
  const digits = s.replace(/[^\d,]/g, '');
  const [lira, k = '0'] = digits.split(',');
  const v = Number(lira) * 100 + Number(k.padEnd(2, '0').slice(0, 2));
  return neg ? -v : v;
}

/** Canlı toplam (kuruş): boş bir senaryonun fark şeridinde "önce" tutarının tam değeri (title). */
async function liveTotal(page: Page, info: TestInfo, name: string): Promise<number> {
  const r = await api<{ id: string }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 });
  expect(r.status).toBe(201);
  await openChart(page, `/sema?senaryo=${r.body.id}`);
  await closeChanges(page, info);
  const before = page.getByRole('region', { name: 'Senaryo farkı' }).locator('.diff-strip__values .num').first();
  return kurus((await before.getAttribute('title'))!);
}

test.describe('onay: canlıya yazılan tutar ve artış öngörüsü ayrı', () => {
  seedEach('small');

  test('%10 artışlı taslak: iletişim kutusunun canlıya yazılan farkı = onay sonrası canlı − önceki canlı; artış ayrı ve "canlıya yazılmaz"', async ({ page }, info) => {
    await openChart(page);
    const before = await liveTotal(page, info, 'E2E canlı önce');
    const o = await org(page);
    const heads = new Set([...o.departments.map((d) => d.headPersonId), ...o.units.map((u) => u.headPersonId)]);
    const leaves = o.people.filter((p) => p.active && !heads.has(p.id) && !o.people.some((q) => q.managerId === p.id));
    const mp = leaves[0]!;
    const rm = leaves.find((p) => p.id !== mp.id)!;
    const md = o.departments.find((d) => d.id !== mp.departmentId && d.headPersonId)!;
    const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name: 'E2E onay özeti', raisePct: 10, paramsYear: 2026 })).body;
    let rev = sc.revision;
    for (const body of [
      { kind: 'movePerson', personId: mp.id, toDepartmentId: md.id, toUnitId: null, toManagerId: md.headPersonId },
      { kind: 'removePerson', personId: rm.id },
    ]) {
      const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision: rev, body });
      expect(r.status, 'senaryo işlemi yazıldı').toBeLessThan(300);
      rev = r.body.revision;
    }
    await openChart(page, `/sema?senaryo=${sc.id}`);
    await closeChanges(page, info);
    await expect(page.getByRole('region', { name: 'Senaryo farkı' })).toContainText('Ücret artışı %10 dahil');

    await scenarioCommand(page, info, 'Onayla');
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Senaryoyu onayla' })).toBeVisible();
    const appliedRow = dlg.locator('dl.approve-sum > div').filter({ hasText: /yıllık maliyet/i }).first();
    const applied = kurus((await appliedRow.locator('.delta').getAttribute('title'))!);
    // artışın etkisi ayrı, "canlıya yazılmaz" ve "Artışlı görünüm" ile görüleceği yazılı
    const proj = dlg.locator('.approve-proj');
    await expect.soft(proj).toContainText('%10', { timeout: 2000 });
    await expect.soft(proj).toContainText('canlıya yazılmaz', { timeout: 2000 });
    await expect.soft(proj).toContainText('Artışlı görünüm', { timeout: 2000 });
    if (await proj.count()) expect.soft(kurus((await proj.locator('.delta').getAttribute('title'))!) > 0, 'artış öngörüsü artı').toBe(true);

    await press(page, info, dlg.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    await settle(page);
    const after = await liveTotal(page, info, 'E2E canlı sonra');
    // tutarlar test çıktısına yazılmaz (maliyet değeri günlüğe girmez): yalnız eşitlik ve yön
    expect(applied === after - before, 'iletişim kutusunun canlıya yazılan farkı = onay sonrası canlı − önceki canlı').toBe(true);
  });
});

// Final fix wave F-B1: onay, yöneticinin onayladığı listenin aynısını uygular. Kutu açıkken senaryo başka oturumda
// değişirse (sunucu 409 staleRevision) onay sessizce yeni sürümle yinelenmez: senaryo yenilenir, kutu yeni liste ve
// tutarlarla açık kalır, uyarı verir; canlı değişmez. Kaydı süren değişiklik varken "Onayla ve uygula" kapalıdır.
test.describe('onay: onaylanan liste canlıya yazılanla aynı (F-B1)', () => {
  seedEach('small');

  /** Taslak senaryo + verilen kişileri çıkaran adımlar (API); kimlik ve son revizyon. */
  async function draft(page: Page, name: string, removeIds: string[]): Promise<{ id: string; rev: number }> {
    const sc = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name, raisePct: 0, paramsYear: 2026 })).body;
    let rev = sc.revision;
    for (const personId of removeIds) {
      const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision: rev, body: { kind: 'removePerson', personId } });
      expect(r.status, 'senaryo işlemi yazıldı').toBeLessThan(300);
      rev = r.body.revision;
    }
    return { id: sc.id, rev };
  }
  const leavesOf = (o: Awaited<ReturnType<typeof org>>) => {
    const heads = new Set([...o.departments.map((d) => d.headPersonId), ...o.units.map((u) => u.headPersonId)]);
    return o.people.filter((p) => p.active && !heads.has(p.id) && !o.people.some((q) => q.managerId === p.id));
  };

  test('kutu açıkken senaryo değişirse onay yinelenmez; kutu yeni listeyle açık kalır, uyarı verir, canlı değişmez', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const [a, b] = leavesOf(o);
    expect(a && b, 'iki yaprak kişi').toBeTruthy();
    const sc = await draft(page, 'E2E eski sürüm onayı', [a!.id]);
    await openChart(page, `/sema?senaryo=${sc.id}`);
    await closeChanges(page, info);
    await scenarioCommand(page, info, 'Onayla');
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Senaryoyu onayla' })).toBeVisible();
    const count = dlg.locator('dl.approve-sum > div').first().locator('dd');
    await expect(count).toHaveText('1');

    // başka bir oturum (aynı yönetici, API) senaryoya ikinci adımı ekler
    const r = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${sc.id}/ops`, { revision: sc.rev, body: { kind: 'removePerson', personId: b!.id } });
    expect(r.status).toBeLessThan(300);
    const version = (await org(page)).version;

    await press(page, info, dlg.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(dlg.getByText('Senaryo bu arada başka bir oturumda değişti', { exact: false }), 'uyarı').toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'Senaryoyu onayla' }), 'kutu açık kalır').toBeVisible();
    await expect(count, 'özet yeni listeyi gösterir').toHaveText('2');
    await expect(page).toHaveURL(/senaryo=/);
    expect((await org(page)).version, 'canlı değişmedi').toBe(version);

    // yönetici yeni listeyi görüp yeniden onaylar
    await press(page, info, dlg.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    const after = await org(page);
    expect(after.people.find((p) => p.id === a!.id)!.active).toBe(false);
    expect(after.people.find((p) => p.id === b!.id)!.active).toBe(false);
  });

  test('kaydı süren değişiklik varken "Onayla ve uygula" kapalı; kayıt bitince açılır', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const [a, b] = leavesOf(o);
    const sc = await draft(page, 'E2E bekleyen onay', [a!.id, b!.id]);
    await openChart(page, `/sema?senaryo=${sc.id}`);
    // geri alma isteği sunucuya ulaşmadan bekletilir (yavaş ağ)
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    await page.route('**/api/scenarios/*/ops/*', async (route) => {
      if (route.request().method() === 'DELETE') await gate;
      await route.continue();
    });
    await openChanges(page, info);
    await press(page, info, page.getByRole('button', { name: /^Geri al: / }).first());
    await closeChanges(page, info);
    await scenarioCommand(page, info, 'Onayla');
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Senaryoyu onayla' })).toBeVisible();
    const confirm = dlg.getByRole('button', { name: 'Onayla ve uygula' });
    await expect(confirm, 'bekleyen değişiklik varken kapalı').toBeDisabled();
    await expect(dlg).toContainText('Son değişiklikler kaydediliyor');
    release();
    await expect(confirm, 'kayıt bitince açılır').toBeEnabled();
    await expect(dlg.locator('dl.approve-sum > div').first().locator('dd')).toHaveText('1');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
