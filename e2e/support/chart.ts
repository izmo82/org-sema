// Şema yardımcıları: düğüm konumları (tuval içinde mi), kişi arama, bilgi kartı açma, fare/dokunma/klavye sürükleme.
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { isTouch } from './fixtures.ts';

export interface NodeBox { id: string; label: string; name: string; kind: string; cx: number; cy: number; inCanvas: boolean; inCanvasX: boolean; hit: boolean }

/** Şema açılır ve kamera oturur (ilk sığdırma animasyonu). */
export async function openChart(page: Page, path = '/sema'): Promise<void> {
  await page.goto(path);
  await page.locator('.chart .node').first().waitFor();
  await settle(page);
}

/** Kamera hareketi durana dek bekler (katman dönüşümü 3 ardışık örnekte aynı). */
export async function settle(page: Page, minMs = 300): Promise<void> {
  await page.waitForTimeout(minMs);
  let last = '';
  let same = 0;
  for (let i = 0; i < 60 && same < 3; i++) {
    const tf = await page.evaluate(() => (document.querySelector('.chart__layer') as HTMLElement | null)?.style.transform ?? '');
    same = tf === last ? same + 1 : 0;
    last = tf;
    await page.waitForTimeout(60);
  }
}

/** Çizilen düğümler (hayalet kopyalar hariç), tuval dikdörtgenine göre. */
export async function nodes(page: Page): Promise<NodeBox[]> {
  return page.evaluate(() => {
    const c = document.querySelector('.chart')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.chart .node[data-node-id]')]
      .filter((e) => !e.dataset.nodeId!.includes('~'))
      .map((e) => {
        const r = e.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        // Merkez noktası tuvalde ve pencerede, üstünde başka öğe (bilgi kartı, panel, bildirim) yok: sürüklemeye uygun
        const onTop = x >= c.left && x <= c.right && y >= c.top && y <= c.bottom && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight
          && (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId === e.dataset.nodeId;
        const label = e.getAttribute('aria-label') ?? '';
        const kind = [...e.classList].find((k) => k.startsWith('node--'))?.slice(6) ?? '';
        return {
          id: e.dataset.nodeId!, label, name: label.split(',')[0]!.replace(/ \((departman|birim)\)$/, ''), kind,
          cx: r.x + r.width / 2, cy: r.y + r.height / 2,
          inCanvas: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5,
          inCanvasX: r.left >= c.left - 0.5 && r.right <= c.right + 0.5,
          hit: onTop,
        };
      });
  });
}

export const nodeById = (page: Page, id: string): Locator => page.locator(`.chart .node[data-node-id="${id}"]`);

/** "Kişi ara" ile kişiye gider (seçenek tıklanır); kamera oturur. */
export async function searchPerson(page: Page, info: TestInfo, query: string, option: string | RegExp): Promise<void> {
  const box = page.getByRole('combobox', { name: 'Kişi ara' });
  await box.fill(query);
  const opt = page.getByRole('option', { name: option }).first();
  await expect(opt).toBeVisible();
  if (isTouch(info)) await opt.tap(); else await opt.click();
  await settle(page, 500);
}

/** Bilgi kartını açar: fareyle üzerine gelme; dokunmatikte dokunuş. Açılan kartı döndürür. */
export async function showCard(page: Page, info: TestInfo, node: Locator): Promise<Locator> {
  if (isTouch(info)) await node.tap(); else await node.hover();
  const card = page.locator('.hovercard--node');
  await expect(card).toBeVisible();
  await page.waitForTimeout(250); // açılış yayı
  return card;
}

const steps = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, n: number, ms: number, move: (x: number, y: number) => Promise<void>) => {
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    await move(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
    await page.waitForTimeout(ms / n);
  }
};

/**
 * Kartı sürükleyip bırakır. Fare: bas → yavaş taşı → bırak. Dokunma (yalnız Chromium; CDP Input.dispatchTouchEvent):
 * uzun bas (450 ms > 350 ms eşiği) → taşı → bırak. `during` bırakmadan hemen önce çağrılır (ör. kopyanın durumu).
 */
export async function dragTo(page: Page, info: TestInfo, from: { x: number; y: number }, to: { x: number; y: number }, during?: () => Promise<void>): Promise<void> {
  const touchCdp = isTouch(info) && (info.project.use.defaultBrowserType ?? 'chromium') === 'chromium';
  if (touchCdp) {
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
    await page.waitForTimeout(450);
    await steps(page, from, to, 24, 600, (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) }).then(() => undefined));
    await page.waitForTimeout(300);
    if (during) await during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await steps(page, from, to, 24, 600, (x, y) => page.mouse.move(x, y));
    await page.waitForTimeout(300);
    if (during) await during();
    await page.mouse.up();
  }
  await settle(page, 400);
}

/** Şemanın ekran okuyucu duyuru metni (sürükle-bırak adımları). */
export const announcement = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.chart [aria-live]')?.textContent ?? '');

/**
 * Kamerayı tek parmakla kaydırır (dokunmatik Chromium: CDP; başka projelerde fareyle boş alandan sürükleme). İçerik
 * (dx, dy) kadar kayar; parmak tuvalin içinde kalır (adım tuval boyuna göre kırpılır).
 */
export async function panBy(page: Page, info: TestInfo, dx: number, dy: number): Promise<void> {
  // Başlangıç: tuvalin boş bir noktası (kart, düğme, bildirim, bilgi kartı değil); bitiş de tuvalde kalır
  const plan = await page.evaluate(([dx, dy]) => {
    const c = document.querySelector('.chart')!.getBoundingClientRect();
    const free = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y);
      return Boolean(el && el.closest('.chart') && !el.closest('[data-node-id], button, a, input, .hovercard, .chart__controls, .chart__legend'));
    };
    for (let k = 1; k >= 0.2; k /= 2) {
      const [mx, my] = [dx * k, dy * k];
      for (let y = c.top + 12; y < c.bottom - 12; y += 10) {
        for (let x = c.left + 12; x < c.right - 12; x += 10) {
          const [ex, ey] = [x + mx, y + my];
          if (ex < c.left + 8 || ex > c.right - 8 || ey < c.top + 8 || ey > c.bottom - 8 || ey > innerHeight - 8) continue;
          if (free(x, y)) return { from: { x, y }, to: { x: ex, y: ey } };
        }
      }
    }
    return null;
  }, [dx, dy] as const);
  if (!plan) return;
  const { from, to } = plan;
  if (isTouch(info) && (info.project.use.defaultBrowserType ?? 'chromium') === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
    await steps(page, from, to, 12, 200, (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) }).then(() => undefined));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await steps(page, from, to, 12, 200, (x, y) => page.mouse.move(x, y));
    await page.mouse.up();
  }
  await settle(page);
}

/** Verilen düğümlerin ortası tuvalin ortasına gelene dek kamerayı kaydırır (dar tuvalde iki kartı birlikte göstermek için). */
export async function frame(page: Page, info: TestInfo, ids: string[]): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const c = (await page.locator('.chart').boundingBox())!;
    const all = (await nodes(page)).filter((n) => ids.includes(n.id));
    if (all.length !== ids.length) return;
    const mx = all.reduce((s, n) => s + n.cx, 0) / all.length;
    const my = all.reduce((s, n) => s + n.cy, 0) / all.length;
    const [dx, dy] = [c.x + c.width / 2 - mx, c.y + c.height / 2 - my];
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
    await panBy(page, info, dx, dy);
  }
}

/**
 * Dokunarak (CDP, yalnız Chromium) sürükleyip tuvalin dışındaki bir karta kenar kaydırmasıyla ulaşır (Task 17 fix round 1,
 * R5a): uzun bas → parmak hedefin yönündeki tuval kenarına (kenar payı 56 px; tuval o yöne kayar) → hedef kart tuvalin
 * içine (kenar payının dışına) gelince parmak kartın üstüne → bırak. Hedefe ulaşıldıysa true; süre dolarsa bırakır, false.
 */
export async function edgeDragTo(page: Page, from: { x: number; y: number }, targetId: string, during?: () => Promise<void>): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
  const move = (x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) }).then(() => undefined);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  await page.waitForTimeout(450);
  const SAFE = 56 + 16;
  let cur = { ...from };
  let reached = false;
  for (let i = 0; i < 200 && !reached; i++) {
    const geo = await page.evaluate((id) => {
      const c = document.querySelector('.chart')!.getBoundingClientRect();
      const e = document.querySelector<HTMLElement>(`.chart .node[data-node-id="${id}"]`);
      const r = e?.getBoundingClientRect();
      const t = r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
      // kartın ortası açık mı (yakınlaştırma düğmeleri, görünüm denetimi örtmüyor)
      const open = t ? document.elementFromPoint(t.x, t.y)?.closest('.node')?.getAttribute('data-node-id') === id : false;
      return { c: { left: c.left, top: Math.max(0, c.top), right: c.right, bottom: Math.min(innerHeight, c.bottom) }, t, open };
    }, targetId);
    if (!geo.t) break;
    const { c, t, open } = geo;
    const within = t.x > c.left + SAFE && t.x < c.right - SAFE && t.y > c.top + SAFE && t.y < c.bottom - SAFE;
    const inside = within && open;
    if (inside) {
      // parmak karta götürülür; yol kenar payından geçerken tuval biraz daha kayabilir: kart yerinde durana dek düzeltilir
      let at = t;
      await steps(page, cur, at, 12, 300, move);
      for (let k = 0; k < 6; k++) {
        await page.waitForTimeout(150);
        const now = await page.evaluate((id) => {
          const r = document.querySelector<HTMLElement>(`.chart .node[data-node-id="${id}"]`)?.getBoundingClientRect();
          return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
        }, targetId);
        if (!now) break;
        if (Math.hypot(now.x - at.x, now.y - at.y) < 3) break;
        await steps(page, at, now, 4, 100, move);
        at = now;
      }
      await page.waitForTimeout(300);
      // Parmak gerçekten hedef kartın üstünde mi (düzeltme sırasında tuval yine kayıp kartı kenar payına ya da bir
      // denetimin altına götürmüş olabilir; sürükleme kartı işaretçi olaylarını almaz). Değilse döngü sürer.
      const onTarget = await page.evaluate(({ id, x, y }) => {
        const c = document.querySelector('.chart')!.getBoundingClientRect();
        const safe = 56 + 16;
        const inside = x > c.left + safe && x < c.right - safe && y > Math.max(0, c.top) + safe && y < Math.min(innerHeight, c.bottom) - safe;
        const hit = document.elementFromPoint(x, y)?.closest('.node');
        return inside && hit?.getAttribute('data-node-id') === id;
      }, { id: targetId, x: at.x, y: at.y });
      cur = at;
      if (!onTarget) continue;
      if (during) await during();
      reached = true;
      break;
    }
    // hedefin yönündeki kenar (kenardan 8 px içeride); o eksende hedef zaten içerideyse parmak o eksende yerinde
    // kart payın içinde ama bir denetimin altındaysa yakın olduğu dikey kenara gidilir (tuval kartı ortaya doğru kaydırır)
    const covered = within && !open;
    const edge = {
      x: t.x < c.left + SAFE ? c.left + 8 : t.x > c.right - SAFE ? c.right - 8 : Math.min(Math.max(cur.x, c.left + SAFE), c.right - SAFE),
      y: covered ? (t.y > (c.top + c.bottom) / 2 ? c.bottom - 8 : c.top + 8)
        : t.y < c.top + SAFE ? c.top + 8 : t.y > c.bottom - SAFE ? c.bottom - 8 : Math.min(Math.max(cur.y, c.top + SAFE), c.bottom - SAFE),
    };
    if (Math.hypot(edge.x - cur.x, edge.y - cur.y) > 2) {
      await steps(page, cur, edge, 8, 200, move);
      cur = edge;
    } else {
      // yerinde tut (kenar kaydırması kare başına sürer); küçük titreşimle dokunuş canlı kalır
      await move(cur.x + (i % 2 ? 0.5 : -0.5), cur.y);
      await page.waitForTimeout(50);
    }
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await settle(page, 400);
  return reached;
}

/**
 * Tuval üstü denetimlerden (görünüm çipi, gösterge, "Tüm bağları göster", tuval düğmeleri, mini harita) düğümün kutusuyla
 * kesişenler (Task 17 fix round 2 Z4). Boş dizi: düğüm hiçbirinin altında değil.
 */
export async function overlaysOver(node: Locator): Promise<string[]> {
  return node.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hits: string[] = [];
    for (const o of document.querySelectorAll<HTMLElement>('.chart__legend > *, .chart__controls, .minimap')) {
      const b = o.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.left < r.right - 0.5 && b.right > r.left + 0.5 && b.top < r.bottom - 0.5 && b.bottom > r.top + 0.5) hits.push(o.className.toString().split(' ')[0] ?? o.tagName);
    }
    return hits;
  });
}
