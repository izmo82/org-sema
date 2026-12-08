# Sürüm notları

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
- **Senaryolar:** Taslak açma, kişi/birim taşıma (sürükle-bırak ya da klavye), yeni kişi/birim ekleme, yıllık zam oranı
  deneme, iki senaryoyu karşılaştırma ve onaylama. Aynı anda iki kişi aynı senaryoyu değiştirirse ikincisine uyarı çıkar,
  hiçbir şey kaybolmaz.
- **Yönetim** (yalnız yönetici): Kullanıcılar (ekle, rol ver, pasifleştir), bordro Parametreleri (yıl yıl vergi dilimleri,
  SGK oranları; "doğrulandı" işareti), Excel'den İçe aktar (şablon, satır satır hata listesi, önizleme, tek seferde içe
  alma), Denetim kaydı ve Ayarlar (ayrılan personelin verisini belirli gün sonra silme).

### Maliyet nasıl hesaplanır

- Net aylık ücretten başlar; 12 ay boyunca ay ay biriken gelir vergisi dilimleri, SGK ve işsizlik payları uygulanır. "Yıllık
  maliyet (12 ay)" her zaman 12 aylık tutardır.
- Vergi ve SGK oranları koda yazılı değildir; yönetici Parametreler ekranından her yıl için girer ve resmî kaynaktan
  doğrulayınca "Doğrulandı" işaretler. İşaret konmadıkça maliyet ekranlarında uyarı bandı görünür.
- Asgari Ücret Desteği ve sektöre özel teşvikler bu sürümde yoktur.

### Roller

- **Yönetici:** her şeyi görür ve değiştirir.
- **Kullanıcı:** her şeyi görür (maaş ve maliyet dahil), hiçbir şeyi değiştiremez.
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
- Uçtan uca otomatik testler henüz yok; sonraki adımda eklenecek.
- Bulut kurulumu (Azure) hiç yapılmadı; kurulum dosyası yazıldı ama derlenmedi.
- Ertelenen küçük düzeltmelerin tam listesi: `docs/IMPLEMENTATION_STATUS.md` → "Bilinen sınırlar / ertelenenler".
