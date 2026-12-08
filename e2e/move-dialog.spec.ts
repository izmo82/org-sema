// "Taşı…" (Task 17 fix round 1, R5b; WCAG 2.2 SC 2.5.7): sürüklemeye tek işaretçili seçenek. Senaryo taslağında yönetici
// kişiyi (ya da birimi) iletişim kutusundan taşır: telefonda "Düzenle" → "Taşı…" (iki dokunuş) + seçim, genişte komut
// satırındaki düğme ve bilgi kartındaki "Taşı…". İşlem sürükle-bırakla aynı (aynı API gövdesi), doğrulama aynı (kendi
// astının sorumlu olduğu birime taşımak sürüklemedeki Türkçe nedenle reddedilir). Sürükleme yerinde kalır.
import { frame, nodeById, openChart, overlaysOver, searchPerson, settle, showCard } from './support/chart.ts';
import { api, expect, isPhone, isTouch, press, seedEach, test } from './support/fixtures.ts';
import { changesCount, closeChanges, createScenario, descendants, fullName, org, scenarioCommand, toPeopleLevel } from './support/scenario.ts';

interface ScenarioDetail { ops: { body: Record<string, unknown> }[] }
const detail = async (page: import('@playwright/test').Page, id: string) => (await api<ScenarioDetail>(page, 'GET', `/api/scenarios/${id}`)).body;

test.describe('"Taşı…", büyük tohum (200 kişi)', () => {
  seedEach('large');

  test('komuttan (telefonda Düzenle menüsü): kişi + hedef departman seçilir → aynı taşıma işlemi; kişi "Taşındı" ile görünür', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const id = await createScenario(page, info, 'E2E Taşı iletişim');
    await closeChanges(page, info);

    // Taşınacak: bir birimde, departman sorumlusu olmayan kişi; hedef başka bir departman (birimsiz → yönetici sorumlu)
    const heads = new Set(o.departments.map((d) => d.headPersonId));
    const p = o.people.find((x) => x.active && x.unitId && !heads.has(x.id) && !o.units.some((u) => u.headPersonId === x.id))!;
    const to = o.departments.find((d) => d.id !== p.departmentId && d.headPersonId)!;

    // iki dokunuş: (telefonda) Düzenle → Taşı…; genişte görünür "Taşı…" düğmesi
    await scenarioCommand(page, info, 'Taşı…');
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Kişiyi taşı' })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Taşı', exact: true })).toBeDisabled();
    // seçim: kişi ve hedef departman
    await dlg.getByLabel('Taşınacak kişi', { exact: true }).selectOption({ label: `${fullName(p)} · ${p.title}` });
    await expect(dlg).toContainText(`${fullName(p)} · şu an`);
    await dlg.getByLabel('Hedef departman', { exact: true }).selectOption({ label: to.name });
    const head = o.people.find((x) => x.id === to.headPersonId)!;
    await expect(dlg.locator('.move__result')).toHaveText(`Yeni yer: ${to.name} · yönetici: ${fullName(head)}`);
    // masaüstünde klavyeyle gönderilir: imleç şemanın üstünde kalırsa üzerine gelme (120 ms) kartı haklı olarak açar;
    // burada yalnız koddan gelen odağın kart açmadığı sınanır
    const submit = dlg.getByRole('button', { name: 'Taşı', exact: true });
    if (isTouch(info)) await submit.tap(); else { await submit.focus(); await page.keyboard.press('Enter'); }
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
    await expect(page.locator('.toast').filter({ hasText: `${fullName(p)} taşındı; senaryoya eklendi.` })).toBeVisible();

    // sürükle-bırakın departmana bırakmayla aynı gövde
    const d = await detail(page, id);
    expect(d.ops.map((x) => x.body)).toEqual([{ kind: 'movePerson', personId: p.id, toDepartmentId: to.id, toUnitId: null, toManagerId: to.headPersonId }]);
    // taşınan kişi ekranda, "Taşındı" etiketiyle; bilgi kartı kendiliğinden açılmaz (R1)
    const moved = nodeById(page, `per:${p.id}`);
    await settle(page, 600);
    await expect(moved.locator('.node__diff--moved')).toBeVisible();
    await expect(moved).toBeInViewport();
    await expect(page.locator('[role="tooltip"]:visible')).toHaveCount(0);
    // Task 17 fix round 2 Z4 (envanter 1280-10/10d: tuval üstü denetimler kartları örtüyordu): "Taşı…" sonrası gösterilen
    // kart hiçbir tuval denetiminin altında değil; eklenen denetim, eski beklentiler aynen duruyor
    expect(await overlaysOver(moved), 'taşınan kartın üstünde tuval denetimi yok').toEqual([]);
  });

  test('kendi astının sorumlu olduğu birime taşımak reddedilir (sürüklemedeki neden); "Taşı" kapalı', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    await createScenario(page, info, 'E2E Taşı ret');
    await closeChanges(page, info);
    const label = (x: { firstName: string; lastName: string; title: string }) => `${fullName(x)} · ${x.title}`;
    // Tohumda birim sorumlularının yöneticisi yok: önce B biriminin sorumlusu H, A birimindeki P'nin altına taşınır
    // (H hâlâ B'nin sorumlusu). Sonra P'yi B birimine taşımak (yönetici: sorumlu H, P'nin astı) döngüdür.
    const unitA = o.units.find((u) => o.people.some((x) => x.active && x.unitId === u.id && x.id !== u.headPersonId))!;
    const P = o.people.find((x) => x.active && x.unitId === unitA.id && x.id !== unitA.headPersonId)!;
    const unitB = o.units.find((u) => u.id !== unitA.id && u.headPersonId)!;
    const H = o.people.find((x) => x.id === unitB.headPersonId)!;
    const depName = (id: string) => o.departments.find((d) => d.id === id)!.name;

    await scenarioCommand(page, info, 'Taşı…');
    let dlg = page.locator('dialog[open]');
    await dlg.getByLabel('Taşınacak kişi', { exact: true }).selectOption({ label: label(H) });
    await dlg.getByLabel('Hedef departman', { exact: true }).selectOption({ label: depName(unitA.departmentId) });
    await dlg.getByLabel('Hedef birim', { exact: true }).selectOption({ label: unitA.name });
    await dlg.getByLabel('Yönetici', { exact: true }).selectOption({ label: label(P) });
    await press(page, info, dlg.getByRole('button', { name: 'Taşı', exact: true }));
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');

    await scenarioCommand(page, info, 'Taşı…');
    dlg = page.locator('dialog[open]');
    await dlg.getByLabel('Taşınacak kişi', { exact: true }).selectOption({ label: label(P) });
    await dlg.getByLabel('Hedef departman', { exact: true }).selectOption({ label: depName(unitB.departmentId) });
    await dlg.getByLabel('Hedef birim', { exact: true }).selectOption({ label: unitB.name });
    await expect(dlg.locator('.move__result')).toHaveText('Kişi kendi altındaki birine bağlanamaz.');
    await expect(dlg.getByRole('button', { name: 'Taşı', exact: true })).toBeDisabled();
    // yönetici seçeneklerinde kendisi ve astı (H) yok
    const offered = await dlg.getByLabel('Yönetici', { exact: true }).locator('option').allTextContents();
    expect(offered).not.toContain(label(H));
    expect(offered).not.toContain(label(P));
    await press(page, info, dlg.getByRole('button', { name: 'Vazgeç' }));
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');
  });
});

test.describe('"Taşı…", küçük tohum', () => {
  seedEach('small');

  test('bilgi kartından: kişi (yönetici seçerek) ve birim (departmana) taşınır', async ({ page }, info) => {
    await openChart(page);
    const o = await org(page);
    const id = await createScenario(page, info, 'E2E Taşı kart');
    await closeChanges(page, info);
    const byId = new Map(o.people.map((x) => [x.id, x]));
    // kişi: başka bir birimdeki (sorumlu olmayan) kişinin altına
    const p = o.people.find((x) => x.active && x.unitId && x.managerId && !o.units.some((u) => u.headPersonId === x.id))!;
    const mgr = o.people.find((x) => x.active && x.unitId && x.unitId !== p.unitId && !descendants(o, p.id).has(x.id) && x.id !== p.id)!;
    if (isPhone(info)) await toPeopleLevel(page, info, fullName(p));
    const card = await showCard(page, info, nodeById(page, `per:${p.id}`));
    await press(page, info, card.getByRole('button', { name: 'Taşı…' }));
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Kişiyi taşı' })).toBeVisible();
    await expect(dlg.getByLabel('Taşınacak kişi', { exact: true })).toHaveValue(p.id);
    const mu = o.units.find((u) => u.id === mgr.unitId)!;
    await dlg.getByLabel('Hedef departman', { exact: true }).selectOption({ label: o.departments.find((d) => d.id === mgr.departmentId)!.name });
    await dlg.getByLabel('Hedef birim', { exact: true }).selectOption({ label: mu.name });
    await dlg.getByLabel('Yönetici', { exact: true }).selectOption({ label: `${fullName(mgr)} · ${mgr.title}` });
    await press(page, info, dlg.getByRole('button', { name: 'Taşı', exact: true }));
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (1)');

    // birim: kartından başka departmana (birim sorumlusu aranır; birim kartı onun üstünde, ekranda)
    const unit = o.units.find((u) => u.headPersonId && u.id !== p.unitId && u.id !== mgr.unitId) ?? o.units.find((u) => u.headPersonId)!;
    const toDep = o.departments.find((d) => d.id !== unit.departmentId)!;
    const uhead = byId.get(unit.headPersonId!)!;
    await searchPerson(page, info, fullName(uhead), new RegExp(`^${fullName(uhead)}`));
    await page.keyboard.press('Escape');
    await page.mouse.move(1, 1);
    await settle(page);
    const unitNode = nodeById(page, `unit:${unit.id}`);
    // dar tuvalde birim kartı kenarda kalabilir: kamera dokunarak kaydırılıp kart ortalanır
    await frame(page, info, [`unit:${unit.id}`]);
    const ucard = await showCard(page, info, unitNode);
    await press(page, info, ucard.getByRole('button', { name: 'Taşı…' }));
    const d2 = page.locator('dialog[open]');
    await expect(d2.getByRole('heading', { name: 'Birimi taşı' })).toBeVisible();
    await expect(d2.getByLabel('Taşınacak kişi', { exact: true })).toHaveCount(0);
    await d2.getByLabel('Hedef departman', { exact: true }).selectOption({ label: toDep.name });
    await expect(d2.locator('.move__result')).toHaveText(`Yeni yer: ${toDep.name}; birimin kişileri onunla taşınır.`);
    await press(page, info, d2.getByRole('button', { name: 'Taşı', exact: true }));
    await expect(changesCount(page)).toHaveAccessibleName('Değişiklikler (2)');

    const d = (await api<ScenarioDetail>(page, 'GET', `/api/scenarios/${id}`)).body;
    expect(d.ops.map((x) => x.body)).toEqual([
      { kind: 'movePerson', personId: p.id, toDepartmentId: mgr.departmentId, toUnitId: mgr.unitId, toManagerId: mgr.id },
      { kind: 'moveUnit', unitId: unit.id, toDepartmentId: toDep.id },
    ]);
  });

  // Task 17 fix round 2 Z9: senaryo taslağında E tuşu odaktaki kartın "Taşı…" kutusunu açar ve bu, tuvalin klavye yardım
  // metninde (aria-describedby) yazılıdır. Klavye yolu: yalnız fare/klavye projeleri.
  test('E tuşu odaktaki kişinin "Taşı…" kutusunu açar; yardım metninde yazılı', async ({ page }, info) => {
    test.skip(isTouch(info), 'klavye kısayolu; dokunmatik projelerde fiziksel klavye varsayılmaz');
    await openChart(page);
    const o = await org(page);
    await createScenario(page, info, 'E2E E tuşu');
    await closeChanges(page, info);
    const p = o.people.find((x) => x.active && x.unitId && x.managerId && !o.units.some((u) => u.headPersonId === x.id))!;
    await searchPerson(page, info, fullName(p), new RegExp(`^${fullName(p)}`));
    const node = nodeById(page, `per:${p.id}`);
    await node.focus();
    await page.keyboard.press('Escape'); // açılan bilgi kartı kapanır, odak kartta kalır
    await expect(node).toBeFocused();
    // yardım, kartların kabına (ağaç) bağlı: odaktaki kartın en yakın aria-describedby'lı atası
    const help = await node.evaluate((el) => {
      const host = el.closest('[aria-describedby]');
      return (host?.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    });
    expect(help, 'yardım metni E tuşunu senaryo taslağı için de anlatır').toContain('senaryo taslağında "Taşı…"');
    await page.keyboard.press('e');
    const dlg = page.locator('dialog[open]');
    await expect(dlg.getByRole('heading', { name: 'Kişiyi taşı' })).toBeVisible();
    await expect(dlg.getByLabel('Taşınacak kişi', { exact: true })).toHaveValue(p.id);
  });
});
