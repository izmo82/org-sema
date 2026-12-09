# Tam ekran çalışma (kısa tasarım, 2026-12-09)

## Amaç

Kullanıcının isteği: "tüm çalışma alanlarına tam ekran çalıştırma opsiyonu ekle, gereksiz tüm alanları gizlesin".
Çalışma ekranında tablo, şema ya da pano için olabildiğince yer açmak. Kullanıcı kararı: senaryo komutları tam
ekranda görünür kalır (seçenek A); var olan düğmeler yerinde kalır, gerisi gizlenir (yol 1).

## Kapsam

- Çalışma ekranları: Şema, Liste, Hastane özeti, Hastaneler, Dağıtım.
- Kapsam dışı: Senaryolar, Karşılaştır, Yönetim ekranları, giriş. Bu ekranlarda tam ekran düğmesi yoktur, açık bir
  tam ekran onlara uygulanmaz.
- Hedef dışı: yeni bir iş işlevi yok. Hiçbir düğme, giriş ya da akış kaldırılmaz (sıfır gerileme). Tam ekran
  isteğe bağlı bir görünümdür; gizlenen her şey "Tam ekrandan çık" ile tek dokunuşta geri gelir.
- Her iki rol (`admin`, `user`) için aynı.

## Yaklaşımlar

1. **Seçilen:** var olan öğeler yerinde kalır. Ortak bir düzen (kabukta tek öznitelik + CSS) gereksiz alanları gizler;
   ekranın kendi komut satırı ve düğmeleri ince, yapışkan bir şeritte toplanır. Onay penceresi ve değişiklik listesi
   bugünkü öğelerdir, davranış değişmez. En az kod, en düşük gerileme riski.
2. **Reddedildi:** ortak yeni yüzen çubuk, Değişiklikler ve Onayla'yı kendisi çizer. Onay penceresi ve değişiklik
   listesi beş sayfanın içinde yaşadığı için hepsinin dışarı taşınması gerekir; büyük yeniden düzenleme, yüksek risk.

## Davranış

**Giriş ve çıkış**
- Çalışma ekranlarında üst şeridin sağında, Oturum hücresinin solunda "Tam ekran" düğmesi.
- Tam ekranda aynı yerde değil, kalan şeridin sağ ucunda "Tam ekrandan çık".
- Esc tam ekrandan çıkar. Ancak açık bir pencere varken, odak bir giriş alanındayken ya da Esc'i başka bir öğe
  zaten kullandıysa (ör. yüzde taslağını geri alma) çıkmaz.
- Destekleyen tarayıcıda (bilgisayar, iPad) tarayıcının kendi tam ekranı da açılır, adres çubuğu ve sekmeler gizlenir.
  Desteklemiyorsa (iPhone Safari) ya da tarayıcı reddederse yalnız uygulama içi gizleme olur, hata gösterilmez.
- Tarayıcı tam ekranından kendi yoluyla çıkılırsa (Esc, F11) uygulama içi tam ekran da kapanır. *Benim kararım.*

**Gizlenenler**
- Sol menü (telefonda üst menü çubuğu).
- Üst şeritte: Çalışma bağlamı, Kapsam ve Oturum hücreleri, ipucu metni.
- Parametre uyarısı ("2026 bordro parametreleri henüz doğrulanmadı…").
- Sayfa başlığı ve senaryo seçici satırı (senaryo seçimi, Yeni senaryo, ücret artışı, Artışlı görünüm,
  "Canlıya dön", "Hastane özeti" / "Hastane kadroları" bağlantıları). Bunlar için tam ekrandan çıkılır.

**Kalanlar**
- Ekranın üst şerit düğmeleri (ör. Hastaneler'de "Tümünü daralt", "Hastane ekle"; şema ve listenin kendi düğmeleri).
- Senaryo komut satırı: Değişiklikler, Arşivle, Onayla, telefonda "Düzenle" menüsü.
- Maliyet farkı kutusu (canlı → senaryo yıllık maliyet ve kişi sayısı). İşin sonucu olduğu için kalır. *Benim kararım.*
- Ekranın süzgeçleri ve araçları (süzgeç çubuğu, şema yakınlaştırma vb.).
- Şeridin solunda küçük bir etiket: "Canlı yapı" ya da "Senaryo: <ad>". Canlıda mı senaryoda mı çalışıldığı
  her an görünür kalsın. *Benim kararım.*

**Hatırlama**
- Tam ekran açıkken başka bir çalışma ekranına geçilirse açık kalır. Kapsam dışı bir ekrana geçilince orada normal
  görünüm, çalışma ekranına dönülünce yine tam ekran.
- Tercih tarayıcıda (`localStorage`, yalnız açık/kapalı; maaş ya da maliyet bilgisi değil) tutulur, sayfa yenilenince
  uygulama içi tam ekran geri gelir. Tarayıcının kendi tam ekranı yenilemede geri gelmez (tarayıcı kullanıcı
  dokunuşu ister). *Benim kararım.*

**Diğer kurallar**
- Tüm metin `web/src/i18n/tr.ts` sözlüğünden.
- `prefers-reduced-motion: reduce` iken geçiş anlık.
- Telefonda (375) şerit sığmazsa iki satıra kırılır. Tablette (768) tam ekran ve tek satır.
- Ayrılma uyarısı, onay ve değişiklik listesi gibi var olan akışlar tam ekranda da aynı çalışır.

## Doğrulama

- E2e, her çalışma ekranında: tam ekrana gir; gizlenenler görünmez, kalanlar görünür ve çalışır; çık; her şey geri.
  Ayrıca Esc ile çıkış, Esc'in yüzde taslağını geri alırken tam ekrandan çıkmaması, yenilemede hatırlanma, `user` rolü.
- Axe, tam ekranda temiz.
- Envanter görüntüleri 1280/768/375; önce/sonra işlev envanteri `docs/IMPLEMENTATION_STATUS.md` içinde.
- Var olan testler değiştirilmeden geçer.

## Uygulayıcıya bırakılanlar

Şeridin tam CSS'i, düğme simgesi, tarayıcı tam ekranı için yardımcı işlevin yeri.
