# Çıkışlar · PDF karar raporu: tasarım

Tarih: 2026-12-22 · Dal: `feat/cikis-pdf-raporu`

## Amaç ve neden

Çıkışlar ekranına (`/cikislar`) bir "PDF indir" düğmesi eklenecek. Düğme, ekranın o anki görünümünden **yönetime sunulacak bir karar belgesi** üretir (kullanıcı, 2026-12-22). Belgede kişiler, fotoğrafları, maliyet bilgileri ve özet tablolar bulunur. Belgenin işi, yöneticiye önce kararı, sonra dayanaklarını göstermektir:
- kaç kişi çıkıyor,
- ne kadar ödenecek,
- yılda ne kadar tasarruf ediliyor,
- ödeme kaç ayda geri dönüyor.

Tasarım "şık" olmalı. Uygulamanın görsel dili (Archivo yazı tipi, bordo vurgu, sakin tablolar) baskıya uyarlanır.

## Hedefler

- Tek tıkla, tarayıcıda üretilip doğrudan inen bir PDF (A4 dikey).
- Ekranla aynı sayılar: aynı görünüm modelleri (`buildExitView`, `buildExitPay`) kullanılır, PDF için ayrı hesap yazılmaz.
- Ekrandaki seçim rapora aynen yansır: senaryo filtresi (bütün taslaklar ya da tek taslak) ve çıkış tarihi.
- Her sayfada şunlar bulunur:
  - üst bilgi: rapor adı, kapsam, "Gizli",
  - alt bilgi: hazırlanma tarihi, "Sayfa n / N".
- Sayfa arasında bölünen tablolarda başlık satırı tekrarlanır.
- Fotoğrafı olan kişide fotoğraf, olmayanda baş harf rozeti (ekrandaki kuralla aynı).

## Hedef olmayanlar

- Sunucuda PDF üretmek (3. yol). Kullanıcı 1. yolu seçti.
- Yazdırma görünümü (2. yol).
- Başka ekranlara PDF eklemek.
- Raporu düzenleme ya da şablon seçme ekranı.
- E-postayla gönderme.

## Yapılmaması gerekenler

- Maaş, maliyet ya da hak tutarı URL'ye, günlüğe (console), localStorage/IndexedDB'ye ya da sunucuya yazılmaz. Dosya adında tutar yok.
- Ekranda bir şey kaybolmaz, yeri değişmez (sıfır gerileme). Düğme yalnız eklenir.
- Mila dışında yapay zekâyla üretilmiş görsel yok. Raporda süs görseli olmaz, yalnız kişilerin kendi fotoğrafları.
- PDF kütüphanesi ekranların açılışını yavaşlatmaz: düğmeye basılınca dinamik `import()` ile yüklenir, ana pakete girmez.

## Kısıtlar (CLAUDE.md'den)

- Bütün metin `web/src/i18n/tr.ts` sözlüğünden gelir (PDF metinleri de).
- Para kuruş tamsayı. Gösterim `fmt` (tr-TR, TRY) ile ekrandakiyle aynı.
- Etiket "Yıllık maliyet (12 ay)".
- İki rol de ekranı görür, iki rol de indirir.

## Yaklaşımlar

1. **Tarayıcıda PDF üretmek (seçilen).** Kütüphane `pdfmake` (MIT, pdfkit üzerine, saf JavaScript). Tablolarda başlık satırı tekrarı (`headerRows`), sayfa üst/alt bilgisi, "Sayfa n / N", gömülü yazı tipi ve data URL görselleri hazır geliyor. Bedeli: yaklaşık 1 MB'lık ayrı paket, yalnız tıklanınca yüklenir.
   - *Kütüphane kararı (benim, 2026-12-22):* İlk aday `@react-pdf/renderer` idi. Yerleşim motoru (yoga-layout 3) WebAssembly olduğu için uygulamanın içerik güvenlik politikasına (`script-src 'self'`) `'wasm-unsafe-eval'` eklemek gerekirdi. Bir güvenlik ayarını gevşetmemek için WebAssembly kullanmayan pdfmake seçildi, CSP değişmez.
   - Kurucu, pdfmake'in CSP altında çalıştığını e2e ile kanıtlar: konsolda CSP hatası görülürse test başarısız sayılır.
2. Yazdırma görünümü ve "PDF olarak kaydet". Ucuz, ama çıktı tarayıcıya göre değişiyor; sayfa numarası ve üst/alt bilgi zayıf. Elendi.
3. Sunucuda tam tarayıcıyla basmak. Docker görüntüsü yaklaşık 400 MB büyür ve 1. yola göre bir kazanç sağlamaz. Elendi.

## Kullanıcının kararları

- PDF doğrudan iner, tarayıcıda üretilir (1. yol).
- Hedef okur yönetim. Belge bir karar belgesidir.
- İçerik: kişiler, fotoğrafları, maliyet bilgileri, özet tablolar.
- PDF indirme denetime yazılır; yalnız denetim satırı yazan uç iki role de açıktır (admin kuralına istisna).

## Benim kararlarım (kullanıcı düzeltebilir)

**Düğme**
- Sayfa başlığının yanında ikincil düğme olarak durur: "PDF indir" (simge: indir).
- Üretim sırasında düğme "PDF hazırlanıyor…" der, kilitlenir ve `aria-busy` taşır.
- Hata olursa düğmenin yanında okunur bir hata gösterilir ve tekrar denenebilir. Hata metninde tutar yok.
- Veri yüklenmemişken düğme pasif olur.
- Çıkışı planlanan kimse yokken düğme gösterilmez.
- Haklar bölümü yüklenemediyse (ya da parametre yoksa) rapor yine üretilir. Haklar bölümünde ekrandaki uyarı metni görünür.

**Dosya adı**
- `cikis-plani-<yyyy-aa-gg>.pdf`; tek senaryoda `cikis-plani-<senaryo-adi-sade>-<yyyy-aa-gg>.pdf`. "Sade" demek: Türkçe harfler sadeleştirilir, yalnız a-z, 0-9 ve tire kalır.

**Sayfa düzeni** (A4 dikey, 18 mm kenar)
1. **Kapak ve yönetici özeti (1. sayfa)**
   - Başlık "Çıkış planı · karar raporu", altında kapsam ("Bütün taslaklar · 3 senaryo" ya da "<senaryo adı>").
   - Çıkış tarihi, hazırlanma tarihi ve saati (Europe/Istanbul), hazırlayan (oturumdaki kullanıcının `displayName`'i, `/api/auth/me`), "Gizli" etiketi.
   - Beş büyük rakam kartı:
     - çıkışı planlanan kişi sayısı,
     - yıllık tasarruf (12 ay),
     - ödenecek toplam (kıdem + ihbar + izin),
     - ilk yıl net fayda,
     - geri dönüş (ay).
   - Varsa uyarılar: doğrulanmamış parametre, hesaplanamayan kişi sayısı, eski izin bakiyesi sayısı, senaryo ücret artışı.
   - **Rakamların tabanı (karar belgesi; ekranla aynı kural, açıkça yazılı):** "Yıllık tasarruf" kartı bütün çıkanların tasarrufu (`total.annual`). Ödenecek toplam, net fayda ve geri dönüş yalnız hakları hesaplananlar üzerinden (`total.total`, `total.net`, `total.paybackMonths`; ekrandaki gibi). Hesaplanamayan varsa bu üç kartın altında "Hakları hesaplanan k / n kişi üzerinden" yazar. Sonuç cümlesi hesaplananların sayısıyla kurulur: "Hakları hesaplanan k kişinin çıkışı için X ödenir; bu kişilerin yıllık tasarrufu Y, ödeme m ayda geri döner." Tasarruf bilinmiyorsa (null) kartta "—", cümle yerine "Tasarruf hesaplanamadı" yazar; geri dönüş null ise cümlenin o parçası düşer. Haklar hiç hesaplanamıyorsa (parametre yok ya da kimse hesaplanamadı) üç kart "—" ve ekrandaki uyarı metni gösterilir; rapor yine üretilir.
   - **Çıkış tarihi:** Ekrandaki gibi son geçerli tarih kullanılır (ekran geçersiz yazımda son geçerli tarihle hesaplar); kapakta o tarih yazar.
2. **Özet tablolar**
   - Kadro hastanesine göre maliyet–fayda. Ekrandaki tablonun bütün sütunları ve Toplam satırı: kadro hastanesi, çıkan kişi, hesaplanamayan, yıllık tasarruf (12 ay), kıdem, ihbar, izin, ödenecek toplam, ilk yıl net fayda, geri dönüş.
   - Senaryoya göre (yalnız "bütün taslaklar" görünümünde): senaryo, kişi, yıllık maliyet.
   - Departmana göre: departman, kişi, yıllık maliyet, ödenecek toplam. Bu ekranda tablo olarak yok, ama kişi grupları zaten departmana göre. Yönetim için tek bakışta toplam verir.
3. **Kişiler** (departmana göre gruplu, ekrandaki sırayla). Her kişi bir kart, sayfada 2 sütun. Kart içeriği:
   - fotoğraf ya da baş harf rozeti,
   - ad soyad, unvan, birim, kadro hastanesi,
   - yıllık maliyet (12 ay),
   - hizmet süresi,
   - kıdem, ihbar, izin (girilen/varsayılan gün), ödenecek toplam,
   - tek senaryo değilse çıktığı senaryolar.

   Hakları hesaplanamayan kişide nedeni yazar. Kart sayfa arasında bölünmez.
4. **Uygulanan kurallar ve notlar**
   - Ekrandaki kural metinleri (kıdem, ihbar, izin; tavan),
   - "Tutarlar brüttür…" notu,
   - hesaplanamayanların listesi.

**Görsel dil**
- Yazı tipi Archivo, statik kesitler (400, 600, 700), latin-ext dahil (ş, ğ, İ, ı), lisans OFL. Değişken yazı tipi PDF'te çalışmadığı için statik kesit gerekiyor. Kaynak ve biçim (pdfkit/fontkit'in okuduğu TTF ya da WOFF) kurucuya kalır.
- Renkler uygulamanın bordo vurgusu ve gri tonları. Tablolarda zebra satırlar yok, ince ayırıcı çizgiler var. Sayılar sağa yaslı ve eşit genişlikte rakamla (tabular).
- Fark yönü renge dayanmaz: net fayda eksiyse "−" işareti ve metin.

**Fotoğraflar**
- Yalnız `hasPhoto` olan kişiler için mevcut fotoğraf ucundan (`photoUrl`, oturum çerezi) çekilir. Canvas ile en fazla 192 px kareye küçültülür ve bellekte JPEG data URL olarak gömülür. Bu küçültme zorunlu, çünkü yüzlerce kişide dosya boyu ve bellek kullanımı büyür.
- Hacim: 300 kişiye kadar çalışmalı (2 sütunlu kartlarla yaklaşık 40 sayfa). Üretim sırasında düğme ilerlemeyi söyler: önce "Fotoğraflar hazırlanıyor 12/40", sonra "PDF hazırlanıyor…".
- En fazla 6 istek aynı anda gider.
- Bir fotoğraf yüklenemezse o kişide baş harf rozeti kullanılır, rapor durmaz.
- Fotoğraflar hiçbir yerde saklanmaz.

**Denetim kaydı**
- Excel çıktısı `excel.export` olarak denetime yazılıyor. Simetri için PDF de yazılır.
- Yeni uç: `POST /api/audit/export`.
  - Oturum, CSRF ve Zod `{ kind: 'exitsPdf', rows: number }`.
  - Yalnız kendi denetim satırını yazar: action `report.export`, detail `{ kind, rows }`, tutar yok.
- İki rol de çağırabilir. Bu, CLAUDE.md'deki "her yazma ucu admin" kuralına bilinçli bir istisnadır, çünkü uç veri değiştirmiyor, yalnız indirme olayını kaydediyor. **Kullanıcı onayladı (2026-12-22).** Gerekçe kodda, CLAUDE.md'nin rol satırında ve `IMPLEMENTATION_STATUS`'ta yazılı olur.
- Kayıt başarısız olursa PDF yine iner. Hata sessizce yutulmaz, düğmenin yanında küçük bir uyarı çıkar.
- Denetim ekranı (`web/src/admin/auditModel.ts`) yeni eylemi tanır: `tr.ts`'te etiket ("Rapor indirildi"), ayrıntıda tür ve satır sayısı, eylem süzgecinde seçenek. Bunun testi de eklenir. Excel'in `excel.export` eylemi değişmez.

## Kurucuya kalanlar

- Bileşen bölünmesi. Öneri: `web/src/exits/report/` altında saf bir rapor modeli (`buildExitReport`, birim testli) ve ayrı bir pdfmake belge tanımı üreticisi (`exitReportDoc.ts`).
- Kart ve tablo ölçüleri, renk tonlarının tam değerleri.
- Fotoğrafları önceden küçültme (gerekirse canvas ile 192 px'e).

## Doğrulama

- **Birim testleri:** rapor modeli ekran modeliyle aynı toplamları verir (hastane satırları, toplam, departman toplamları, kişi sırası); dosya adı sadeleştirme; uç (iki rol, CSRF, Zod, denetim satırı).
- **e2e:** düğme görünür, indirme olayı gelir, dosya `%PDF` ile başlar, boyutu > 0. Kimse yokken düğme yok.
- **Gerçek veriyle:** PDF üretilir ve sayfa görüntüye çevrilip gözle denetlenir (Türkçe harfler, fotoğraflar, sayfa bölünmesi, toplamların ekranla aynı olması).
- **Önce/sonra işlev envanteri:** Çıkışlar ekranındaki her öğe yerinde olmalı.
