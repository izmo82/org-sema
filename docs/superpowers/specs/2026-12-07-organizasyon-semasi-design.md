# Organizasyon Şeması ve Kadro Maliyeti — Tasarım

Tarih: 2026-12-07 · Durum: kullanıcı onayı bekliyor

## 1. Amaç ve neden

Bir hastane grubunda yöneticinin şunları tek yerden görmesi:
hangi departman, hangi birim, hangi personel; kim kime bağlı; hangi hastanede çalışıyor; kuruma maliyeti ne.
Ve asıl soru: **bir değişiklik olursa (taşıma, ekleme, maaş artışı) maliyet nasıl değişir?**
Bu yüzden değişiklikler önce bir **senaryoda** denenir, canlı yapı ile karşılaştırılır, onaylanınca canlıya geçer.

Kullanıcının istediği kalite çıtası: profesyonel UI tasarımcısı + usta geliştirici işi. Özellikle animasyon ve sürükle-bırak hareketi çok iyi olmalı. "AI slop" ya da öğrenci işi görünümü başarısızlık sayılır.

## 2. Hedefler

1. **Organizasyon şeması (ilk ekran).** Departman → Birim → Personel ağacı; kişiden kişiye "kime bağlı" çizgileri.
   - Departman üzerine gelince açılan kart: departmanın yaptığı iş (metin), hizmet verdiği hastaneler (efordan türetilir, % ile), kişi sayısı, aylık ve yıllık maliyet.
   - Birim için aynı kart.
   - Kişi kartı: fotoğraf (yoksa baş harf rozeti), ad soyad, görev. Üzerine gelince: görev, işveren maliyeti (aylık/yıllık), işe başlama tarihi ve kıdem, kadro hastanesi, efor dağılımı.
   - 5–10 kişide tamamı ekrana sığar. ~200 kişide anlamsal yakınlaştırma: uzakta departman kutuları, yaklaştıkça birimler, sonra kişi kartları. Dal aç/kapa, mini harita, "kişiye git" araması, ekrana sığdır.
2. **Sürükle-bırak (yalnız senaryoda, yalnız admin).** Kişiyi başka birime ya da başka yöneticinin altına; birimi başka departmana; yeni kişi/birim ekleme. Her işlemden sonra tüm özetler ve maliyetler anında yeniden hesaplanır.
3. **Filtre.** Departman, birim, hastane bazlı filtre. Sonuç hem şemada (eşleşmeyenler soluklaşır) hem liste görünümünde (tablo, toplamlar) gösterilir.
4. **Hastane kadro ekranı.** Şema yok. Hastane başına sütun/bölüm: o hastanenin kadrosundaki kişiler, departman/birim gruplu, kişi ve grup maliyetleri, hastane toplamı. Senaryoda kişi ya da birim başka hastaneye sürüklenebilir; maliyetler anında değişir.
5. **Efor dağılımı.** Her personel için hastane başına iş gücü yüzdesi (toplam %100). Buradan: her hastanenin efor-ağırlıklı maliyeti; her departman/birimin hangi hastanelere hizmet verdiği.
6. **Maliyet dağıtıcı.** Bir hastane "dağıtıcı" olarak işaretlenebilir. Tek tıkla: o hastanenin kadrosundaki maliyet (tümü ya da seçilen departman, ör. BT) kişilerin eforuna göre diğer hastanelere dağıtılır. Çıktı: kaynak hastane → hedef hastane matrisi, departman/birim kırılımlı, Excel'e aktarılabilir. Kayıtlara yazmaz; hesaplanan bir rapordur.
7. **İşveren maliyeti.** Net aylık ücret girilir; işveren maliyeti 12 maaş üzerinden, ay ay kümülatif vergi ile hesaplanır (bkz. §6).
8. **Yıllık artış.** Artış oranı (%) girilir; sonuç yeni net üzerinden yeniden hesaplanır (doğrusal çarpma değil, vergi dilimi etkisi dahil). Senaryonun parametresidir; canlı ekranda da "artışlı görünüm" anahtarı vardır.
9. **Senaryolar.** Açık, karşılaştırılabilir, onaylanabilir (§5).
10. **Excel içe aktarma.** Şablon indir → doldur → yükle → satır satır hata raporu → önizleme → içe al (§7).
11. **Cloud, SDLC, güvenli yazılım, KVKK** (§8, §9).

## 3. Hedef dışı (bu teslimde yok)

- İK/bordro sisteminden otomatik eşitleme (sonraki aşama).
- Bordro üretimi, puantaj, izin, performans.
- Çok kiracılı (çok şirketli) yapı. Tek kurum (bir hastane grubu) için.
- Yan haklar (yemek, servis, prim) maliyete katılmaz.
- iOS/mobil uygulama. Web arayüzü tablet genişliğinde kullanılabilir olmalı; telefon için yalnız okuma düzeyinde düzgün görünüm.
- İngilizce arayüz. Metinler tek bir sözlük dosyasında tutulur (ileride çeviri eklenebilsin), ama bu teslimde yalnız Türkçe.

## 4. Anti-hedefler (çalışsa bile başarısızlık sayılır)

- Hazır şablon görünümü, mor gradyan, kart-ızgara SaaS kalıbı, rastgele emoji ikonlar.
- Sürüklerken titreyen, sıçrayan ya da bırakınca anında "ışınlanan" kartlar; animasyonsuz yeniden düzen.
- 200 kişide takılan (60 fps'nin belirgin altında) şema.
- Maliyetin sessizce yanlış hesaplanması (ör. net × 12 × sabit katsayı).
- Senaryodaki değişikliğin canlı veriye sızması.
- Maaş verisinin log'a, URL'ye, hata mesajına ya da istemci önbelleğine (localStorage) düşmesi.
- Mila dışında yapay zekâ ile üretilmiş kadın görseli (kullanıcı kuralı). Örnek veride yüz fotoğrafı yok; baş harf rozeti kullanılır.

## 5. Alan modeli ve senaryo mantığı

### Varlıklar
- **Hastane**: ad, kısa kod, `dagitici` bayrağı, sıra.
- **Departman**: ad, açıklama ("ne iş yapar"), renk aksanı, sorumlu kişi (opsiyonel). Departmanlar merkezidir; tek bir hastaneye ait değildir.
- **Birim**: departmana bağlı; ad, açıklama, sorumlu kişi (opsiyonel). Birim içinde alt birim yok (iki seviye yeterli; gerekirse sonraki aşama).
- **Personel**: sicil no, ad, soyad, görev unvanı, çalışma tipi (§6), özel durum etiketi, fotoğraf (opsiyonel), birim, yönetici (personel; opsiyonel), kadro hastanesi, işe başlama tarihi, ücret değeri (tipe göre net, brüt ya da doğrudan aylık maliyet), SGK teşvik durumu (kişi bazında: 5 puan indirim var/yok; varsayılan kurum ayarından gelir), aktif/ayrıldı.
- **Efor**: (personel, hastane, yüzde). Kişi başına toplam tam olarak %100. Varsayılan: kadro hastanesine %100.
- **Bordro parametreleri**: yıla göre (bkz. §6).
- **Kullanıcı**: Entra kimliği (tid+oid), e-posta, ad, rol (admin | kullanici), aktif.
- **Denetim kaydı**: kim, ne zaman, ne yaptı, önce/sonra (maaş değerleri denetim kaydında maskelenmez ama denetim kaydını yalnız admin görür).

### "Kime bağlı" kuralları
- Yönetici bağı kişiden kişiyedir; döngü yasak (sunucuda doğrulanır).
- Kişi başka birimdeki bir yöneticiye bağlı olabilir (matris yapı gerçek hayatta var). Şemada kişi kendi biriminin altında çizilir; birim dışı yönetici bağı ince kesikli çizgi ile gösterilir.
- Birimin "sorumlu"su birim kutusunun başında gösterilir.

### Senaryo
- Senaryo = canlı yapının **sürüm numarası** + sıralı **değişiklik listesi** (işlem günlüğü). Kopya veri tutulmaz; senaryo görünümü = canlı + işlemler, istemcide ve sunucuda aynı saf fonksiyonla hesaplanır.
- İşlem türleri: kişi taşı (birim/yönetici), kişi ekle, kişi çıkar (ayrılış), birim taşı (departman), birim ekle/çıkar, departman ekle, kadro hastanesi değiştir (kişi ya da birimin tüm kişileri), efor değiştir, net ücret değiştir.
- Senaryo parametresi: yıllık artış oranı (%) ve hangi bordro yılının parametreleri.
- Fark şeridi: toplam yıllık maliyet canlı → senaryo; hastane ve departman bazında fark; kişi sayısı farkı.
- Değişiklik listesi: her işlem tek satır, tek tek geri alınabilir (listeden çıkarma).
- İki senaryo yan yana karşılaştırılabilir (özet tablo düzeyinde; iki şema yan yana çizilmez).
- Durumlar: taslak → onaylandı (canlıya uygulandı) | arşiv.
- **Onayda çakışma**: senaryo açıldığından beri canlı değiştiyse, her işlem canlının güncel haline karşı yeniden doğrulanır (ör. taşınan kişi ayrılmış, hedef birim silinmiş). Çakışan işlemler listelenir; admin onları çıkarmadan onay yapılamaz. Onay tek veritabanı işleminde uygulanır ve denetime yazılır.
- Kullanıcı (rol) senaryoları görür ve karşılaştırır; oluşturamaz ve değiştiremez.

## 6. Maliyet hesabı

- Girdi: kişinin aylık **net** ücreti, bordro yılı parametreleri, teşvik durumu, (senaryoda) artış oranı.
- Her ay (1..12) için, o aya kadarki kümülatif gelir vergisi matrahı dikkate alınarak, neti veren **brüt** ikili arama ile bulunur. Hesaplanan kalemler:
  - SGK işçi payı ve işsizlik işçi payı (SGK prim tavanı uygulanır),
  - gelir vergisi matrahı = brüt − işçi SGK − işçi işsizlik; kümülatif dilimlerle gelir vergisi,
  - asgari ücret gelir vergisi ve damga vergisi istisnası,
  - damga vergisi,
  - işveren SGK payı (teşvikli ya da teşviksiz oran) ve işveren işsizlik payı (tavanlı).
- Aylık işveren maliyeti = brüt + işveren SGK + işveren işsizlik. **Yıllık maliyet = 12 ayın toplamı.** Ekranlarda "yıllık" ve "aylık ortalama (yıllık / 12)" gösterilir.
- Parametreler (oranlar, dilimler, asgari ücret, tavan çarpanı, damga oranı) **koda gömülmez**; yıl başına bir parametre kaydıdır ve admin tarafından düzenlenir. İlk kayıt resmî kaynaklardan (GİB, SGK) alınan değerlerle, kaynak bağlantısıyla doldurulur ve ekranda "doğrulandı / doğrulanmadı" etiketi taşır.
- Yıllık artış: yeni net = net × (1 + oran); maliyet yeni net ile baştan hesaplanır.
- Efor-ağırlıklı hastane maliyeti = Σ kişi yıllık maliyeti × efor yüzdesi.
- **Çalışma/ücret tipleri (kullanıcı onayı, 2026-12-07):**
  1. *Net bordrolu* (varsayılan): yukarıdaki netten brüte hesap.
  2. *Emekli çalışan (SGDP)*: netten brüte hesap; işçi ve işveren SGK kalemleri yerine SGDP oranları (parametre kaydında), işsizlik primi yok.
  3. *Brüt sözleşmeli*: brüt girilir, netten brüte arama yapılmaz; işveren kalemleri brütten hesaplanır.
  4. *Doğrudan maliyet* (fatura ile çalışan hekim, hizmet alımı): aylık maliyet doğrudan girilir; yıllık = × 12; vergi/SGK hesabı yok.
  - Yarı zamanlı ve engelli indirimli kişiler 1 ya da 3 ile girilir; kişide "özel durum" etiketi tutulur ve kartta "maliyet yaklaşık" uyarısı görünür.
  - Yıllık artış 1 ve 2'de nete, 3'te brüte, 4'te aylık maliyete uygulanır.
- Hesap motoru saf bir modüldür (`packages/cost`), istemci ve sunucu aynı kodu kullanır. Bilinen örnek bordrolarla (elle doğrulanmış) birim testleri vardır.
- Para hesapları kuruş cinsinden tamsayı ile yapılır; gösterim `tr-TR` biçiminde (₺, binlik nokta).

## 7. Excel içe aktarma

- Şablon (.xlsx): Hastaneler, Departmanlar, Birimler, Personel, Efor sayfaları. Personel sayfasında yönetici, personel numarası (kurum içi sicil, TC kimlik değil) ile belirtilir.
- Yükleme: yalnız admin; en fazla 5 MB; yalnız .xlsx; makro/dış bağlantı/formül değerlendirmesi yapılmaz (hücre değerleri okunur).
- Doğrulama: zorunlu alanlar, tarih ve sayı biçimi, efor toplamı %100, yönetici döngüsü, bilinmeyen birim/hastane, yinelenen sicil. Satır ve sütun bazlı hata raporu ekranda ve indirilebilir.
- Önizleme: eklenecek / güncellenecek / değişmeyecek sayıları; onaylanınca tek işlemde uygulanır, denetime yazılır.
- İlk içe aktarma canlıya yazar. Sonraki içe aktarmalar da canlıya yazar ama sicil eşleşmesiyle günceller (silme yapmaz; dosyada olmayan kişi "listede yok" diye raporlanır, admin isterse ayrılış işaretler).
- Dışa aktarmada (Excel) hücre başındaki `= + - @` karakterleri etkisizleştirilir (formül enjeksiyonu).

## 8. Güvenlik, SDLC, cloud

Önceki projelerdeki (intranet, video portalı) yapı ve kararlar kullanılır.

- **Yığın**: Node 22 + TypeScript, Fastify API, PostgreSQL, Vite + React SPA, Zod doğrulama, Vitest. pnpm monorepo: `apps/api`, `apps/web`, `packages/cost` (hesap motoru), `packages/domain` (senaryo uygulama, doğrulama), `infra/azure` (Bicep).
- **Cloud (Azure, AB bölgesi)**: Container Apps (API), Static Web Apps ya da Front Door + Blob (SPA), PostgreSQL Flexible Server, Blob Storage (fotoğraflar, özel kapsayıcı, kısa ömürlü SAS), Key Vault, Application Insights (PII'siz log). Bicep yazılır; abonelik olmadığı için dağıtım yapılmaz ve "dağıtıldı" denmez.
- **Kimlik**: Entra ID OIDC (authorization code + PKCE, dizine özgü uç, tid+oid bağı). Giriş yalnız adminin eklediği kullanıcılara açıktır. Geliştirmede yalnız `NODE_ENV=development` iken çalışan yerel giriş.
- **Oturum**: sunucu tarafı oturum, `HttpOnly; Secure; SameSite=Lax` çerez, boşta 30 dk zaman aşımı, CSRF koruması (çift gönderim belirteci ya da Origin kontrolü).
- **Yetki**: her uçta sunucu tarafı rol denetimi; menü gizlemek güvenlik sayılmaz.
- **Uygulama güvenliği**: OWASP ASVS 4 düzey 2 hedef. Sıkı CSP (inline script yok), HSTS, istek boyutu ve hız sınırı, tüm girdiler Zod ile, parametreli SQL, hata yanıtlarında iç ayrıntı yok, bağımlılık denetimi (`pnpm audit`), SAST (Semgrep), sır tarama (gitleaks).
- **SDLC belgeleri**: tehdit modeli (STRIDE), karar kayıtları (ADR), izlenebilirlik (gereksinim → test), test stratejisi, sürüm notları, çalışma kılavuzları.
- **Testler**: hesap motoru birim testleri, senaryo uygulama/çakışma testleri, API yetki testleri (kullanıcı rolü yazamaz), içe aktarma doğrulama testleri, uçtan uca tarayıcı akışı (Playwright): şema hover kartları, senaryoda sürükle-bırak, fark şeridi, hastane ekranında taşıma, dağıtıcı raporu, içe aktarma.

## 9. KVKK

- Veri sorumlusu: kurum. Uygulama, verinin işlendiği araçtır.
- İşlenen veri: ad soyad, unvan, birim, yönetici, kadro hastanesi, işe başlama tarihi, net ücret ve türetilen maliyet, fotoğraf (opsiyonel). **TC kimlik no, doğum tarihi, adres, telefon, sağlık verisi işlenmez.**
- Erişim: yalnız adminin eklediği kişiler. İki rol (admin, kullanıcı) maaş dahil her şeyi görür; bu yüzden erişim listesi dar tutulmalı (KVKK belgesinde açıkça yazılır).
- Denetim: giriş, maaş içeren dışa aktarma, içe aktarma, senaryo onayı, kullanıcı/rol değişikliği, parametre değişikliği denetim kaydına yazılır.
- Şifreleme: aktarımda TLS; veritabanında depolama şifrelemesi (Azure varsayılanı) + net ücret sütunu için uygulama düzeyinde şifreleme (AES-256-GCM, anahtar Key Vault'ta).
- İstemci: maaş verisi localStorage/IndexedDB'ye yazılmaz; API yanıtları `Cache-Control: no-store`.
- Silme/ayrılış: ayrılan personel pasifleşir; kurumun belirlediği süreden sonra kişisel alanları silinir (süre ayarlanabilir, varsayılan kapalı; kurum kararı). Kişinin verisini dışa aktarma (m.11) admin ekranından.
- Fotoğraf: yalnız admin yükler; yükleme ekranında "kişinin aydınlatılmış olması gerekir" notu. EXIF silinir, yeniden boyutlandırılır.
- KVKK teknik belgesi (`docs/KVKK.md`): işlenen veriler, alt işleyenler (Azure AB bölgesi, Türkiye dışı aktarım notu), saklama, başvuru akışı. Hukuki metinler avukat onayı gerektirir; belge bunu belirtir.

## 10. Tasarım dili ve hareket

- Referans: Athelys (Koç Healthcare) çözümler sayfası. Alınan: açık zemin + koyu mürekkep, bordo vurgu, büyük kalın başlıklar, ferah boşluk, sakin kurumsal ton. Alınmayan: logo, marka adı, fotoğraflar.
- Hareket ilkeleri: yay (spring) tabanlı geçişler; yeniden düzende kartlar ve bağlantı çizgileri birlikte akar (FLIP); sürüklenen kart hafif yükselir, gölgesi büyür, hız yönüne göre hafif eğilir; geçerli bırakma hedefleri belirginleşir, geçersizler soluklaşır; bırakınca kart yerine "oturur"; maliyet rakamları sayarak değişir. `prefers-reduced-motion` açıkken hareket kısalır/kalkar.
- Erişilebilirlik: WCAG 2.2 AA; klavye ile sürükle-bırak (seç, ok tuşlarıyla hedef, Enter bırak), ekran okuyucu duyuruları.

## 11. Yaklaşımlar (şema çizimi)

1. **Kendi şema bileşenimiz (seçilen).** Yerleşim hesabı d3-hierarchy, çizim ve hareket bizim (React + Motion), sürükle-bırak dnd-kit (klavye desteği). Hareket kalitesi tamamen bizde; en çok emek bu yolda.
2. React Flow: kaydırma/yakınlaştırma/mini harita hazır; ama sürükleme serbest konumlandırmadır, "yöneticinin altına bırak" ve yeniden düzen animasyonu yine özel kod; görünüm kalıba yakın.
3. Hazır org chart bileşeni (d3-org-chart, OrgChart JS): en hızlı; kalıp görünüm, sınırlı hareket, ticari olanda lisans. Kalite çıtasına aykırı.

Kullanıcı 1'i seçti.

## 12. Kullanıcının verdiği kararlar

- Değişiklikler senaryo olarak yapılır, onayla canlıya geçer.
- İki rol: admin (her şey) ve kullanıcı (her şeyi görür, maaş dahil; değiştiremez).
- Veri ilk olarak Excel içe aktarma ile gelir.
- Şema kendi bileşenimizle (yaklaşım 1).
- Net ücretten 12 maaş üzerinden işveren maliyeti; yıllık artış alanı.

## 12a. İnceleme sonrası netleşenler

Kullanıcının sözünden:
- **Ölçek:** kullanıcı "200 kişi civarı ya da 5–10 kişi" dedi. Hedef: en fazla ~500 kişide akıcı (DOM + Motion yeterli). Binlerce kişilik tüm hastane kadrosu bu teslimin kapsamı dışında.
- **Yıllık maliyet her zaman 12 ay** (kullanıcı: "12 maaş üzerinden"). Yıl ortasında başlayan ya da senaryoda eklenen kişi de 12 aylık tam yıl maliyetiyle hesaplanır (yıllık koşu hızı). Ekranlarda "yıllık maliyet (12 ay)" diye adlandırılır.

Yapanın kararı (Claude'un; kullanıcı itiraz edebilir):
- **Hiyerarşi:** En üstte bir kök düğüm var (ör. "Genel Müdürlük"). Departman müdürü gibi bir kişi doğrudan departmana bağlı olabilir; birime üye olmak zorunda değildir. Birim/departman sorumlusu o birimin üyesi olmak zorunda değildir. Birim içinde kişiler yönetici bağlarına göre ağaç olarak dizilir; birim dışı yöneticiye bağlı kişi kendi biriminde, kesikli çizgiyle gösterilir.
- **Bırakma hedefleri:** Kişi bir birime (birimin kök kişisi olur), departmana ya da bir kişinin üzerine (o kişiye bağlanır, birimi de onun birimi olur) bırakılabilir. Birim yalnız departmana bırakılabilir.
- **Doğrudan düzeltme:** Admin, senaryo açmadan kayıt düzeltmesi yapabilir: ad, unvan, fotoğraf, işe başlama tarihi, yeni işe giriş, ayrılış. Bu işlemler denetime yazılır. Yapı değişiklikleri (taşıma, birim/departman ekleme), ücret ve efor değişiklikleri yalnız senaryoyla yapılır.
- **Onayın yürürlük zamanı:** Onaylanan senaryo hemen uygulanır. Tarihli yürürlük ve "X tarihindeki yapı" görünümü bu teslimde yok; geçmiş yalnız denetim kaydında tutulur.
- **Maliyet dağıtıcı:**
  - Tek seviyelidir: dağıtıcı hastanenin kadrosundaki her kişinin maliyeti, o kişinin efor yüzdelerine göre hastanelere bölünür.
  - Dağıtıcının kendi eforuna düşen pay dağıtıcıda kalır ve matriste ayrı satır olarak görünür.
  - Dağıtıcıdan dağıtıcıya zincirleme dağıtım yapılmaz.
  - Kişinin eforu yoksa (kadro hastanesine %100), maliyet dağıtıcıda kalır. Raporda bu durum "dağıtılamayan maliyet" olarak ayrıca gösterilir.
  - Yatak sayısı ya da ciro gibi yedek dağıtım anahtarları yoktur.
- **Hastane taşımasında efor:** Kişinin eforu varsayılan durumdaysa (eski kadro hastanesine %100), yeni hastaneye %100 olarak taşınır. Elle girilmiş bir dağılım varsa olduğu gibi kalır ve taşıma satırında "efor dağılımı korunuyor" uyarısı gösterilir.

## 13. Yapana bırakılanlar

- Yazı tipi, renk değerleri, ikon seti, tam yerleşim (tasarım dili §10 çerçevesinde).
- Anlamsal yakınlaştırma eşikleri, mini harita biçimi.
- Senaryo görünümünü istemcide hesaplarken önbellekleme stratejisi.
- API uç adları, migration düzeni, Bicep ayrıntısı.
- Örnek veri: sentetik bir hastane grubu (ör. 4 hastane, 8 departman, ~200 kişi) ve ayrıca küçük bir örnek (~8 kişi); yüz fotoğrafı yok.
- Geliştirme portları (bu makinede kullanılan 3010/4010/4100/4180/5180 dışında).
