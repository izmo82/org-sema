// Departman yetkisi (2026-12-11): yönetici Kullanıcılar ekranında kullanıcıyı tek departmana sınırlar (ekran üzerinden);
// kullanıcı yalnız o departmanı görür, Bütçe girişi ve Excel dışa aktarması yoktur, üst çubukta departman adı yazar.
// Sonra birden çok departman ve "Tüm departmanlar"a dönüş. Her durumda kullanıcı oturumu açık kalır (etki hemen).
import { nodes, openChart } from './support/chart.ts';
import { BASE, USERS } from './support/env.ts';
import { api, expect, seedOnce, test } from './support/fixtures.ts';

interface Dept { id: string; name: string }
interface UserRow { id: string; email: string; departments: 'all' | string[] }

test.describe('departman yetkisi', () => {
  seedOnce('large');
  test.describe.configure({ mode: 'serial' });
  test.use({ role: 'admin' });

  test('yönetici ekrandan sınırlar; kullanıcı yalnız kendi departmanını görür; tümüne dönüş', async ({ page, browser }) => {
    await page.goto('/yonetim/kullanicilar');
    const depts = (await api<{ departments: Dept[] }>(page, 'GET', '/api/org')).body.departments;
    expect(depts.length).toBeGreaterThan(2);
    const sorted = [...depts].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    const [d1, d2] = [sorted[0]!, sorted[1]!];
    const users = (await api<UserRow[]>(page, 'GET', '/api/users')).body;
    const target = users.find((u) => u.email === USERS.user.email)!;
    // Önceki koşudan kalmış olabilir: başlangıç tüm departmanlar
    await api(page, 'PATCH', `/api/users/${target.id}`, { departments: 'all' });

    // Kullanıcı oturumu (açık kalır). Boş çerezle ayrı bağlam; dev-login o bağlamın kendi isteğiyle (support/budget.ts
    // switchRole ile aynı neden: test içinde açılan bağlam yöneticinin oturumunu devralır ve CSRF reddi alır).
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: BASE });
    const up = await ctx.newPage();
    const login = await up.request.post('/api/auth/dev-login', { data: { email: USERS.user.email }, headers: { origin: BASE } });
    expect(login.ok(), 'dev-login user').toBe(true);
    await openChart(up);
    const rail = up.getByRole('navigation', { name: 'Ana gezinme' });
    await expect(rail.getByRole('link', { name: 'Bütçe', exact: true })).toHaveCount(1);
    // Kullanıcının aldığı departmanlar (şema telefonda yalnız görünür alandaki kutuları çizer: sayım veriden)
    const seen = async () => (await api<{ departments: Dept[] }>(up, 'GET', '/api/org')).body.departments.map((d) => d.name).sort((a, b) => a.localeCompare(b, 'tr'));
    const drawn = async () => (await nodes(up)).filter((n) => n.kind === 'department').map((n) => n.name);
    expect(await seen()).toEqual(sorted.map((d) => d.name));

    // Yönetici: Kullanıcılar → satır menüsü → Departman yetkisi → Seçili departmanlar → d1 → Kaydet
    await page.goto('/yonetim/kullanicilar');
    const row = page.getByRole('row').filter({ hasText: USERS.user.email });
    await expect(row.getByRole('cell').filter({ hasText: 'Tüm departmanlar' })).toBeVisible();
    await row.getByRole('button', { name: /için işlemler$/ }).click();
    await page.getByRole('menuitem', { name: 'Departman yetkisi' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('Departman yetkisi');
    // Boş seçimle kaydedilemez
    await dlg.getByRole('radio', { name: 'Seçili departmanlar' }).check();
    await dlg.getByRole('button', { name: 'Kaydet' }).click();
    await expect(dlg.getByRole('alert')).toHaveText('En az bir departman seçin.');
    await dlg.getByRole('checkbox', { name: d1.name, exact: true }).check();
    await dlg.getByRole('button', { name: 'Kaydet' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(row.getByRole('cell').filter({ hasText: d1.name })).toBeVisible();

    // Kullanıcı: yeniden yükleyince yalnız d1; Bütçe yok; /butce açıklama; üst çubukta departman adı; liste dışa aktarma yok
    await openChart(up);
    expect(await drawn()).toEqual([d1.name]);
    expect(await seen()).toEqual([d1.name]);
    await expect(up.locator('.role-note--scope')).toHaveText(`Departmanlar: ${d1.name}`);
    await expect(rail.getByRole('link', { name: 'Bütçe', exact: true })).toHaveCount(0);
    await expect(rail.getByRole('link', { name: 'Senaryolar', exact: true })).toHaveCount(1);
    await up.goto('/butce');
    await expect(up.getByRole('heading', { name: 'Bu ekran tüm departmanları görenlere açık' })).toBeVisible();
    expect((await api(up, 'GET', '/api/budget/2026')).status).toBe(403);
    await up.goto('/liste');
    await up.locator('.list-table').first().waitFor();
    await expect(up.getByRole('button', { name: /Excel/ })).toHaveCount(0);
    const org = (await api<{ departments: Dept[]; people: { departmentId: string }[] }>(up, 'GET', '/api/org')).body;
    expect(org.departments.map((d) => d.id)).toEqual([d1.id]);
    expect(org.people.every((p) => p.departmentId === d1.id)).toBe(true);

    // Birden çok departman (aynı iletişim kutusu)
    await row.getByRole('button', { name: /için işlemler$/ }).click();
    await page.getByRole('menuitem', { name: 'Departman yetkisi' }).click();
    await expect(dlg.getByRole('checkbox', { name: d1.name, exact: true })).toBeChecked();
    await dlg.getByRole('checkbox', { name: d2.name, exact: true }).check();
    await dlg.getByRole('button', { name: 'Kaydet' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(row.getByRole('cell').filter({ hasText: `${d1.name}, ${d2.name}` })).toBeVisible();
    await openChart(up);
    expect(await seen()).toEqual([d1.name, d2.name]);
    expect((await drawn()).every((n) => n === d1.name || n === d2.name)).toBe(true);

    // Tüm departmanlara dönüş: her şey geri gelir
    await row.getByRole('button', { name: /için işlemler$/ }).click();
    await page.getByRole('menuitem', { name: 'Departman yetkisi' }).click();
    await dlg.getByRole('radio', { name: 'Tüm departmanlar' }).check();
    await dlg.getByRole('button', { name: 'Kaydet' }).click();
    await expect(dlg).toHaveCount(0);
    await openChart(up);
    expect(await seen()).toEqual(sorted.map((d) => d.name));
    await expect(rail.getByRole('link', { name: 'Bütçe', exact: true })).toHaveCount(1);
    await expect(up.locator('.role-note--scope')).toHaveCount(0);
    await ctx.close();
  });

  test('yeni kullanıcı formunda varsayılan tüm departmanlar; yönetici rolünde seçim yok', async ({ page }) => {
    await page.goto('/yonetim/kullanicilar');
    await page.getByRole('button', { name: 'Kullanıcı ekle' }).first().click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('radio', { name: 'Tüm departmanlar' })).toBeChecked();
    await dlg.getByLabel('Rol').selectOption('admin');
    await expect(dlg.getByRole('radio', { name: 'Tüm departmanlar' })).toHaveCount(0);
    await dlg.getByLabel('Rol').selectOption('user');
    await dlg.getByRole('radio', { name: 'Seçili departmanlar' }).check();
    await expect(dlg.getByRole('group', { name: 'Departmanlar' }).getByRole('checkbox').first()).toBeVisible();
    await dlg.getByRole('button', { name: 'Vazgeç' }).click();
  });
});
