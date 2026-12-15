# İzin ve işe giriş tarihi girişi (Yönetim > İzinler) — tasarım

Tarih: 2026-12-15. Durum: kullanıcı onayı bekliyor (yaklaşım A ve işe giriş tarihi sütunu seçildi; girilen gün olduğu gibi).

## Amaç ve neden

Çıkış hakları ekranı (`/cikislar`) kullanılmamış izin ücretini bugün varsayımla hesaplıyor: son yılın izin hakkı ×
parametredeki çarpan. Kullanıcının elinde kişi başına "kalan izin günü" var (bordro / İK kaydından). Bu ekranla kalan izin
günü girilir ve çıkışta izin ücreti gerçek günle hesaplanır. Aynı ekranda eksik işe giriş tarihleri de girilir; geliştirme
veritabanında 125 kişinin hiçbirinde yok ve bu tarihler girilmeden çıkış hakları hesaplanamıyor.

Kullanıcının isteği: "izin bilgilerini gireceğim bir ekran/alan; listeden kişileri seçip giriş yapabileyim". Bilgi türü:
kalan izin günü (kullanıcı seçimi). Yol: ayrı yönetim ekranı, işe giriş tarihi sütunuyla (kullanıcı seçimi: "A, giriş
tarihiyle").

## Hedefler
- Bütün etkin kişileri tek tabloda görüp arayarak, departmana göre süzerek, eksiklere daraltarak bulmak.
- Satırları işaretleyip seçilenlere aynı değeri tek seferde vermek (işe giriş tarihi; kalan gün + tarih itibarıyla).
- Her satıra ayrı değer yazabilmek; tek "Kaydet" ile hepsini bir kerede yazmak.
- Çıkışlar ekranında kalan günü girilmiş kişide izin ücreti = kalan gün × aylık brüt / 30; girilmemişte varsayım sürer
  ve bu ayrım kartta ve kurallarda yazılır.

## Hedef dışı
- İzin hareketleri (kullanılan izin kayıtları, tarih aralıkları), izin talebi / onayı, takvim.
- Kalan günün zamanla otomatik artması (yıldönümünde yeni hak eklenmesi). Girilen gün çıkış gününe kadar değişmez sayılır.
- Excel'den içe aktarma (ileride ayrı iş olabilir).

## Olmaması gerekenler (anti-hedef)
- Mevcut işe giriş tarihi düzenleme yolunun (kişi düzenleme penceresi) kaybolması ya da değişmesi.
- Kaydedilmemiş değişikliklerin sessizce kaybolması (ekrandan ayrılırken uyarı).
- Başka bir yöneticinin araya giren değişikliğinin sessizce ezilmesi.
- Çıkış hakları toplamlarının girilen günle varsayımı karıştırıp bunu söylememesi.

## Kısıtlar (CLAUDE.md)
- Yalnız Türkçe; metin `web/src/i18n/tr.ts`. Para kuruş tamsayı. Yazma ucu: oturum + admin + CSRF + Zod + denetim kaydı.
- Maaş/maliyet değeri log'a, URL'ye, hata iletisine, localStorage'a yazılmaz (kalan gün ve tarih maaş değeri değil; ekranda
  tutar gösterilmez).
- Sıfır gerileme: ray girişleri, kişi düzenleme penceresi, içe aktarma, yedek aynen çalışır.
- Tablet genişliğinde tam, telefonda okunur; `prefers-reduced-motion`.

## Yaklaşımlar
- **A. Ayrı yönetim ekranı "İzinler" (seçildi).** Tablo + çoklu seçim + toplu değer + satır içi düzenleme + tek Kaydet.
  İstenen "listeden seç, gir" akışının ta kendisi; kişi tablosuna ve mevcut ekranlara dokunmaz.
- B. Kişi düzenleme penceresine alan. En küçük iş, ama kişiler tek tek açılır; isteği karşılamaz.
- C. Excel içe aktarma. Toplu girişte hızlı, ama büyük iş ve "listeden seçme" değil; A'dan sonra eklenebilir.

## Veri
- Yeni tablo `leave_balances` (göç 019): `person_id uuid pk references people on delete cascade`, `days numeric(5,1)
  not null check (days >= 0 and days <= 365)`, `as_of date not null`, `updated_by uuid references users on delete set
  null`, `updated_at timestamptz not null default now()`. Yetkiler `org_sema_rw`'ye (018 ile aynı).
- Kalan gün yarım gün adımlı (0,5); girişte gg.aa.yyyy tarih "itibarıyla". Satır silinirse (alan temizlenirse) kişi
  varsayıma döner.
- İşe giriş tarihi mevcut `people.start_date` alanına yazılır (kişi düzenleme penceresiyle aynı alan, aynı doğrulama:
  `dateSchema`, ayrılmış kişi listede yok).
- Yedek: tablo otomatik keşfedilir; eski yedekte yoksa satırlar korunur (`KEEP_IF_ABSENT`'a `leave_balances`).

## Uçlar
- `GET /api/leave-balances` (requireUser): `[{ personId, days, asOf, updatedAt }]`. Departman yetkili kullanıcıya yalnız
  kendi departmanlarındaki kişiler (org yanıtıyla aynı süzme).
- `PUT /api/people-leave` (requireAdmin, CSRF, Zod): gövde `{ version, rows: [{ personId, startDate?: string|null,
  leave?: { days, asOf, expectedUpdatedAt: string|null } | null }] }`, en çok 1000 satır.
  - Tek transaction. `startDate` değişiklikleri canlı yazma kuralıyla (`liveWrite` ile aynı kilit/sürüm artışı, org
    sürümü `version` gönderilenle aynı değilse 409 `stale`); fark yoksa sürüm artmaz.
  - `leave`: `null` satırı siler; nesne upsert eder. Her satırda `expectedUpdatedAt` sunucudakiyle aynı değilse 409
    `leaveStale` (başka yönetici değiştirmiş); hiçbir şey yazılmaz.
  - Denetim: işe giriş tarihleri için `person.update` (kişi başına önce/sonra, mevcut eylem adıyla, denetim ekranında
    hazır görünür); kalan günler için yeni `leave_balance.update` (kişi kimliği, önce/sonra gün ve tarih).
  - Yanıt: `{ version, leave: [...] }` (yeni `updatedAt` değerleri).

## Ekran: Yönetim > İzinler (`/yonetim/izinler`)
Rayda "Çıkış hakları"nın altında. İki rol açar; kullanıcı salt okur (alan ve düğme yok). Departman yetkili kullanıcı yalnız
kendi kişilerini görür.

```
İzinler ve işe giriş tarihleri
Çıkış hakları bu bilgilerle hesaplanır. Kalan izin günü girilmeyen kişide varsayım kullanılır.
[Ara (ad, sicil)…] [Departman ▾] [☐ Yalnız eksikler]                     125 kişi · 98 eksik
┌ Seçili 3 kişi ─ İşe giriş [gg.aa.yyyy] [Uygula] · Kalan gün [  ] itibarıyla [15.12.2026] [Uygula] · [Seçimi kaldır] ┐
☐ | Ad Soyad | Sicil | Departman / Birim | Kadro hastanesi | İşe giriş tarihi | Kalan izin günü | İtibarıyla
☑ | …       | …     | …                 | …               | [01.02.2012]     | [ 12   ]        | [15.12.2026]
                                                   [Vazgeç]  [Kaydet (5 değişiklik)]
```
- Başlıktaki onay kutusu görünen (süzülmüş) bütün satırları seçer; "Uygula" seçili satırların taslak değerini doldurur,
  kaydetmez. Değişen hücreler vurgulanır; Kaydet sayıyı gösterir; ayrılırken kaydedilmemiş değişiklik uyarısı (Parametreler
  ekranındaki koruma ile aynı).
- Kalan gün yazılıp tarih boşsa tarih bugün (İstanbul) dolar. Kalan gün temizlenirse satır kaydedilince silinir.
- Satır hataları alanın altında (geçersiz gün, 0–365 dışı, giriş tarihi gelecekte değil kuralı mevcut şemayla aynı);
  hatalı satır varken Kaydet hataları gösterir, yazmaz.
- 409'da: değerler korunur, uyarı "Başka bir yönetici bu kişileri değiştirdi; güncel değerleri yükleyip yeniden deneyin."
  ve yeniden yükle düğmesi (Parametreler'deki çakışma uyarısının dili).
- Telefon: tablo `TableWrap` içinde yatay kayar; toplu araç çubuğu satırlara sarılır.

## Çıkışlar ekranına etkisi
- `exitEntitlements` girdisine isteğe bağlı `unusedLeaveDays` (number|null): verilirse izin ücreti = brüt × gün / 30 (yarım
  yukarı), `leaveDays` = gün, sonuçta `leaveSource: 'entered' | 'assumed'`.
- Kullanıcı kararı: girilen gün olduğu gibi kullanılır; "tarih itibarıyla" ile çıkış günü arasında işe giriş yıldönümü
  olsa da yeni hak eklenmez. Bu durumda kartta uyarı: "Girildiği tarihten sonra yıldönümü var; yeni izin hakkı eklenmedi."
  ve hesaplanan kişiler arasında böyle biri varsa haklar bölümünde tek satırlık bilgi notu. Çıkış günü "itibarıyla"
  tarihinden önceyse de girilen gün kullanılır.
- Kartta "İzin (12 gün, girilen)" ya da "İzin (14 gün, varsayım)". Uygulanan kurallar listesinde izin satırına "Kalan
  izin günü girilmiş kişilerde girilen gün kullanılır (Yönetim > İzinler)." eklenir.
- `buildExitPay` bakiyeleri `GET /api/leave-balances`'tan alır; uç hata verirse haklar bölümü mevcut hata davranışıyla
  ("yüklenemedi") düşer, özetin geri kalanı görünür.

## Sıfır gerileme envanteri (değişmeyenler)
Kişi düzenleme penceresindeki işe giriş tarihi alanı; içe aktarma; yedek/geri yükleme; mevcut ray girişleri ve sırası
(yeni giriş eklenir); Çıkışlar ekranının bütün öğeleri; çıkış hakları parametre ekranı.

## Okuyucu incelemesinden kararlar (benim kararım; kullanıcı düzeltebilir)
- Departman yetkisi (yazma): yönetici departmana sınırlıysa kapsam dışı bir kişi içeren istek bütünüyle reddedilir; kişi
  "bulunamadı" sayılır (`people.ts` fotoğraf ucundaki kuralla aynı).
- "Eksik": işe giriş tarihi yok **ya da** kalan gün girilmemiş. Sayaç iki ayrı sayı gösterir ("giriş tarihi eksik N ·
  kalan gün girilmemiş M"); "Yalnız eksikler" ikisinden biri eksik olanları gösterir.
- Toplu "Uygula" seçili satırların mevcut değerinin üzerine yazar (kullanıcı satırları kendisi seçti). İşe giriş tarihi
  tabloda temizlenebilir (kişi düzenleme penceresinde de temizlenebiliyor; aynı kural).
- İstekte yalnız değişen satırlar gider. `expectedUpdatedAt: null` "bu kişinin kaydı yok" beklentisidir; arada başka biri
  kayıt oluşturduysa 409 `leaveStale`.
- Denetim: aynı transaction'da kişi başına bir `person.update` (mevcut `fieldDiff` biçimiyle, yalnız `startDate`) ve kişi
  başına bir `leave_balance.update`. `liveWrite`'ın birden çok denetim kaydı yazabilen bir türevi gerekir.
- Ayrılan kişinin kalan gün kaydı silinmez (yalnız kişi silinince gider); listede görünmez.
- Sunucu kalan günü 0–365 aralığında ve 0,5'in katı olarak denetler.

## Builder'a kalanlar
Bileşen bölümlemesi, sorgu anahtarları, stil ayrıntısı, test dosya adları; sicil numarasının tabloda gösterilmesi
(mevcut liste ekranındaki gibi).
