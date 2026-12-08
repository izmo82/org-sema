# Uygulama Durumu

Neyin yapıldığı, nasıl doğrulandığı ve neyin doğrulanmadığı. Her görev kendi bölümünü ekler.

## Organizasyon şeması: kare hızı (Task 10, 2026-12-08)

Hedef: 200 kişilik yapıda kaydırma ve yakınlaştırma sırasında ortalama ≥55 fps.

Yöntem: `tests/perf/chart-fps.ts` (vitest'e dahil değil, elle çalıştırılır). Playwright 1.65.2 ile Chromium'da (başsız) `/sema`
1280×800 açılır. `requestAnimationFrame` ile kare aralıkları örneklenir. Bu sırada betikli sürükleme ve tekerlek yakınlaştırması yapılır.
Ortalama fps = 1000 / ortalama kare aralığı. Ölçüm sırasında aynı anda çizilen en çok düğüm ve çizgi sayısı da kaydedilir.
Görünüm dışı düğümler çizilmez (culling). Maaş/maliyet değeri yazdırılmaz.

```
NODE_ENV=development pnpm db:seed --force      # büyük tohum: 8 departman, 23 birim, 200 aktif kişi
NODE_ENV=development pnpm dev:api & pnpm dev:web
node tests/perf/chart-fps.ts http://localhost:5380
CHART_FPS_CPU=4 node tests/perf/chart-fps.ts    # Chrome CPU yavaşlatma ×4 (orta sınıf dizüstü yaklaşımı)
```

Sonuçlar (Apple M5 Max, Vite geliştirme sunucusu, 1280×800, 2026-12-08; düzeltme turu 3 sonrası yeniden ölçüldü: yönlü ayrıntı geçişi ve histerezis, yakınlaşırken birime 0,45, kişiye 0,85 ölçekte geçilir):

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | >33 ms kare (CPU ×4) | en çok düğüm / çizgi |
|---|---|---|---|---|---|---|
| Kaydırma, genel bakış (departmanlar) | 59,8 | 16,7 ms | 1 | 60 | 0 | 9 / 8 |
| Tekerlek yakınlaştırma, departman → birim → kişi → geri | 59,6 | 16,8 ms | 1 | 57,6 | 4 | 58 / 64 |
| Kaydırma, kişi ayrıntısı (ölçek ≈0,79) | 60 | 16,8 ms | 0 | 60 | 0 | 39 / 44 |
| Tekerlek yakınlaştırma, kişi ayrıntısından (birim eşiğini geçer) | 60 | 16,7 ms | 0 | 59,5 | 1 | 25 / 13 |

Tüm senaryolar hedefin (≥55 fps) üstünde. Şemadaki toplam düğüm sayısı 232; aynı anda en çok 58 düğüm çizildi. Kesikli (matris) bağlar artık yalnız uçlarından biri üzerine gelinmiş, odaklanmış ya da seçiliyken çizildiği için çizgi sayıları ilk ölçümden biraz düşük.

Sınırlar:
- Ölçüm geliştirme derlemesinde ve başsız Chromium'da yapıldı. Üretim derlemesi daha hızlı olmalı. Gerçek GPU/ekran yenileme hızı ve Safari/Firefox ölçülmedi.
- Dokunmatik (iki parmakla yakınlaştırma) kare hızı ölçülmedi. Yalnız fare tekerleği ve sürükleme ölçüldü.

## Senaryo düzenleme: sürükle-bırak kare hızı ve doğrulama (Task 11, 2026-12-08)

Hedef: 200 kişilik şemada bir kartı sürüklerken ortalama ≥55 fps (CPU ×1 ve ×4).

Yöntem: `tests/perf/chart-fps.ts` 5. ölçümü. Aynı rAF örnekleyicisi kullanılır. Betik geçici bir senaryo ("Kare hızı ölçümü") açar ve kişi ayrıntısına iner. Ekranın ortasına en yakın kişi kartını fareyle tutar, sonra kartı şu yol boyunca 300 adımda (≈5 sn) sürükler:
- sol kenar
- sağ kenar (kenar otomatik kaydırması devreye girer)
- alt
- başlangıç

Ardından Esc ile iptal eder; senaryoya işlem yazılmaz. Senaryo sonunda arşivlenir. Hedef geçerliliği sürükleme başında bir kez hesaplanır. Karede yalnız kart konumu, hedef sınıfı ve kenarda kamera değişir.

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | p95 (CPU ×4) | >33 ms kare (CPU ×4) | en çok düğüm / çizgi |
|---|---|---|---|---|---|---|---|
| Senaryoda kart sürükleme (200 kişi, kişi ayrıntısı) | 60 | 16,8 ms | 0 | 59,9 | 16,7 ms | 0 | 19 / 22 |

Aynı çalıştırmada Task 10 ölçümleri de yinelendi. CPU ×1 sonuçları: 60 / 59,4 / 60 / 60 fps. CPU ×4 sonuçları: 60 / 57,5 / 60 / 59,3 fps. Hepsi hedefin üstünde; senaryo özelliklerinden sonra gerileme yok.

Tarayıcıyla doğrulanan (Playwright Chromium, yönetici ve kullanıcı, 1280×800, 1366×768, 768×1024 dokunmatik, 375×812 dokunmatik; büyük ve küçük tohum):
- Fareyle sürükleme ve geçerli/geçersiz hedefler. Geçersiz bırakmada (döngü) kart yerine yaylanır ve neden okunur.
- Klavyeyle sürükleme: Boşluk ile kaldırma, ok tuşlarıyla geçerli hedefler arasında gezinme, Enter ile bırakma, Esc ile iptal. Her adım aria-live ile duyurulur; bırakınca odak karta döner.
- Dokunmatik: uzun basışla (350 ms) sürükleme; kısa dokunuş ve kaydırma şemayı kaydırır; kaydırmadan sonra uzun basış yine sürükler.
- Fark şeridi CountUp ile güncellenir. Ayrıntı kırılımı katman olarak açılır, şemayı itmez.
- Değişiklik listesi: ≥1280'de içeriği iter, altında katman olarak açılır. Odak panele girer, Esc ile kapanır, odak açan düğmeye döner.
- Geri alma, kişi ekleme (maliyet önizlemeli) ve birim ekleme.
- Onay: çakışmada kırmızı adım satırları ve "sicil ayrılmış çalışana ait" açıklaması görünür; başarılı onayda URL'den senaryo düşer, bildirim çıkar, canlı yapı yenilenir.
- Senaryolar sayfası: oluşturma, açma, arşivleme ve karşılaştırma. Karşılaştırma sayfası da doğrulandı.
- Kullanıcı rolünde sürükleme, ekleme, onay, arşiv ve geri alma denetimleri yok. Yazma uçları 403 döner.

Doğrulanmayan / sınırlar:
- Gerçek dokunmatik cihaz (iPad, telefon) denenmedi. Dokunma CDP `Input.dispatchTouchEvent` ile benzetildi. İki parmakla yakınlaştırma sürükleme sırasında denenmedi; sürükleme iki parmak algılanınca başlamaz.
- Sürükleme kare hızı yalnız fareyle ölçüldü (dokunmatik sürükleme ölçülmedi). Safari/Firefox ölçülmedi.

## Filtre ve personel listesi (Task 12, 2026-12-08)

Yapılan: birim/hastane filtresi (şema ve liste ortak `FilterBar`; mantık `web/src/filter.ts`), birime göre gruplu
personel listesi (`/liste`, `web/src/pages/ListPage.tsx`, model `web/src/listModel.ts`), Excel'e aktarma
(`/api/excel/staff`, senaryo açıksa `scenarioId`). Filtre URL'de yalnız kimlik ve arama metniyle durur.

Kare hızı, filtre uygulanmış şema (`tests/perf/chart-fps.ts` 6. ölçüm): `/sema?departman=<Hasta Hizmetleri>` açılır;
uymayan düğümler soluklaşır, kamera eşleşenlere gider. Ardından aynı kaydırma (2 × 1,5 sn) ve tekerlek yakınlaştırması
(30 + 30 adım) yapılır. Kamera odağı hareketi de örneğe dahildir. Ortam: Apple M5 Max, Vite geliştirme sunucusu,
1280×800, başsız Chromium, büyük tohum (200 etkin kişi).

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | p95 (CPU ×4) | >33 ms kare (CPU ×4) | en çok düğüm / çizgi |
|---|---|---|---|---|---|---|---|
| Filtreli şema: kamera odağı, kaydırma, tekerlek | 59,6 | 16,8 ms | 1 | 58,7 | 16,8 ms | 4 | 72 / 78 |

Aynı çalıştırmada önceki ölçümler de yinelendi. CPU ×1 sonuçları: 60 / 59,5 / 60 / 60 fps, sürükleme 60 fps. CPU ×4
sonuçları: 60 / 57,3 / 60 / 59,5 fps, sürükleme 59,9 fps. Hepsi hedefin (≥55 fps) üstünde; filtreden sonra gerileme yok.

Düzeltme turu 1'den sonra (kamera odağı tuval boyu oturunca yeniden hesaplanır, şemada tek satırlık filtre çubuğu,
tablet/telefonda küçük kümede kişi ayrıntısı) aynı ölçüm yinelendi (2026-12-08, aynı ortam):

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | p95 (CPU ×4) | >33 ms kare (CPU ×4) | en çok düğüm / çizgi |
|---|---|---|---|---|---|---|---|
| Filtreli şema: kamera odağı, kaydırma, tekerlek | 59,7 | 16,7 ms | 1 | 58,8 | 16,7 ms | 3 | 72 / 78 |

Önceki ölçümler: CPU ×1 60 / 59,6 / 60 / 60 fps, sürükleme 60 fps; CPU ×4 60 / 57,6 / 60 / 59,5 fps, sürükleme
59,8 fps. Hepsi hedefin (≥55 fps) üstünde; düzeltme turundan sonra gerileme yok.

Düzeltme turu 2'den sonra (kişi düzeyi odağı görünür tuvalde ortalanır, %5 taşma payı, telefonda senaryo başlığı
sıkıştı) aynı ölçüm yinelendi (2026-12-08): filtreli şema CPU ×1 59,7 fps (p95 16,7 ms, >33 ms 1), CPU ×4 58,8 fps
(p95 16,8 ms, >33 ms 3). Önceki ölçümler CPU ×1 60 / 59,5 / 60 / 60, sürükleme 60; CPU ×4 60 / 57,4 / 60 / 59,5,
sürükleme 59,9 fps. Hepsi ≥55 fps.

Tarayıcıyla doğrulanan (Playwright Chromium; yönetici ve kullanıcı; canlı ve senaryo; büyük ve küçük tohum;
1280×800, 1366×768, 768×1024 dokunmatik, 375×812 dokunmatik):
- Liste: 31 grup, 200 satır; grup ve tümünü daraltma; grup ve genel toplam; sıralama (`aria-sort`); satır seçimi.
  ≤1024'te yatay kayma, yapışkan kişi sütunu ve kenar gölgesi; sayfa genişliği görüntü alanını aşmaz.
- Her filtre kategorisi, kesişim (Finans + bir birimi → 4 kişi), aksansız arama ("selcuk" → Selçuk), boş sonuç.
- Geri/ileri ve yeniden yükleme filtreyi geri getirir; `?senaryo=` ile birlikte durur; ray Şema ↔ Liste geçişinde taşır.
- Şemada filtre: uymayanlar soluk, eşleşenler ekranda (bir birim: 1280/1366'da 9 kişinin 9'u, 768 ve 375'te kişi
  ayrıntısında ilk eşleşene ortalı; departman: 1280'de birim ayrıntısı); filtre temizlenince kamera dönüşümü
  filtreden öncekiyle aynı. Şemada filtre çubuğu her genişlikte tek satır (36 px).
- Senaryoda "Canlıya dön" (Şema ve Liste, 1280 ve 375, yönetici ve kullanıcı): tek dokunuş, `senaryo` düşer, filtre kalır.
- Kişi düzeyi filtre odağı (tur 2): küme ve üst birim kartı görünür tuvalin dikey ortasında (1366/1280 büyük tohum,
  1280 küçük tohum), 768'de 10 kartın 10'u ekranda; telefonda senaryo + filtre: tuval ekranın altına kadar, Görünüm
  ve yakınlaştırma görünür, ilk ekranda eşleşme.
- Antet 1025–1366 (tur 3): Şema, Liste, Senaryolar, Karşılaştır; canlı ve senaryo; yönetici ve kullanıcı. Belge
  genişliği = görünüm genişliği, kesilen hücre yok (1025, 1050, 1080, 1100, 1101, 1150, 1200, 1240, 1280, 1366; 160
  ölçüm). Önceden 1025–1210 arası taşıyordu (Şema kullanıcı 1190 px'e, Senaryolar tablosu 1159 px'e). Yalnız Chromium.
- Excel: canlıda ve senaryoda indirme (`personel-YYYY-MM-DD.xlsx`), senaryoda istek `scenarioId` taşır; arşiv
  senaryosunda düğme soluk, `aria-disabled`, görünür neden notu ve neden bildirimi; kullanıcı rolü de indirebilir (uç
  `requireUser`). Filtre ya da canlı "Artışlı görünüm" açıkken etiket "Excel'e aktar (tüm kadro)", görünür not ve
  "Dosya tüm personeli içerir." bildirimi (telefonda "İşlemler" menü öğesinde de aynı etiket ve not).
- Telefonda tek "Filtre (n)" düğmesi ve tam ekran sayfa, Esc sonrası odak düğmeye döner; liste eylemleri "İşlemler"
  menüsünde.
- Şema ve kabuk işlev envanteri önce/sonra karşılaştırıldı (yönetici/kullanıcı, canlı/senaryo, 1280 ve 375): eksik yok;
  yalnız filtre denetimleri eklendi.

Doğrulanmayan / sınırlar:
- Excel'e aktarma filtreyi uygulamaz (sunucu ucu yalnız `scenarioId` alır); düğmenin açıklaması bunu söyler. Canlı
  "Artışlı görünüm" açıkken dosyada artış yoktur; açıklama bunu da söyler.
- Gerçek dokunmatik cihaz, Safari ve Firefox denenmedi. Kare hızı yalnız fareyle ve geliştirme derlemesinde ölçüldü.

## Hastane kadroları (Task 13, 2026-12-08)

`/hastaneler`: hastane başına sütun (kadro hastanesine göre etkin kişiler), başlıkta kişi sayısı, "Kadro maliyeti
(12 ay)" ve "Efor payı maliyeti (12 ay)". Senaryo + yönetici: kişi satırı ya da birim grubu başka sütuna sürüklenir
(`setPayrollHospital`), "Başka hastaneye taşı…" seçicisi aynısını sürüklemesiz yapar, "Eforu düzenle…" tek `setEffort`
gönderir. Canlıda ve kullanıcı rolünde salt okunur. Tasarım: docs/DESIGN.md "Hastane kadroları (Task 13)".

Kare hızı (hedef ≥55 fps): `tests/perf/hospitals-fps.ts` (yöntem chart-fps.ts ile aynı: rAF örnekleyici, ortalama fps =
1000 / ortalama kare aralığı, CDP CPU yavaşlatma). Geçici senaryoda bütün gruplar açılır (200 satır çizili), bir kişi
satırı ve bir birim başlığı dört sütun boyunca ileri geri, aşağı yukarı 300 adımda (≈5 sn) sürüklenir, Esc ile iptal
edilir; senaryo sonunda arşivlenir. 1280×800, Chromium (Playwright 1.65.2, başsız), geliştirme derlemesi.

```sh
node tests/perf/hospitals-fps.ts
HOSP_FPS_CPU=4 node tests/perf/hospitals-fps.ts
```

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | p95 (CPU ×4) | >33 ms kare (CPU ×4) |
|---|---|---|---|---|---|---|
| Kişi satırı sürükleme (200 satır, 4 sütun) | 59,7 | 16,8 ms | 1 | 57,5 | 16,8 ms | 2 |
| Birim grubu sürükleme (200 satır, 4 sütun) | 59,7 | 16,7 ms | 1 | 56,9 | 16,8 ms | 6 |

Düzeltme turu 1'de (sürüklemenin DOM yazıcıları, kopya uçuşu, eğim, kenar kaydırması, klavye okları ve uzun basış
ipucu şema ile hastane panosu arasında tek modülde: `web/src/chart/dragShared.ts`) iki ekran yeniden ölçüldü
(aynı betikler, aynı ortam):

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | p95 (CPU ×4) | >33 ms kare (CPU ×4) |
|---|---|---|---|---|---|---|
| Hastaneler: kişi satırı sürükleme (200 satır, 4 sütun) | 59,6 | 16,7 ms | 1 | 56,6 | 16,8 ms | 4 |
| Hastaneler: birim grubu sürükleme (200 satır, 4 sütun) | 59,8 | 16,8 ms | 1 | 56,3 | 16,8 ms | 7 |
| Şema: senaryoda kart sürükleme (200 kişi, `chart-fps.ts` 5. ölçüm) | 60 | 16,7 ms | 0 | 59,9 | 16,8 ms | 0 |

Tarayıcıyla doğrulanan (Playwright Chromium; yönetici ve kullanıcı; canlı ve senaryo; büyük ve küçük tohum;
1280×800, 1366×768, 768×1024 dokunmatik, 375×812 dokunmatik): fareyle kişi ve birim grubu taşıma (iki sütunun
toplamı ve fark şeridi değişir), aynı hastaneye bırakma ("Zaten burada", iptal duyurusu), klavyeyle grup taşıma (odak
yeni yerine döner), seçiciyle taşıma (masaüstü ve telefon), dokunmayla uzun basıp taşıma (768), efor düzenleyici
(toplam ≠ %100'de Kaydet kapalı + neden, "Eşit böl" 33,34/33,33/33,33, kaydet), "Efor korundu" rozeti, telefonda
hastane seçici ve kaydırma eşlemesi, kullanıcıda tutamak/menü/odak durağı yok (canlı ve senaryo), tek hastaneli
küçük tohum (taşıma kapalı, nedeni yazılı).

Doğrulanmayan / sınırlar:
- Gerçek dokunmatik cihaz, Safari ve Firefox denenmedi; dokunma CDP ile benzetildi. Kare hızı yalnız fareyle.
- Telefonda sürükleme mümkün (pano kenarında yatay otomatik kaydırma) ama birincil yol "Başka hastaneye taşı…".
- Değişiklik listesinden birime gitme (`unit:` odağı): birimin üyelerinin bulunduğu her hastanede grup açılır; ilk
  hastanenin sütunu gösterilir (telefonda ona geçilir) ve oradaki grup başlığı ile bütün üyeler vurgulanır. Diğer
  hastanelerdeki üyeler açık ama vurgusuz.

## Maliyet dağıtıcı (Task 14, 2026-12-08)

`/dagitim`: kaynak hastane (dağıtıcılar önce, rozetli), departman/birim kapsamı ve tek tık "Dağıt". Kaynağın
kadrosundaki kişilerin yıllık maliyeti (12 ay) eforlarına göre hedef hastanelere bölünür; hesap istemcide
`allocate()` ile ekranın gösterdiği tarafta (canlı, canlıda artışlı görünüm, açık senaryo + ücret artışı). Üst rakamlar
(kaynak toplam, dağıtılan, kaynakta kalan, ayrıca dağıtılamayan), akış şeritleri ve departman/birim × hedef hastane
matrisi. "Excel'e aktar" aynı kapsamı sunucudan ister; `/api/excel/allocation` artık isteğe bağlı `unitId` alır
(birim verilen departmana ait değilse ya da yoksa 404). Dağıtıcı işareti (yönetici) burada anahtar, `/hastaneler`
sütun başlığında menü; ikisi de onaylı `PATCH /api/hospitals/:id`. Tasarım: docs/DESIGN.md "Maliyet dağıtıcı (Task 14)".

Ekran = alan modeli = Excel (büyük tohum, Genel Müdürlük + Bilgi Teknolojileri, 2026 parametreleri, canlı):
kaynak toplam ₺21.843.009,30; dağıtılan ₺4.307.290,67 (Merkez ₺1.035.062,44, Kuzey ₺2.237.165,79, Güney
₺1.035.062,44); kaynakta kalan ₺3.082.290,86; dağıtılamayan ₺14.453.427,77. Betik: `.superpowers/walk/t14step2.ts`.

Doğrulanmayan / sınırlar:
- Canlı artışlı görünümde dosya artışsızdır (sunucu canlı artışı hesaplamaz); ekran bunu etiket, not ve bildirimle
  söyler. Onaylanmış senaryonun görünümü güncel canlı durumdur (işlemleri zaten canlıya işlendi, yeniden uygulanmaz;
  değişiklik listesi geçmiş olarak okunur), maliyeti senaryonun kendi parametre yılı ve ücret artışıyla — sunucunun
  dışa aktarmasıyla aynı girdiler (ekran = Excel; artış ya da başka yıl varsa bildirim söyler). Task 14 düzeltme turu
  1–2; önceden ekran canlı + işlemleri yeniden uyguluyordu. Arşivlenmiş senaryo değişmedi (güncel canlı üzerinde ne
  olurdu); antet ipucu artık "Arşivlendi; salt okunur."
- Onaylanmış senaryonun değişiklik listesi işlemleri güncel canlıya göre anlatır; taşıma/ad değişikliğinin "önceki"
  tarafı onay sonrası değeri gösterebilir (ertelendi).
- Sunucu dışa aktarmada bu yılın parametresi yoksa en son yılı, ekran bu yıldan önceki en son yılı kullanır; ikisi
  yalnız gelecek yıl parametresi girilmiş ve bu yılınki yokken ayrışır.
- Gerçek dokunmatik cihaz, Safari ve Firefox denenmedi; dokunma CDP ile benzetildi.

## Yönetim ekranları (Task 15a, 2026-12-08)

`/yonetim/kullanicilar`, `/yonetim/parametreler`, `/yonetim/denetim`, `/yonetim/ayarlar` ve maliyet ekranlarındaki
"doğrulanmamış parametre" uyarı bandı. Tasarım: docs/DESIGN.md "Yönetim ekranları (Task 15a)". 15b'ye kalan: Excel içe
aktarma ekranı, kişi düzenleme ve birim/departman pencereleri, şemadaki "Düzenle" girişi (`/yonetim/ice-aktar` şimdilik
yer tutucu, yalnız yöneticiye açık).

### Rol görünürlüğü (sunucu yetki tablosuyla aynı)

| Ekran | admin | user |
|---|---|---|
| Kullanıcılar | liste, ekle, rol değiştir, pasifleştir/etkinleştir | rayda yok; doğrudan adres "Bu ekran yalnız yöneticilere açık" |
| Parametreler | yıl seç, düzenle, yeni yıl taslağı, doğrulandı anahtarı, kaynak notu | rayda var; salt okunur görünüm (0 giriş alanı) |
| İçe aktar | (15b) | rayda yok; doğrudan adres yalnız-yönetici durumu |
| Denetim | süzgeçli liste | rayda yok; doğrudan adres yalnız-yönetici durumu |
| Ayarlar | saklama süresi | rayda yok; doğrudan adres yalnız-yönetici durumu |

`/yonetim` dizini yöneticiyi Kullanıcılar'a, kullanıcıyı Parametreler'e götürür. Uyarı bandı her iki rolde görünür;
"Parametreleri gözden geçir" bağlantısı yalnız yöneticide.

### İlk yönetici: `pnpm admin:add` (T16 çalıştırma kılavuzuna)

```sh
DATABASE_URL=postgres://… pnpm admin:add <e-posta> [ad soyad]
```

- E-posta yoksa bekleyen (`pending`) bir `admin` kullanıcı açar; çıktı: "Bekleyen yönetici kaydı açıldı: <e-posta>. Kişi
  ilk Microsoft girişinde bu kayda bağlanır." (çıkış 0).
- Zaten etkin yöneticiyse hiçbir şey yazmaz: "<e-posta> zaten etkin bir yönetici; değişiklik yapılmadı." (idempotent,
  çıkış 0).
- `user` rolündeyse ya da pasifse yöneticiye çevirip etkinleştirir: "<e-posta> yönetici yapıldı ve etkinleştirildi."
- Argüman yok: "Kullanım: pnpm admin:add <e-posta> [ad soyad]", çıkış 2.
- Giriş hatası (çıkış 1): "Geçerli bir e-posta adresi yazın." ya da "Ad soyad en çok 200 karakter olabilir."
- Yapılandırma hatası (çıkış 1): "Yönetici eklenemedi: yapılandırma geçersiz (<kural>)." (ör. üretimde DATABASE_URL yok).
- Veritabanı hatası (çıkış 1): "Yönetici eklenemedi: veritabanına bağlanılamadı ya da kayıt yazılamadı." Adres ve
  parola hiçbir iletide yazdırılmaz.
- Her yazma tek transaction ve denetim kaydı: `actor_id = null`, ayrıntıda `source: "cli"` (Denetim ekranında "Sistem").
- `DATABASE_URL` verilmezse yerel `org_sema`; üretimde açıkça verilmeli. Smoke çıktısı:
  `.superpowers/sdd/2026-12-07-organizasyon-semasi/task-15a-evidence/admin-add-smoke.txt`.

### 2026 bordro parametreleri (tohum, `SEED_PARAMS_2026`)

Hepsi resmî kaynaktan, erişim **2026-12-08**; `verified: false` (yönetici kontrol edip Parametreler ekranında
"Doğrulandı"yı açar). Kaynak adresleri `sourceNote` alanında da durur. **Eksik: yok.**

| Değer | 2026 | Kaynak |
|---|---|---|
| Brüt asgari ücret | 33.030,00 ₺ (net 28.075,50 ₺) | GİB "Asgari ücretten yapılan kesintiler" PDF; ÇSGB asgari ücret sayfası; RG 26.12.2025/33119 |
| SGK işçi + işsizlik | %14 + %1 | SGK İşveren Prim Oranları (https://www.sgk.gov.tr/Content/Post/c7812ea8-5087-413f-aeb5-d3c1d153e11a/Isveren-Prim-Oranlari-2026-01-13-04-52-38) |
| SGK işveren + işsizlik | %21,75 + %2 | aynı SGK sayfası; ÇSGB hesap tablosu (%21,75) |
| İşveren teşvik indirimi | 2 puan (imalat dışı) | SGK "Sigorta Primi Teşvikleri 2026" PDF |
| PEK üst sınırı | 297.270,00 ₺ = 9 × asgari ücret | SGK "Prime Esas Kazanç Miktarları" 2026 |
| SGDP işçi / işveren | %7,5 / %24,75 | SGK İşveren Prim Oranları |
| Gelir vergisi ücret tarifesi | 190.000 / 400.000 / 1.500.000 / 5.300.000 ₺; %15/20/27/35/40 | GİB "Gelir vergisi tarifesi 2026" PDF |
| Damga vergisi | binde 7,59 | GİB 488 s. DVK (1) sayılı tablo (01.10.2025) |
| Asgari ücret GV/DV istisnası | var | GİB "2026 Ücret Geliri" rehberi (GVK 23/18) |

Tam tablo ve tam adresler: `.superpowers/sdd/2026-12-07-organizasyon-semasi/task-15a-evidence/sources.md`.

Tohum yalnız `updated_by is null` satırını (önceki tohum ya da hiç dokunulmamış yıl) günceller; yöneticinin ekrandan
kaydettiği yıl `--force` ile de ezilmez. **Üretimde tohum çalışmaz**: 2026 değerleri üretime yalnız Parametreler
ekranından (ya da T16 kılavuzundaki ilk kurulum adımıyla) girer.

Geliştirme demo toplamı (büyük tohum, 200 aktif kişi, canlı, 12 ay) değişti:
eski yer tutucu (2025 değerleri) **₺285.750.630,88** → 2026 resmî **₺281.747.753,01** (−%1,40). İkincisi tarayıcıda
şema kökünde görülen değerle aynı. Maliyet paketinin testleri sentetik parametre kullanır; değişmedi.
`tests/db.test.ts` tohum karşılaştırması `PLACEHOLDER_PARAMS_2026` takma adı üzerinden yeni değeri bekler (gerekçe
dosyada yorumda).

Tarayıcıda doğrulanan yeniden hesap: yönetici 2026 SGK işveren payını %21,75 → %22,75 yapıp onaylayınca şema kökü
281,7 Mn ₺ → 283,8 Mn ₺ (tam ₺281.747.753,01 → ₺283.752.254,26); değer yürüyüş sonunda tohumla geri alındı.

### Denetim süzgeçleri

`GET /api/audit` artık `actorId` (kullanıcı kimliği ya da `system` = `actor_id is null`), `from`, `to` (İstanbul günü,
`YYYY-MM-DD`, ikisi dahil) ve mevcut `action`, `cursor` alır. Ekran: kişi, işlem, tarih aralığı, temizle; 50'şer kayıt
"Daha eski kayıtları yükle". Süzgeç yalnız bellekte; URL'ye ve depolamaya yazılmaz. Her işlem kodunun Türkçe adı var
(`auditModel.test.ts` sunucudaki `audit(` çağrılarını tarar). Ayrıntı yükleri ücret/maliyet taşımaz; ekran yalnız beyaz
listedeki alanları ("Kaynak" sütunu) gösterir, ham JSON göstermez.

Düzeltme turu 1: yanıtta `actorName` (kullanıcının görünen adı, boşsa `null`) de var; ekran kişiyi adıyla gösterir.

### Saklama ayarı

`/yonetim/ayarlar`: "Süre dolunca sil" varsayılan kapalı; açıkken gün (30–3650). Açmak ya da süreyi kısaltmak onay
ister. Ayrılış tarihi (`left_at`) olmayan pasif kişiler silinmez (ekranda yazılı). Yürüyüşte onay iptal edildi; değer
`null` kaldı.

Doğrulanmayan / sınırlar:
- ÇSGB asgari ücret sayfasının dipnotu işveren SGK'yı %20,75 yazıyor (2025 oranı); SGK tablosu ve ÇSGB'nin kendi hesap
  tablosu %21,75 — o alındı. Yönetici doğrularken bakmalı.
- Asgari Ücret Desteği (günlük sabit destek), imalat 5 puanı ve diğer teşvikler modelde yok (`payroll_params` alanı
  değil).
- Telefonda (≤720 px) dilim tablosunda türetilen "Alt sınır" sütunu gizli (her dilim bir öncekinin üst sınırından
  başlar; açıklama metni söyler).
- Gerçek dokunmatik cihaz, Safari ve Firefox denenmedi; dokunma CDP ile benzetildi.
