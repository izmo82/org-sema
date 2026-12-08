// Telefonda 200 kişi: tuvalin dışındaki karta sürükleyerek taşıma (Task 17 fix round 1, R5a). Yalnız chromium-375-touch
// (dokunma CDP ile; WebKit'te Playwright dokunma hareketi yok). Kaynak tuvalde, hedef tuvalin dışında (başka departman
// tercih edilir): parmak kenara götürülür, tuval kenar kaydırmasıyla kayar, hedef görününce üstüne bırakılır. Sonunda
// "Değişiklikler (1)", işlem sürükle-bırakın işlemi ve taşınan kişi "Taşındı" etiketiyle ekranda.
import { edgeDragTo, nodeById, openChart, overlaysOver, settle } from './support/chart.ts';
import { api, expect, seedEach, test } from './support/fixtures.ts';
import { changesCount, clearSearch, closeChanges, createScenario, edgePair, fullName, org, toPeopleLevel } from './support/scenario.ts';

interface ScenarioDetail { ops: { body: Record<string, unknown> }[] }

test.describe('telefon, büyük tohum: kenar kaydırmalı sürükleme', () => {
  seedEach('large');

  test('tuval dışındaki karta kenar kaydırmasıyla taşıma → Değişiklikler (1), "Taşındı" ekranda', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const byId = new Map(o.people.map((p) => [p.id, p]));
    const id = await createScenario(page, info, 'E2E kenar kaydırma');
    await closeChanges(page, info);
    await toPeopleLevel(page, info, fullName(byId.get(o.departments[0]!.headPersonId!)!));
    await clearSearch(page);

    const pair = await edgePair(page, o);
    expect(pair, 'tuvalde kaynak, tuval dışında hedef').toBeTruthy();
    const { src, dst } = pair!;
    test.info().annotations.push({ type: 'çift', description: `${pair!.cross ? 'departmanlar arası' : 'aynı departman'}; hedef tuvalin ${Math.round(pair!.dist)} px dışında` });

    let chip = '';
    const reached = await edgeDragTo(page, { x: src.cx, y: src.cy }, dst.id, async () => {
      chip = await page.locator('.drag-card__chip').innerText().catch(() => '');
    });
    expect(reached, 'kenar kaydırmasıyla hedef tuvale geldi').toBe(true);
    expect(chip, 'kopya geçerli hedef etiketi').toContain(`${fullName(byId.get(dst.pid)!)} altına`);
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    const d = (await api<ScenarioDetail>(page, 'GET', `/api/scenarios/${id}`)).body;
    expect(d.ops.map((x) => [x.body.kind, x.body.personId, x.body.toManagerId])).toEqual([['movePerson', src.pid, dst.pid]]);
    // taşınan kişi yeni yerinde, "Taşındı" etiketiyle ekranda
    await settle(page, 600);
    const moved = nodeById(page, src.id);
    await expect(moved.locator('.node__diff--moved')).toBeVisible();
    await expect(moved).toBeInViewport();
    // Task 17 fix round 2 Z4 (envanter 375-10b: görünüm çipi ve gösterge taşınan kartın avatarını ve unvanını örtüyordu):
    // bırakma sonrası kamera tuval üstü denetimlerin payını gözetir; eklenen denetim, eski beklentiler aynen duruyor
    expect(await overlaysOver(moved), 'taşınan kartın üstünde tuval denetimi yok').toEqual([]);
  });
});
