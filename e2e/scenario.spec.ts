// Senaryo: aç → sürükle (fare / dokunma) → fark şeridi → klavyeyle taşı → kendi astına sürükleme reddedilir → geri al →
// %25 artış (toplam artar) → onayla → canlı şema yeni yapıyı gösterir. İki sekmede aynı senaryo: eski sürümle gelen
// işlem 409 alır, istemci yenileyip yeniden dener ve başarılı olur.
import { announcement, dragTo, nodeById, openChart, settle } from './support/chart.ts';
import { api, engine, expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';
import {
  changesCount, closeChanges, createScenario, descendants, drawnPeople, framePair, fullName, movePairs, openChanges, org, peopleInCanvas, pickMove, scenarioCommand, toPeopleLevel,
} from './support/scenario.ts';

interface ScenarioDetail { revision: number; raisePct: number; status: string; ops: { id: string; body: { kind: string; personId?: string } }[] }
const detail = async (page: import('@playwright/test').Page, id: string) => (await api<ScenarioDetail>(page, 'GET', `/api/scenarios/${id}`)).body;
const deptLabelCount = async (page: import('@playwright/test').Page, name: string) => {
  const label = await page.locator(`.chart .node--department[aria-label^="${name} (departman),"]`).getAttribute('aria-label');
  return Number(/, (\d+) kişi,/.exec(label ?? '')?.[1] ?? NaN);
};

test.describe('senaryo, küçük tohum', () => {
  seedEach('small');

  test('aç → sürükle → klavye → astına reddedilir → geri al → %25 → onayla → canlı şema', async ({ page }, info) => {
    test.info().annotations.push({ type: 'sürükleme', description: isTouch(info) && engine(info) === 'chromium' ? 'dokunma (CDP, uzun basış)' : isTouch(info) ? 'fare (WebKit dokunma hareketi Playwright\'ta yok)' : 'fare' });
    await openChart(page);
    const o = await org(page);
    const byId = new Map(o.people.map((p) => [p.id, p]));
    const deptName = new Map(o.departments.map((d) => [d.id, d.name]));
    const id = await createScenario(page, info, 'E2E yeniden yapılanma');
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (0)');
    await closeChanges(page, info);

    // Telefonda şema departman düzeyinde açılır: kişilere inilir (ilk departmanın sorumlusu aranır)
    if (isPhone(info)) await toPeopleLevel(page, info, fullName(byId.get(o.departments[0]!.headPersonId!)!));

    // 1) Fare / dokunma ile sürükle-bırak
    const strip = page.getByRole('region', { name: 'Senaryo farkı' });
    await expect(strip).toBeVisible();
    let move = pickMove(o, await peopleInCanvas(page));
    if (!move) {
      // Dar tuval (telefon): tuvale birlikte sığan bir çift seçilir, kamera dokunarak kaydırılıp ikisi ortalanır
      const byPid = new Map((await drawnPeople(page)).map((n) => [n.pid, n]));
      const fp = await framePair(page, info, movePairs(o, [...byPid.values()]).map((x) => ({ a: x.src.pid, b: x.dst.pid })));
      if (fp) move = { src: fp.a, dst: fp.b, cross: byId.get(fp.a.pid)!.departmentId !== byId.get(fp.b.pid)!.departmentId };
      test.info().annotations.push({ type: 'telefon', description: 'kaynak ve hedef dokunarak kaydırmayla birlikte tuvale getirildi' });
    }
    expect(move, 'tuvalde taşınabilir bir kişi ve hedef').toBeTruthy();
    const src = byId.get(move!.src.pid)!;
    const dst = byId.get(move!.dst.pid)!;
    let chip = '';
    await dragTo(page, info, { x: move!.src.cx, y: move!.src.cy }, { x: move!.dst.cx, y: move!.dst.cy }, async () => {
      chip = await page.locator('.drag-card__chip').innerText().catch(() => '');
    });
    expect(chip, 'kopya geçerli hedef etiketi').toContain(`${fullName(dst)} altına`);
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    let d = await detail(page, id);
    expect(d.ops.map((x) => [x.body.kind, x.body.personId])).toEqual([['movePerson', src.id]]);
    // Fark şeridi: departman kırılımında kaynak ve hedef departman satırları (departmanlar arası taşımada)
    await press(page, info, strip.getByRole('button', { name: 'Ayrıntı' }));
    const byDept = strip.locator('.diff-strip__group').filter({ hasText: 'Departmana göre' });
    if (move!.cross) {
      await expect(byDept.locator('tbody tr')).toHaveCount(2);
      await expect(byDept).toContainText(deptName.get(src.departmentId)!);
      await expect(byDept).toContainText(deptName.get(dst.departmentId)!);
    } else {
      test.info().annotations.push({ type: 'fark şeridi', description: 'tuvalde yalnız aynı departmandan hedef vardı; departman kırılımı değişmez' });
      await expect(byDept).toContainText('Bu kırılımda fark yok.');
    }
    await page.keyboard.press('Escape');
    await settle(page);

    // 2) Klavyeyle taşı: Boşluk kaldırır, oklar geçerli hedefe gider, Enter bırakır
    const kbSrc = (await drawnPeople(page)).map((n) => byId.get(n.pid)!).find((p) => p.managerId && p.id !== src.id && descendants(o, p.id).size === 0)!;
    expect(kbSrc, 'klavyeyle taşınacak kişi').toBeTruthy();
    await nodeById(page, `per:${kbSrc.id}`).focus();
    await page.keyboard.press('Escape'); // odakla açılan bilgi kartı kapanır
    await page.keyboard.press('Space');
    await expect.poll(() => announcement(page)).toContain('kaldırıldı');
    let ok = false;
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
      if ((await announcement(page)).includes('buraya bırakılabilir')) { ok = true; break; }
    }
    expect(ok, 'oklarla geçerli bir hedefe ulaşıldı').toBe(true);
    await page.keyboard.press('Enter');
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (2)');
    await expect.poll(() => announcement(page)).toContain('Senaryoya eklendi');
    // Bırakınca odak taşınan kişinin yeni kutusuna döner (senaryo yenilendikten sonra; bilgi kartı açılır, kamera ona gider)
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.nodeId ?? '')).toBe(`per:${kbSrc.id}`);
    await settle(page, 600);

    // 3) Kişiyi kendi astına sürükle: reddedilir, işlem yazılmaz
    const pairsOf = (list: { pid: string }[]) => {
      const ids = list.map((n) => n.pid);
      const out: { a: string; b: string }[] = [];
      for (const b of ids) {
        if (b === kbSrc.id || b === src.id) continue;
        const below = descendants(o, b);
        for (const x of ids) if (below.has(x) && x !== kbSrc.id && x !== src.id) out.push({ a: b, b: x });
      }
      return out;
    };
    const nowIn = await peopleInCanvas(page);
    const first = pairsOf(nowIn)[0];
    let boss = first && nowIn.find((n) => n.pid === first.a);
    let sub = first && nowIn.find((n) => n.pid === first.b);
    if (!first) {
      const fp = await framePair(page, info, pairsOf(await drawnPeople(page)));
      boss = fp?.a;
      sub = fp?.b;
    }
    expect(boss && sub, 'tuvalde bir yönetici ve astı').toBeTruthy();
    let refusedChip = '';
    await dragTo(page, info, { x: boss!.cx, y: boss!.cy }, { x: sub!.cx, y: sub!.cy }, async () => {
      refusedChip = await page.locator('.drag-card__chip').innerText().catch(() => '');
    });
    expect(refusedChip).toContain('Kendi altındakine bağlanamaz');
    await expect.poll(() => announcement(page)).toContain('Kişi kendi altındaki birine bağlanamaz.');
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (2)');
    expect((await detail(page, id)).ops).toHaveLength(2);

    // 4) Bir işlemi geri al (son adım: klavyeyle taşıma)
    await openChanges(page, info);
    const undo = page.getByRole('button', { name: /^Geri al: / });
    await expect(undo).toHaveCount(2);
    await press(page, info, undo.last());
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    d = await detail(page, id);
    expect(d.ops.map((x) => x.body.personId)).toEqual([src.id]);
    await closeChanges(page, info);

    // 5) Ücret artışı %25: senaryo toplamı artar (yön oku "artış")
    const totalCell = strip.locator('.diff-strip__cell').first();
    await expect(totalCell.locator('.delta')).toHaveClass(/delta--same/);
    if (isPhone(info)) {
      await scenarioCommand(page, info, /^Ücret artışı/);
      const dlg = page.locator('dialog[open]');
      await dlg.getByLabel('Ücret artışı (%)').fill('25');
      await press(page, info, dlg.getByRole('button', { name: 'Kaydet' }));
    } else {
      const f = page.locator('.scenario-switch').getByRole('textbox', { name: 'Ücret artışı' });
      await f.fill('25');
      await f.press('Enter');
    }
    await expect.poll(async () => (await detail(page, id)).raisePct).toBe(25);
    await expect(totalCell.locator('.delta')).toHaveClass(/delta--up/);
    await expect(totalCell).toContainText('artış');
    await expect(strip).toContainText('Ücret artışı %25 dahil');

    // 6) Onayla → canlı şema yeni yapıyı gösterir
    const fromDept = deptName.get(src.departmentId)!;
    const toDept = deptName.get(dst.departmentId)!;
    await press(page, info, page.locator('.scenario-cmds').getByRole('button', { name: 'Onayla', exact: true }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg).toContainText('Senaryoyu onayla');
    await press(page, info, dlg.getByRole('button', { name: 'Onayla ve uygula' }));
    await expect(page).not.toHaveURL(/senaryo=/);
    await expect(page.locator('.toast').filter({ hasText: 'onaylandı; canlı yapı güncellendi.' })).toBeVisible();
    const live = await org(page);
    const moved = live.people.find((p) => p.id === src.id)!;
    expect(moved.managerId).toBe(dst.id);
    expect(moved.departmentId).toBe(dst.departmentId);
    expect(live.version).toBeGreaterThan(o.version);
    await openChart(page);
    if (move!.cross) {
      const before = (n: string) => o.people.filter((p) => p.active && deptName.get(p.departmentId) === n).length;
      expect(await deptLabelCount(page, fromDept)).toBe(before(fromDept) - 1);
      expect(await deptLabelCount(page, toDept)).toBe(before(toDept) + 1);
    }
    // Taşınan kişi canlı şemada hedef kişinin altında (ağaçta bir düzey aşağıda)
    const lvl = async (pid: string) => Number(await nodeById(page, `per:${pid}`).getAttribute('aria-level'));
    if (await nodeById(page, `per:${src.id}`).count() && await nodeById(page, `per:${dst.id}`).count()) {
      expect(await lvl(src.id)).toBe(await lvl(dst.id) + 1);
    }
    expect((await detail(page, id)).status).toBe('approved');
  });

  test('iki sekmede aynı senaryo: eski sürümle işlem 409 alır, yenilenip başarılı olur', async ({ page, context }, info) => {
    await openChart(page);
    const o = await org(page);
    const byId = new Map(o.people.map((p) => [p.id, p]));
    const created = (await api<{ id: string; revision: number }>(page, 'POST', '/api/scenarios', { name: 'E2E iki sekme', raisePct: 0, paramsYear: 2026 })).body;
    const second = await context.newPage();
    const errs: string[] = [];
    second.on('pageerror', (e) => errs.push(e.message));
    for (const p of [page, second]) await openChart(p, `/sema?senaryo=${created.id}`);
    if (isPhone(info)) for (const p of [page, second]) await toPeopleLevel(p, info, fullName(byId.get(o.departments[0]!.headPersonId!)!));

    // Birinci sekme bir işlem ekler (sürüm 1 → 2); ikinci sekme hâlâ eski sürümde
    const first = o.people.find((p) => p.active && p.managerId && descendants(o, p.id).size === 0)!;
    const target = o.departments.find((x) => x.id !== first.departmentId)!;
    const r1 = await api<{ revision: number }>(page, 'POST', `/api/scenarios/${created.id}/ops`, {
      revision: created.revision, body: { kind: 'movePerson', personId: first.id, toDepartmentId: target.id, toUnitId: null, toManagerId: target.headPersonId },
    });
    expect(r1.status).toBe(201);

    // İkinci sekmede klavyeyle taşıma: sunucu 409 (eski sürüm) → istemci senaryoyu yeniler, yeniden gönderir
    const statuses: number[] = [];
    second.on('response', (r) => { if (r.url().includes(`/api/scenarios/${created.id}/ops`) && r.request().method() === 'POST') statuses.push(r.status()); });
    const kb = (await drawnPeople(second)).map((n) => byId.get(n.pid)!).find((p) => p.managerId && p.id !== first.id && descendants(o, p.id).size === 0)!;
    await nodeById(second, `per:${kb.id}`).focus();
    await second.keyboard.press('Escape');
    await second.keyboard.press('Space');
    await expect.poll(() => announcement(second)).toContain('kaldırıldı');
    let ok = false;
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp']) {
      await second.keyboard.press(key);
      await second.waitForTimeout(150);
      if ((await announcement(second)).includes('buraya bırakılabilir')) { ok = true; break; }
    }
    expect(ok).toBe(true);
    await second.keyboard.press('Enter');
    await expect.poll(() => statuses.join(',')).toBe('409,201');
    await expect(changesCount(second)).toHaveAccessibleName('Değişiklikler (2)');
    const d = await detail(page, created.id);
    expect(d.ops.map((x) => x.body.personId)).toEqual([first.id, kb.id]);
    await expect(second.locator('.toast').filter({ hasText: 'kaydedilemedi' })).toHaveCount(0);
    expect(errs).toEqual([]);
  });
});
