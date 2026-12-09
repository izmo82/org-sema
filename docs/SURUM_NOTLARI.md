# Sürüm notları

## Hastane özeti (2026-12-09) — henüz yayında değil

Yeni ekran **Hastane özeti** (menüde Hastaneler'in hemen üstünde):

- **Matris:** satırlar kadro yeri (maaşı ödeyen hastane), sütunlar hizmet verilen hastane. Bütün hastaneler süzgeçsiz
  görünür. Her hücre o kadrodan o hastaneye giden yıllık maliyet (12 ay) ve kişi sayısıdır; satır, sütun ve genel
  toplam var. Senaryo açıkken her tutarın altında canlıya göre fark yazar.
- **Kişi ve hastane yüzdeleri tablosu:** her kişi bir satır, her hastane bir sütun. Ada göre arama, birim ve kadro
  yeri süzgeci, sıralama; alt satır süzülen kişilerin hastane başına toplamıdır. Matriste bir hücreye, satıra ya da
  sütuna dokununca tablo o kişilere süzülür.
- **Senaryoda düzenleme (yalnız yönetici):** yüzdeyi yazıp satırdan çıkınca (ya da Enter) değişiklik senaryoya eklenir;
  matris, alt satır ve değişiklik listesi hemen güncellenir. Toplam %100 değilse hiçbir şey gönderilmez, satırda uyarı
  çıkar; Esc yazılanı geri alır. Kadro yeri satırdaki seçiciden değiştirilir; yüzdeler hiç elle girilmemişse yeni
  hastaneye taşınır, elle girilmişse korunur ve bu söylenir. Canlıya yazmak yine yalnız "Onayla ve uygula" ile olur.
- `user` rolü her şeyi görür, hiçbir giriş alanı görmez.
- Hastaneler sayfasından bir tıkla Hastane özeti'ne, oradan bir tıkla Hastaneler'e geçilir; açık senaryo taşınır.
  Mevcut ekranların hiçbiri kaldırılmadı.

## İlk sürüm adayı (2026-12-08) — henüz yayında değil

Bu sürüm bilgisayarda yapıldı ve test edildi; henüz kurumun bulut hesabına kurulmadı. Kurulum adımları
`docs/runbooks/kurulum.md` içinde. Neyin denenmediği `docs/IMPLEMENTATION_STATUS.md` içinde açıkça yazılı.

### Ne işe yarar

Kurumun organizasyonunu ve personel maliyetini tek yerde gösterir: kim kime bağlı, hangi hastaneye ne kadar emek veriyor,
işverene maliyeti ne. Değişiklikler önce bir **senaryoda** denenir, karşılaştırılır, onaylanınca gerçek veriye geçer.

### Ekranlar

- **Şema:** Departman → birim → kişi ağacı. Bir kutunun üzerine gelince açıklama, kişi sayısı, hizmet verilen hastaneler ve
  aylık/yıllık maliyet görünür. Büyük kadroda yakınlaştırma, dal açıp kapama, mini harita, "kişiye git" araması ve "ekrana
  sığdır" var.
- **Liste:** Aynı kadro tablo olarak; departman, birim ve hastaneye göre süzme, sıralama ve toplamlar. Excel'e aktarma.
- **Hastaneler:** Her hastane bir sütun; kadrosu, emek payları ve hastane toplam maliyeti. Bir kişinin emeğini hastaneler
  arasında yüzde olarak dağıtma (toplam her zaman %100).
- **Dağıtım:** Genel Müdürlük gibi bir dağıtıcının maliyetini, seçilen departman ya da birimlerin emeğine göre hastanelere
  dağıtır; kaynak → hedef tablosu ve Excel.
- **Senaryolar:** Taslak açma, kişi/birim taşıma (sürükle-bırak, klavye ya da kartın "Taşı…" düğmesiyle açılan liste),
  yeni kişi/birim ekleme, yıllık ücret artışı oranı deneme, iki senaryoyu karşılaştırma ve onaylama. Aynı anda iki kişi
  aynı senaryoyu değiştirirse ikincisine uyarı çıkar, hiçbir şey kaybolmaz. Onay penceresi açıkken senaryo başka yerde
  değişirse onay yapılmaz: liste yenilenir, "değişti" uyarısı çıkar ve yeni liste yeniden onaya sunulur.
- **Artışlı görünüm:** Şema ve Hastaneler ekranında, senaryo açmadan canlı tutarları bir ücret artışı oranıyla görmeyi
  sağlar. Yalnız görünümdür; hiçbir yere kaydedilmez.
- **Canlı düzeltme** (yalnız yönetici, senaryo kapalıyken): Değişiklik hemen gerçek veriye yazılır.
  - **İşe giriş:** "Yeni kişi (işe giriş)" ile kişi eklenir; eforu kadro hastanesine %100 yazılır. Kadro hastanesi
    listede yoksa pencereden "Hastane ekle" ile eklenir; hastane eklenince işe giriş penceresine geri dönülür, yazılanlar
    kaybolmaz ve yeni hastane seçili gelir.
  - **Kişiyi düzenle:** Ad, soyad, unvan, işe başlama tarihi, özel durum ve fotoğraf düzeltilir; kişinin ayrılışı
    kaydedilir. Ayrılış tarihi işe başlama tarihinden önce ve bugünden 366 günden daha ileri olamaz.
  - **Departman ve birim:** Adı, açıklaması ve yöneticisi (departmanda ayrıca rengi) düzeltilir. Yeni birim senaryoda
    eklenir.
  - **Hastane:** "Hastane ekle" ile eklenir; "Hastaneyi düzenle…" ile adı, kodu ve dağıtıcı işareti düzeltilir.
  - **Dağıtıcı işareti:** Bir hastane dağıtıcı olarak işaretlenir ya da işaret kaldırılır (Hastaneler ve Dağıtım
    ekranlarından).
  - Ücret, efor, birim ve yönetici değişiklikleri canlıda doğrudan yapılmaz; önce senaryoda denenir.
- **Yönetim:**
  - **Parametreler:** Herkes görür; yalnız yönetici değiştirir. Bordro parametreleri yıl yıl girilir (vergi dilimleri,
    SGK oranları, "doğrulandı" işareti). İki yönetici aynı yılı aynı anda değiştirirse sonra kaydeden üstüne yazamaz:
    kaydı yapılmaz, güncel değerleri yükleme uyarısı çıkar.
  - Yalnız yönetici: Kullanıcılar (ekle, rol ver, pasifleştir), Excel'den İçe aktar (şablon, satır satır hata listesi,
    önizleme, tek seferde içe alma), Denetim kaydı ve Ayarlar (ayrılan personelin verisini belirli gün sonra silme).
  - İçe aktarmada ekranda ilk 500 hata gösterilir; hataların tamamı "Hata raporunu indir" ile Excel olarak indirilir.
    Raporda ücret ya da maliyet yoktur; indirme denetim kaydına yazılır.

### Maliyet nasıl hesaplanır

- Net aylık ücretten başlar; 12 ay boyunca ay ay biriken gelir vergisi dilimleri, SGK ve işsizlik payları uygulanır. "Yıllık
  maliyet (12 ay)" her zaman 12 aylık tutardır.
- Vergi ve SGK oranları koda yazılı değildir; yönetici Parametreler ekranından her yıl için girer ve resmî kaynaktan
  doğrulayınca "Doğrulandı" işaretler. İşaret konmadıkça maliyet ekranlarında uyarı bandı görünür.
- Asgari Ücret Desteği ve sektöre özel teşvikler bu sürümde yoktur.

### Roller

- **Yönetici:** her şeyi görür ve değiştirir.
- **Kullanıcı:** her şeyi görür (maaş ve maliyet dahil), hiçbir şeyi değiştiremez. Parametreler ekranını salt okunur
  açar; Kullanıcılar, İçe aktar, Denetim ve Ayarlar ekranları menüsünde yoktur.
- Giriş kurumun Microsoft hesabıyla yapılır; misafir hesaplar giremez. İlk yönetici kurulumda komutla eklenir.

### Kişisel veri

- Ücretler veritabanında şifrelidir; tarayıcıda saklanmaz, adres çubuğuna ve günlüklere yazılmaz.
- Yapılan her değişiklik ve her maaşlı Excel indirmesi denetim kaydına yazılır.
- Bir kişinin tüm verisi tek dosya olarak indirilebilir (KVKK m.11 başvuruları için, yalnız yönetici).
- Fotoğraf yalnız yönetici tarafından yüklenir; konum gibi gizli bilgiler (EXIF) silinir. Fotoğraf yoksa baş harfler görünür.
- "Özel durum" alanına sağlık bilgisi yazılmaz; ekrandaki ipucu ve Excel şablonu bunu hatırlatır.
- Uygulama veritabanına kısıtlı bir hesapla bağlanır: denetim kaydına yalnız ekleyebilir, eski kayıtları değiştiremez ya da
  silemez. Bulut kurulumu, sunucuya yalnız kurumun Front Door'u üzerinden (WAF'tan geçerek) ulaşılacak şekilde
  tanımlandı (bulutta henüz denenmedi).
- Ayrıntılar ve açık kararlar: `docs/KVKK.md`. Hukuki metinler avukat onayı bekler.

### Bilinen sınırlar

- Arayüz yalnız Türkçe; tablette tam, telefonda okunur. Mobil uygulama yok.
- Gerçek dokunmatik cihazda, Safari'de ve Firefox'ta denenmedi.
- Uçtan uca otomatik testler var (Playwright): Chromium ve WebKit motorlarında masaüstü, tablet ve telefon
  genişliklerinde, yönetici ve kullanıcı rolleriyle çalışır. Son çalıştırmanın sonucu `docs/IMPLEMENTATION_STATUS.md`
  içinde. WebKit testleri Safari'nin motorunu dener, Safari'nin kendisini değil.
- Bulut kurulumu (Azure) hiç yapılmadı; kurulum dosyası yazıldı ama derlenmedi.
- Ertelenen küçük düzeltmelerin tam listesi: `docs/IMPLEMENTATION_STATUS.md` → "Bilinen sınırlar / ertelenenler".
