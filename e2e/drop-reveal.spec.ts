// Bırakınca taşınan kart ekranda (Task 17 fix round 1, R5a'da bulunan): hedef tuvalin alt kenarındayken taşınan kişi
// onun altına (bir alt satıra) yerleşir ve tuvalin dışında kalırdı; "Taşındı" kartı görünmezdi. Bırakma oturunca kamera
// en az kaydırmayla taşınan kartı görünür yapar (azaltılmış harekette anlık).
import { dragTo, nodes, openChart, panBy, settle } from './support/chart.ts';
import { expect, isPhone, seedEach, test } from './support/fixtures.ts';
import { changesCount, closeChanges, createScenario, drawnPeople, fullName, movePairs, org, peopleInCanvas, toPeopleLevel } from './support/scenario.ts';

test.describe('bırakınca taşınan kart görünür', () => {
  seedEach('small');

  test('tuvalin alt kenarındaki karta bırakılan kişi, yeni yerinde tuvalin içinde ve "Taşındı" etiketli', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const byId = new Map(o.people.map((p) => [p.id, p]));
    await createScenario(page, info, 'E2E bırakma görünürlüğü');
    await closeChanges(page, info);
    // "oluşturuldu" bildirimi kapanır (tuvalin alt kenarını örtmesin)
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
    if (isPhone(info)) await toPeopleLevel(page, info, fullName(byId.get(o.departments[1]!.headPersonId!)!));

    // geçerli çift (çizilmiş kişilerden): hedef altında kimse olmayan (yaprak) kişi, kaynak onunla aynı satırda ve yatayda
    // tuvale sığacak kadar yakın
    const leaf = (pid: string) => !o.people.some((p) => p.active && p.managerId === pid);
    await peopleInCanvas(page); // telefonda sayfa tuvali ortalayacak kadar kayar; ölçüler ondan sonra
    const c = (await page.locator('.chart').boundingBox())!;
    const drawn = await drawnPeople(page);
    const pairs = movePairs(o, drawn)
      .filter((x) => leaf(x.dst.pid) && Math.abs(x.src.cy - x.dst.cy) < 8 && Math.abs(x.src.cx - x.dst.cx) < c.width - 120)
      .sort((a, b) => Math.abs(a.src.cx - a.dst.cx) - Math.abs(b.src.cx - b.dst.cx));
    expect(pairs.length, 'aynı satırda taşınabilir çift').toBeGreaterThan(0);
    let pair = pairs[0]!;
    // satır, görünür tuvalin alt kenarına gelir (çift yatayda tuvalin ortasında): taşınan kişinin yeni satırı onun altında,
    // tuvalin dışında kalır. Hedefin ortası kenar kaydırma payının (56 px) dışında: üstünde beklemek tuvali kaydırmaz
    // (telefonda yakınlaştırma düğmelerinin de üstünde).
    const h = (await page.locator(`.chart .node[data-node-id="per:${pair.dst.pid}"]`).boundingBox())!.height;
    const bottom = Math.min(c.y + c.height, page.viewportSize()!.height);
    const margin = isPhone(info) ? 100 : 64;
    for (let i = 0; i < 8; i++) {
      const now = new Map((await drawnPeople(page)).map((n) => [n.pid, n]));
      const [s, d] = [now.get(pair.src.pid)!, now.get(pair.dst.pid)!];
      // genişte çift tuvalin sol yarısında: sağ alttaki mini harita hedefi örtmesin
      const dx = c.x + c.width * (isPhone(info) ? 0.5 : 0.35) - (s.cx + d.cx) / 2;
      const dy = bottom - margin - d.cy;
      if (Math.abs(dx) < 16 && Math.abs(dy) < 10) break;
      await panBy(page, info, dx, dy);
      await settle(page);
    }
    const again = new Map((await peopleInCanvas(page)).map((n) => [n.pid, n]));
    const [src, dst] = [again.get(pair.src.pid), again.get(pair.dst.pid)];
    expect(src && dst, 'çift tuvalin alt kenarında, ikisi de dokunulabilir').toBeTruthy();
    expect(bottom - dst!.cy, 'hedef tuvalin alt kenarına yakın').toBeLessThan(margin + h);
    pair = { ...pair, src: src!, dst: dst! };

    await dragTo(page, info, { x: pair.src.cx, y: pair.src.cy }, { x: pair.dst.cx, y: pair.dst.cy });
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    await settle(page, 600);
    const moved = (await nodes(page)).find((n) => n.id === `per:${pair!.src.pid}`);
    expect(moved, 'taşınan kişi çizildi').toBeTruthy();
    expect(moved!.inCanvas, 'taşınan kişi tuvalin içinde').toBe(true);
    expect(moved!.hit, 'taşınan kişinin üstü açık (mini harita, denetimler ya da bildirim örtmüyor)').toBe(true);
    await expect(page.locator(`.chart .node[data-node-id="per:${pair.src.pid}"] .node__diff--moved`)).toBeInViewport();
  });
});
