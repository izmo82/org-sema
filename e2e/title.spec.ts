// Final fix wave F-B3 (WCAG 2.2 SC 2.4.2 "Sayfa başlığı", A): her ekranın belge başlığı kendi adını taşır
// ("<Ekran> · Organizasyon şeması"; senaryo açıkken "<Ekran> · Senaryo: <ad> · Organizasyon şeması"). Metinler tr.ts'ten.
import { api, expect, seedOnce, test } from './support/fixtures.ts';

const APP = 'Organizasyon şeması';
const ROUTES: [string, string][] = [
  ['/sema', 'Şema'],
  ['/liste', 'Liste'],
  ['/hastane-ozeti', 'Hastane özeti'],
  ['/hastaneler', 'Hastaneler'],
  ['/dagitim', 'Dağıtım'],
  ['/butce', 'Bütçe'],
  ['/senaryolar', 'Senaryolar'],
  ['/senaryolar/karsilastir', 'Senaryo karşılaştırma'],
  ['/yonetim/parametreler', 'Parametreler'],
  // 2026-12-15: çıkış hakları parametre ekranı (iki rol açar); eklendi, mevcut satırlar değişmedi
  ['/yonetim/cikis-haklari', 'Çıkış hakları'],
  ['/yonetim/izinler', 'İzinler'],
  ['/olmayan-adres', 'Sayfa bulunamadı'],
];
const ADMIN_ROUTES: [string, string][] = [
  ['/yonetim/kullanicilar', 'Kullanıcılar'],
  ['/yonetim/ice-aktar', 'İçe aktar'],
  ['/yonetim/denetim', 'Denetim'],
  ['/yonetim/ayarlar', 'Ayarlar'],
  ['/yonetim/yedekleme', 'Yedekleme'],
];

test.describe('belge başlığı ekrana göre (F-B3)', () => {
  seedOnce('small');

  test('yönetici: her ekranın başlığı; senaryo açıkken senaryo adı; ekranlar arası geçişte güncellenir', async ({ page }) => {
    for (const [path, name] of [...ROUTES, ...ADMIN_ROUTES]) {
      await page.goto(path);
      await expect(page, path).toHaveTitle(`${name} · ${APP}`);
    }
    const sc = await api<{ id: string }>(page, 'POST', '/api/scenarios', { name: 'Başlık denemesi', raisePct: 0, paramsYear: 2026 });
    expect(sc.status).toBe(201);
    await page.goto(`/sema?senaryo=${sc.body.id}`);
    await expect(page).toHaveTitle(`Şema · Senaryo: Başlık denemesi · ${APP}`);
    // istemci içi geçiş (ray bağlantısı)
    await page.getByRole('navigation', { name: 'Ana gezinme' }).getByRole('link', { name: 'Liste', exact: true }).click();
    await expect(page).toHaveTitle(new RegExp(`^Liste · .*${APP}$`));
  });

  test.describe('kullanıcı', () => {
    test.use({ role: 'user' });
    test('kullanıcı: aynı başlıklar; yalnız yöneticiye açık ekranın adresinde de ekran adı', async ({ page }) => {
      for (const [path, name] of [...ROUTES, ['/yonetim/kullanicilar', 'Kullanıcılar'] as [string, string]]) {
        await page.goto(path);
        await expect(page, path).toHaveTitle(`${name} · ${APP}`);
      }
    });
  });

  test.describe('oturumsuz', () => {
    test.use({ role: null });
    test('giriş ekranı', async ({ page }) => {
      await page.goto('/giris');
      await expect(page).toHaveTitle(`Giriş · ${APP}`);
    });
  });
});
