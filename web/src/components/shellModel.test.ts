import { describe, expect, it } from 'vitest';
import { t } from '../i18n/tr.ts';
import {
  EMPTY_SLOTS, adjustSlot, barHint, carriedSearch, documentTitle, foldTitleBlock, contextParts, contextText, currentScenario, liveSearch, nameMinCh, popScenario, pushScenario, railScrollTarget,
} from './shellModel.ts';
import { MAIN_NAV, MANAGE_NAV } from './Shell.tsx';

describe('antet yuvaları', () => {
  it('sayaç bağlanınca artar, ayrılınca azalır, sıfırın altına inmez', () => {
    let c = adjustSlot(EMPTY_SLOTS, 'scope', 1);
    c = adjustSlot(c, 'scope', 1);
    expect(c).toEqual({ scope: 2, main: 0, actions: 0 });
    c = adjustSlot(adjustSlot(adjustSlot(c, 'scope', -1), 'scope', -1), 'scope', -1);
    expect(c.scope).toBe(0);
    expect(EMPTY_SLOTS).toEqual({ scope: 0, main: 0, actions: 0 });
  });
});

describe('çalışma bağlamı (canlı / senaryo)', () => {
  it('senaryo yoksa canlı yapı yazar', () => {
    expect(contextText(null)).toBe(t('scenarioBar.live'));
    expect(currentScenario([])).toBeNull();
  });
  it('senaryoda ad ve sürümü yazar', () => {
    expect(contextText({ name: 'Ek bina 2027', revision: 3 })).toBe('Senaryo: Ek bina 2027 · Sürüm 3');
  });
  it('parçalar (fix 1, G1): ad önce kısalır, "· Sürüm n" ayrı ve tam kalır; birleşimi metnin aynısı', () => {
    const ref = { name: 'Yeniden yapılanma 2027', revision: 2 };
    const p = contextParts(ref);
    expect(p).toEqual({ name: 'Senaryo: Yeniden yapılanma 2027', revision: '· Sürüm 2' });
    expect(`${p.name} ${p.revision}`).toBe(contextText(ref));
    expect(contextParts(null)).toEqual({ name: t('scenarioBar.live'), revision: null });
  });
  it('yığın: son bağlanan geçerlidir; ayrılan kendi kaydını kaldırır', () => {
    const a = { name: 'A', revision: 1 };
    const b = { name: 'B', revision: 2 };
    let s = pushScenario(pushScenario([], 1, a), 2, b);
    expect(currentScenario(s)).toEqual(b);
    s = popScenario(s, 1);
    expect(currentScenario(s)).toEqual(b);
    s = popScenario(s, 2);
    expect(currentScenario(s)).toBeNull();
  });
});

describe('telefon rayı: etkin öğeyi görünür kaydırma', () => {
  const view = { scrollLeft: 0, clientWidth: 375, scrollWidth: 900 };
  it('öğe solma payı dışında tam görünüyorsa kaydırmaz', () => {
    expect(railScrollTarget(view, { left: 80, width: 70 })).toBeNull();
  });
  it('görünmeyen öğeyi ortalar', () => {
    expect(railScrollTarget(view, { left: 600, width: 80 })).toBe(600 + 40 - 375 / 2);
  });
  it('sağdaki solma payının altında kalan öğe de görünmüyor sayılır', () => {
    expect(railScrollTarget(view, { left: 320, width: 40 })).not.toBeNull();
  });
  it('sınırları aşmaz', () => {
    expect(railScrollTarget(view, { left: 860, width: 40 })).toBe(900 - 375);
    expect(railScrollTarget({ scrollLeft: 400, clientWidth: 375, scrollWidth: 900 }, { left: 10, width: 60 })).toBe(0);
  });
  it('taşma yoksa (masaüstü dikey ray) hiçbir şey yapmaz', () => {
    expect(railScrollTarget({ scrollLeft: 0, clientWidth: 88, scrollWidth: 88 }, { left: 0, width: 88 })).toBeNull();
  });
});

describe('ray: şema ↔ liste bağlam taşıma', () => {
  it('şema ile liste arasında senaryo ve filtre taşınır', () => {
    expect(carriedSearch('/liste', '/sema', '?senaryo=s1&birim=u1')).toBe('?senaryo=s1&birim=u1');
    expect(carriedSearch('/sema', '/liste', '?departman=d1')).toBe('?departman=d1');
  });
  it('diğer ekranlara ya da diğer ekranlardan taşınmaz', () => {
    expect(carriedSearch('/senaryolar', '/sema', '?senaryo=s1')).toBe('');
    expect(carriedSearch('/liste', '/senaryolar/karsilastir', '?a=canli&b=s1')).toBe('');
  });
  it('Hastaneler ↔ Hastane özeti arasında açık senaryo taşınır; şema/liste ile karışmaz', () => {
    expect(carriedSearch('/hastane-ozeti', '/hastaneler', '?senaryo=s1')).toBe('?senaryo=s1');
    expect(carriedSearch('/hastaneler', '/hastane-ozeti', '?senaryo=s1')).toBe('?senaryo=s1');
    expect(carriedSearch('/sema', '/hastane-ozeti', '?senaryo=s1')).toBe('');
    expect(carriedSearch('/hastane-ozeti', '/liste', '?senaryo=s1')).toBe('');
  });
});

describe('senaryodan çıkış ve aynı ekrana ray bağlantısı (Task 12 düzeltme 1)', () => {
  it('aynı ekranın ray bağlantısı bağlamı korur (senaryoda "Şema"ya basmak senaryodan çıkarmaz)', () => {
    expect(carriedSearch('/sema', '/sema', '?senaryo=s1&birim=u1')).toBe('?senaryo=s1&birim=u1');
    expect(carriedSearch('/liste', '/liste', '?senaryo=s1')).toBe('?senaryo=s1');
  });
  it('"Canlıya dön" yalnız senaryoyu düşürür, filtre kalır', () => {
    expect(liveSearch('?senaryo=s1&birim=u1&q=ay%C5%9Fe')).toBe('?birim=u1&q=ay%C5%9Fe');
    expect(liveSearch('?senaryo=s1')).toBe('');
    expect(liveSearch('')).toBe('');
  });
});

describe('antet katlama (≥1025; tur 3, F2)', () => {
  const base = { wide: true, hint: true, barRight: 1025 };
  it('tek satır sığarsa katlanmaz', () => {
    expect(foldTitleBlock({ ...base, contentRight: 1025 })).toBe(false);
    expect(foldTitleBlock({ ...base, contentRight: 1000 })).toBe(false);
  });
  it('alt piksel yuvarlaması katlatmaz (0,5 px pay)', () => {
    expect(foldTitleBlock({ ...base, contentRight: 1025.4 })).toBe(false);
  });
  it('oturum hücresi antedin dışına taşarsa ipucu ikinci satıra iner', () => {
    expect(foldTitleBlock({ ...base, contentRight: 1098 })).toBe(true);
    expect(foldTitleBlock({ ...base, contentRight: 1026 })).toBe(true);
  });
  it('ekranın kendi içeriği varsa (ipucu yok) katlanmaz: o hücre kendisi daralır', () => {
    expect(foldTitleBlock({ ...base, hint: false, contentRight: 1098 })).toBe(false);
  });
  it('≤1024 CSS ile hep iki satır; ölçüm karışmaz', () => {
    expect(foldTitleBlock({ ...base, wide: false, contentRight: 1098 })).toBe(false);
  });
});

describe('scenarioHintKey: antet ipucu senaryo durumuna göre (Task 14 fix 2 D)', () => {
  it('canlı, taslak, onaylı, arşivlenmiş', async () => {
    const { scenarioHintKey } = await import('./shellModel.ts');
    expect(scenarioHintKey(null)).toBe('scenarioBar.liveHint');
    expect(scenarioHintKey({ name: 'a', revision: 1 })).toBe('scenarioBar.scenarioHint');
    expect(scenarioHintKey({ name: 'a', revision: 1, status: 'draft' })).toBe('scenarioBar.scenarioHint');
    expect(scenarioHintKey({ name: 'a', revision: 1, status: 'approved' })).toBe('scenarioBar.approvedHint');
    expect(scenarioHintKey({ name: 'a', revision: 1, status: 'archived' })).toBe('scenarioBar.archivedHint');
    expect(t('scenarioBar.archivedHint')).not.toMatch(/onaylanınca/);
  });
});

describe('antet ipucu yönetim ekranlarında ekrana uygun (canlıya kaydeden ekranda "senaryoda denenir" demez)', () => {
  it('maliyet ekranlarında bağlam ipucu değişmez', () => {
    expect(barHint('/sema', null, true)).toBe(t('scenarioBar.liveHint'));
    expect(barHint('/liste', { name: 'A', revision: 1, status: 'draft' }, false)).toBe(t('scenarioBar.scenarioHint'));
  });
  it('Parametreler: yöneticiye kaydın sonucu, kullanıcıya hesap bağı', () => {
    expect(barHint('/yonetim/parametreler', null, true)).toBe('Kaydedince tüm maliyet ekranları yeniden hesaplanır.');
    expect(barHint('/yonetim/parametreler', null, false)).toBe('Maliyetler her yılın kendi parametreleriyle hesaplanır.');
  });
  it('Kullanıcılar, Denetim, Ayarlar: ekrana özgü; İçe aktar ve yalnız-yönetici durumu boş (hücre yapısı korunur)', () => {
    // Metin güncellendi (departman yetkisi, 2026-12-11): kullanıcı artık her şeyi değil, yetkili olduğu departmanları görür.
    expect(barHint('/yonetim/kullanicilar', null, true)).toBe('Yönetici değiştirir; kullanıcı yetkili olduğu departmanları görür, hiçbir şeyi değiştiremez.');
    // tur 2 S1: antet ipucu sayfa girişini (users.lead) tekrar etmez
    expect(t('users.lead')).not.toContain(barHint('/yonetim/kullanicilar', null, true).replace(/\.$/, ''));
    expect(barHint('/yonetim/kullanicilar', null, true)).not.toMatch(/Microsoft/);
    expect(barHint('/yonetim/denetim', null, true)).toBe('Kayıtlar salt okunur; ücret ve maliyet değeri içermez.');
    expect(barHint('/yonetim/ayarlar', null, true)).toBe('Saklama işi uygulama açılışında ve günde bir kez çalışır.');
    expect(barHint('/yonetim/yedekleme', null, true)).toBe('Yedek dosyası şifrelidir; yalnız bu sunucunun anahtarıyla açılır.');
    expect(barHint('/yonetim/yedekleme', null, false)).toBe('');
    expect(barHint('/yonetim/ice-aktar', null, true)).toBe('');
    expect(barHint('/yonetim/kullanicilar', null, false)).toBe('');
    expect(barHint('/yonetim/denetim/', null, true)).toBe('Kayıtlar salt okunur; ücret ve maliyet değeri içermez.');
  });
});

// Task 17 fix round 2 Z5: geniş antette senaryo adı, ön ek ("Senaryo: ") dışında en az 12 karakteri ve "…" payı görünecek
// genişlikten (ch) aşağı kısalmaz; kısa ad kendi uzunluğunda kalır (boş alan bırakmaz).
describe('nameMinCh', () => {
  const prefix = t('scenarioBar.scenarioName', { name: '' }).length;
  it('uzun adda ön ek + 12 karakter + "…" payı', () => {
    const name = t('scenarioBar.scenarioName', { name: 'Envanter salt okunur' });
    expect(nameMinCh(name)).toBeGreaterThanOrEqual(prefix + 12 + 2);
    expect(nameMinCh(name)).toBeLessThan(name.length);
  });
  it('kısa ad kendi uzunluğunda', () => {
    const name = t('scenarioBar.scenarioName', { name: 'Kısa' });
    expect(nameMinCh(name)).toBe(name.length);
  });
});

// Final fix wave F-B3: her ekranın belge başlığı kendi adını taşır; metinler tr.ts'ten.
describe('documentTitle', () => {
  it('ekran adı · uygulama adı; senaryo açıkken senaryo adı; bilinmeyen adres "Sayfa bulunamadı"', () => {
    expect(documentTitle('/sema', null)).toBe('Şema · Organizasyon şeması');
    expect(documentTitle('/liste/', null)).toBe('Liste · Organizasyon şeması');
    expect(documentTitle('/senaryolar/karsilastir', null)).toBe('Senaryo karşılaştırma · Organizasyon şeması');
    expect(documentTitle('/yonetim/ice-aktar', null)).toBe('İçe aktar · Organizasyon şeması');
    expect(documentTitle('/yonetim/yedekleme', null)).toBe('Yedekleme · Organizasyon şeması');
    expect(documentTitle('/yok', null)).toBe('Sayfa bulunamadı · Organizasyon şeması');
    expect(documentTitle('/hastaneler', { name: 'Plan A', revision: 3 })).toBe('Hastaneler · Senaryo: Plan A · Organizasyon şeması');
  });
  it('hastane özeti sayfasının başlığı', () => {
    expect(documentTitle('/hastane-ozeti', null)).toBe('Hastane özeti · Organizasyon şeması');
  });
  it('her ray girişinin bir başlığı var (yeni ekran "Sayfa bulunamadı" kalmaz; çıkış hakları 2026-12-15)', () => {
    expect(documentTitle('/yonetim/cikis-haklari', null)).toBe('Çıkış hakları · Organizasyon şeması');
    for (const i of [...MAIN_NAV, ...MANAGE_NAV]) expect(documentTitle(i.to, null), i.to).not.toMatch(/^Sayfa bulunamadı/);
  });
});

// Bütçe yönetimi (2026-12-10, Task 8): yeni ekranın başlığı ve antet ipucu; senaryo açıkken de bütçeye özgü.
describe('bütçe ekranı', () => {
  it('belge başlığı ve antet ipucu', () => {
    expect(documentTitle('/butce', null)).toBe('Bütçe · Organizasyon şeması');
    expect(documentTitle('/butce/', null)).toBe('Bütçe · Organizasyon şeması');
    expect(barHint('/butce', null, true)).toBe('Bütçe canlı kadroyu kullanır; senaryolar bütçeye yansımaz.');
    expect(barHint('/butce', { name: 'A', revision: 1, status: 'draft' }, false)).toBe(t('budget.barHint'));
  });
  it('bütçe ekranı bağlam taşımaz (süzgeç diğer ekranlara sızmaz)', () => {
    expect(carriedSearch('/butce', '/sema', '?senaryo=1')).toBe('');
    expect(carriedSearch('/sema', '/butce', '?sekme=opex')).toBe('');
  });
});
