// Rol görünürlüğü (Task 15a, karar 1): kullanıcı rolü sunucunun GET ile verdiği her şeyi salt okunur görür; yalnız
// yöneticiye açık ekranlar onun rayında yoktur ve doğrudan adreste App.tsx <AdminOnly> durumunu gösterir.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAIN_NAV, MANAGE_NAV, mainNav, manageNav } from './Shell.tsx';

const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');

describe('ray: role göre yönetim girişleri', () => {
  it('yönetici altı yönetim girişinin hepsini görür (Ayarlar ve Yedekleme dahil)', () => {
    // Yedekleme eklendi (kullanıcı isteği, 2026-12-11; en sona); Çıkış hakları eklendi (2026-12-15, Parametreler'in hemen
    // altı): mevcut girişlerin sırası ve varlığı aynı. İzinler eklendi (2026-12-15, Çıkış hakları'nın hemen altı).
    expect(manageNav(true).map((i) => i.to)).toEqual([
      '/yonetim/kullanicilar', '/yonetim/parametreler', '/yonetim/cikis-haklari', '/yonetim/izinler', '/yonetim/ice-aktar', '/yonetim/denetim', '/yonetim/ayarlar', '/yonetim/yedekleme',
    ]);
  });
  it('kullanıcı yalnız Parametreler\'i ve Çıkış hakları\'nı görür (salt okunur); ana girişler iki rolde aynı', () => {
    // Çıkış hakları eklendi (2026-12-15): GET iki role açık, kullanıcı salt okunur görür (Parametreler gibi).
    // İzinler eklendi (2026-12-15): GET iki role açık, kullanıcı salt okunur görür.
    expect(manageNav(false).map((i) => i.to)).toEqual(['/yonetim/parametreler', '/yonetim/cikis-haklari', '/yonetim/izinler']);
    // Hastane özeti eklendi (kullanıcı isteği, 2026-12-09); Bütçe eklendi (2026-12-10, Dağıtım'ın hemen altı); Çıkışlar eklendi
    // (2026-12-14, en sona); mevcut girişlerin sırası ve varlığı aynı.
    expect(MAIN_NAV.map((i) => i.to)).toEqual(['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/butce', '/senaryolar', '/cikislar']);
  });
  it('her yönetim girişinin rotası var; yalnız-yönetici girişlerin rotası <AdminOnly> ile korunur, diğerleri korunmaz', () => {
    for (const i of MANAGE_NAV) {
      const seg = i.to.split('/').pop()!;
      const m = new RegExp(`path="${seg}" element=\\{(<AdminOnly>)?`).exec(app);
      expect(m, seg).not.toBeNull();
      expect(Boolean(m![1]), seg).toBe(Boolean(i.adminOnly));
    }
  });
  it('ray simgeleri birbirinden farklı', () => {
    const icons = [...MAIN_NAV, ...MANAGE_NAV].map((i) => i.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

describe('mainNav: departman yetkisi (2026-12-11)', () => {
  it('tüm departmanları gören her girişi görür; sınırlı kullanıcıda yalnız Bütçe yok', () => {
    expect(mainNav(true)).toEqual(MAIN_NAV);
    // Çıkışlar (2026-12-14) sınırlı kullanıcıda da var (sunucu taslağı süzer)
    expect(mainNav(false).map((i) => i.to)).toEqual(['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/senaryolar', '/cikislar']);
  });
});
