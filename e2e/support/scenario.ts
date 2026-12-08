// Senaryo yardımcıları: oluşturma, telefonda "Düzenle" menüsüne düşen komutlar, değişiklik listesi, sürüklenecek çift seçimi.
import { expect, type Page, type TestInfo } from '@playwright/test';
import { frame, nodes, openChart, searchPerson, settle, type NodeBox } from './chart.ts';
import { api, isPhone, press } from './fixtures.ts';

export interface OrgLite {
  version: number;
  hospitals: { id: string; name: string; isDistributor: boolean }[];
  departments: { id: string; name: string; headPersonId: string | null }[];
  units: { id: string; name: string; departmentId: string; headPersonId: string | null }[];
  people: { id: string; firstName: string; lastName: string; title: string; active: boolean; departmentId: string; unitId: string | null; managerId: string | null; payrollHospitalId: string; effort: { hospitalId: string; bp: number }[] }[];
}
export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

export async function org(page: Page): Promise<OrgLite> {
  return (await api<OrgLite>(page, 'GET', '/api/org')).body;
}

/** Yeni senaryo (arayüzden): "Yeni senaryo" → ad → Oluştur. Şema senaryoyla açılır; kimliği döner. */
export async function createScenario(page: Page, info: TestInfo, name: string): Promise<string> {
  await press(page, info, page.getByRole('button', { name: 'Yeni senaryo' }).first());
  const dlg = page.locator('dialog[open]');
  await dlg.getByLabel('Ad', { exact: true }).fill(name);
  await press(page, info, dlg.getByRole('button', { name: 'Oluştur' }));
  await expect(page).toHaveURL(/[?&]senaryo=/);
  await page.locator('.chart .node').first().waitFor();
  await settle(page);
  return new URL(page.url()).searchParams.get('senaryo')!;
}

/** Senaryo komutu: geniş ekranda görünür düğme, telefonda "Düzenle" menüsündeki öğe. */
export async function scenarioCommand(page: Page, info: TestInfo, name: string | RegExp): Promise<void> {
  const btn = page.locator('.scenario-cmds').getByRole('button', { name, exact: typeof name === 'string' });
  if (!isPhone(info) || (await btn.isVisible())) { await press(page, info, btn); return; }
  await press(page, info, page.getByRole('button', { name: 'Düzenle' }));
  await press(page, info, page.getByRole('menuitem', { name }));
}

/** Değişiklik listesi panelini açık tutar (≥1280'de varsayılan açık). */
export async function openChanges(page: Page, info: TestInfo): Promise<void> {
  const btn = page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ });
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await press(page, info, btn);
  await expect(page.getByRole('list', { name: 'Senaryodaki değişiklikler, sırayla' }).or(page.getByText('Henüz değişiklik yok.'))).toBeVisible();
}
export async function closeChanges(page: Page, info: TestInfo): Promise<void> {
  const btn = page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ });
  if ((await btn.getAttribute('aria-expanded')) === 'true' && !(await page.evaluate(() => window.matchMedia('(min-width: 1280px)').matches))) {
    // Dar ekranda panel düğmenin üstüne açılabilir: panelin kendi "Kapat" düğmesi kullanılır
    const close = page.locator('.panel--changes').getByRole('button', { name: 'Kapat', exact: true });
    await press(page, info, (await close.isVisible()) ? close : btn);
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
  }
}

export const changesCount = (page: Page) => page.locator('.scenario-cmds').getByRole('button', { name: /^Değişiklikler/ });

/** Kişi ayrıntısına iner (telefonda ve büyük tohumda gerekli): kişiyi arar. */
export async function toPeopleLevel(page: Page, info: TestInfo, who: string): Promise<void> {
  if ((await page.locator('.chart').getAttribute('data-detail')) === 'people') return;
  const box = page.getByRole('combobox', { name: 'Kişi ara' });
  await box.fill(who);
  const opt = page.getByRole('option', { name: new RegExp(`^${who}`) }).first();
  await expect(opt).toBeVisible();
  await press(page, info, opt);
  await settle(page, 500);
  await page.keyboard.press('Escape');
  await page.mouse.move(1, 1);
  await settle(page);
}

/** Alt ağ: kişinin (doğrudan ya da dolaylı) astları. */
export function descendants(o: OrgLite, id: string): Set<string> {
  const out = new Set<string>();
  const walk = (m: string) => { for (const p of o.people) if (p.active && p.managerId === m && !out.has(p.id)) { out.add(p.id); walk(p.id); } };
  walk(id);
  return out;
}

/**
 * Sürüklenebilir kişi kutuları (kişi kimliğiyle): merkez noktası tuvalde ve pencerede görünür, üstü kapalı değil. Önce
 * açık bilgi kartı kapatılır (odak kalkar), telefonda tuval pencereye kaydırılır.
 */
export async function peopleInCanvas(page: Page): Promise<(NodeBox & { pid: string })[]> {
  await page.mouse.move(1, 1);
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator('.chart').evaluate((e) => { const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block: 'center' }); });
  await expect(page.locator('.hovercard--node')).toHaveCount(0);
  return (await nodes(page)).filter((n) => n.kind === 'person' && n.hit).map((n) => ({ ...n, pid: n.id.slice(4) }));
}

/**
 * Fareyle/dokunarak taşınacak geçerli çift: kaynak yöneticisi olan bir kişi (departman sorumlusu değil), hedef başka bir
 * kişi (kaynağın astı ya da şimdiki yöneticisi değil). Önce farklı departmandan hedef aranır (fark şeridinde departman
 * kırılımı değişir); yoksa aynı departmandan.
 */
export function movePairs(o: OrgLite, inCanvas: { pid: string; cx: number; cy: number }[]) {
  const byId = new Map(o.people.map((p) => [p.id, p]));
  const pairs: { src: typeof inCanvas[number]; dst: typeof inCanvas[number]; cross: boolean }[] = [];
  for (const s of inCanvas) {
    const sp = byId.get(s.pid)!;
    if (!sp.managerId) continue;
    const below = descendants(o, sp.id);
    for (const d of inCanvas) {
      const dp = byId.get(d.pid)!;
      if (d.pid === s.pid || below.has(d.pid) || dp.id === sp.managerId) continue;
      pairs.push({ src: s, dst: d, cross: dp.departmentId !== sp.departmentId });
    }
  }
  return pairs.sort((a, b) => Number(b.cross) - Number(a.cross));
}
export const pickMove = (o: OrgLite, inCanvas: { pid: string; cx: number; cy: number }[]) => movePairs(o, inCanvas)[0] ?? null;

/** Çizilmiş (tuval dışında da olabilir) kişi kutuları. */
export async function drawnPeople(page: Page): Promise<(NodeBox & { pid: string })[]> {
  return (await nodes(page)).filter((n) => n.kind === 'person').map((n) => ({ ...n, pid: n.id.slice(4) }));
}

/**
 * Dar tuvalde (telefon) iki kart birlikte görünmeyebilir: `want` ile süzülen çiftlerden tuvale sığacak kadar yakın olanı
 * seçilir ve kamera (dokunarak kaydırma) ikisini ortalar. Döner: o çiftin güncel, sürüklenebilir kutuları ya da null.
 * whole: iki kart da tuvalin içinde bütün olmalı (kenarda yarım kart değil; Task 17 fix round 2).
 */
export async function framePair(page: Page, info: TestInfo, pairs: { a: string; b: string }[], whole = false): Promise<{ a: NodeBox & { pid: string }; b: NodeBox & { pid: string } } | null> {
  const c = (await page.locator('.chart').boundingBox())!;
  const drawn = new Map((await drawnPeople(page)).map((n) => [n.pid, n]));
  for (const pr of pairs) {
    const [a, b] = [drawn.get(pr.a), drawn.get(pr.b)];
    if (!a || !b || Math.abs(a.cx - b.cx) > c.width - 120 || Math.abs(a.cy - b.cy) > c.height - 90) continue;
    await frame(page, info, [a.id, b.id]);
    const now = new Map((await peopleInCanvas(page)).map((n) => [n.pid, n]));
    const [na, nb] = [now.get(pr.a), now.get(pr.b)];
    if (na && nb && (!whole || (na.inCanvas && nb.inCanvas))) return { a: na, b: nb };
  }
  return null;
}

export { openChart };

/** Arama kutusunu temizler (eşleşmeyenler soluk kalmasın; ekran görüntüsünde eski arama görünmesin). */
export async function clearSearch(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Kişi ara' }).fill('');
  await page.keyboard.press('Escape');
  await settle(page);
}

/**
 * Kenar kaydırmalı sürükleme için çift (Task 17 fix round 1, R5a): kaynak tuvalde, hedef çizilmiş ama tuvalin dışında
 * (kaynağın astı ya da şimdiki yöneticisi değil); başka departmandan hedef tercih edilir. Dar tuvalde (≈250 px) çoğu zaman
 * yalnız bir kart görünür: o kart kaynak olur (yöneticisiz departman sorumlusu da başka birinin altına taşınabilir).
 * Çizilen kartlar görünüm çevresiyle sınırlı (uzak kartlar çizilmez): başka departman çizilmemişse aynı departmandan.
 */
export async function edgePair(page: Page, o: OrgLite) {
  const byId = new Map(o.people.map((p) => [p.id, p]));
  const inCanvas = await peopleInCanvas(page);
  const visible = new Set(inCanvas.map((n) => n.pid));
  const drawn = await drawnPeople(page);
  const c = (await page.locator('.chart').boundingBox())!;
  const dist = (n: { cx: number; cy: number }) => Math.hypot(Math.max(0, c.x - n.cx, n.cx - (c.x + c.width)), Math.max(0, c.y - n.cy, n.cy - (c.y + c.height)));
  let pair: { src: (typeof inCanvas)[number]; dst: (typeof drawn)[number]; cross: boolean; dist: number } | null = null;
  for (const s of inCanvas) {
    const sp = byId.get(s.pid)!;
    const below = descendants(o, sp.id);
    const options = drawn
      .filter((d) => !visible.has(d.pid) && d.pid !== s.pid && !below.has(d.pid) && d.pid !== sp.managerId && byId.get(d.pid)!.active && dist(d) > 40 && dist(d) < 3000)
      .map((d) => ({ src: s, dst: d, cross: byId.get(d.pid)!.departmentId !== sp.departmentId, dist: dist(d) }))
      .sort((a, b) => Number(b.cross) - Number(a.cross) || a.dist - b.dist);
    if (options[0] && (!pair || (options[0].cross && !pair.cross))) pair = options[0];
    if (pair?.cross) break;
  }
  return pair;
}

/**
 * Kişi ayrıntısında iki departmanın sınırına gider (departmanlar arası taşıma için; R2): ilk departmanın sorumlusundan
 * başlar, o departmanın en kenardaki çizilmiş kişisini arayarak (kamera ona gider) ilerler; başka departmandan kişi
 * çizilince durur. Kenar değişmezse yön değişir. Arama kutusu sonunda temizlenir. Başka departman çizildiyse true.
 */
export async function toDepartmentBoundary(page: Page, info: TestInfo, o: OrgLite): Promise<boolean> {
  const byId = new Map(o.people.map((p) => [p.id, p]));
  const first = o.departments[0]!;
  await toPeopleLevel(page, info, fullName(byId.get(first.headPersonId!)!));
  let dir = 1;
  let last = '';
  for (let i = 0; i < 12; i++) {
    const drawn = await drawnPeople(page);
    if (drawn.some((d) => byId.get(d.pid)?.departmentId !== first.id)) { await clearSearch(page); return true; }
    const edge = drawn.filter((d) => byId.get(d.pid)?.departmentId === first.id).sort((a, b) => dir * (b.cx - a.cx))[0];
    if (!edge) break;
    if (edge.pid === last) { dir = -dir; continue; }
    last = edge.pid;
    const p = byId.get(edge.pid)!;
    await searchPerson(page, info, fullName(p), new RegExp(`^${fullName(p)}`));
    await page.keyboard.press('Escape');
    await page.mouse.move(1, 1);
    await settle(page);
  }
  await clearSearch(page);
  return false;
}
