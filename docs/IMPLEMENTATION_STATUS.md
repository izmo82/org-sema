# Uygulama Durumu

Neyin yapıldığı, nasıl doğrulandığı ve neyin doğrulanmadığı. Her görev kendi bölümünü ekler.

## Genel durum (Task 16 düzeltme turu 1 sonu, 2026-12-08; son düzeltme dalgası 2026-12-09)

Son düzeltme dalgası (2026-12-09) sonuçları tablonun altında değil, "Son düzeltme dalgası" bölümünde (en güncel sayılar
oradadır; tablo T16/T17 geçmişini gösterir).

Dürüst özet: uygulama yerelde yapıldı ve test edildi; bulutta **hiçbir şey dağıtılmadı**. Ayrıntı ve kanıt yolları aşağıdaki
görev bölümlerinde; doğrulanmamış her şey "Doğrulanmamış" bölümünde, ertelenen küçük bulgular "Bilinen sınırlar" bölümünde.

| Alan | Yapıldı | Otomatik test (T16 düzeltme turu 1) | Tarayıcı yürüyüşü | Doğrulanmadı |
|---|---|---|---|---|
| Maliyet motoru (`packages/cost`) | evet | 32 test / 2 dosya | — (ekranlar üzerinden) | gerçek bordro ile karşılaştırma |
| Alan modeli (`packages/domain`) | evet | 75 test / 6 dosya | — | — |
| Sunucu birim (`server/src/**/*.test.ts`) | evet | 46 test / 4 dosya | — | — |
| API (`tests/*.test.ts`, test DB `org_sema_test`) | evet | 292 test / 11 dosya; aynı 292 test uygulama havuzu `org_sema_rw` rolüyle de | — | gerçek Entra, Azure Blob, Azure PostgreSQL |
| Web (`web/src/**/*.test.ts`) | evet | fix round 3: 596 test / 48 dosya (T17: 552 / 44; önce 542 / 42) | T9–T15b görev ekranları (`task-*-screens`, `task-*-evidence`), T16 üretim paketiyle 11 rota; T17 e2e ve envanter (yukarıda) | gerçek dokunmatik cihaz, gerçek Safari (WebKit emülasyonda doğrulandı), Firefox |
| Dağıtım (Dockerfile) | evet | — | üretim imajı yerelde çalıştı, giriş ekranı | Azure'da çalıştırma |
| Altyapı (Bicep) | yazıldı | — | — | **derlenmedi (az yok), dağıtılmadı** |
| Uçtan uca (Playwright e2e) | evet (T17) | fix round 3: 150 geçti / 61 atlandı / 1 kararsız (azaltılmış hareket, tabanda da) / 18 dosya (fix round 2: 125 / 45 / 18; fix round 1: 97 / 17 / 15; T17 sonu 67 / 12 / 10) | Chromium 1280/768/375 ve WebKit 1280/768 **emülasyonda doğrulandı**; envanter 140 ekran görüntüsü | gerçek cihaz, Firefox |

Toplam: 65 test dosyası, 987 test, çıkış 0 (`task-16-evidence/round1-test.txt`); T16 sonu 63 dosya / 965 test
(`pnpm-test.txt`), T16 öncesi taban 62 dosya / 955 test (`pnpm-test-baseline-c9046b1.txt`). Düzeltme turu 1'de üç eski
testin yalnız örnek metni değişti (Z1, aşağıda nedeni); başka eski test değişmedi. Tür denetimi temiz (`round1-typecheck.txt`).
Web derlemesi başarılı, Vite'ın 500 kB parça uyarısıyla (`round1-build.txt`).

Task 17 sonu (2026-12-08): `pnpm test` 67 dosya / 997 test, çıkış 0 (`task-17-evidence/final-pnpm-test.txt`; +10 yeni
test, eski testlerden hiçbiri değişmedi); `pnpm e2e` 67 geçti / 12 atlandı (`final-pnpm-e2e.txt`); tür denetimi temiz
(`final-typecheck.txt`); web derlemesi 500 kB uyarısız, giriş parçası 136,45 kB (`final-web-build.txt`);
`pnpm audit --audit-level high` temiz (`final-audit.txt`). Ayrıntı: "Uçtan uca, erişilebilirlik, performans ve envanter".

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
(12 ay)" ("Efor payı maliyeti" 2026-12-14'te kullanıcı isteğiyle kaldırıldı; bkz. "Hastaneler: sıfırlanan maliyet kadroda"). Senaryo + yönetici: kişi satırı ya da birim grubu başka sütuna sürüklenir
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

## Dağıtım tanımları ve uyum belgeleri (Task 16, 2026-12-08)

Yeni: `deploy/Dockerfile`, `.dockerignore`, `infra/azure/main.bicep` + `main.parameters.example.json`, `docs/KVKK.md`,
`docs/THREAT_MODEL.md`, `docs/TRACEABILITY.csv`, `docs/SURUM_NOTLARI.md`, `docs/runbooks/{kurulum,yedek-geri-donus,
veri-ihlali-72-saat,anahtar-rotasyonu}.md`. Kod: API derlenmiş web'i sunar (`server/src/webDist.ts`, `WEB_DIST_DIR`;
ayarlanmazsa davranış öncekiyle aynı), 10 yeni test (`tests/web-dist.test.ts`). Kanıtlar:
`.superpowers/sdd/2026-12-07-organizasyon-semasi/task-16-evidence/`.

Ne çalıştırıldı ve görüldü:
- `docker build -f deploy/Dockerfile .` (arm64, bu Mac): başarılı (`docker-build.txt`). Web derleme aşaması `harness`
  içeren bir paket çıkarsa derleme durur; çıkmadı.
- `docker buildx build --platform linux/amd64` (Azure Container Apps mimarisi): başarılı; imaj içinde `uname -m` =
  `x86_64`, kullanıcı kimliği `1000` (`node`, root değil), `sharp` yüklendi (`docker-build-amd64.txt`). Yalnız derlendi;
  amd64 imaj sunucu olarak çalıştırılmadı.
- arm64 imaj yerelde `NODE_ENV=production` ile bir kez çalıştırıldı (127.0.0.1:4381; 4380 bu depodan önceden açık bir
  geliştirme API'siyle doluydu, ona dokunulmadı): Docker sağlık denetimi `healthy`, `/api/health` 200, HSTS ve CSP
  başlıkları var, `/`, `/sema`, `/yonetim/kullanicilar` → `index.html` 200, `/api/yok` JSON 404, oturumsuz `/api/org` 401,
  günlükte hata satırı 0 (`prod-container-run.txt`, `prod-container-logs.txt`). Kapsayıcı kaldırıldı.
- Üretim CSP'si altında derlenmiş paket tarayıcıda: üretim imajında giriş ekranı; aynı `web/dist` + aynı CSP ile oturumlu
  11 rota ve 404 sayfası: **0 CSP ihlali**, yeni konsol hatası yok; olumlu kontrol (enjekte `<style>`/`<script>`) engellendi
  ve raporlandı. Üretim paketinde Harness sayfası ve geliştirme giriş formu yok (`prod-csp-browser.md`, ekranlar `01`–`05`).
- `az bicep build` **çalıştırılmadı (az yok)**; kurulmadı. Bicep, `/Users/server/intranet/infra/azure/main.bicep`
  kalıbından (o depoda CI'da derlenen dosya) uyarlandı; bu dosya hiç derlenmedi, hiçbir aboneliğe dağıtılmadı.

## Task 16 düzeltme turu 1 (2026-12-08)

İnceleme "Needs fixes" verdi; bulgular ve kararlar `.superpowers/sdd/2026-12-07-organizasyon-semasi/task-16-fix-round-1.md`.
Kanıtlar `task-16-evidence/round1-*.txt`. Bu turda da **hiçbir şey Azure'a dağıtılmadı, Bicep derlenmedi** (az yok).

| Bulgu | Değişiklik | Test / kanıt |
|---|---|---|
| I1 kaynak kilidi | `FRONT_DOOR_ID` (isteğe bağlı GUID; verilmezse etkisiz). Verilirse `onRequest` kancası `X-Azure-FDID` yoksa ya da farklıysa 403 `forbidden` döner; yalnız `GET /api/health` muaf. Kanca hız sınırından önce: reddedilen istek kova harcamaz. Bicep: `FRONT_DOOR_ID = edge.properties.frontDoorId`, girişte `ipSecurityRestrictions` (AzureFrontDoor.Backend aralıkları, `frontDoorBackendCidrs`). `TRUST_PROXY_HOPS=2` gerekçesi Bicep'te. | `tests/front-door.test.ts` (7 test); gerçek süreç 127.0.0.1:4381 (4380 başka süreçte dolu): `round1-fdid-live.txt` |
| I2 en az yetkili DB | `server/migrations/007_app_role.sql`: `org_sema_rw` (NOLOGIN; tablolarda S/I/U/D, `audit_log` yalnız S/I, `schema_migrations` yalnız S, dizilerde USAGE, varsayılan yetkiler). Migrate işi `APP_DB_PASSWORD` verilirse `org_sema_app` girişini açar/günceller (`ensureAppLogin`). Sırlar: `DATABASE-URL` (uygulama girişi, yalnız API) ve `DATABASE-URL-MIGRATE` (yönetici, yalnız migrate ve acil durum psql). İki kimlik: `app` ve `ops`, sır başına Key Vault rolü. | `tests/app-role.test.ts` (10 test; rol `SET ROLE` ile, giriş açma transaction içinde geri alınır); tüm API testleri `TEST_APP_ROLE=org_sema_rw` ile 292/292 + olumsuz kontrol: `round1-app-role-api-suite.txt` |
| I3 erişim yolu | `docs/runbooks/erisim-yolu.md`: Key Vault (Bicep / ARM / geçici IP kuralı + tam geri alma), psql işi (Bicep'te elle tetiklenen iş; olağan kip `org_sema_app`, acil durum kipi yönetici), Blob, `exec`. Dört kılavuzdaki her veri düzlemi komutu bu yola çevrildi. | belge; **denenmedi** |
| Z1 sağlık örneği | `person.specialCaseHint` ve Excel şablonu: "Ör. yarı zamanlı, stajyer. Sağlık bilgisi yazmayın."; tohumdaki "Engelli indirimli" → "Stajyer". Hukuki karar KVKK.md §3'te açık. | `tests/db.test.ts`, `web/src/chart/chartData.test.ts`, `web/src/admin/personForm.test.ts` — yalnız örnek metin değişti (neden: Z1 kararı; test edilen davranış aynı) |
| Z2 statik önbellek | Web rotaları hız sınırı dışında (`rateLimit: false`); parmak izli `/assets/*` → `public, max-age=31536000, immutable`; `index.html` ve her `/api` yanıtı `no-store`. | `tests/web-dist.test.ts` (yeni testler: iki başlık, `/api` no-store, 320 statik istek sınırsız) |
| M1 tanılama | Front Door (erişim, sağlık yoklaması, WAF) ve PostgreSQL günlükleri Log Analytics'e (`edgeDiag`, `pgDiag`). | Bicep; **derlenmedi** |
| M3 CA deposu | "Doğrulanmamış" PostgreSQL TLS maddesi düzeltildi (Node yerleşik Mozilla deposu). | belge |
| M4 m.11 | `docs/KVKK.md` §8: denetim ve senaryo işlemlerindeki ad/unvan kopyaları dışa aktarmada yok; tamamlayan iki SQL (ücret alanı çıkarılır). | SQL `org_sema_test`'te `org_sema_rw` rolüyle denendi: `round1-kvkk-sql.txt` |
| M6 MIME | `.ttf .jpg .jpeg .gif .avif .webmanifest` eklendi; tanınmayan uzantı açılışta dosya yolunu ve düzeltme yerini söyleyen iletiyle düşer. | `tests/web-dist.test.ts` |

Notlar:
- I2 kırmızı koşusu: migration testlerden önce yazıldığı için `tests/app-role.test.ts` kırmızı koşuda zaten geçiyordu
  (`round1-red.txt`); rolün gerçekten uygulandığı `TEST_APP_ROLE` koşusu ve olumsuz kontrolüyle gösterildi.
- `org_sema_rw` varsayılan yetkileri sonraki migration'ların açacağı tabloları da kapsar; yalnız-ekleme bir tablo açan
  migration UPDATE/DELETE'i kendisi geri almalıdır (`007_app_role.sql` yorumu).
- Geliştirme veritabanı `org_sema` yeniden tohumlanmadı; eski "Engelli indirimli" örneği orada durabilir (`pnpm db:seed`).


## Uçtan uca, erişilebilirlik, performans ve envanter (Task 17, 2026-12-08)

Kanıtlar `.superpowers/sdd/2026-12-07-organizasyon-semasi/task-17-evidence/`, envanter ekran görüntüleri
`docs/evidence/envanter/`. Bütün tarayıcılar Playwright 1.65.2 ile **emülasyon**: gerçek iPhone, iPad, Safari ya da
dokunmatik cihazda **denenmedi** ("gerçek cihazda denenmedi").

### Uçtan uca testler (`pnpm e2e`, `e2e/`)

Altyapı: e2e kendi sunucularını açar (API 4390, Vite 5390; üretim kipi 4391 + sahte Entra yardımcısı
4392). Veritabanı e2e'nin kendi veritabanı `org_sema_e2e` (fix round 1, Z3): yapılandırma sunuculardan önce açar ve
göç uygular, koşu bitip sunucular durunca siler (`E2E_REUSE=1` iken korunur); vitest `org_sema_test`'i kullanır, ikisi aynı
anda koşabilir. Her test dosyası kendi tohumunu yükler. e2e API'si `TRUST_PROXY_HOPS=1` ile açılır ve her test kendi
`X-Forwarded-For` adresini gönderir (hız sınırı kovası testler arasında paylaşılmaz; üretim kipi bu başlığa güvenmez).

| Proje | Dosyalar | Sonuç (fix round 1, `task-17-evidence/round1-e2e.txt`; T17 sonu `final-pnpm-e2e.txt`) |
|---|---|---|
| chromium-1280 | chart, scenario, hospitals, roles, allocation, import, a11y, quiet-focus, move-dialog, drop-reveal, lazy-route | 23 geçti (T17: 16) |
| chromium-768-touch | chart, scenario, hospitals, roles, quiet-focus, move-dialog, drop-reveal | 15 geçti (T17: 10; dokunarak sürükleme CDP ile) |
| chromium-375-touch | chart, scenario, hospitals, roles, a11y, quiet-focus, move-dialog, drop-reveal, edge-scroll, lazy-route | 22 geçti (T17: 14; dokunarak sürükleme CDP ile) |
| webkit-1280 | chart, scenario, hospitals, roles, allocation, import, quiet-focus, move-dialog, drop-reveal | 17 geçti (T17: 12) |
| webkit-768-touch | chart, scenario, hospitals, roles, quiet-focus, move-dialog, drop-reveal | 15 geçti (T17: 10; sürükleme fareyle, aşağıda) |
| firefox-1280 | webkit-1280 ile aynı dosyalar | 17 **atlandı** (aşağıda) |
| reduced-motion (Chromium 1280) | motion | 2 geçti |
| prod-dist (Chromium 1280, üretim kipi) | csp | 3 geçti |
| **Toplam** | | **97 geçti, 17 atlandı, 0 başarısız** (11,2 dk; T17 sonu 67 / 12 / 0, 7,3 dk) |

Atlananlar ve nedenleri:
- **firefox-1280:** Firefox 159 bu makinede (macOS 27) açılmıyor; yapılandırma açılışta yoklar, testler nedeniyle birlikte
  atlanır (`E2E_FIREFOX_BROKEN`). Firefox **hiç denenmedi**.
- **WebKit dokunmatik (768):** Playwright WebKit'te dokunma hareketi (touchstart/move) üretemiyor; sürükleme WebKit'te fareyle,
  dokunarak sürükleme yalnız Chromium'da (CDP `Input.dispatchTouchEvent`). Hastanelerde WebKit dokunmatikte taşıma
  "Başka hastaneye taşı…" menüsüyle.
- **Telefon (375):** küçük tohumda bile departman kartlarının hepsi ilk ekrana sığmaz (tasarım: `viewport.ts`
  `departmentsFloor`); test dokunarak kaydırıp son kartı tuvale getirir. Senaryo sürüklemesinde kaynak ve hedef aynı anda
  görünmüyorsa kamera dokunarak kaydırılır (`framePair`).

### Erişilebilirlik (axe-core 4.14.1, `e2e/a11y.spec.ts`)

WCAG 2.0/2.1/2.2 A ve AA kuralları; Chromium 1280 ve 375 dokunmatikte giriş, tüm canlı ekranlar, yönetim ekranları,
senaryo kipi (şema, kişi düzeyi, bilgi kartı, hastaneler), yeni senaryo iletişim kutusu, dağıtım sonucu; yönetici ve
kullanıcı. **Ciddi/kritik ihlal 0; başka etkide de ihlal 0** (`a11y-chromium-1280.json`, `a11y-chromium-375-touch.json`).

### Azaltılmış hareket (`e2e/motion.spec.ts`, proje `reduced-motion`)

`requestAnimationFrame` ile her karede kamera katmanı, düğümler, sayaçlar ve sürükleme kopyası örneklenir; en uzun
kesintisiz hareket ölçülür. Sınır kısıtın kendisi: ölçülen süre ≤120 ms (fix round 1, Z2; önceki tek kare payı kaldırıldı). Azaltılmış harekette sayaç 0 ms (anlık), bırakma oturması
67 ms; denetim bağlamında (hareket tercihi yok) aynı adımlar 317 ms ve 617 ms (ölçümün boş olmadığını gösterir). Sayaçlar
her iki bağlamda tam biçimli son değere oturur (görünen metin = ekran okuyucu metni).

### Üretim paketi CSP (`e2e/csp.spec.ts`, proje `prod-dist`)

API üretim kipinde `web/dist`'i sunar; `FRONT_DOOR_ID` yok, geliştirme girişi 404, giriş sahte Entra ile. Yönetici ve
kullanıcıyla her ekran ve etkileşim (bilgi kartı, yeni senaryo, fark ayrıntısı, dağıtım, Excel indirme): **CSP ihlali 0,
yakalanmamış hata 0**; HTML'de CSP başlığı, HTML ve `/api` yanıtlarında `no-store`.

### Bu görevde bulunan ve düzeltilen hatalar (önce kırmızı test)

| # | Hata | Düzeltme | Kırmızı / yeşil |
|---|---|---|---|
| D1 | Şema düğümlerinin erişilebilir adı görünen metni içermiyordu (WCAG 2.5.3, axe `label-content-name-mismatch`, ciddi; her şema ekranında) | `web/src/chart/nodeLabel.ts`: ad görünen sırayla başlar, tür/tam maliyet/fark/gizli öğeler parantez içinde korunur; kart parçaları arasında boşluk; baş harf rozeti CSS `::before` ile | `nodeLabel.test.ts` (9 test): `defect1-label-in-name-RED/GREEN.txt`, `defect1b-…`; e2e `defect1-a11y-e2e-RED.txt` → a11y yeşil |
| D2 | Üretim paketinde katı CSP altında `script-src eval` ihlali (zod v4 nesne şeması kurulurken `new Function` yoklaması); yönetici ve kullanıcı ekranlarında | `web/src/zodConfig.ts` (`z.config({ jitless: true })`), `main.tsx`'in ilk içe aktarımı | `zodConfig.test.ts`: `defect2-zod-jitless-unit-RED/GREEN.txt`; e2e `defect2-csp-zod-eval-RED/GREEN.txt` |

Eski testlerden hiçbiri değişmedi.

### Performans

**Paket boyutu** (`web-build-before.txt` → `final-web-build.txt`): giriş parçası 1.065,19 kB (gzip 323,72 kB) →
136,45 kB (gzip 41,44 kB). Ekranlar `React.lazy` ile ayrı parçalarda (yüklenirken ana alanda "Yükleniyor", parça
yüklenemezse ağ hatası + "Yeniden dene"); `react`/`react-router` (256,73 kB) ve `motion` (173,85 kB) ayrı, uzun
önbelleklenen parçalarda. zod ve `@os/*` bilerek giriş tarafında (D2: ayar şemalardan önce çalışmalı). Vite'ın 500 kB
uyarısı yok. Üretim CSP taraması bölünmüş paketle yeşil.

**Kare hızı** (`tests/perf/chart-fps.ts`, Task 10 yöntemi; e2e Vite geliştirme sunucusu, büyük tohum, Chromium 1280×800;
`perf-chart-fps-chromium.txt`, `perf-chart-fps-chromium-cpu4.txt`):

| Senaryo | ort. fps | p95 kare | >33 ms | ort. fps (CPU ×4) | >33 ms (CPU ×4) |
|---|---|---|---|---|---|
| Kaydırma, genel bakış | 60 | 16,8 ms | 0 | 60 | 0 |
| Tekerlek yakınlaştırma (ayrıntı geçişleriyle) | 59,5 | 16,7 ms | 2 | 57,3 | 5 |
| Kaydırma, kişi ayrıntısı | 60 | 16,7 ms | 0 | 60 | 0 |
| Tekerlek yakınlaştırma, kişi ayrıntısından | 60 | 16,7 ms | 0 | 59,5 | 1 |
| Filtreli şema | 59,7 | 16,8 ms | 1 | 58,7 | 3 |
| **Senaryoda kart sürükleme (200 kişi)** | **60** | 16,7 ms | 0 | **59,9** | 0 |

Dokunmatik (iki parmak) kare hızı ve gerçek GPU ölçülmedi.

### Bağımlılık denetimi

`pnpm audit --audit-level high`: temiz (`final-audit.txt`). Yeni çıkan yüksek düzey `unzipper` (Zip Slip,
GHSA-2756-j7rr-9464; `exceljs>unzipper@0.10`) için `pnpm-workspace.yaml`'a `'exceljs>unzipper': ^0.12.4` eklendi (sunucu
Excel'i `wb.xlsx.load` ile JSZip üzerinden okur; unzipper yalnız kullanılmayan akış okuyucusunda, 0.12'de aynı API).
Kalan **orta** düzey: `glob` (`exceljs>archiver>…>archiver-utils>glob@7`, Excel yazma yolu; `glob` dizin taraması
kullanılmıyor) — bilinen sınır. **semgrep ve gitleaks: çalıştırılmadı (araç yok).**

### Envanter yürüyüşü (kullanıcının ilk isteği)

`e2e/inventory.spec.ts`, `ENVANTER=1 pnpm e2e --project 'envanter-*'`: Chromium 1280 (fare), 768 dokunmatik, 375
dokunmatik; büyük (200 kişi) ve küçük (8 kişi) tohum; yönetici ve kullanıcı. 27/27 geçti (`envanter-run.txt`; fix round 1
sonrası envanter + ekran parçası durumları 31/31, `round1-envanter-run.txt`); her adımın
neyi doğruladığı `envanter-envanter-<proje>.json`. Yürüyüş e2e yığınında (önce `org_sema_test`, fix round 1'den beri `org_sema_e2e`; aynı tohum betiği) yapıldı;
`org_sema` ayrıca büyük tohumla yeniden yüklendi (`org-sema-seed-large.txt`). Ekran görüntüsü alınmadan önce sayaçların
son değerine oturması beklenir. Dosya adı `<rol>-<genişlik>-<no>-<madde>.png`; aşağıda 1280 yolu, aynı ad `-768-` ve
`-375-` ile de var (istisnalar belirtildi).

| Madde | Ekran görüntüsü (`docs/evidence/envanter/`) | Durum |
|---|---|---|
| İlk ekran şema | `admin-1280-01-sema-ilk-ekran.png` | emülasyonda doğrulandı |
| Departman üzerine gelince: görev (sorumlu), hizmet verilen hastaneler, maliyet | `admin-1280-02-departman-bilgi-karti.png` | emülasyonda doğrulandı (dokunmatikte dokunuşla) |
| Birim: aynı | `admin-1280-03-birim-bilgi-karti.png` | emülasyonda doğrulandı |
| Kişi kartları baş harf rozetiyle; üzerine gelince unvan, maliyet, başlangıç | `admin-1280-04-kisi-kartlari-bas-harf.png`, `admin-1280-05-kisi-bilgi-karti.png` | emülasyonda doğrulandı |
| 5–10 kişi ve 200 kişi | `admin-1280-28-sema-kucuk-tohum.png`, `admin-1280-29-kucuk-tohum-bilgi-karti.png`, `user-1280-37-sema-kucuk-tohum.png`; 200 kişi: 01–05 | emülasyonda doğrulandı |
| Sürükle-bırak taşıma / ekleme, özet revizyonu | `admin-1280-09-senaryo-taslak.png`, `-10-senaryo-surukle-birak-tasima.png`, `-11-senaryo-degisiklik-listesi.png`, `-11b-senaryo-fark-ozeti.png`, `-12-senaryo-kisi-ekle-net-maliyet.png`, `-13-senaryo-kisi-eklendi.png` | emülasyonda doğrulandı; fix round 1'den beri her genişlikte 200 kişi ve departmanlar arası taşıma (375'te kenar kaydırmasıyla: `admin-375-10b-buyuk-tohum-kenar-kaydirma.png`); tek işaretçili "Taşı…" `-10c-senaryo-tasi-iletisim.png`, `-10d-senaryo-tasi-sonuc.png` |
| Birim filtresi ve liste | `admin-1280-06-sema-birim-filtresi.png`, `-07-liste-birime-gore.png`, `-08-liste-birim-filtresi.png` | emülasyonda doğrulandı (dar ekranda çip yerine "Filtre 1 seçili") |
| Hastane kadro listesi ve hastaneler arası taşıma | `admin-1280-17-hastaneler-kadro-maliyet.png`, `-18-hastane-tasima-iletisim.png`, `-19-hastane-tasindi.png` | emülasyonda doğrulandı (yürüyüşte menüyle; sürükleme `e2e/hospitals.spec.ts`) |
| Kişi başına hastane efor %; hastane maliyeti; dağıtıcı tek tık | `admin-1280-20-efor-yuzdesi-hastane-basina.png`, `-17-…` (kadro ve efor payı maliyeti), `-21-dagitim-kurulum.png`, `-22-dagitim-sonuc-tek-tik.png` | emülasyonda doğrulandı |
| Net → işveren maliyeti ×12 ("Yıllık maliyet (12 ay)") | `admin-1280-12-senaryo-kisi-ekle-net-maliyet.png` (önizleme), `-23-bordro-parametreleri.png`, kartlar 02/03/05 | emülasyonda doğrulandı; gerçek bordroyla karşılaştırılmadı |
| Yıllık ücret artışı | `admin-1280-14-senaryo-ucret-artisi.png` (375: `admin-375-14a-senaryo-ucret-artisi-alani.png`) | emülasyonda doğrulandı |
| Senaryo taslak → onay | `admin-1280-15-senaryo-onay-iletisim.png`, `-16-senaryo-onaylandi-canli.png` | emülasyonda doğrulandı (onaydan sonra taşınan ve eklenen kişi canlıda) |
| Roller (kullanıcı her şeyi görür, hiçbir şeyi değiştiremez) | `user-1280-30-sema-bilgi-karti.png` … `user-1280-36-yonetim-ret.png`, `user-1280-37-…` | emülasyonda doğrulandı (görünür yazma denetimi 0; doğrudan API yazması 403) |
| Excel içe aktarma | `admin-1280-24-ice-aktar-baslangic.png`, `-25-ice-aktar-hatalar.png`, `-26-ice-aktar-onizleme.png`, `-27-ice-aktar-tamamlandi.png` | emülasyonda doğrulandı |
| Borçlu yakalamalar (T15b): işe giriş hastane yok; departman + hastane yok; "Hastane ekle" yolu | `admin-1280-ise-giris-hastane-yok.png`, `admin-1280-ise-giris-departman-hastane-yok.png`, `admin-1280-ise-giris-hastane-ekle-iletisim.png`, `admin-1280-ise-giris-hastane-eklendi-geri-donus.png` | emülasyonda doğrulandı: "Hastane ekle" hastane ekleme kutusunu açar; kaydedince aynı ekrana (liste) dönülür, işe giriş engeli kalkar |

Eksik madde yok. Gerçek cihazda hiçbir madde denenmedi.

### Task 17 fix round 1 (tasarım incelemesi R1–R6, Z1–Z3)

- **Sessiz odak (R1):** koddan taşınan odak (iletişim kutusu kapanınca, `showNode`) bilgi kartını açmaz
  (`web/src/components/quietFocus.ts`); kart yalnız kullanıcının kendi klavye hareketiyle (Tab, oklar) hemen, üzerine
  gelmeyle 120 ms sonra ya da dokunuşla açılır. Telefonda başlık ve komut satırı örtülmez. `quiet-focus.spec.ts` (her
  tarayıcı projesi), `quietFocus.test.ts`.
- **"Taşı…" (R5b, WCAG 2.2 SC 2.5.7):** senaryo taslağında kişi ve birim için sürüklemeye tek işaretçili seçenek: bilgi
  kartı eylemi, geniş komut satırında "Taşı…", telefonda "Düzenle" → "Taşı…". İletişim kutusu hedef departman / birim /
  yönetici seçtirir; işlem ve doğrulama sürükle-bırakla aynı (`dropToOp`; ret nedeni aynı Türkçe metin). Birim için hedef
  departman. Sürükleme yerinde. `web/src/scenario/moveModel.ts` (+8 test), `move-dialog.spec.ts`.
- **Bırakınca taşınan kart ekranda (R5a'da bulunan hata):** hedef tuvalin alt kenarındayken taşınan kişi bir alt satıra,
  tuvalin dışına yerleşiyordu ("Taşındı" görünmüyordu). Bırakma oturunca kamera en az kaydırmayla taşınan kartı gösterir
  (`useChartDrag.afterLayout` → `vp.focus`; azaltılmış harekette ≤120 ms). `drop-reveal.spec.ts` (önce kırmızı).
- **Telefonda büyük tohumda kenar kaydırmalı sürükleme (R5a):** `edge-scroll.spec.ts` (chromium-375-touch), envanter
  `admin-375-10b-buyuk-tohum-kenar-kaydirma.png` (departmanlar arası). Envanter senaryo yürüyüşü artık her genişlikte büyük
  tohumla ve departmanlar arası taşımayla (11b'de kaynak −, hedef +).
- **Safari/WebKit'te bilgi kartı düğmeleri (bu turda bulunan hata):** Safari basılan düğmeye odak vermediği için kart
  odak kaybında kapanıyor, "Taşı…" ve "Dalı kapat" dokunuşu boşa gidiyordu. Kart içindeki basış sürerken (tıklamaya dek, en
  çok 1 sn) odak kaybı kartı kapatmaz (`HoverCard.tsx` `closesOnBlur`, +3 test; webkit-768-touch `move-dialog` önce kırmızı).
- **Ekran parçası durumları (R6, M8):** gecikmede ana alanda "Yükleniyor…", yüklenemezse ağ hatası + "Yeniden dene"; ray ve
  başlık yerinde, blok tam ekran yüksekliğinde değil. `lazy-route.spec.ts`, envanter 38/39.
- **Kullanıcı rolünde salt okunur senaryo (R4):** envanter 34/34b (her genişlik), `user-375-32` "İşlemler" menüsü açık.
- **Sonuçlar (2026-12-08):** `pnpm test` 69 dosya / 1014 test (T17 sonu 67 / 997; +17 yeni, eski testlerden yalnız
  gerekçesi raporda yazılı e2e değişiklikleri); tür denetimi temiz; web derlemesi temiz (giriş 137,13 kB); `pnpm e2e` 97
  geçti / 17 atlandı / 0 başarısız (`round1-e2e.txt`); envanter 31/31 (`round1-envanter-run.txt`). Kanıtlar
  `task-17-evidence/round1-*`, ayrıntı `task-17-report.md` "Fix round 1".
- **Ortak yazma denetimi listesi (Z1):** `e2e/support/write-controls.ts` (roles + envanter), "Yeni kişi (işe giriş)" ve
  "Taşı…" dahil. **Azaltılmış hareket sınırı (Z2):** ≤120 ms. **e2e veritabanı (Z3):** `org_sema_e2e` (yukarıda).

### Task 17 fix round 2 (yeniden inceleme: F1–F5, Z4–Z11)

- **Onay iletişim kutusu (F1):** canlıya yazılacak tutar artışsız yapısal farktır ("Canlıya yazılacak yıllık maliyet farkı
  (artışsız)"; onay sonrası canlı − önceki canlı ile aynı, `approve-summary.spec.ts` 1280 + 375). Ücret artışının (ya da
  farklı parametre yılının) etkisi ayrı, kesik çerçeveli "öngörü" satırında; canlıya yazılmadığı ve "Artışlı görünüm" ile
  görüldüğü yazılı. `approveSummary` (`data.ts`, +4 test).
- **"Tablet genişliğinde tam" (F2, F3, F4, Z6), `tablet-fit.spec.ts`:** 768'de kişi kartı tuvalde kalır (komut satırını örtmez); sığmazsa
  içi kayar, görünür kaydırma ipucu taşır ve her efor satırı kaydırılarak bütün görünür; hastaneler panosu iki bütün sütun gösterir, yana kaydırınca bütün sütunlara oturur ve
  "{n} hastane · diğer sütunlar için panoyu yana kaydırın" ipucu görünür; içe aktarma "Sorun" metinleri sarar; personel
  listesi ve senaryolar tablosu yana kaymadan sığar (dar yazı, sarılan başlıklar), sütun düşürülmedi.
- **Antette senaryo adı (Z5):** tablette ad üç satıra kadar sarar ("· Sürüm n" altında); ≥1025'te bağlam hücresi adın en az
  12 karakterini gösterecek genişlikten kısalmaz (`nameMinCh`), sığmazsa ipucu ikinci satıra iner ve ad sarar. Tam ad
  `title`'da. Yoklama (`round2-Z5-bar-rows-*`): kesik ad 32 → 0 durum, başka hücrenin satır atladığı durumlar aynı.
- **Tuval denetimleri (Z4):** "Görünüm" ve gösterge düğmeleri opak; odak/gösterme/bırakınca gösterme denetimlerin altında
  kalmaz (`chartPad` ölçülen gösterge yüksekliği, `centerOn` dolgulu alan). **Bildirim (Z7):** iletişim kutusunun üstünde
  (üst katman). **"Taşı…" açılışı (Z8):** her kişi ve birimde "Zaten burada". **E tuşu (Z9):** klavye yardımında yazılı.
  **Envanter (Z10, F5):** aynı departmana düşen çift yürüyüşü düşürür; tam sayfa görüntü sayfa başından.
- **Sonuçlar (2026-12-08):** `pnpm test` 69 dosya / 1028 test (+14; eski testlerden yalnız `moveModel.test.ts`'te iki
  beklenti Z8 gereği değişti, gerekçesi testte); tür denetimi temiz; web derlemesi temiz (giriş 138,51 kB); `pnpm e2e`
  125 geçti, 45 atlandı, 0 başarısız (`round2-e2e.txt`); envanter 31/31, 140 ekran görüntüsü (`round2-envanter-run.txt`). Kanıtlar `task-17-evidence/round2-*`,
  ayrıntı `task-17-report.md` "Fix round 2".

### Task 17 fix round 3 (yeniden inceleme 2: N1, Z12–Z16)

- **Kalıcı kutu açıkken bildirim (N1):** bildirim yığını en üstteki açık kalıcı kutunun içine taşınır (portal; üst
  katmanda, yeri aynı): × fare, dokunuş ve klavyeyle çalışır, bildirime dokunuş alttaki düğmeye ya da perdeye geçmez.
  Bildirim görünürken kutu alttaki bildirim şeridine taşmaz (`--toast-reserve`; uzun kutu iki yandan kısalır, gövdesi
  kayar, eylem satırı bütün). Onayla kutu söküldüğü anda gelen bildirim için kopuk yığın gösterilmez, sayfaya dönünce
  gösterilir (envanterin bulduğu hata). e2e `toast-layer.spec.ts` (1280, 768, 375; Chromium ve WebKit).
- **Odak (Z12):** tarayıcıda yeniden üretilemedi (Chromium, WebKit); yığın en üste alınırken içindeki odak yine de
  korunur (birim testi).
- **Onay öngörüsü (Z13):** etiket tutarın içerdiğini söyler: artış, parametre yılı ya da ikisi; yüzde `formatPercentTR`.
- **Ölü sınıf (Z14):** `hovercard--scrolls` kaldırıldı; `scrolls` kaydırma ipucunu yönetir.
- **768 liste ve senaryolar (Z15):** sütun arası 8 px, "(12 ay)" bölünmez (`fmt.annualCost` bölünmez boşluk), sayısal
  başlıkta sıralama simgesi etiketin sağında; hiçbir sütun düşmedi, liste yine yana kaymadan sığar.
- **Yeniden çekimler (Z16):** `admin-1280-16` kartsız; `admin-768-05` "Düzenle" satırı kart genişliğinde.
- **Sonuçlar (2026-12-08):** `pnpm test` 71 dosya / 1042 test (+14; eski test değişmedi); tür denetimi temiz; web
  derlemesi temiz (giriş 139,88 kB); `pnpm e2e` 150 geçti, 61 atlandı, 1 başarısız (`round3-e2e.txt`: azaltılmış harekette sürükle-bırak oturması 120 ms'yi aştı; tabanda da kararsız, 5 tekrarda 2 kez, `round3-motion-repeat5-base.txt`); envanter 31/31, 140 ekran görüntüsü
  (`round3-envanter-run.txt`). Kanıtlar `task-17-evidence/round3-*`, ayrıntı `task-17-report.md` "Fix round 3".

## Son düzeltme dalgası (dal incelemesi A/B/C, 2026-12-09)

Kaynak: `.superpowers/sdd/2026-12-07-organizasyon-semasi/final-fix-wave.md`; rapor `final-fix-report.md`, kanıtlar
`final-fix-evidence/`. Her ürün hatası önce kırmızı test (taban 46e7cca), sonra yeşil.

- **Onay listesi (F-B1):** onay yalnız kullanıcının gördüğü listeyi uygular. Senaryo bu arada değiştiyse yeniden denenmez:
  liste yenilenir, "değişti" uyarısıyla yeniden onaya sunulur; kaydedilmemiş işlem varken onay düğmesi kapalıdır.
- **Senaryo işlemi doğrulaması (F-A2):** ad 1–200 (kırpılır), açıklama ≤2000, renk '' ya da #rrggbb, sicil 1–50,
  fotoğraf işareti senaryoda hep yok, ücret tavanı 1.000.000.000,00 TL (kuruşta 10^11; kişi ucu ve Excel de). Onay her
  işlemi sıkı şemayla yeniden okur; geçersiz eski işlem varsa hiçbir şey yazılmadan 409 `invalidValue`. Eski işlemler
  gevşek şemayla okunmaya ve geri alınmaya devam eder.
- **Ayrılış tarihi (F-A3):** işe başlama ≤ ayrılış ≤ bugün + 366 gün (sunucu ve form). Saklama silmesi en geç tarihten
  sayar: `greatest(left_at, left_recorded_at)`. Karar: eski kayıtlarda `left_recorded_at` boş, saat `left_at`'ten
  işler (geri doldurma yok; KVKK silmesini geciktirmemek için).
- **Parametre eşzamanlılığı (F-A1):** `payroll_params.revision`; kayıt `x-params-revision` ile gelir, uyuşmazsa 409
  `paramsStale` ve kayıt yazılmaz. Denetim kaydı önce/sonra değerlerini tutar. Karar: uyarıdan sonra bilerek yeniden
  kaydetmek yeni revizyonla üstüne yazmaktır.
- **Azaltılmış hareket (F-B2):** ikinci geçiş gelirse yay yerine anlık atlama; `motion.spec` 10 tekrarda 20/20.
- **Belge başlığı (F-B3):** her ekran kendi başlığını verir (`Ekran · Senaryo: ad · Organizasyon şeması`; giriş ekranı dahil).
- **Hata raporu (F-C1):** içe aktarmada hataların tamamı "Hata raporunu indir" ile Excel (yalnız yönetici, denetim
  kaydına yazılır, tutar yok); ekranda ilk 500 ve sınır yazılı.
- **Sürüm notları (F-C2):** `docs/SURUM_NOTLARI.md` gönderilenle uyumlu (e2e var, Parametreler kullanıcıya salt okunur,
  işe giriş, kişi düzenleme/ayrılış, hastane ekleme/düzenleme, dağıtıcı işareti, "Taşı…", "Artışlı görünüm").
- **Bildirim payı (F-T1):** yığın boşalınca, kutu değişince ya da kalkınca `--toast-reserve` temizlenir; pay en çok 25dvh.
- **İşe giriş → Hastane ekle (Z-C1):** hastane eklenince ya da vazgeçilince işe giriş kutusuna dönülür, yazılanlar korunur,
  yeni hastane seçili. Eski `inventory.spec` (439) ve `toast-layer.spec` (`hireWithToast`) elle yeniden açma adımı geri
  dönüşü sınayan adımla değişti; gerekçe dosyalarda.
- **Rol denetimi (Z-C2):** yazma denetimleri listesi tr anahtarlarından türetilir (düğme, anahtar, metin kutusu, bağlantı);
  yöneticide her biri bulunur, kullanıcıda hiçbiri.
- **768 liste ayırıcısı (Z-R1):** "·" kendinden önceki hastaneye yapışık.
- **744 px (Z-744):** kullanıcı listesi zaten sığıyordu; yönetici listesi ~23 px taşıyordu. 721–767'de yönetici listesinde
  sayfa kenarı 8 px, tutarlar Archivo %75 genişlikte; hiçbir sütun ya da öğe gizlenmedi, 768 ve üstü değişmedi.
- **Sonuçlar (2026-12-09):** `pnpm test` 71 dosya / 1060 test, çıkış 0 (+18; eski testlerden yalnız
  org-api 30 gün silme testinin kayıt günü satırı değişti, gerekçe testte); tür denetimi temiz; web derlemesi temiz (giriş
  142,19 kB); `pnpm e2e` 187 geçti, 87 atlandı (43'ü `firefox-1280`: Firefox bu makinede açılmıyor; kalanlar projeye
  göre gerekçeli atlamalar), başarısız ve kararsız yok, 21 spec dosyası; azaltılmış hareket 10 tekrarda 20/20; envanter
  31/31. Envanterin yeniden çekiminde içe aktarma hata tablosunun masaüstünde kartı taşırdığı görüldü (F-A2'nin uzun tutar
  iletisi); düzeltildi, önce kırmızı test (`import.spec` "hata tablosu kartın içinde kalır"), envanter yeniden çekildi.
  Kanıtlar `final-fix-evidence/{test,typecheck,build,e2e,envanter-run}.txt`.

## Tam ekran çalışma (2026-12-09)

Tasarım `docs/superpowers/specs/2026-12-09-tam-ekran-design.md`, plan `docs/superpowers/plans/2026-12-09-tam-ekran.md`.
Şema, Liste, Hastane özeti, Hastaneler ve Dağıtım'da antetin sağında (oturum hücresinin solunda) "Tam ekran" düğmesi
(tablet ve telefonda yalnız simge; erişilebilir ad metin). Kabuk `.shell[data-fullscreen="1"]` yazar, gizleme yalnız
CSS'tir (`web/src/styles/shell.css`); sayfa bileşenleri değişmedi. Kurallar `web/src/components/fullscreenModel.ts`.

- **Çıkış:** aynı düğme ("Tam ekrandan çık", şeridin sağ ucunda) ya da Esc. Esc; açık pencere ya da bilgi kartı varken,
  odak yazı alanındayken (arama, yüzde taslağı) ya da Esc'i başka öğe kullandıysa (menü, süzgeç paneli, telefonda
  değişiklik listesi, klavye sürüklemesi iptali) çıkarmaz.
- **Hatırlama:** tercih `localStorage` `orgSema.tamEkran` = `'1'`/`'0'` (yalnız açık/kapalı). Çalışma ekranları arasında
  ve yenilemede sürer; Senaryolar, Karşılaştır ve Yönetim ekranları normal çizilir, düğme orada yok.
- **Tarayıcı tam ekranı (karar):** yalnız Esc'i sayfaya bırakabilen tarayıcıda istenir (Keyboard Lock: Chrome, Edge
  masaüstü); oradan tarayıcının yoluyla çıkılırsa uygulama içi tam ekran da kapanır. Safari (iPad dahil) ve Firefox
  tarayıcı tam ekranında Esc'i kendileri yutuyor (WebKit'te denendi: yüzde taslağı geri alınmadı, menü kapanmadı);
  sıfır gerileme için orada yalnız uygulama içi gizleme yapılır, adres çubuğu görünür kalır.

- **Tarayıcı deposu istisnası:** tercih `localStorage`'a yalnız `'1'`/`'0'` olarak yazılır (maaş/maliyet verisi değil).
  CI'da yeni semgrep kuralı `localstorage-erisimi` web/src'deki her localStorage erişimini yakalar; tek izinli erişim
  `Shell.tsx`'te gerekçeli `nosemgrep` yorumuyla. `web/src/storagePolicy.test.ts` aynı kuralı yerelde denetler.
- **Dal incelemesi düzeltmeleri:** tarayıcı tam ekranı isteği çıkıştan sonra sonuçlanırsa geri alınır, Esc kilitli
  kalmaz (çift tıklama); çalışma ekranından ayrılınca (geri düğmesi, bağlantı) tarayıcı tam ekranı ve Esc kilidi
  bırakılır, tercih sürer, dönünce uygulama içi tam ekran gelir.

### Önce / sonra işlev envanteri

Her satır beş ekranın her biri için geçerlidir (o ekranda varsa). "Gizli" olan her şey "Tam ekrandan çık" ile tek
dokunuşta geri gelir; tam ekrana girmeden normal görünüm eskisiyle aynıdır (yalnız düğme eklendi).

| Öğe | Önce | Tam ekranda | Çıkınca |
|---|---|---|---|
| Sol ray (telefonda üst menü şeridi), çıkış düğmesi | görünür | gizli | görünür |
| Antet: Çalışma bağlamı hücresi | etiket + değer | yalnız değer ("Canlı yapı" / "Senaryo: ad · Sürüm n") | aynı |
| Antet: Kapsam, ipucu, Oturum (rol, salt okunur notu, telefonda çıkış) | görünür | gizli | görünür |
| Antet: ekran eylemleri (arama, yakınlaştırma, Tümünü daralt/aç, Hastane ekle, dışa aktar, İşlemler menüsü…) | görünür | görünür, yerinde | görünür |
| Parametre uyarısı ("bordro parametreleri henüz doğrulanmadı") | görünür | gizli | görünür |
| Sayfa başlığı (h1) | görünür | görsel gizli, ekran okuyucuda var | görünür |
| Senaryo seçici satırı (seçim, Yeni senaryo, ücret artışı, Artışlı görünüm, Canlıya dön) | görünür | gizli | görünür |
| "Hastane kadroları" / "Hastane özeti" bağlantıları | görünür | gizli | görünür |
| Maliyet farkı kutusu (canlı → senaryo) | görünür | görünür | görünür |
| Senaryo komutları (Kişi ekle, Birim ekle, Taşı…, Değişiklikler, Arşivle, Onayla, telefonda Düzenle) | görünür | görünür, çalışır (e2e: liste açılır, Onayla penceresi açılır) | görünür |
| Süzgeç çubuğu, sonuç metni, sayfa bildirimleri (kapalı senaryo, eksik parametre, ipucu notları) | görünür | görünür | görünür |
| Tuval (Şema, Hastaneler) | ekranın altına kadar | ekranın altına kadar, daha yüksek | eski yükseklik |

Dokunuş sayısı: gizlenen her öğeye erişim tam ekrandayken +1 (çıkış); tam ekran isteğe bağlıdır, varsayılan kapalıdır.
Normal görünümde hiçbir öğenin yeri ve erişim yolu değişmedi (envanter görüntüleri `tam-ekran-*-sema-canli-once/sonra`).
Not: 768'de uzun adlı bir senaryo varken seçim kutusu genişler ve "Filtre" alt satıra iner; tam ekrandan önce de böyle
(denendi: kısa adlarla aynı satır).

### Doğrulama

- `web/src/components/fullscreenModel.test.ts` (Vitest): çalışma ekranları, tercih okuma/yazma, Esc kuralı, metin, simge.
- `e2e/fullscreen.spec.ts` (CORE: 1280, 768 ve 375 dokunmatik, WebKit 1280 ve 768): düğme yalnız çalışma
  ekranlarında; giriş/çıkış ve klavyede odak; beş ekranda Esc; Esc menüde, bilgi kartında, yazı alanında, yüzde
  taslağında, klavye sürüklemesinde ve telefonda değişiklik listesinde tam ekranı kapatmaz; yenileme ve ekran geçişi;
  Keyboard Lock yokken tarayıcı tam ekranı istenmez; Chromium'da tarayıcı tam ekranından çıkış uygulamayı da çıkarır
  (Chromium'da tarayıcı tam ekranı gerçekten açıldı); kullanıcı rolü; beş ekranda canlı ve senaryoda gizlenen/kalan
  öğeler ve çıkınca geri gelişi; tuval yüksekliği; gizli denetimlere Tab ile gidilmez; axe (serious/critical 0);
  telefonda şerit en çok iki, tablette bir satır, yatay taşma yok.
  Dal incelemesinden sonra eklenenler: açık pencerede Esc (uygulama içi, taklit tarayıcı tam ekranı ve Chromium'da gerçek
  tarayıcı tam ekranı), fark kutusu ayrıntısında, 1280 altı değişiklik panelinde, Hastaneler klavye sürüklemesinde ve
  azaltılmış harekette bilgi kartında Esc tam ekranı kapatmaz; geç sonuçlanan istek; çalışma ekranından ayrılma.
- Envanter `e2e/fullscreen-inventory.spec.ts` (ENVANTER=1, 1280/768/375): `docs/evidence/envanter/tam-ekran-*.png`,
  yönetici canlı + senaryo, kullanıcı canlı; görüntüler tek tek gözle denetlendi.
- Sonuçlar (2026-12-09): `pnpm test` 74 dosya / 1097 test, çıkış 0 (+37; eski testler değişmedi); tür denetimi temiz;
  web derlemesi temiz (giriş 148,85 kB); `pnpm e2e` tam koşu 356 geçti, 126 atlandı (76'sı `firefox-1280`: Firefox bu
  makinede açılmıyor; kalanlar projeye göre gerekçeli atlamalar), başarısız ve kararsız yok; tam ekran envanteri 6/6.
  Eski `title.spec` ve `tablet-fit.spec` antede eklenen düğmeyle değiştirilmeden geçti.
- Dal incelemesi düzeltmelerinden sonra (2026-12-09): `pnpm test` 75 dosya / 1099 test, çıkış 0; tür denetimi temiz;
  web derlemesi temiz (giriş 149,15 kB); `pnpm e2e` tam koşu 392 geçti, 138 atlandı (84'ü `firefox-1280`), başarısız ve
  kararsız yok.
- Gerçek yürüyüş (geliştirme sunucusu, gerçek veri, 1280): yönetici Hastaneler'de giriş; tercih Şema'ya geçince sürdü;
  bilgi kartı açıkken ilk Esc kartı kapattı, ikinci Esc tam ekrandan çıkardı; kullanıcı rolüyle Liste'de giriş,
  Dağıtım'da sürdü, Senaryolar'da normal çizim ve düğme yok.

## Doğrulanmamış

- Çıkış hakları 2026 (2026-12-15): kıdem tavanları (64.948,77 / 73.729,87 ₺) ikincil kaynaklardan; resmî genelgeyle
  karşılaştırılmadı, satır "doğrulanmamış" duruyor. Kanun maddelerindeki süreler mevzuat metninden alındı.
- Tam ekran (2026-12-09): semgrep kuralı `localstorage-erisimi` bu makinede koşturulmadı (semgrep kurulu değil); CI'da
  ilk koşuda doğrulanacak. Aynı kural `web/src/storagePolicy.test.ts` ile yerelde denetleniyor.
- Hastane özeti: 500 kişide tarayıcı çizimi dahil yeniden hesap süresi (yalnız saf hesaplar ölçüldü, 70 ms).

CLAUDE.md'den taşındı (Task 16):
- `server/src/storage/azure.ts` (Azure Blob fotoğraf deposu, `@azure/storage-blob` + `DefaultAzureCredential`): gerçek Azure
  hesabında ya da Azurite'ta **denenmedi**; testler yalnız yerel depoyu kullanır. Kapsayıcı özel olmalı; API fotoğrafı kendi
  üzerinden sunar.
- Saklama işi (`purgeLeavers`, `server/src/main.ts`'te açılışta + 24 saatte bir): testte doğrudan çağrılarak sınandı;
  zamanlayıcı yalnız elle gözlemlenmeli. Ayrılış tarihi (`left_at`) olmayan pasif kişiler silinmez. Denetim kaydı ve senaryo
  işlemlerindeki ad/unvan geçmişi bu işin kapsamı dışında (`docs/KVKK.md` §7).

Task 16 sonunda da doğrulanmamış olanlar:
- **Bicep:** derlenmedi (az yok), `what-if` yapılmadı, dağıtılmadı. API sürümleri, kaynak adı kuralları, Front Door + WAF
  kuralları, Key Vault başvurulu Container Apps sırları, PG ayarlarının sırası hiç Azure'a sunulmadı.
- **Docker imajı Azure'da:** amd64 imaj yalnız derlendi; ACR'ye itilmedi, Container Apps'te çalıştırılmadı. Migrate işi
  (`node server/src/migrate.ts`) kapsayıcıda çalıştırılmadı (yerelde `pnpm migrate` testlerle sınanıyor).
- **Gerçek Entra kiracısı:** OIDC akışı yalnız sahte sağlayıcıyla (`tests/helpers/fakeoidc.ts`) test edildi. `acct` isteğe
  bağlı talebi, misafir reddi, bekleyen kullanıcının `preferred_username`/e-posta ile bağlanması gerçek kiracıda görülmedi.
- **Azure Blob:** yukarıdaki madde; Managed Identity ile erişim ve paylaşılan anahtar kapalıyken çalışma görülmedi.
- **HTTPS arkasında üretim CSP'si:** CSP yerelde HTTP üzerinden kanıtlandı; Front Door + özel alan adı + HSTS ön yükleme
  davranışı görülmedi. `TRUST_PROXY_HOPS=2` (Front Door + Container Apps girişi) varsayım; gerçek `X-Forwarded-For` zinciri
  görülmedi (hız sınırı IP'si buna bağlı). Gerekçe `infra/azure/main.bicep` `appEnv` yorumunda; yalnız kaynak kilidi
  (aşağıda) çalışıyorsa geçerlidir.
- **PostgreSQL TLS:** `sslmode=verify-full` Azure PostgreSQL sertifikasıyla denenmedi. Node `pg`, `sslrootcert` verilmedikçe
  Node'un **yerleşik Mozilla kök deposunu** kullanır (işletim sisteminin deposunu değil; `NODE_EXTRA_CA_CERTS` ya da
  `--use-system-ca` verilmedikçe). Azure PostgreSQL'in zincirlendiği kökler (DigiCert Global Root G2, Microsoft RSA Root
  CA 2017) bu depodadır; bağlantı yine de Azure'da görülmedi.
- **Kaynak kilidi (Front Door → Container Apps):** `FRONT_DOOR_ID` / `X-Azure-FDID` denetimi yerelde test edildi ve gerçek
  süreçte (127.0.0.1:4381) denendi; Front Door'un başlığı gerçekten eklediği ve istemcinin gönderdiğini ezdiği **Microsoft
  belgesine göredir, görülmedi**. `ipSecurityRestrictions` (AzureFrontDoor.Backend IPv4 aralıkları, `frontDoorBackendCidrs`)
  hiç dağıtılmadı; kural sayısı sınırı ve aralık listesinin güncel tutulması (`kurulum.md` §4) denenmedi.
- **WAF:** kural seti ve `authRateLimit` davranışı (yanlış pozitifler, özellikle Excel/fotoğraf yüklemeleri) görülmedi.
- **En az yetkili DB rolü Azure'da:** `org_sema_rw` / `org_sema_app` yerel PostgreSQL 17'de test edildi; Azure Flexible
  Server yöneticisinin (süper kullanıcı değil, `azure_pg_admin`) `create role … login` ve `grant` yetkisi, migrate işinin
  `APP_DB_PASSWORD` ile girişi açması görülmedi.
- **Erişim yolu (`docs/runbooks/erisim-yolu.md`):** psql işi, `az containerapp job start --image/--env-vars` geçersiz
  kılmasında `secretref:` kabulü, `postgres:17-alpine` imajında `sslrootcert=system`, ARM `vaults/secrets` PUT'u, geçici IP
  kuralı adımları ve Log Analytics sorgu sütun adları hiç denenmedi.
- **Tanılama ayarları:** Front Door (`FrontDoorAccessLog`, `FrontDoorHealthProbeLog`, `FrontDoorWebApplicationFirewallLog`)
  ve PostgreSQL (`PostgreSQLLogs`) kategorileri Bicep'te tanımlı; kategori adları ve günlüklerin Log Analytics'e düştüğü
  görülmedi.
- **Application Insights:** kaynak tanımlı ama uygulamada SDK yok; telemetri ve uyarı yok. Günlükler yalnız Log Analytics'e
  kapsayıcı konsolundan, Front Door ve PostgreSQL tanılama ayarlarından gider (sonuncular denenmedi, yukarıda).
- **Yedek / geri dönüş, anahtar rotasyonu, veri ihlali kılavuzları:** hiç tatbik edilmedi. `PAY-ENC-KEY` rotasyon aracı yok
  (`docs/runbooks/anahtar-rotasyonu.md`).
- **Saklama zamanlayıcısı:** 24 saatlik tetik çalışan bir süreçte gözlemlenmedi.
- **Cihaz / tarayıcı:** gerçek dokunmatik cihaz, Safari ve Firefox denenmedi (tüm yürüyüşler Chromium; dokunma CDP ile
  benzetildi).
  T17: WebKit (Safari motoru) 1280 ve 768 dokunmatik ile Chromium 768/375 dokunmatik Playwright'ta **emülasyonda
  doğrulandı**; gerçek iPhone/iPad/Safari ve dokunmatik cihazda **denenmedi**. Firefox bu makinede açılmıyor, **denenmedi**.
  WebKit'te dokunarak sürükleme üretilemiyor (fareyle sınandı).
- ~~**Uçtan uca testler:** Playwright e2e yok (T17).~~ T17'de yazıldı ve geçiyor (yukarıda); `docs/TRACEABILITY.csv`'nin
  e2e sütunu artık gerçek dosyaları gösterir. Envanter yürüyüşü e2e yığınında (`org_sema_test`) yapıldı.
- **CI araçları yerelde:** semgrep ve gitleaks bu makinede çalıştırılmadı; yalnız `.github/workflows/ci.yml` tanımı var. T17: yine
  çalıştırılmadı (araç yok).
- **Son düzeltme dalgası:** parametre çakışması iki gerçek yönetici oturumuyla değil, e2e'de "başka oturumun" kaydı aynı
  sayfadan önbelleği atlayan bir API isteğiyle benzetilerek sınandı (API testinde eski sürümle kayıt ayrıca; gerçekten aynı anda gelen iki kayıt `for update` kilidine dayanır, yarış testi yok); 744 px
  gerçek iPad mini'de değil emülasyonda; hata raporu Excel'i Excel uygulamasında açılmadı (exceljs ile geri okundu).
- **Hukuk:** `docs/KVKK.md` hukuki dayanak sütunu "avukat onayı bekler"; aydınlatma metni yok; özel durum alanı (m.6 riski)
  açık karar (ipucu ve şablondaki sağlık örneği kaldırıldı; alanın kendisi ve hukuki karar duruyor).
- **ARGE (2026-12-09, son dal incelemesi):** 13 ve 14 sütunlu Excel dosyası tarayıcıdan yüklenmedi (kapsam `tests/excel-api.test.ts` ve `server/src/excel/excel-parse.test.ts`); canlı "Yeni kişi" penceresindeki ARGE alanı tarayıcıda yürünmedi (birim + e2e); Hastaneler üçüncü rakamı (ARGE payı) ARGE > 0 ile tarayıcıda yürünmedi.

## Bilinen sınırlar / ertelenenler

- Bütçe yükleme (Task 12, 2026-12-10): "önceki karar düştü" vurgusu istemcide türetilir (önizleme yanıtında alan yok; yüklü kalemin `amountSource`'u, imza değişen eşleşmiş kalem için). Yükleme başlarken `['budget', yıl]` yeniden çekilir; yine de sunucu alanı (`previousSource`) daha sağlam olurdu.
- Bütçe yükleme: açık önizlemeyle Yükleme sekmesinden başka sekmeye geçmek onay sormadan önizlemeyi iptal eder (başka ekrana geçişte onay vardır). Aynı anda tek açık önizleme vardır.
- Bütçe yükleme: atlanan satırlar ve uyarılar kalem adıyla değil sayfa + satır yeriyle gösterilir (ayrıştırıcı atlanan satır için ad vermez).
- Tam ekran (2026-12-09): Safari, iPad Safari ve Firefox'ta tarayıcının kendi tam ekranı kullanılmaz (Esc'i yutuyorlar);
  orada adres çubuğu görünür kalır, uygulama içi gizleme çalışır. WebKit'te fareyle açılan süzgeç menüsü Esc ile kapanmaz
  (düğme odak almadığı için Esc menüye ulaşmaz; tam ekrandan önce de böyle); tam ekrandayken bu Esc tam ekrandan çıkarır.
- Hastane özeti (2026-12-09 dal incelemesi, küçük): tablo satır sırası canlıya dönüp başka artışlı senaryoya geçince eski
  senaryonun maliyet sırasında kalabilir (sayfa yenilenince düzelir); kadro yeri değişikliği başarısız olsa da satır
  kısa vurgulanır ve süzgeçte görünür kalır; taslak varken kadro değişince satır %200 gösterebilir (işlem gitmez).

Görev incelemelerinde "minor (deferred)" olarak işaretlenen bulgular, görev başına bir satır. Hiçbiri bu dalda düzeltilmedi
(aksi yazılmadıkça); her biri **son dal incelemesinde değerlendirilecek**.

Task 1
- semgrep kuralları genişletilecek (çok satırlı/büyük-küçük harf duyarsız `console.*`; `window`/`globalThis` üzerinden
  `localStorage` ve `sessionStorage`); `ci.yml` üst düzey `permissions: contents: read`; gitleaks `[[allowlists]]` — son dal incelemesinde değerlendirilecek.

Task 2
- Alt sınırın altında `cMin` içeren parametreleri reddet (tarama sınırı 2000); yorumdaki sınır 3→2; doğrudan yolda parametre
  doğrulaması; monotonluk testinde her örnek için taze durum — son dal incelemesinde değerlendirilecek.

Task 3
- `validateState` takvim bilen tarih denetimi; `removePerson` pasif yöneticiye yeniden bağlama kenar durumu; test boşlukları
  (aynı hastanede `effortKept` yokluğu, pasif `addPerson`, boş `personIds`, sorumlu taşınması) — son dal incelemesinde değerlendirilecek.

Task 4
- `effortSplit` boş/sıfır eforda doğrulama; dağıtım sıralamasında bilinmeyen kimlikler; boş `byUnit`/`byPayrollHospital`
  ve tam artış değeri testleri — son dal incelemesinde değerlendirilecek.

Task 5
- Sıkı base64 anahtar denetimi; `COOKIE_SECURE` için `true` kabulü / üretimde zorlama; DB denetimleri (`pay_amount_enc`
  uzunluğu, parametre yılı aralığı); migrate geri almada hata maskeleme; ortak test DB yarışları; bigint ayrıştırıcı koruması — son dal incelemesinde değerlendirilecek.

Task 6
- OIDC olumsuz testleri (nonce/aud/iss/exp/imza, misafir+bekleyen); geçersiz oturum çerezini temizleme; günlük maskeleme
  derinliği. (T16 notları — `acct` isteğe bağlı talebi zorunlu, bağlama kiracı içinde `preferred_username`/e-postaya
  güvenir — `docs/runbooks/kurulum.md` §2'ye yazıldı.) — son dal incelemesinde değerlendirilecek.

Task 7
- (1) `GET /api/org` + dışa aktarmada yırtık okuma → repeatable read işlem; (2) eski çalışanın sicilini yeniden kullanan
  `addPerson` onayında işlem başına çakışma; (3) fotoğraf yüklemede kilit altında etkinlik denetimi; (4) `leftAt`/silme
  tarihleri Europe/Istanbul; (5) senaryo `addPerson` `hasPhoto:false` zorla; (6) son yönetici sayımı yalnız bağlı
  yöneticiler; (7) eşzamanlı iki oturum revizyon testi, etkin kişiyi atlayan silme testi; (8) sıfır işlemli onay sürüm
  artırır, `params.update` denetiminde önce/sonra, `leftAt ≥ startDate` — son dal incelemesinde değerlendirilecek.
  Son düzeltme dalgasında yapıldı: (5) `hasPhoto:false` zorlanır (F-A2); (8) `params.update` denetiminde önce/sonra (F-A1)
  ve `leftAt ≥ startDate` (F-A3). Diğerleri ertelenmiş durur.

Task 8
- `validate.ts:287` güvenlik ağı hataları hep Personel sayfasına yazılıyor ve iletide ham kod — son dal incelemesinde değerlendirilecek.
- `zip.ts:74` `inflateRawSync` 64 MB'a kadar olay döngüsünü bloklar — son dal incelemesinde değerlendirilecek.
- `parse.ts:112` sayısal sicil baştaki sıfırları kaybeder (şablonda metin biçimi yalnız 2–501. satırlar) — son dal incelemesinde değerlendirilecek.
- `export.ts:64` personel dışa aktarması maliyet kaydı olmayan kişileri sessizce atlar — son dal incelemesinde değerlendirilecek.
- `routes/excel.ts:77` onaylı senaryo dışa aktarma etiketi canlı veri + artışla çelişebilir; Bilgi sayfasında açıklanmalı — son dal incelemesinde değerlendirilecek.
- `validate.ts:67` tr-TR katlama Latin kodlarda "IST"/"ist" uyuşmazlığı yapar (ı/i); kodlar için tr+root katlama — son dal incelemesinde değerlendirilecek.
- Yinelenen `isUniqueViolation` (4 rota) ve `effortKey` (`validate.ts`, `repo/org.ts`) — son dal incelemesinde değerlendirilecek.
- `import_batches.summary` sicil listeleri süresiz kalır; saklamaya eklenmeli (`docs/KVKK.md` §7) — son dal incelemesinde değerlendirilecek.
- exceljs'in kullanımdan kalkmış geçişli bağımlılıkları; 1 orta düzey `pnpm audit` uyarısı — son dal incelemesinde değerlendirilecek.
- Fotoğraf değişikliği ve saklama silmesi canlı sürüm numarasını artırmaz — son dal incelemesinde değerlendirilecek.
- `tr.ts` için `employeeNoTaken`, `batchExpired`, `stale` (içe aktarma) Türkçe iletileri (T9/T11/T15'e taşınmıştı; kapanışı
  son incelemede doğrulanmalı) — son dal incelemesinde değerlendirilecek.

Task 9
- `auth.ts` geri çağrıda `startSession`/denetim hatası → ham 500 JSON (`?hata=giris`'e sarılmalı) — son dal incelemesinde değerlendirilecek.
- `fmt.tenure` ay sonu (31→29 Şubat) ve UTC varsayılan "şimdi" TR 00–03 arası gecikmesi — son dal incelemesinde değerlendirilecek.
- `useLogout` hata olsa da yönlendirir (sunucu oturumu yaşar) → hata bildirimi — son dal incelemesinde değerlendirilecek.
- 401 → `/giris` `session.expired` iletisi olmadan (`?hata=oturum`) — son dal incelemesinde değerlendirilecek.
- HoverCard `aria-describedby`'ı ezer; belge Esc'i Dialog'u da kapatır; çevirmeden sonra giriş yönü; çapa yeniden bağlanmaz — son dal incelemesinde değerlendirilecek.
- Toast zamanlayıcısı odakta durmaz; aynı ileti yeniden duyurulmaz — son dal incelemesinde değerlendirilecek.
- ~~Sabit `<title>`~~ (son düzeltme dalgası F-B3: ekran başına başlık); rota başına odak/duyuru yok — son dal incelemesinde değerlendirilecek.
- `base.css:45` her odaklı öğede köşe yuvarlama; `format.ts` `EMPTY` `tr['fmt.empty']`'yi atlar — son dal incelemesinde değerlendirilecek.
- Tablo seçili satırı bordo ton, "Seçim mürekkeptir" ile çelişir (T12 için karar verilmişti) — son dal incelemesinde değerlendirilecek.
- `.panel` örtüsü <1280'de odak taşıma, Esc, odağı geri verme; telefonda sarılan antet ile üst boşluk (T12/T13'e taşınmıştı) — son dal incelemesinde değerlendirilecek.
- 1280'de toast panel alt eylemlerini örter; senaryo ipucu kesik/gizli; sıralanmamış sütun simgesi ~2,3:1, hayalet/geçersiz
  opaklık karşıtlığı; kabuk yuvası bağlantısı için bileşen testi yok — son dal incelemesinde değerlendirilecek.
- Zorlanmış renk kipinde etkin ray bağlantısının 2 px kenarı içeriği 1–2 px kaydırır — son dal incelemesinde değerlendirilecek.

Task 10
- Web paketi (o gün 602 kB) `@os/domain` dizininin zod'u çekmesi → alt yol/derin içe aktarma; dokunmatik kıstırma, Safari,
  Firefox → T17. İnceleyicilere: küçük örgütte mini harita düğmesi etkisiz; ≤1024'te yakınlaştırma düğmeleri gizli; her özel
  durumda "maliyet yaklaşık" etiketi; uzun kesikli çizgiler, mini harita/lejant kart üstünde, kökteki "+223" rozeti — son dal incelemesinde değerlendirilecek.
- Ok tuşları WAI-ARIA ağaç kalıbı değil, yazarak arama yok; sürüklemeden sonra kıstırma `data-panning` bırakır; mini harita
  çerçevesi yeniden boyutta bayat; parametre yükleme hatası şemayı gizler; `hoverTimer` temizlenmez; sabit `#b4b8bf`;
  kullanılmayan `chart.tenure` anahtarı; Edges yorumu; daraltılmış küme ile çakışma testi — son dal incelemesinde değerlendirilecek.
- `dismissOnTap` iç tıklamada kartı kapatır; küçük tohumda 1 özel durumlu kişi var — son dal incelemesinde değerlendirilecek.
- HoverCard dokunmatikte düğmeli `role=tooltip`, eylemden sonra odak gövdeye düşer, focusout ile kapanmaz → `role=dialog`;
  telefonda dal düğmesi katlanmanın altında; 375'te lejant 3 satır; anahtar yana kayar ve yalnız kişi düzeyinde; `' · '`
  sabit ayırıcı; ilgisiz kartlardan geçen uzun kesikli eğriler; sığınca mini harita düğmesi etkisiz; klavye odağı kamerası üst
  kartı yok sayar — son dal incelemesinde değerlendirilecek.
- Girintili listede ara kartın üstünden geçen kesikli eğri (doğrulanmadı) — son dal incelemesinde değerlendirilecek.
- Orta boy örgütlerde (10–30) yığılmış düzene geçiş test edilmedi; sınırlanmış yakınlaştırma ayrıntıyı tutar — son dal incelemesinde değerlendirilecek.

Task 11
- Ekle pencereleri `ScenarioDialogs.tsx`'te birleşik (bildirilmemiş); HoverCard'da Esc <1280'de ChangeList örtüsünü de
  kapatır; programatik her hareket kamera "moved" bayrağını koyar; `DiffStrip` artış yüzdesi ve kişi sayıları `String` ile
  (tr-TR olmalı); `ScenarioDialogs` `today()` UTC → İstanbul; reddedilen artış metni sıfırlanmaz; yerleşme sırasında ok
  tuşları ≤900 ms bloklu; klavye sürüklemede Tab yutulur; ComparePage başarısız işlem notunu gizler; kare hızı betiği her
  çalışmada `org_sema`'da arşivli senaryo bırakır; Panel/ScenarioContext geri alma/onay eşlemesi için React testi yok;
  `OrgChart.tsx`/`useChartDrag` büyüklüğü; paket boyutu → ScenariosPage/ComparePage tembel yükleme — son dal incelemesinde değerlendirilecek.
- URL'de bilinmeyen kimlikle ComparePage yanıltıcı `noPayrollParams` uyarısı (eskiden 404); 721–1024'te başlık sayfaya
  yapışmaz (kabul edilen ödünleşim); klavye sürükleme kopyası hedefi kısmen örter; senaryo listesinde Fark tam kuruş; C1/D5/D6
  için bileşen testi yok; ipucu 2 satır sınırı doğrulanmadı; paket 812 kB — son dal incelemesinde değerlendirilecek.
- Telefon değişiklik sayfasının sol üstünde gri şerit — son dal incelemesinde değerlendirilecek.
- Tablette senaryo listesi Tarih sütunu durağanken yapışkan eylem sütununun altında; klavye kopyası bağlantı çizgilerini yok
  sayar; `keyboardCopySpot` yedeği boş yer yoksa komşu kartla çakışabilir — son dal incelemesinde değerlendirilecek.
- `user` rolünde 768'de senaryo bağlamı "Senary… · Sürüm 2" (ad kayboluyor; seçici gösteriyor) — son dal incelemesinde değerlendirilecek.
- Aynı kart üzerindeyken kenar otomatik kaydırması olursa yapışan kopya sınırı yok sayar; 375'te sona kaydırılmış eylemler
  görünür satır adı olmadan (aria-label'lar taşıyor); karşılaştırma tablosu bu turda 375'te ölçülmedi — son dal incelemesinde değerlendirilecek.
- Yarı saydam sürükleme kopyası komşu karta yapışınca alttaki kartı gösterir (375/768 geçersiz) — son dal incelemesinde değerlendirilecek.
- Boş yer yoksa kopya başka kartın üstüne düşer; 1366'da geçersiz en yakın kart eşitliği (16 px); çip 2 satır sınırı görünüm
  alanına bağlı; en uzun metin denetimi enjekte; 375 dokunmatik geçerli sürükleme ekranı 3. tur dosyası — son dal incelemesinde değerlendirilecek.
- Çip 2 satır sınırı yalnız tarayıcı betiğiyle korunuyor, test takımında değil — son dal incelemesinde değerlendirilecek.
- Geçersiz sürüklemede iki kesikli kırmızı kutu; 768'de geçerli kopya yedeği kaynağın boş yuvasında mürekkep halkasını gizler — son dal incelemesinde değerlendirilecek.

Task 12
- "Kişi ara" listesi süzgeç dışındaki kişileri de gösterir; boş arama∩süzgeç durumunda kamera ve "n kişi eşleşiyor" tutarsız;
  süzgeç soluklaşması (0,32) sürüklemede bırakma opaklığını ezer; `filter.ts` `search.ts` samanlığını yineler; bilinmeyen
  kimlikli çipler kategorisiz "Kayıt bulunamadı"; `departmentId`'si eksik kişiler liste toplamından düşer; `useUrlFilter` ve
  OrgChart odak geri yükleme için otomatik test yok; `OrgChart` büyüklüğü — son dal incelemesinde değerlendirilecek.
- `/sema` 1025–1100 px'te sayfa ~1098 px genişlik; başlık bloğu oturum hücresi taşar (T12 öncesinden) — son dal incelemesinde değerlendirilecek.
- `useViewportClamp` / Menu notu+devre dışı için DOM testi yok; bayat `fix1-red-chips.txt`; süzgeçli dışa aktarma sunucu
  değişikliği ister (yalnız `scenarioId`) — son dal incelemesinde değerlendirilecek.
- Hizmet verilen hastane hücreleri yığılınca sarkan "·"; "n kişi eşleşiyor" etkin "Kişi ara"yı yok sayar — son dal incelemesinde değerlendirilecek.
- `:has()` desteklemeyen tarayıcılar uzun telefon senaryo başlığına düşer (denetimler korunur); `nearFit` boşluğu → 0,7'nin
  ~%10 altına ölçek (375'te 0,61) — son dal incelemesinde değerlendirilecek.
- Odak kutusu dışındayken Kalite departman kartı tuval kenarında kırpılır; telefonda üst kısım 812 px'in ~%63'ü — son dal incelemesinde değerlendirilecek.
- Geç web yazı tipi değişiminde başlık katlaması yeniden hesaplanmaz; ekran kendi ana yuvasını verince katlama atlanır — son dal incelemesinde değerlendirilecek.
- 375'te geçmiş ok başı kalın; `/liste` 375'te huniyi tutar, `/sema` tutmaz; ≥1200'de çok uzun senaryo adları tabloyu
  genişletebilir; gerçek 10,2" iPad yatay Safari'de katlama doğrulanmalı (T17) — son dal incelemesinde değerlendirilecek.

Task 13
- EffortEditor'da iki `role=status` bölgesi; 10000'de `validateEffort` hatası için 'sum' nedeni; kullanılmayan
  `hospitals.effortKeptToggle`; yorumsuz zorlanmış yeniden çizim; kullanılmayan `HospitalDragSession.hospitalId` — son dal incelemesinde değerlendirilecek.
- Tasarım tavanı: grup sürükleme kopyası "4 kişi" yığını; başlık rakamları altında sütun başına canlıya fark; EffortEditor
  kaydırıcısı yanında ₺ payı; efor değişen kişi için satır işareti — son dal incelemesinde değerlendirilecek.
- Tablette kenar otomatik kaydırmalı bırakmadan sonra yakınlık yapışması yeniden hesaplanmaz; 120 ms'de yarı solmuş toast
  metni gösterir; telefonda `/hastaneler` tek öğeli İşlemler; senaryo komutları `/liste`'de İşlemler, `/sema` ve
  `/hastaneler`'de Düzenle altında; `useChartDrag.ts` 559 satır; maliyeti boş satırın aria-label'ı `fmt.empty` okur;
  EffortEditor sıfırlama yalnız yardımcılarla test edildi; elle grup açma 200 ms animasyon — son dal incelemesinde değerlendirilecek.
- Taşımadan sonra girişin başında ~40 ms kare duraklaması; iniş kopyasında değişimden önce "Taşındı" rozeti yok — son dal incelemesinde değerlendirilecek.

Task 14
- **Önce ele alınmalı (T8/T12/T14 ortak):** onaylı senaryo ekranı = canlı + işlemler, sunucu dışa aktarması = canlı; "Dosya
  açık senaryonun görünümünü içerir" notu canlı değiştikten sonra sessizce yanlış olur → sunucu onaylılarda da işlemleri
  yeniden oynatsın ya da görünür fark notu — son dal incelemesinde değerlendirilecek.
- Bordro parametre yılı seçimi istemci (≤ bugün en son) ile sunucu (bu yıl, yoksa son; gelecek olabilir) farklı →
  birleştir; `allocationExport` `listModel.exportScope` dallarını yineler; kullanılmayan `allocation.flowRow`; dağıtılamaz
  ipucu iki cümle; a11y adlandırma (kaynak bölüm etiketi, departman satır adı iki kez okunur); `useDistributorToggle` ve
  açığa çıkma testleri yok; seçili kaynak kartı kendi bayrağı değişince yeniden sıralanır — son dal incelemesinde değerlendirilecek.
- 375'te yapışkan başlık ~228 px (kabuk geneli); tasarım tavanı (boş durum akış silüeti, satır içi etiketler, matris↔şerit
  vurgusu, toplam sayacı, telefonda departman kartları, yeniden hesap vurgusu); a11y adlandırma; `useDistributorToggle`
  testleri; parametre yılı birleştirme — son dal incelemesinde değerlendirilecek.
- Onaylı geçmişte `describeOps` "önceki" değerleri onay sonrası canlıdan; onaylı senaryo bordo senaryo çerçevesini korur;
  "Tümü" / "Tüm departmanlar" metin farkı; D4 yapışkan CSS `data.css`'ten yinelenmiş — son dal incelemesinde değerlendirilecek.
- Şerit dağıtıcı anahtarı "Dağıt" simgesini paylaşır (dokunmatikte belirsiz); %10 bildirim cümlesinde yüklem eksik; kabuk
  ipucu ve bildirim "Onaylandı; değişiklikler canlı veride"yi yineler; `/sema` 1280'de senaryo adı kesilir; dağıtıcı anahtarı
  salt okunur onaylı/arşivli senaryolarda sunuluyor (canlı ana veri); fix2 kırpımları tam ekran değil; B açığa çıkma kanıtı
  yalnız Playwright betiği; `approvedCostDiffers` `pickPayrollParams` kuralına bağlı — son dal incelemesinde değerlendirilecek.

Task 15a
- ~~Çalıştırma kılavuzu CLI iletileri `addAdmin` çıktısıyla uyuşmuyor~~ → T16'da çözüldü: `docs/runbooks/kurulum.md` §6
  iletileri `server/src/cli/addAdmin.ts`'ten birebir alır. Kalanlar: `loadConfig` try dışında ve uzun ad ZodError'ı DB hatası
  olarak raporlanır; `components.css`'te yinelenen blok; UsersPage son yönetici tespiti çevrilmiş metinle (→ `ApiError.code`);
  DESIGN.md "Dokuz girişin hepsi şeritte" bayat; ParamsEditor yeniden yüklemede anahtar yeniden bağlanır (kaydedilmemiş
  düzenlemeler sessizce kaybolur) ve ray gezinmesinde kaydedilmemiş uyarısı yok — son dal incelemesinde değerlendirilecek.
- Telefonda bant tek satıra katlanabilir; ParamsPage 768 kart yerleşimi; denetimde girişler varsayılan gizlensin — son dal incelemesinde değerlendirilecek.
- Data.tsx JSDoc sırası; `syncFromServer` benimsemede `fresh` sıfırlanmaz; `ownSave` invalidate'ten önce (yarış);
  `useLeaveGuard`/RailLink bileşen testi yok; `display:block` tablo anlamı — son dal incelemesinde değerlendirilecek.
- Tarayıcı geri tuşu koruması; bordro parametreleri PUT'unda sunucu sürüm denetimi — son dal incelemesinde değerlendirilecek.
- Telefonda yığılmış satırlarda yan dolgu sıfır (375'te kullanıcılar + denetim) — son dal incelemesinde değerlendirilecek.
- `URLSearchParams.size` Safari 17+ (yedek var); çakışma bağlantısında `aria-controls`; `useGuardedLogout` birim testi yok — son dal incelemesinde değerlendirilecek.

Task 15b
- `scenario/` ↔ `admin/` karşılıklı içe aktarma → ortak `forms/Field.tsx` — son dal incelemesinde değerlendirilecek.
- ListPage IIFE'leri → GroupHead/PersonCell — son dal incelemesinde değerlendirilecek.
- `OrgChart.tsx` 1194 satır — son dal incelemesinde değerlendirilecek.
- Kullanılmayan Placeholder bileşeni — son dal incelemesinde değerlendirilecek.
- Hover kartı `role=tooltip` içinde düğmeler (rol değişmeli) — son dal incelemesinde değerlendirilecek.
- Fieldset başlıkları 2 px kayık; telefonda hover kartı → alt sayfa; kart üst satırı ve şemada kısa para işareti yönü (önceden) — son dal incelemesinde değerlendirilecek.
- ImportPage: "Başka dosya seç" ile geçersiz dosya seçilince `discard()` çağrılmadan sıfırlanır (eski önizleme süresi
  dolana kadar kalır) — son dal incelemesinde değerlendirilecek.
- "Sorumlu ara" temizle düğmesi 1,75rem (<44 px dokunma hedefi) — son dal incelemesinde değerlendirilecek.
- Boş örgütte `/liste` boş örgüt iletisi yerine "Filtreye uyan kişi yok" gösterir (önceden) — son dal incelemesinde değerlendirilecek.
- ≥1025'te ✎ sütunuyla Birim sözcük sözcük sarılır (kabul); yapışkan ✎ kenar solması yalnız ≤1024 grup başlıklarında — son dal incelemesinde değerlendirilecek.
- Çok kısa görünüm alanında (yatay telefon) kart <240 px'e sınırlanabilir; kaydırma dalı yalnız saf testlerle — son dal incelemesinde değerlendirilecek.
- Ortak `.empty` CSS değişikliği; ScenariosPage/ParamsPage/ChartPage boş durumları son incelemede bakılmalı — son dal incelemesinde değerlendirilecek.
- 768'de şema kartı mini harita/yakınlaştırma ile çakışır; 375'te Sorumlu seçici değeri kesik (önceden); boş durumlarda
  yinelenen üst çubuk komutları (kabul) — son dal incelemesinde değerlendirilecek.
- Telefonda sınırlı kart "Dalı aç"ı kaydırma ipucu olmadan katlamanın altında gizler — son dal incelemesinde değerlendirilecek.
- 0 departmanda Birim seçicisi yine "Birimsiz (doğrudan departmana)" gösterir → "Birim yok"/devre dışı — son dal incelemesinde değerlendirilecek.

Task 16 (bu görev)
- Web ana parçası 1.065 kB (Vite 500 kB uyarısı); T10/T11'deki paket notlarıyla aynı — son dal incelemesinde değerlendirilecek.
- `GET /api/excel/staff` (maaşlı toplu dışa aktarma) her oturumlu kullanıcıya açık, yalnız yöneticiye değil (spec'e uygun:
  `user` her şeyi görür; KVKK dar erişim notu §4) — son dal incelemesinde değerlendirilecek.
- `PAY-ENC-KEY` rotasyon aracı ve anahtar kimliği yok — son dal incelemesinde değerlendirilecek.
- Spec "Cloud" maddesi SPA için Static Web Apps ya da Front Door + Blob, fotoğraf için kısa ömürlü SAS önerir; burada SPA ve
  fotoğraflar API kapsayıcısından sunulur (tek köken, CSP `'self'`, SAS yok; CLAUDE.md "API fotoğrafı kendi üzerinden
  sunar") — son dal incelemesinde değerlendirilecek.

Task 17
- ~~Telefonda (375) büyük tohumda birlikte sığan taşınabilir çift bulunamadı; yürüyüş küçük tohumla sürükledi.~~ Fix round 1
  (R5a): büyük tohumda tuval dışındaki karta kenar kaydırmasıyla sürükleme e2e'de (`edge-scroll.spec.ts`) ve envanterde
  (`admin-375-10b-buyuk-tohum-kenar-kaydirma.png`); tek işaretçili "Taşı…" (R5b) da var. Gerçek cihazda denenmedi.
- ~~İletişim kutusu kapanınca odakla açılan bilgi kartı telefonda komut çubuğunu kaplar.~~ Fix round 1 (R1): sessiz odak;
  koddan taşınan odak kart açmaz (`quiet-focus.spec.ts`).
- `pnpm audit` orta düzey `glob@7` (`exceljs>archiver>…>archiver-utils`, Excel yazma yolu; dizin taraması kullanılmıyor) —
  exceljs güncellemesi ya da override son dal incelemesinde değerlendirilecek.
- e2e Firefox projesi bu makinede atlanıyor (Firefox 159 macOS 27'de açılmıyor); CI'da ya da başka makinede koşulmalı.
- ~~Telefonda bırakma sonrası kamera (`vp.focus`) taşınan kartı tuvalin içine getirir ama tuval üstündeki denetimleri
  ("Görünüm / Kişiler", yakınlaştırma) hesaba katmaz.~~ Fix round 2 (Z4): güvenli alan denetimleri hesaba katar
  (`edge-scroll.spec.ts`, `move-dialog.spec.ts`).
- Fix round 2'de ertelendi (kontrolcü kararı): para biçimi çeşitleri, yüzde ondalıkları, İngilizce fikstür dosya adları,
  768 şemada etkin süzgeç rozeti, sürüklemeden sonra odak halkası, `user-375-34` yana kayan tablo, küçük tohumda sığdırma
  yakınlaştırması metin boyu, e2e veritabanı tekelliği belgesi, ekran okuyucu tarama kipinde sessiz odak, `.move__subject`
  biçemi, tam sayfa görüntüde rayın bitişi — son dal incelemesinde değerlendirilecek.
- ~~İletişim kutusu açıkken üstte görünen bildirim etkisizdir (modal dışı her şey gibi): kapatma düğmesi ve üzerine gelince
  bekleme o sırada çalışmaz, kendiliğinden kapanır; tıklama alttaki düğmeye geçer ama bildirim kapanana dek kutunun ana
  düğmesini görsel olarak örtebilir (1280 işe giriş görüntüsü).~~ Fix round 3 (N1): yığın kutunun içinde, kutuyla
  kesişmez, × çalışır (`toast-layer.spec.ts`).
- Fix round 3: bildirim görünürken uzun iletişim kutusu yaklaşık iki bildirim boyu kısalır (gövde kayar); yığın kutuya
  girip çıkınca bildirim süresi yeniden başlar; kutu açıkken canlı bölgeler (aria-live) kutunun dışında kalır, ekran
  okuyucuyla denenmedi; 768 liste hücre dolgusu 4 px, 721–767 genişlikleri ölçülmedi.
- Fix round 3'te ertelendi (kontrolcü kararı): 375'te bilgi kartı üst çubuğun üstünde / "Dalı kapat" kesik; 768'de
  bilgi kartı "Tüm bağları göster"/yakınlaştırma/küçük harita üstünde; 768'de bildirim yakınlaştırma denetimlerinin
  üstünde; 768 hastanelerde yalnız metin kaydırma ipucu; `/liste` 768 üst çubuk ikinci satır; 375 gezinme şeridinde
  "Ayarlar" kesik — son dal incelemesinde değerlendirilecek.
- ~~e2e `motion.spec` "sürükle-bırak oturması anlık" (azaltılmış hareket) kararsız~~ (son düzeltme dalgası F-B2: 10 tekrarda
  20/20; ölçüm bölütlemesi de düzeltildi): bırakmadan sonraki en uzun hareket
  zaman zaman 120 ms'yi aşar (`pos:root`, `pos:per:…`); fix round 3 tabanında (0b70aef) 5 tekrarda 2 kez, round 3 ile
  1 kez (`task-17-evidence/round3-motion-repeat5*.txt`) — son dal incelemesinde değerlendirilecek.
- 768 personel listesi tüm sütunları sığdırmak için 12 px dar yazı kullanır; senaryo antedi ad sarınca yükselir.
- ARGE (2026-12-09): senaryo "Kişi ekle" formunda ARGE alanı yok (işe girenler %0 ile başlar; onaydan sonra canlıda düzenlenir). Etkin efor dizisi boşsa hastane ARGE toplamları toplamın altında kalır (yıllık maliyetteki önceden var olan boşlukla aynı). Ertelenen küçük bulgular: `rdHeadline` baz puan yuvarlamasında `roundKurus` adını kullanır (yalnız adlandırma); `rd.test` pasif kişi ve çok departmanlı toplam durumunu içermiyor; büyük tohum testi önceden var olan değerleri sabitlemiyor; `rd_bp` check kısıtının adı verilmemiş; denetim "maaş yok" doğrulaması zayıf alt dize denetimi; senaryo işe giriş penceresinde odak, ulaşılamayan bir hata yolunda ARGE alanına düşer.

## İşe başlama tarihi isteğe bağlı (2026-12-09, kullanıcı kararı)

BT personel Excel'inde işe başlama tarihi yok; kullanıcı "alan boş kalabilsin" dedi.
- Migration `011_start_date_optional.sql`: `people.start_date` boş olabilir. Dolu tarih yine geçerli gün olmalı (`validateState`).
- Excel içe aktarma: "İşe Başlama" boşsa yeni kişide tarih yok, var olan kişinin tarihi korunur.
- Kişi kartı tarih yoksa "İşe başlama: Bilinmiyor" gösterir; düzeltme formunda tarih silinebilir. Senaryoda yeni kişi ekleme ve canlı işe giriş formunda tarih zorunlu kaldı.
- Ayrılış tarihi kontrolü: tarih yoksa yalnız "bugün + 366 gün" sınırı uygulanır.
- Eski test değişikliği: `tests/org-api.test.ts` iki satırda `kemal.startDate!` ve `dilara.startDate!` (yalnız tür: alan `string | null` oldu, testteki kişilerin tarihi var). Davranış beklentisi değişmedi.
- Doğrulama: `pnpm test` 1066/1066, `pnpm typecheck` temiz. E2e bu değişiklikten sonra çalıştırılmadı.

## Hastane özeti (2026-12-09, kullanıcı isteği)

- Yeni sayfa `/hastane-ozeti`, menüde "Hastaneler"in üstünde. Tasarım: `docs/superpowers/specs/2026-12-09-hastane-ozeti-design.md`; plan: `docs/superpowers/plans/2026-12-09-hastane-ozeti.md`.
- Değiştirilen eski test: `web/src/components/nav.test.ts` ana menü beklenen listesi `/hastane-ozeti` ile güncellendi. Neden: kullanıcı yeni menü girişi istedi; mevcut girişlerin sırası ve varlığı aynı.
- `carriedSearch`: Hastaneler ↔ Hastane özeti arasında açık senaryo taşınır (yeni grup; şema ↔ liste davranışı aynı).
- `@os/domain` index'i `hospitalOrder` ve `effortSplit`'i de dışa açar (yalnız ekleme).
- Erişilebilirlik: matris başlık ve hücre düğmelerinin adı içerikten gelir (görünen kod/tutar + yalnız ekran okuyucuya
  ek bilgi); axe `label-content-name-mismatch` ihlali e2e'de yakalandı ve giderildi.
- Telefonda (≤ 720 px) tablodaki kişi sütunu dar: baş harf rozeti gizli, ad ve görev kısaltılır (tam metin `title`'da).
- Kaydedilen satırın vurgusu yapışkan kişi hücresinin zeminini saydamlaştırıyordu (yatay kaydırılmış seçici altından
  görünüyordu; envanter 375 görüntüsünde yakalandı). Kişi hücresi artık gölgeyle vurgulanır, zemini hep opak.
  Telefon emülasyonunda tam sayfa ekran görüntüsü kayan kaptaki yapışkan sütunu bozuk çizdiği için envanter 42 görüntü alanıyla alınır.
- Başarım: `node tests/perf/summary-grid.ts` — 500 kişi, 9 hastane, yarısı dağıtılmış eforlu sentetik yapı; ölçülen,
  her çizimdeki saf hesaplar (maliyet + matris + tablo satırları + alt satır). İlk çizim medyan 69 ms / p95 72 ms; tek
  `setEffort` sonrası (applyOps dahil) medyan 70 ms / p95 73 ms (Mac Studio). Hesap payı < 100 ms; **sayfa çizimi dahil 500 kişide < 100 ms doğrulanmadı**
  (React çizimi ölçülmedi; "Doğrulanmamış"a bakın). Gerçek BT verisi (125 kişi) ile tarayıcıda gecikme gözle fark edilmedi.
- Testler: birim 1088/1088. E2e `hospital-summary.spec.ts` (9 test) chromium 1280/768/375, webkit 1280/768 ve
  reduced-motion projelerinde geçiyor; a11y (`/hastane-ozeti` canlı ve senaryo) temiz. Firefox bu makinede açılamadığı
  için atlanır (eski durum). İlk tam koşuda `toast-layer.spec.ts` "× bildirimi kapatır" 375'te bir kez zaman aşımına
  uğradı (Hastaneler'deki "Hastane ekle" kutusu); yeniden koşuda geçti, bu işle ilgisi yok (dokunulmayan akış).
- Envanter: `inventory.spec.ts`'e 40–42 (yönetici: matris, süzülmüş tablo, senaryoda düzenleme) ve 38 (kullanıcı) adımları
  eklendi; görüntüler `docs/evidence/envanter/` altında 1280/768/375 için yenilendi ve tek tek incelendi.
- Gerçek BT verisiyle yürüyüş (geliştirme veritabanı, 125 kişi, 9 hastane): yönetici olarak canlı matris/tablo, senaryoda
  geçerli yüzde değişikliği (Değişiklikler 0→1, matris ve alt satır farkı), %95'te işlem gönderilmedi ve duyuruldu, Esc
  geri aldı, varsayılan eforlu kişide kadro yeri değişince efor taşındı, dağıtılmış eforlu kişide korundu ve duyuruldu,
  gönderilmemiş taslakla sayfadan çıkarken uyarı açıldı; 1280, 768 ve 375'te bakıldı. Kullanıcı olarak senaryo açıkken
  giriş alanı, Onayla/Arşivle yok, 125 satır ve matris görünür. Denemede açılan "Deneme – hastane özeti" senaryosu
  arşivlendi.

### Dal incelemesi düzeltmeleri (2026-12-09, önce kırmızı test)

| Bulgu | Düzeltme | Test |
|---|---|---|
| I-1 Alt satır etiketi (yapışkan, 3 sütun) yatay kaydırınca hastane toplamlarını örtüyordu; 375'te hiç görünmüyordu | Etiket yalnız kişi sütununda; birim/kadro hücreleri boş | `alt satır: … (F-I1)` 375'te kırmızı → yeşil |
| I-2 Klavyeyle geri gelinen kadro seçici yapışkan kişi sütununun altında kalıyordu (WebKit) | Kaydırma alanı odaklanan alanı sütunun sağına çeker | `klavye: … (F-I2)` webkit-768'de kırmızı → yeşil (Chromium zaten doğruydu) |
| I-3 Gönderilmemiş taslak "Hastane kadroları", senaryo seçici, "Canlıya dön" ve Onayla ile sessizce kayboluyordu | Hepsi raydaki ayrılma uyarısından geçer (`useGuarded`); koruma yokken davranış aynı | `gönderilmemiş taslak varken … (F-I3)` kırmızı → yeşil; `scenario`, `hospitals`, `chart`, `move-dialog` e2e değişmeden geçer |
| I-4 Değişiklik listesindeki "Şemada göster" bu sayfada hiçbir şey yapmıyordu | Süzgeç temizlenir (sıralama kalır), kişinin satırı ortalanıp odaklanır | `… "Şemada göster" … (F-I4)` kırmızı → yeşil |

### Sıfır gerileme: önce / sonra işlev envanteri

| Ekran | Öğe | Önce | Sonra |
|---|---|---|---|
| Menü (ray, telefon üst çubuğu) | Şema, Liste, Hastaneler, Dağıtım, Senaryolar, Yönetim girişleri | var | aynı yerde, aynı sırada; Hastaneler'in üstüne "Hastane özeti" eklendi |
| Menü | Senaryo bağlamı bağlantıda taşınır (şema ↔ liste) | var | aynı; ek olarak Hastaneler ↔ Hastane özeti |
| Menü | `/hastaneler?senaryo=…` açıkken raydaki "Hastaneler"e basmak | canlıya dönerdi | senaryoda kalır (şema/liste ile aynı davranış); canlıya dönüş başlıktaki "Canlıya dön" ile, bir tık |
| Hastaneler | Hastane sütunları, kadro maliyeti, birim grupları, kişi satırı menüsü | var | değişmedi (e2e `hospitals.spec.ts` değişmeden geçer) |
| Hastaneler | Senaryoda sürükle-bırak / "Başka hastaneye taşı…", efor düzenleyici, "Eşit böl" | var | değişmedi |
| Hastaneler | Senaryo seçici, Yeni senaryo, Artışlı görünüm, telefon hastane seçici | var | değişmedi |
| Hastaneler | — | yok | başlıkta "Hastane özeti" bağlantısı (bir tık) |
| Dağıtım | Kurulum, kaynak hastane, Dağıt, matris sonucu | var | değişmedi (e2e `allocation.spec.ts` değişmeden geçer) |
| Roller | `user` hiçbir yazma denetimi görmez | var | aynı; yeni sayfada da (e2e ve envanter 38) |

## ARGE süresi (2026-12-09)

Kişi başına ayrı "ARGE süresi %" (kişinin çalışma süresinin ARGE'ye giden payı). Tasarım: `docs/superpowers/specs/2026-12-09-arge-design.md`. Dal: `feat/arge`.
- Hastane eforunu **değiştirmez**: ayrı alan (`people.rd_bp`, baz puan 0..10000, varsayılan 0), ayrı toplamlar. Dağıtım ve hastane efor/maliyet sayıları ARGE'den etkilenmez; kanıt: e2e `arge.spec.ts` 3. test (Hastane özeti maliyet hücreleri ARGE girişinden önce ve sonra aynı), mevcut `allocation.spec.ts`, `hospitals.spec.ts`, `hospital-summary.spec.ts` ve birim testleri (hiçbiri ARGE için değiştirilmedi; aşağıdaki "Değişen eski testler" yalnız yeni alanı ekler).
- Giriş yolları: yönetici canlı yapıda kişi düzenleme penceresi ("ARGE süresi (%)"), işe giriş penceresi, `POST/PATCH /api/people`, Excel'de isteğe bağlı 14. sütun "ARGE %". Geçersiz giriş `rd.invalid` metniyle reddedilir.
- Gösterim: Liste (≥1536 px sütunlar, daha dar ekranda rozet), Şema kişi ve grup kartları, Hastane özeti ("ARGE payı" satırı ve CEO cümlesi), Hastaneler sütun başlığı ("ARGE payı").

### Önce / sonra işlev envanteri

"Önce" = `main` (`git show main:<yol>`), "Sonra" = `feat/arge` HEAD; ikisi koddan karşılaştırıldı. "Gerçek yürüyüşte doğrulandı" sütununu denetleyici gerçek tarayıcı yürüyüşünden sonra doldurur.

| Ekran | Öğe | Önce | Sonra | Gerçek yürüyüşte doğrulandı |
|---|---|---|---|---|
| Liste | Sütunlar: Kişi, Görev, Birim, Kadro hastanesi, Ücret tipi, Aylık ortalama, Yıllık maliyet (12 ay), (yönetici) Düzenle | var | aynı sırada, aynı genişlikte; ≥1536 px'te sağa iki sütun eklenir (ARGE %, ARGE maliyeti; düzenle sütunu en sağda kalır) | evet (dev, 800 ve 1600 px; 1600'de iki sütun) |
| Liste | Sıralama başlıkları (ad, görev, birim, ücret tipi, aylık, yıllık), süzgeçler, arama, grup başlıkları ve açma/kapama, grup ve genel toplam satırı | var | değişmedi; ≥1536 px'te yeni sütunlar da sıralanır (ARGE %, ARGE maliyeti), toplam satırlarında ARGE kişi-yıl ve maliyeti | kısmen: ≥1536'da ARGE sütun başlıkları ve grup satırlarında "ARGE kişi-yıl" görüldü; sıralama elle denenmedi |
| Liste | Görev hücresi | yalnız görev | görev; ARGE'si olan kişide <1536 px'te "ARGE {pct}" rozeti (ARGE %0 ise yok) | evet ("ARGE %40" rozeti, 800 px) |
| Liste | Excel'e aktar, Yeni kişi (işe giriş), "{ad}: düzenle", kişi/birim/departman düzeltme, boş durumlar, az kayıt yönlendirmesi | var | değişmedi (yönetici denetimleri aynı; kullanıcıda yok) | evet (yönetici: Düzenle var; kullanıcı: Düzenle 0, Yeni kişi yok) |
| Kişi düzenleme penceresi | Ad, Soyad, Görev, İşe başlama, Özel durum, fotoğraf yükle/değiştir/kaldır, İşten ayrıldı, Kişinin verisini indir, senaryo bağlantısı, Kaydet/Vazgeç | var | hepsi aynı; Özel durum'dan sonra "ARGE süresi (%)" alanı eklendi (değişmediyse istek gövdesine girmez) | evet (101 → "0 ile 100 arasında…" hatası, kaydetmedi; 40 → kaydetti; 0'a geri alındı) |
| Yeni kişi (işe giriş) penceresi | Mevcut tüm alanlar ve önizleme | var | aynı; en sona "ARGE süresi (%)" (varsayılan 0) eklendi | hayır (e2e ve birim testleri) |
| Şema | Düğümler, arama, yakınlaştırma, görünüm anahtarı, senaryo komutları, sürükleme | var | değişmedi | evet (arama ile kişiye gidildi) |
| Şema | Kişi kartı: yıllık maliyet, aylık ortalama, işe başlama, kadro hastanesi, departman, efor dağılımı, Düzenle | var | aynı; ARGE'li kişide maliyet satırının altına "ARGE: %x · tutar/yıl" (parametre yoksa yalnız oran) | evet ("ARGE: %40 · tutar") |
| Şema | Departman/birim kartı: kişi sayısı, aylık ortalama, yıllık maliyet, hizmet verilen hastaneler | var | aynı; grupta ARGE varsa "ARGE kişi-yıl" ve "ARGE maliyeti" istatistikleri | evet (BT kartında "ARGE kişi-yıl", "ARGE maliyeti") |
| Hastane özeti | Matris (kadro yeri × hizmet verilen hastane), satır/sütun/genel toplam, süzme düğmeleri, kişi × hastane tablosu, arama, senaryo seçici, fark şeridi, değişiklik listesi, Onayla/Arşivle, "Hastane kadroları" bağlantısı | var | değişmedi | evet: ARGE %40 iken ve 0 iken matrisin 138 satırının özeti birebir aynı; yalnız 1 "ARGE payı" satırı eklendi |
| Hastane özeti | Başlık altı | yok | ARGE girilmişse CEO cümlesi ("BT kadrosunda ARGE payı …"); matris altında "ARGE payı" satırı (hastane başına, genel toplam) | evet (yönetici ve kullanıcı: "BT kadrosunda ARGE payı %0,3: 0,4 kişi-yıl, …"; ARGE 0 iken cümle yok) |
| Hastaneler | Hastane sütunları, kadro/efor maliyeti başlığı, birim grupları, kişi satırı menüsü, sürükle-bırak, "Başka hastaneye taşı…", efor düzenleyici, Eşit böl, senaryo seçici, hastane işlemleri | var | değişmedi | açıldı, hata yok |
| Hastaneler | Sütun başlığı rakamları | kadro maliyeti, efor maliyeti | aynı iki rakam; ARGE girilmişse üçüncü "ARGE payı" | hayır (ARGE 0 iken açıldı); dolaylı kanıt: büyük tohumda ARGE'li kişiler var, hospitals.spec / tablet-fit / hospital-summary e2e'leri geçti |
| Dağıtım | Kurulum, kaynak hastane, dağıtıcı anahtarı, Dağıt, matris sonucu, Excel indirme | var | değişmedi (dosya değişikliği yok; e2e `allocation.spec.ts`) | evet: Dağıtım sayfa metni ARGE %40 öncesi ve sonrası birebir aynı (özet karşılaştırma) |
| İçe aktar | 13 sütunlu personel dosyası (eski şablon) | var | aynı sonuçla içe aktarılır; ARGE'ye dokunulmaz (var olan kişide değer korunur, yeni kişide 0) | hayır, tarayıcıda dosya yüklenmedi (tests/excel-api.test.ts) |
| İçe aktar | 14 sütunlu dosya ("ARGE %") | yok | sütun okunur: 0..100, en çok 1 ondalık; boş hücre eski değeri korur; hatalı hücre satır hatası verir | hayır, tarayıcıda dosya yüklenmedi (tests/excel-api.test.ts, excel-parse.test.ts) |
| İçe aktar | Şablon indirme, önizleme, hata listesi, onay | var | aynı; şablona isteğe bağlı "ARGE %" sütunu ve açıklaması eklendi | kısmen: sayfa açıldı; şablonun Personel sayfası 14 sütun, sonuncusu "ARGE %" (dosya okundu) |
| Excel dışa aktarım | `/api/excel/staff` ve liste "Excel'e aktar" sütunları | 12 sütun | aynı 12 sütunun konumları aynı; 13. sütun "ARGE %" en sonda | hayır (tests/excel-api.test.ts) |
| Roller | `user` her şeyi görür, hiçbir şey yazamaz | var | aynı; ARGE değerlerini görür, düzenleme girişi yok, PATCH 403 (e2e `arge.spec.ts` 4. test) | evet (kullanıcı: rozet ve CEO cümlesi görünür, düzenle düğmesi yok) |

### Değişen eski testler

Yalnız yeni alanı (`rdBp`, `rdAnnual`) yansıtmak için; hiçbir eski beklenti gevşetilmedi.
- `packages/domain/src/rollup.test.ts`: boş `Rollup` için `toEqual` beklentisine `rdBp: 0, rdAnnual: 0` eklendi (yeni toplam alanları).
- `server/src/excel/excel-parse.test.ts`: şablon başlık listesi beklentisine `'ARGE %'` eklendi (isteğe bağlı 14. sütun); üç beklenen kişi nesnesine `rdBp: 0` (tür gereği).
- `web/src/listModel.test.ts`: `ListTotal` `toEqual` beklentisine `rdBp`, `rdAnnual` eklendi.
- Yalnız tür (alan zorunlu oldu, davranış aynı): `rdBp: 0` `tests/scenarios-api.test.ts` (2 yer), `web/src/allocation/model.test.ts`, `web/src/chart/testFixtures.ts`; `rdBp: 0, rdAnnual: 0` `packages/domain/src/diff.test.ts` (elle kurulan `byDepartment` girdisi).
- Doğrulama: `git diff main..HEAD --stat` ve test dosyalarının `-` satırları incelendi; yukarıdakiler dışında eski bir test satırı değişmedi (kalan farklar içe aktarma satırları ve eklenen yeni testlerdir). `tests/helpers/xlsx.ts` yardımcısına isteğe bağlı 14. sütun seçeneği eklendi (varsayılan davranış aynı).

### Bilinen sınırlar

- Liste ARGE sütunları yalnız ≥1536 px'te çizilir; daha dar ekranlarda ARGE "ARGE {pct}" rozeti olarak Görev hücresinde görünür (maliyeti kişi kartında). ARGE'li satırlar rozet nedeniyle yaklaşık 12 px daha uzun olabilir.
- API 0..10000 arası her tamsayıyı kabul eder (iki ondalıklı yüzde dahil); Excel en çok bir ondalık kabul eder. API'den iki ondalıklı değer verilen kişi, dışa aktarılan dosya geri yüklenirse o satırda hata verir.
- Excel'de ARGE hücresi boşsa var olan değer korunur; silmek için 0 yazılır.
- Personel sayfasında ilgisiz başlıklı 14. sütun (ör. "Not") eskisi gibi yok sayılır (hata yok, rdBp okunmaz); yalnız "ARGE %" okunur, "ARGE" ya da "ARGE oranı" gibi arge ile başlayan eşleşmeyen başlık biçim hatasıdır.
- Liste sıralaması 1536 px altında (ARGE sütunları yok) ARGE anahtarındaysa ada göre artana düşer.
- Hastane özetinde yıl için bordro parametresi yoksa ARGE cümlesi (maliyet) çizilmez; oran kişi kartında görünür.
- `/api/excel/staff` dışa aktarımı bir rapordur; ARGE gidiş-dönüşü hücre düzeyinde doğrulandı (birim testleri), tam dosya gidiş-dönüşü bir yedekleme olarak tasarlanmadı.

### Sonuçlar (2026-12-09)

- `pnpm test`: 77 dosya, 1148/1148 geçti (son düzeltme turu sonrası; önce 1143). `pnpm typecheck`: temiz (kök, web, e2e).
- Son düzeltme turu sonrası e2e: `arge.spec`, `import.spec`, `move-dialog.spec` (Chromium 1280/768/375, WebKit 1280/768) 45 geçti, 15 atlandı (Firefox bu makinede çalışmıyor), 0 başarısız; önceki tam koşuda bir kez düşen webkit-768 `move-dialog` testi burada geçti.
- `pnpm e2e` (kendi portları 4390/5390, veritabanı `org_sema_e2e`): 554 test planlı; 411 geçti, 142 atlandı (Firefox bu makinede açılamıyor, 88 test; diğerleri projeye göre tanımsız ya da `test.skip` koşullu), 1 düştü.
- Yeni `e2e/arge.spec.ts` (4 test; `playwright.config.ts` `CORE` listesine eklendi): chromium 1280, 768, 375, webkit 1280 ve 768'de 4/4 geçti (20/20); Firefox atlandı.
- Düşen test: `move-dialog.spec.ts:101` webkit-768-touch ("bilgi kartından: kişi … ve birim … taşınır"), `searchPerson` seçeneği 10 sn içinde görünmedi. Tek başına yeniden koşunca (`--project=webkit-768-touch`) 3/3 geçti; ARGE verisi içermeyen akış, ARGE ile ilgisi görülmedi (kesintili; ARGE'den önceki koşularda aynı testin düşüp düşmediği bu dalda ölçülmedi).
- Gerçek tarayıcı yürüyüşü (dev 4380/5380, admin ve user; içe aktarma dosyası tarayıcıdan yüklenmedi) denetleyici tarafından 2026-12-09 yapıldı (dev veritabanında tek kişiye %40 girildi, denetim kaydına düştü ve 0'a geri alındı); tarayıcıda yapılmayan satırlar son sütunda "hayır" ve kanıtı olan testle yazılı.

## Bütçe yönetimi (2026-12-10) — değişen eski testler

- `tests/authz.test.ts` (Task 6): rota envanteri `TABLE`'a 4 satır eklendi (`POST /api/budget/import/preview`,
  `/:batchId/answers`, `/:batchId/commit`, `/:batchId/discard`; rol `admin`). Neden: test uygulamadaki her `/api` ucunun
  envanteridir; yeni bütçe yükleme uçları listelenmek zorunda. Başka satır ya da doğrulama değişmedi; hiçbir doğrulama
  gevşetilmedi (yeni uçlar da 401/403/CSRF denetimlerine girer).
- `tests/authz.test.ts` (Task 7): rota envanteri `TABLE`'a 13 satır daha eklendi: `GET /api/budget/:year`,
  `GET /api/budget/:year/versions`, `GET /api/budget/versions/:a/diff/:b` (rol `user`) ve 10 yazma ucu (`PATCH /items/:id`,
  `POST /items/bulk`, `PUT|DELETE /items/:id/allocation`, `PUT|DELETE /items/:id/saving`, `POST /:year/savings/clear`,
  `PUT /:year/vendors/alias`, `PUT /items/:id/amount`, `PUT /:year/settings`; rol `admin`). Neden: test uygulamadaki her
  `/api` ucunun envanteridir. Başka satır ya da doğrulama değişmedi; hiçbir doğrulama gevşetilmedi.
- Toplu tasarruf (`POST /api/budget/items/bulk`) hataları 400 döner (kod `itemExcluded` ya da `savingTooLarge`); tekil tasarruf ucu (`PUT /items/:id/saving`) excluded kalemde 409 `itemExcluded` döner.
- `web/src/components/nav.test.ts` (Task 8): `MAIN_NAV` beklenen dizisine `/butce` eklendi (`[..., '/dagitim', '/butce', '/senaryolar']`), `web/src/components/fullscreenModel.test.ts` (Task 8): `WORK_SCREENS` beklenen dizisine `/butce` eklendi. Neden: yeni ray girişi / tam ekran ekranı. Mevcut girişlerin yeri ve sırası değişmedi; iki test de aynı doğrulamayı yapar (testin adındaki "beş çalışma ekranı" sözü bırakıldı). `web/src/components/shellModel.test.ts`'e yalnız yeni bir `describe` eklendi (bütçe başlığı, antet ipucu); eski durumlara dokunulmadı.
- Task 11 (dağıtım editörü, Dağıtım ve Tasarruf sekmeleri): eski test değişmedi. Doğrulanmamış: gerçek veritabanı ve gerçek dosyayla uçtan uca yürüyüş yapılmadı; ekranlar yalnız sentetik veriyle (fetch yaması, yazmalar saplandı) 5380'de gözle görüldü; `user` rolü ve dar ekran (telefon) gözle denetlenmedi.
- `packages/domain/src/budget/match.test.ts` (Task 13c): "eşit uzaklıkta (sıfır dahil) otomatik eşleşmez" testinin adayları birebir ikizdi (aynı tutar, imza, açıklayıcı alan); yeni kuralda ikizler sorulmadan sırayla eşleşir. Test, ikiz OLMAYAN eşit uzaklıklı adaylarla (farklı `descriptor`) yeniden yazıldı ve adı "ikiz olmayan" ile güncellendi; belirsiz beklentisi aynı. Yeni ikiz davranışı ayrı `describe` içinde.

## Bütçe yönetimi (2026-12-10)

**Ne yapıldı.** `/butce` ekranı (ray girişi, tam ekran çalışma ekranı), altı sekme: Pano, OPEX, CAPEX, Dağıtım, Tasarruf,
"Yükleme ve sürümler". Yıl seçici (varsayılan 2027); süzgeçler URL'dedir (`sekme`, `hastane`, `kalem`, `tip1`, `firma`).
Yönetici OPEX/CAPEX Excel dosyasını yükler, önizleme sorularını (hastane eşleme, tutar farkı: hesaplanan / Excel TL / elle /
çıkar) cevaplar ve onaylar; onayda tek transaction içinde yeni sürüm yazılır. `user` her şeyi görür, hiçbir şey yazamaz.
Uçlar: `POST /api/budget/import/preview`, `/import/:batchId/{answers,commit,discard}`; `GET /api/budget/:year`,
`/:year/versions`, `/versions/:a/diff/:b`; `PATCH /items/:id`, `POST /items/bulk`, `PUT|DELETE /items/:id/allocation`,
`PUT|DELETE /items/:id/saving`, `PUT /items/:id/amount`, `POST /:year/savings/clear`, `PUT /:year/vendors/alias`,
`PUT /:year/settings`. Göçler: `013_budget.sql` ve `014_budget_item_seq.sql` (yeni göçlerle birlikte geliştirme veritabanında çalıştırılmalıdır).

**Çalıştırma.** Göçü uygulamak için: `NODE_ENV=development pnpm -s db:migrate`

**Sayılar (2026-12-10).**
- `pnpm test`: 98 dosya, 1467/1467 geçti (Task 13b sonrası: 99 dosya, 1474/1474). `pnpm typecheck`: temiz (sunucu, web, e2e).
- `pnpm e2e` (tam, ilk koşu): 443 geçti, 149 atlandı, 4 başarısız (33 dk). Proje başına geçti/atlandı/başarısız:
  chromium-1280 94/12/2, chromium-768-touch 86/4/0, chromium-375-touch 82/18/0, webkit-1280 80/14/1,
  webkit-768-touch 83/6/1, firefox-1280 0/95/0 (atlandı, aşağıya bakın), reduced-motion 15/0/0, prod-dist 3/0/0.
- İlk koşudaki 4 başarısızın 3'ü yeni `budget.spec.ts` içindeydi (kalem paneli açık kalıp sekme çubuğunu kapatıyordu;
  testteki panel kapatma Esc yerine "Kapat" düğmesine çevrildi, uygulama hatası değil); 4.sü eski bilinen dalgalanma
  (`move-dialog.spec.ts:101`, webkit-768-touch). Hepsi yeniden koşuda geçti; `budget.spec.ts` 7 test × 5 proje yeşil.
- Yeni `e2e/budget.spec.ts` (7 test, sentetik veri; beklenen toplamlar girdiden hesaplanır) + `e2e/support/budget.ts`.

**Değişen eski testler ve nedenleri.**
- `web/src/components/nav.test.ts`: `MAIN_NAV` beklenen dizisine `/butce` eklendi (yeni ray girişi); mevcut sıra değişmedi.
- `web/src/components/fullscreenModel.test.ts`: `WORK_SCREENS` dizisine `/butce` eklendi (yeni tam ekran ekranı).
- `web/src/components/shellModel.test.ts`: yalnız yeni `describe` eklendi (bütçe başlığı, antet ipucu); eski durumlara dokunulmadı.
- `e2e/title.spec.ts`: tabloya `['/butce','Bütçe']` satırı eklendi; mevcut satırlar aynı.
- `e2e/a11y.spec.ts`: `LIVE` listesine `/butce` eklendi (yeni ekran erişilebilirlik taramasına girer).
- `e2e/playwright.config.ts`: `CORE` listesine `budget.spec.ts` eklendi.
- `tests/authz.test.ts`: rota envanteri `TABLE`'a bütçe uçlarının satırları eklendi (17 uç); hiçbir doğrulama gevşetilmedi.
Hiçbir eski testin doğrulaması değiştirilmedi ya da zayıflatılmadı.

**Task 13b (gerçek dosya yürüyüşü düzeltmeleri, 2026-12-10).**
- Başlık satırı artık sabit (2. satır) değil: `parse.ts` `layoutOf`, ilk 20 satırda bir blok grup etiketinin (br. fiyat / adet / tutar (tl)) altında "ocak" olan ilk satırı başlık sayar; veri ondan sonraki satırdan başlar. 1/2/3 düzeninde sonuç aynı. Başlık bulunamazsa `invalidFile`.
- Önerisi olan hastane öneki (`suggestHospital`) artık sorulmaz: otomatik çözülür, onayda eşleme tablosuna cevaplanmış önekle aynı yoldan yazılır; önizleme yanıtında isteğe bağlı `autoHospitals` ve önizleme özetinde "Otomatik eşlenen sayfalar: …" satırı. Yalnız önerisi olmayan önek sorulur. Açıkça verilmiş geçerli cevap önerinin önüne geçer.
- Değişen eski testler: `tests/budget-import-api.test.ts` "bilinmeyen önek sorulur…" testi: eskiden 7 önekin 7'si soru olarak bekleniyordu (6'sında öneri vardı); şimdi yalnız önerisiz `Bilinmez` sorulur, 6'sı `autoHospitals`'ta; eski testteki "önerili önekleri elle cevapla" adımı kalktı (soru yok), onay sonrası eşleme 7 satır ve ikinci yüklemede sorusuzluk doğrulaması aynı. `e2e/budget.spec.ts` ilk test: `answerQuestions(...)` dönüşü 4 → 2 (AH ve KUH önekleri koddan öneri aldığı için hastane soruları kalktı; iki fark sorusu kaldı). `e2e/support/budget.ts` değişmedi (hastane kartı dalı önerisiz önek için duruyor).
- `e2e/budget.spec.ts` ek (Task 13 incelemesi): kullanıcı testine `cache-control: no-store`, çubuk tıklaması sonrası URL ve localStorage/sessionStorage'da tutar olmadığı denetimi; Personel kutusunda `title` yoksa 0'a düşmek yerine varlığı iddia edilir; gereksiz `getByText('40')` ve `toContainText('₺')` iddiaları kaldırıldı (sonraki kesin tutar iddiaları zaten aynı şeyi sınıyor).

**Doğrulanmamış (Bütçe).**
- Firefox: bu makinede firefox-1280 projesi yoklamada çalışmıyor, tüm testler atlandı; Bütçe Firefox'ta koşulmadı.
- Gerçek cihazlar (telefon, tablet) ve ekran okuyucular (VoiceOver, NVDA); yalnız Chromium/WebKit emülasyonu ve ARIA ağacı denetlendi.
- 2028 yılı akışı (yıl seçici ile ikinci yıl): e2e yalnız 2027'yi yürür.
- Zorlanmış renkler (forced-colors) görünümü gözle denetlenmedi.
- Gerçek (özel) Excel dosyalarıyla yürüyüş yalnız geliştirme veritabanında, yalnız bu makinede yapıldı (aşağıda); repo
  testleri yalnız sentetik dosya kullanır.
- `014_budget_item_seq` göçü veri olan veritabanında `seq`'i fiziksel satır sırasıyla doldurur; birebir aynı (ikiz)
  kalemlerin düzenlemeleri ilk yeniden yüklemede bir kez yer değiştirebilir (ikizler aynı olduğu için tutar değişmez).
- Geliştirme sunucusu 5380 çalışırken e2e'nin Vite'ı kilit nedeniyle başlamaz (Vite 8 komut kilidi); bu işte elle
  `vite --port 5390 --bypass-lock` + `E2E_REUSE=1` ile aşıldı. Kalıcı çözüm: `playwright.config.ts` web komutuna `--bypass-lock`.

**GERÇEK YÜRÜYÜŞ (2026-12-10, geliştirme veritabanı, kullanıcının iki dosyası, yerel):**
- CAPEX: 161 kalem okundu, 0 atlandı; 9 sayfa öneki önerilen hastaneyle eşlendi; sürüm ₺532.312.890,43 (beklenen ≈532 Mn).
- OPEX: ilk denemede bütün dosya 400 `invalidFile` (bir sayfada başlıktan önce boş satır) → Task 13b düzeltmesi
  (başlık satırı sayfadan bulunur). Sonra 16 sayfa, 425 kalem okundu; 1 satır atlandı ("AH BT Bakım" 94. satır: kalem
  adı boş, tutarlı — önizlemede "Yüklenmeyecek satırlar"da görünür); Excel TL'si boş 2 kalem hesaplanan tutarla alındı.
  8 fark sorusu kullanıcının kararlarıyla ekrandan cevaplandı (Excel ×3, hesaplanan ×3, elle 250.000 TL Şubat ×1,
  çıkar ×1); onay sonrası OPEX ₺897.382.169,40 (beklenen ≈897 Mn), listede 424 kalem + 1 çıkarılan.
- Pano: OPEX 897,4 Mn + CAPEX 532,3 Mn + Personel 307,1 Mn = 1,7 Mr ₺; altı sekme yönetici ve kullanıcı olarak açıldı,
  konsol hatası yok; kullanıcıda dosya seçici, "Firmaları yönet", "Kalem ekle" yok.
- Deneme dağıtımı (bir AH kalemi %60 AH / %40 KUH): AH −₺4.151.301, KUH +₺4.151.301, genel toplam aynı; dağıtım
  kaldırılınca hastane toplamları önceki değerlere birebir döndü.
- Aynı OPEX dosyası yeniden: ilk denemede 10 anlamsız "belirsiz eşleşme" sorusu (dosyada 5 çift birebir aynı satır) →
  Task 13c düzeltmesi (ikizler kaynak sırasıyla eşleşir). Sonra 0 yeni / 0 değişen / 0 kaldırılan / 0 soru, toplam aynı.
- "Koç Verify Informatica Lisans": dosyada EUR 21.385 × Kasım kuru = ₺1.503.091,77 (Excel TL ile aynı, soru çıkmaz).
  Kullanıcı kararı (2026-12-10): 660.000 TL, Kasım. Kalem panelindeki "Tutar kararını değiştir" → "Elle tutar" ile
  verildi; OPEX ₺896.539.077,63. Aynı dosya yeniden önizlendi: karar korundu (imza aynı), soru yok.
- Son inceleme düzeltmelerinden sonra (6b46792): CAPEX yeniden önizleme 0 soru / 0 yeni / 0 değişen, toplam aynı;
  "Kayıtlı eşlemeli sayfalar" satırı ve "Değiştir" görünür; Pano OPEX 896,5 Mn, CAPEX 532,3 Mn, Personel 307,1 Mn.

**ENVANTER (2026-12-10, canlı, iki rol):**
- Ana menü sırası: Şema > Liste > Hastane özeti > Hastaneler > Dağıtım > Bütçe > Senaryolar; yönetim girişleri aynı
  (kullanıcıda yalnız Parametreler). Yalnız "Bütçe" eklendi, diğerlerinin yeri değişmedi.
- 12 ekran (Şema, Liste, Hastane özeti, Hastaneler, Dağıtım, Bütçe, Senaryolar, Kullanıcılar, Parametreler, İçe aktar,
  Denetim, Ayarlar) yönetici olarak başlığıyla açıldı; kullanıcı olarak yönetici ekranları "Bu ekran yalnız yöneticilere
  açık" gösterdi; konsol hatası yok.
- Kadro ekranlarının kodu (`web/src/pages/{Chart,List,Hospitals,HospitalSummary,Allocation,Scenarios}Page.tsx`,
  `web/src/allocation`, `packages/domain/src/{allocation,costs,rollup}.ts`) bu dalda değişmedi (`git diff main`).

**Son bütünsel inceleme düzeltmeleri (2026-12-10).**
- Tasarruf sekmesi hastane seçiliyken Pano ile aynı görünümden (`viewRows`) hesaplanır: dağıtımlı kalemde yalnız seçili hastanelerin payı; "Toplam hedef", "Mevcut → tasarruflu", tür/kategori/hastane kırılımı ve liste alt toplamı Pano'nun tasarruf kutusu ve OPEX+CAPEX'i ile aynıdır; hastane kırılımı yalnız seçili hastaneleri sayar. Test: `savingsModel.test.ts`.
- Hastane eşlemesi düzeltilebilir: açık hastane cevabı hem kayıtlı eşlemenin hem otomatik önerinin önüne geçer; onayda eşleme güncellenir (denetimde yalnız sayı), eski eşlemedeki kalemler (aynı kalem, düzenleme/dağıtım/tasarruf korunur) yeni hastaneye taşınır. Eski çift başka bir önek tarafından da kullanılıyorsa kalemler taşınmaz. Önizleme yanıtına `mappedHospitals` (kayıtlı eşlemeli önekler) eklendi; özette her iki satırda "Değiştir" (yalnız yönetici; soru kartıyla aynı hastane seçici).
- Birebir ikiz kuralı kur değişiminde de çalışır: imza ve açıklayıcı alan eşit, hem mevcutta hem gelende tutarı birbirine eşit ikiz kardeşler varsa eski kurdaki yıllık gelenden farklı olsa da ikizler sırayla eşleşir. (Yıllık eşitliği tümden bırakmak eski testleri bozduğu için tutar eşitliği, ikiz kardeş koşuluyla gevşetildi; eski testler değişmedi.)
- Personel baz yılı: tam yıl yoksa bütçe yılından önceki en yakın yıl; yalnız önceki yoksa sonraki en erken yıl.
- Yeniden yüklemede yıllığı düşen kalemin tutar tasarrufu yeni yıllığa kısılır (yıllık 0 ise silinir; yüzde dokunulmaz, çıkarılan kalem dokunulmaz); içe aktarma denetim kaydında yalnız `savingsClamped` sayısı.
- Çıkarılmış kararın aynı dosya yeniden yüklenince korunduğu entegrasyon testiyle sabitlendi (kod değişmedi).
- Değişen eski test: yok.

**Bilinen sınırlar / ertelenenler (Bütçe).**
- Yıl seçici, sürümü ya da bordro parametresi olan yıllardan eskisine gidemez (T8).
- Firma eşanlamı X→Y varken Y→Z de varsa zincir izlenmez (T8/T10).
- URL'deki eski bir `alt=` süzgeci çipini gizler ama süzmeye devam eder (T9).
- Listede ve kalem panelinde ham ISO para kodu (TRY/USD/EUR) görünür, "TL" yazılmaz (T9).
- Fiyat ve adede üst sınır yok: aşırı büyük bir yazım hatası onayda satırı adlandırmadan 500 verebilir (T4).
- Firma eşanlamı denetim kaydı yalnız sayı tutar, "kimden / kime" adı yok (son inceleme).
- `seq` alanı mevcut veritabanlarında fiziksel sırayla doldurulur: birebir ikizlerin düzenlemeleri ilk yeniden yüklemede bir kez yer değiştirebilir (T13c).
- Önizleme ile onay arasında kalem başına yapılan düzenlemeler algılanmaz (T6); önizleme GET okuması anlık görüntü değildir (T7).
- Esc kalem panelini kaydedilmemiş düzenlemeyi sormadan kapatır (T11); kalan erişilebilirlik cilası (T9/T11).
- Gerçek cihaz, Firefox ve zorlanmış renk görünümleri gözle denetlenmedi (yukarıdaki "Doğrulanmamış" ile aynı).

## Maliyeti sıfırla (2026-12-10)

Senaryoda bir kişinin maliyetini 0 yapar (çıkış); onayda kişi canlıdan çıkar. Tasarım: `docs/superpowers/specs/2026-12-10-maliyet-sifirla-design.md`, plan: `docs/superpowers/plans/2026-12-10-maliyet-sifirla.md`. Dal: `feat/maliyet-sifirla`.
- Yazma yolu: senaryo işlemi `setCostZero` (`on: true/false`); kutu yalnız yönetici + taslak senaryoda. `user` rozeti ve "Sıfırlanan maliyet" satırını görür, kutuyu görmez.
- Gösterim: Hastane özeti (kişi tablosunda kutu + "Çıkış (senaryo)" rozeti + "{tutar} sıfırlandı" notu; matris altında "Sıfırlanan maliyet" satırı, başlıkta "{n} kişi", toplamlara dahil değil), Hastane kadroları (satırda kutu, rozet, not), değişiklik listesi ("{ad}: maliyet sıfırlandı (çıkış)").
- Kanıt: `e2e/cost-zero.spec.ts` (6 test, `CORE`'a eklendi) + `ENVANTER=1` yürüyüşü.

### Önce / sonra işlev envanteri

"Önce" = `db08393`'ten önceki durum (`ff22240`, tasarım belgesi commit'i; arayüz değişmemişti), "Sonra" = bu commit. Kanıt sütunu: **E** = `e2e/cost-zero.spec.ts`, **İ** = `ENVANTER=1` yürüyüşü (`inventory.spec.ts`, 1280/768/375: 40 geçti), **R** = varsayılan `pnpm e2e` (eski spec'ler değişmeden), **B** = birim testi.

| Ekran | Öğe | Önce | Sonra | Kanıt |
|---|---|---|---|---|
| Hastane özeti | Matris (kadro yeri × hizmet verilen hastane), satır/sütun/genel toplam, süzme düğmeleri, ARGE payı satırı, CEO cümlesi | var | değişmedi; toplamlar sıfırlanan kişiyi 0 sayar | R (`hospital-summary`, `arge`), İ 40–41 |
| Hastane özeti | Kişi × hastane tablosu: ad/görev, birim, kadro yeri seçici, hastane % girişleri, toplam %, yıllık maliyet, arama, süzgeçler, sıralama başlıkları | var | değişmedi; maliyet hücresine kutu, rozet ve not eklendi (yalnız bayraklıda rozet) | R (`hospital-summary`), İ 41–42, E (1. test) |
| Hastane özeti | Senaryo seçici, fark şeridi, değişiklik listesi, Onayla/Arşivle, "Hastane kadroları" bağlantısı, Esc/%95 uyarısı | var | değişmedi | R (`hospital-summary`, `approve-summary`, `scenario`), E (2. test: değişiklik listesi + Onayla) |
| Hastane özeti | `user` rolü: giriş alanı, Onayla/Arşivle yok | var | aynı; ek: kutu yok | R (`roles`), E (6. test) |
| Hastane özeti | "Sıfırlanan maliyet" satırı, "{n} kişi", "Çıkış (senaryo)" rozeti, "Maliyeti sıfırla: {ad}" kutusu | yok | var | E (1., 2., 4., 5., 6. test), İ 42 görüntüsü |
| Hastane kadroları | Hastane sütunları, kadro/efor maliyeti, birim grupları, kişi satırı, satır menüsü ("Başka hastaneye taşı…", "Eforu düzenle…"), grup menüsü | var | değişmedi | R (`hospitals`, `tablet-fit`), İ 17–20 |
| Hastane kadroları | Sürükle-bırak (fare), dokunmatikte uzun basış, klavye Boşluk, "Efor korundu" rozeti, "Taşındı" rozeti | var | değişmedi; kutu etiketinden başlayan sürükleme kutuyu değiştirmez | R (`hospitals`), E (3. test) |
| Hastane kadroları | Telefon hastane seçici, senaryo seçici, Yeni senaryo, Artışlı görünüm, hastane işlemleri | var | değişmedi | R (`hospitals`, `roles`), İ 17–19 |
| Hastane kadroları | "Maliyeti sıfırla: {ad}" kutusu, "Çıkış (senaryo)" rozeti, "sıfırlandı" notu | yok | var (kutu yalnız yönetici + taslak) | E (2., 3., 5., 6. test) |
| Senaryolar | Liste, Yeni senaryo, aç, onayla (özet iletişim kutusu, "Onayla ve uygula"), arşivle, geri al/işlem silme, "Değişiklikler (n)" paneli | var | değişmedi; `setCostZero` işlemi listede "{ad}: maliyet sıfırlandı (çıkış)" yazar, "Geri al" ile silinir; onayda kişi canlıdan çıkar | R (`scenario`, `approve-summary`, `live-edits`), İ 9–16, E (2. test) |
| Şema | Düğümler, kartlar, arama, yakınlaştırma, görünüm anahtarı, senaryo komutları, sürükle-bırak taşıma | var | değişmedi (kutu yok; onaydan sonra kişi canlıdan çıkar) | R (`chart`, `scenario`, `fullscreen`), İ 1–16 |
| Şema | Kişi/grup kartlarındaki yıl ve ARGE rakamı | var | kişi yok sayılır; bayraklı kişi payı satırda aynı (Task 2 fix 1) | B (`chartData.test`, `listModel.test`) |
| Liste | Sütunlar, sıralama, süzgeçler, arama, gruplama, toplam satırları, Excel'e aktar, Yeni kişi, "{ad}: düzenle" | var | değişmedi | R (`hospital-summary`, `arge`), İ 7–8 |
| Liste | Kişi başına ARGE % (kişinin kendi payı) | var | aynı (bayraklıda da kişinin kendi payı; tasarım gereği) | B (`listModel.test`) |
| Roller | `user` hiçbir yazma denetimi görmez | var | aynı; yeni kutu da yok | R (`roles`), İ 38, E (6. test) |
| Canlı görünüm | Kutu ve rozet | yok | canlıda hiç görünmez (bayrak yalnız senaryoda) | E (2. test, onay sonrası) |

Özellik anahtarı yok (işlem türü eklendi); eski işlevlerin tamamı hem kutu işaretliyken hem işaretsizken erişilebilir (E 2. test aynı kişide iki durumu yürür).

### E2E özeti (bu görev)

- `cost-zero.spec.ts` (6 test, büyük tohum): (1) özette kutu → "Sıfırlanan maliyet" satırı, "1 kişi", hastane tutarı (sayfadaki title'dan, koda gömülü para yok), hastane toplamı o kadar düşer, kadro sayısı aynı; (2) uçtan uca özet → kadrolar (rozet, işaretli kutu) → kaldır (değişiklik 0, "geri alındı" yok) → yeniden işaretle → değişiklik listesi → onay → canlıda kişi yok, kutu/rozet yok; (3) etiketten başlayan fare sürüklemesi kutuyu değiştirmez (dokunmatikte atlanır); (4) dokunma alanı ≥ 40 px, dokunuşla işaretlenir, yapışkan kişi sütunu genişlemez (tüm satırlar süzülmeden); (5) komşu denetim: alt alta iki kutunun dokunma alanları çakışmaz (kenar tıklamaları yalnız kendi kutusunu değiştirir), kadro satırında menü düğmesinin kutuya yakın kenarı tıklanınca menü açılır, kutu değişmez; (6) `user`: rozet ve satır var, kutu yok (özet ve kadrolar).
- Projeler (cost-zero, altı tarayıcı projesi): ilk koşuda 24 geçti, 3 düştü, 9 atlandı (6 Firefox + dokunmatikte sürükleme testi 3); düşenler 768/375/webkit-768 "uçtan uca" testiydi (dar ekranda değişiklik paneli Onayla düğmesini örtüyordu; test `closeChanges` ile düzeltildi), yeniden koşuda 3/3 geçti. Sürükleme testi sonradan keskinleştirilip tam `pnpm e2e` koşusunda (aşağıda) chromium 1280 ve webkit 1280'de geçti. Firefox bu makinede açılamıyor.
- Tam `pnpm e2e` (varsayılan projeler, özel Postgres 5499, `org_sema_e2e`): 590 test planlı, **439 geçti, 151 atlandı, 0 düştü** (31,5 dk).
- `ENVANTER=1 --project 'envanter-*'`: 40 geçti, 0 düştü. Tüm görüntüler yeniden alındı; yalnız yeni arayüzü gösteren 9 görüntü (admin 17, 19, 42 × 1280/768/375) commit'te yenilendi, kalanların yalnız bayt farkı vardı (geri alındı).
- `pnpm test`: 79 dosya, 1191 test geçti. `pnpm typecheck`: temiz.

### Değişen eski testler

Yok. `playwright.config.ts` `CORE` listesine `cost-zero.spec.ts` eklendi (yeni spec; hiçbir eski beklenti değişmedi).

### Bilinen sınırlar / ertelenenler

- Senaryodan Excel dışa aktarımda (Liste → "Excel'e aktar", senaryo açıkken) sıfırlanan kişi 0 TL ile yazılır ve son
  sütun "Senaryo durumu" = "Çıkış (senaryo)"; Bilgi sayfasında "Çıkış (senaryo), kişi" sayısı (son inceleme düzeltmesi).
  Canlı çıktıda bu sütun yok. Şema ve Liste ekranlarında sıfırlanan kişide rozet yok (rozet yalnız Hastane özeti ve
  Hastane kadroları; kullanıcının seçimi).
- Liste'deki kişi başına ARGE % kişinin kendi payını gösterir (bayraklıda da); toplamlar ve kişi-yıl bayraklıyı saymaz.
- Sürükleme koruması (`afterDragGuard`): e2e tarayıcıda sonucu doğrular ama korumayı çıkarınca kırmızı olmuyor (sürükleme sırasındaki gölge öğe yüzünden bırakma etiket üzerinde tıklama üretmiyor); kırmızı→yeşil kanıtı birim düzeyinde (`costZero.test`). Koruma ek güvence olarak kaldı.
- Yapışkan kişi sütunu, süzgeç tek satıra indirilince (ör. adla arama) rozet adın/görevin en genişinden geniş olursa ~2,5 px genişleyebilir (1280'de; sütun genişliği içeriğe göre). Tüm satırlar görünürken (ya da 375'te, ad 7,5 rem sınırlı) genişlemez; e2e tam tabloda ölçer.
- 40 px dokunma alanı komşu denetimi çalmıyor (alt alta kutular, kadro menü düğmesi); CSS düzeltmesi gerekmedi. "Efor korundu" rozet düğmesine komşuluk özel olarak sınanmadı (aynı satırda üstte; kutu düzen yüksekliği 1,75 rem).
- Kadro satırında kutu etiketi sütun genişliğinde uzanıyordu (boş sağ kısma dokunmak kutuyu değiştiriyordu): son
  incelemede düzeltildi (`justify-self: start`), e2e "boş alana dokunmak kutuyu değiştirmez" önce kırmızı, sonra yeşil.
- e2e `cost-zero.spec.ts`: işaretleme/kaldırma sonrası sayfa değişimi, işlem isteği sunucuya ulaşmadan olabilir (iyimser
  güncelleme); şimdiye dek düşmedi, gerekirse `toBeEnabled()` / `waitForResponse` beklemesi eklenir.

## ARGE payı Teknopark'ta (2026-12-10) — Task 1 (alan ve sunucu)

Tasarım: `docs/superpowers/specs/2026-12-10-arge-teknopark-design.md`. Dal: `feat/arge-teknopark`. Arayüz (Task 2–3) bu
bölüme sonra eklenir.

- Hastaneye `is_rd` işareti (migration `015_hospital_rd.sql`, en çok bir hastanede açık: kısmi benzersiz dizin). API'de
  `Hospital.isRd` isteğe bağlıdır: yalnız açıkken `true` taşınır, yok = kapalı (eski sınama ve fikstürler değişmeden geçer).
- Kural tek yerde (`effortSplit`): ARGE hastanesi varsa ve kişinin ARGE'si > 0 ise ARGE tutarı ARGE hastanesine, kalan
  efor paylarıyla; ARGE hastanesi yoksa bütün sayılar eskisiyle birebir aynı. `summarize` ARGE kırılımı, `allocate`
  (ARGE parçası ARGE hastanesi satırına; kaynak ARGE hastanesiyse `retained`; dağıtılamayan yalnız ARGE dışı tutar).
- Yeni uçlar: `PUT /api/hospitals/order` (`hospital.reorder`), `PATCH /api/hospitals/:id` ve `POST /api/hospitals`
  `isRd` alır (açılınca önceki kapanır), `PATCH /api/people/:id` `effort` alır; senaryo işlemi `setRd`.
- Excel içe aktarma `is_rd`'yi değiştirmez (var olan hastanede korunur, yeni hastanede kapalı).

### Değişen eski testler

- `tests/authz.test.ts` rota envanteri tablosuna `['PUT', '/api/hospitals/order', 'admin']` satırı eklendi: envanter
  testi uygulamadaki her `/api` ucunun tabloda olmasını şart koşar (yeni uç eklenince satır eklenmesi beklenir; bütçe
  uçlarında da aynı yapıldı). Satır yeni ucu oturumsuz 401 / kullanıcı 403 / CSRF denetimlerine de sokar. Başka eski
  test değişmedi (yeni testler mevcut dosyaların sonuna ayrı `describe` blokları olarak eklendi; `ops.test.ts`'e yalnız bir
  `import` satırı eklendi).

## ARGE payı Teknopark'ta — Task 2 (Hastaneler ekranı, 2026-12-10)

- **Hastane sırası:** yönetici sütun başlığındaki tutamaçtan (≥40 px; yalnız o öğe sütunu sürükler, kişi sürüklemesi
  dnd-kit'te ayrı kalır) sürükleyip bırakarak ya da sütun menüsünde "Sola taşı" / "Sağa taşı" ile (uçta kapalı, nedeni
  yazılı; tutamaçta sol/sağ ok da taşır) sütunları yer değiştirir. İyimser sıra + `PUT /api/hospitals/order`; hata olursa
  sunucudaki sıraya döner ve "Hastane sırası kaydedilemedi: …" bildirimi. Canlıda da senaryoda da (hastane ana verisi,
  senaryoya işlem eklenmez). Telefonda (≤720) tutamaç gizli, menü girişleri kalır. Kullanıcı rolünde hiçbiri yok.
- **ARGE hastanesi:** hastane düzeltme/ekleme penceresinde "ARGE hastanesi" anahtarı (başka hastanede açıksa pencere
  "kaydedince oradaki işaret kalkar" der); sütun başlığında "ARGE" rozeti; "ARGE payı" ipucu ARGE hastanesine göre.
- **Satır menüsünde "ARGE süresi…":** canlıda yöneticinin kişi satırında yalnız bu girişle menü (hemen yazılır,
  `PATCH /api/people/:id { rdBp }`); senaryo taslağında mevcut girişlere eklenir (`setRd` işlemi, değişiklik listesinde
  "ARGE süresi %…"). Doğrulama kişi düzenleme penceresiyle aynı (`rd.invalid`).
- Canlı ipucu metni (`hospitals.liveHintAdmin`) "Canlı yapı salt okunur" yerine "Canlı yapı. … ARGE süresi ve sütun sırası
  burada hemen kaydedilir" oldu (artık canlıda iki yazma girişi var).
- e2e: `e2e/arge-teknopark.spec.ts` (CORE listesinde). `e2e/support/write-controls.ts` yönetici denetim listesine yeni
  girişler eklendi (kullanıcıya sızma denetimi genişledi; eski beklentiler değişmedi).

### Değişen eski testler

Yok. `orgEntityForm.test.ts` ve `model.test.ts` sonuna yeni `describe`/`it` blokları eklendi; `orgEntityForm.test.ts`
import satırına `rdHolder` eklendi. Eski beklentiler (ör. `hospitalFormOf(null)` → `{ name, code, isDistributor }`)
değişmeden geçer: form ve gövde `isRd`'yi yalnız açıkken ya da değiştiyse taşır.

## ARGE payı Teknopark'ta — Task 2b (Kural A: hastane eforu + ARGE = %100, 2026-12-10)

Kullanıcı kararı: "hastaneler toplamı ve arge efor toplamının 100 olması lazım". Her kişide Σ hastane eforu + `rdBp` =
10000 (`validateEffort`, `validateState`, sunucu `PATCH`/`POST /api/people`, senaryo işlemleri, Excel içe aktarma). Hata
kodu `effortSum` (iletide tutar yok). ARGE'si 0 olan herkes için davranış ve işlem gövdeleri eskisiyle aynı.

- **Birleşik düzenleyici "Efor ve ARGE…"** (Hastaneler satır menüsü): hastane satırları + ARGE satırı, toplam ARGE'yi
  sayar, "Eşit böl" yalnız hastane satırlarını (100 − ARGE) böler. Senaryoda tek `setEffort { effort, rdBp? }` (ARGE
  değişmediyse `rdBp` yok); canlıda (yönetici) tek `PATCH /api/people/:id { effort, rdBp }`. Eski "Eforu düzenle…" ve
  "ARGE süresi…" girişleri bu tek girişe taşındı (dokunuş sayısı aynı ya da az); `RdDialog` kaldırıldı.
- **Kişi düzenleme penceresi** "ARGE süresi (%)" alanını korur; sunucu `effortSum` derse açıklama + "Efor ve ARGE'yi
  birlikte düzenle" düğmesi (birleşik düzenleyici, girilen ARGE ile açılır).
- **İşe giriş:** varsayılan efor kadro hastanesine ARGE'den kalan pay (ARGE %100 iken efor boş); ipucu toplamı gösterir.
- **Excel:** Efor satırları + ARGE (sütun yoksa kayıtlı ARGE) = %100; varsayılan efor ARGE'ye uyar; özel efor korunur ve
  ARGE değişip toplam bozulursa Personel satırında `effortSum`. Dışa aktarma "Efor Dağılımı" metnine ", ARGE %x" eklendi
  (yalnız gösterim; içe aktarma ARGE'yi "ARGE %" sütunundan, eforu Efor sayfasından okur).
- **Migration 016** (`016_effort_plus_rd.sql`): ARGE'si > 0 ve eforu tam 10000 olan kişilerin eforu 10000 − rd_bp'ye en
  büyük kalanla ölçeklenir (eşitlikte hastane sırası), sıfır paylar silinir, rd_bp 10000 iken efor silinir; uyanlara
  dokunmaz (tekrar güvenli), bir şey değiştiyse sürüm bir kez artar. Büyük tohum aynı kuralla ölçeklenir.

### Değişen eski testler / fixture'lar (neden: Kural A)

- `tests/org-api.test.ts` "PATCH rdBp: admin 200…": gövde `{ rdBp: 3000, effort: [kadro %70] }` (yalnız `{ rdBp }` artık 400).
  Task 1 dal testi "efor ve ARGE birlikte tek istekte": efor %60.
- `tests/scenarios-api.test.ts` (Task 1 dal testleri): ARGE işlemleri `setEffort { effort, rdBp }` ile; `setRd` tek başına
  önizlemede uygulanmaz.
- `packages/domain/src/ops.test.ts` (Task 1 dal testi) `setRd` "değeri yazar": p3 eforu %60'a çekildi.
- `tests/excel-api.test.ts` ARGE gidiş-dönüşü: ARGE eforla birlikte yazılır; metin ve Kural A denetimi eklendi.
- `tests/db.test.ts` "large: efor toplamı 10000": toplam efor + rd_bp = 10000 (tohumun ARGE'li kişileri ölçeklendi).
- e2e: `arge-teknopark.spec.ts` test 5–6 birleşik düzenleyiciyle yeniden yazıldı; `arge.spec.ts` test 1 kişi
  penceresinden "Efor ve ARGE'yi birlikte düzenle" yolunu yürür, test 3'ün API isteği eforu da yazar; `hospitals.spec.ts`,
  `inventory.spec.ts`, `cost-zero.spec.ts` menü adı "Eforu düzenle…" → "Efor ve ARGE…"; `support/write-controls.ts`
  `hospitals.rdAction` → `hospitals.effortAction`.

### Bilinen sınırlar / ertelenenler

- Hastane özeti efor ızgarası (`EffortGrid`, Task 3) satır toplamını hâlâ %100 sayar; ARGE'li kişide ızgaradan kayıt
  sunucuda `effortSum` ile reddedilir. Task 3 düzeltecek.

## ARGE payı Teknopark'ta ve efor + ARGE = %100 (2026-12-10)

Dal `feat/arge-teknopark` (Task 1, 2, 2b, 3). Tasarım: `docs/superpowers/specs/2026-12-10-arge-teknopark-design.md`
("Değişiklik (kullanıcı, 2026-12-10)" bölümü önceki kararların önündedir). Bu bölüm dalın tamamını özetler; görev
bölümleri yukarıda.

### Kurallar

- **Kural A (toplam):** her etkin kişide Σ hastane eforu (bp) + `rdBp` = 10000. `rdBp` 10000 iken efor boş olabilir.
  Denetim: `validateEffort` / `validateState` (domain), `POST`/`PATCH /api/people`, senaryo işlemleri (`setEffort`,
  `setRd`) ve onay, Excel içe aktarma. Hata kodu `effortSum` (iletide tutar yok). Toplam %100 değilken hiçbir arayüz
  Kaydet'i açmaz, değer sessizce düzeltilmez.
- **Kural B (bölme):** ARGE hastanesi (`hospitals.is_rd`, en çok bir hastane) işaretliyse kişinin yıllık maliyeti
  `[rdBp, ...efor]` ağırlıklarıyla bölünür; ARGE parçası ARGE hastanesine (efor orada da varsa toplanır). İşaret yoksa
  bölme eskisiyle birebir aynı (yalnız efor). Tek kaynak `effortSplit`; `summarize`, `allocate`, Hastaneler panosu,
  Hastane özeti matrisi ve efor tablosu, Bütçe Personel, Şema grup kartı "hizmet verilen hastaneler" hep buradan okur.
- Hastane sırası (`hospitals.sort_order`) hastane ana verisidir; senaryoya işlem eklenmez.

### Yazma yolları (hepsi oturum + `admin` + CSRF + Zod + denetim kaydı)

| Yol | Uç / işlem | Ekran girişi |
|---|---|---|
| Canlı efor ve ARGE | `PATCH /api/people/:id { effort, rdBp }` (tek istek, `person.update`) | Hastaneler satır menüsü "Efor ve ARGE…" (canlı, yönetici); Liste "{ad}: efor ve ARGE'yi düzenle" (canlı); kişi düzenleme penceresi "Efor ve ARGE'yi düzenle" |
| Senaryo efor ve ARGE | işlem `setEffort { personId, effort, rdBp? }` (ARGE değişmediyse `rdBp` yok) | Hastaneler satır menüsü "Efor ve ARGE…" (taslak); Liste aynı düğme (taslak); Hastane özeti efor tablosu satır düzenlemesi (taslak) |
| Senaryo yalnız ARGE | işlem `setRd { personId, rdBp }` (toplam 10000 kalmıyorsa önizlemede uygulanmaz) | arayüz girişi yok (API ve eski taslaklar için) |
| İşe giriş | `POST /api/people` (`rdBp`, `effort`) | Liste "Yeni kişi" penceresi (varsayılan efor = kadro hastanesine ARGE'den kalan pay) |
| Excel içe aktarma | `/api/excel/import` (Personel "ARGE %" sütunu + Efor sayfası) | İçe aktar ekranı |
| ARGE hastanesi işareti | `PATCH /api/hospitals/:id { isRd }`, `POST /api/hospitals { isRd }` (açılınca önceki kapanır) | Hastane düzeltme/ekleme penceresi (Hastaneler sütun menüsü, Ayarlar) |
| Hastane sırası | `PUT /api/hospitals/order { ids }` (`hospital.reorder`) | Hastaneler sütun tutamacı (sürükle-bırak, ok tuşları) ve sütun menüsü "Sola taşı" / "Sağa taşı" |
| Mevcut veri | migration `016_effort_plus_rd.sql` (ARGE'li kişinin %100 eforu 10000 − rdBp'ye ölçeklenir) | — |

Kişi düzenleme penceresinin Kaydet'i artık ARGE yazmaz (yalnız ad, soyad, unvan, işe başlama, özel durum, fotoğraf,
ayrılış); ARGE ve efor yalnız birleşik düzenleyiciden, tek istekte yazılır.

### Önce / sonra işlev envanteri

"Önce" = `main` (`git show main:<yol>`), "Sonra" = bu dalın son commit'i; ikisi koddan karşılaştırıldı. Kanıt:
**E** = e2e (`arge-teknopark.spec`, `arge.spec` ve adı geçen spec), **B** = birim testi. "Gerçek yürüyüşte doğrulandı"
sütununu denetleyici gerçek tarayıcı yürüyüşünden sonra doldurur.

| Ekran | Öğe | Önce | Sonra | Kanıt | Gerçek yürüyüşte doğrulandı |
|---|---|---|---|---|---|
| Hastaneler | Hastane sütunları, kadro/efor maliyeti başlığı, "ARGE payı" rakamı, birim grupları, kişi satırları, telefon hastane seçici, senaryo seçici, Artışlı görünüm, hastane işlemleri | var | hepsi var; ARGE payı ipucu ARGE hastanesine göre ("tamamı burada" / "ARGE hastanesine yazılır") | E `hospitals.spec`, `tablet-fit.spec` | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastaneler | Satır menüsü (senaryo taslağı): "Başka hastaneye taşı…", "Eforu düzenle…" | var | "Başka hastaneye taşı…" aynı; "Eforu düzenle…" yerine "Efor ve ARGE…" (aynı yerde, aynı dokunuş sayısı; düzenleyici ARGE satırını da içerir) | E `arge-teknopark` 6, `hospitals.spec` | hayır (e2e/birim) |
| Hastaneler | Satır menüsü (canlı, yönetici) | yok (canlı salt okunur) | yalnız "Efor ve ARGE…" (hemen yazılır) | E `arge-teknopark` 5 | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastaneler | Sürükle-bırak taşıma (fare, uzun basış, klavye), "Efor korundu" / "Taşındı" rozetleri | var | değişmedi | E `hospitals.spec` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Hastaneler | Sütun sırası | sabit | tutamaç (≥721 px, 40 px; sürükle-bırak ve ok tuşları) + sütun menüsü "Sola taşı" / "Sağa taşı" (uçta kapalı); canlı ve senaryoda | E `arge-teknopark` 1–3, 7 | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastaneler | Sütun başlığında "ARGE" rozeti | yok | ARGE hastanesinde var | E `arge-teknopark` 4 | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastaneler | `user` rolü | yazma girişi yok | aynı (tutamaç, taşıma girişleri, satır menüsü yok) | E `arge-teknopark` kullanıcı testi | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastane özeti | Matris: kadro yeri × hizmet verilen hastane, satır/sütun/genel toplam, süzme düğmeleri, "ARGE payı" satırı, "Sıfırlanan maliyet" satırı, CEO cümlesi | var | hepsi var; ARGE hastanesi işaretliyken hücreler/toplamlar `summarize` ile birebir (ARGE parçası ARGE hastanesi sütununda; eforu orada olmayan ARGE'li kişi de o sütunun kişi sayısına girer), ARGE payı satırı yalnız ARGE hastanesinde; işaret yokken eskisiyle aynı | B `overview.test` (6 yeni), E `arge-teknopark` Task 3 matris testi, `hospital-summary.spec`, `cost-zero.spec` | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastane özeti | Efor tablosu sütunları: Kişi, Birim, Kadro yeri, hastaneler, Toplam, Yıllık maliyet (12 ay) | var | aynı sırada; Toplam'dan önce "ARGE" sütunu (ARGE %, 0 ise "—"); ARGE hastanesi sütununda kişinin ARGE tutarı ("ARGE {tutar}") | B `effortGrid.test` (7 yeni), E `arge-teknopark` Task 3 | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Hastane özeti | Efor tablosu satır düzenlemesi (senaryo taslağı): yüzde girişleri, kadro yeri seçici, Enter/odak çıkışında işlem, Esc geri al, %100 değilken işlem yok, değişen hücre işareti | var (toplam yalnız hastaneler) | aynı; toplam hastaneler + ARGE (Kural A), ARGE girişi de satırda; tek `setEffort { effort, rdBp? }` | B `effortGrid.test`, E `hospital-summary.spec` (değişmeden), `arge-teknopark` Task 3 senaryo testi | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Hastane özeti | Arama, süzgeçler, sıralama, senaryo seçici, fark şeridi, değişiklik listesi, Onayla/Arşivle, "Hastane kadroları" bağlantısı, maliyeti sıfırla kutusu | var | değişmedi | E `hospital-summary.spec`, `cost-zero.spec`, `approve-summary.spec` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Hastane özeti | `user` rolü | giriş yok | aynı; ARGE sütunu görünür, giriş yok | E `arge-teknopark` kullanıcı testi, `roles.spec` | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Liste | Sütunlar (Kişi, Görev, Birim, Kadro hastanesi, Hizmet verdiği hastaneler, Ücret tipi, Aylık ortalama, Yıllık maliyet; ≥1536 ARGE %, ARGE maliyeti; yönetici Düzenle), sıralama, süzgeçler, arama, gruplar, toplam satırları, Excel'e aktar, Yeni kişi, "{ad}: düzenle", ARGE rozeti | var | hepsi aynı yerde, aynı genişlikte (yeni sütun yok) | E `tablet-fit.spec`, `arge.spec`, `live-edits.spec` | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Liste | "Hizmet verdiği hastaneler" hücresi | düz metin ("AH", birden çoksa yüzdeli) | ARGE'siz kişide metin aynı; ARGE'li kişide yüzdeli ve sonda "ARGE %x". Yönetici (canlı ve senaryo taslağı) için hücre "{ad}: efor ve ARGE'yi düzenle" düğmesi (≥40 px, ayar simgesi) → birleşik düzenleyici; kullanıcı ve kapalı senaryoda düz metin | E `arge-teknopark` Task 3 Liste testleri | evet (canlı veri, iki rol, salt okunur; 2026-12-10) |
| Şema | Düğümler, kartlar, arama, senaryo komutları, sürükleme; kişi kartı ARGE satırı; grup kartı ARGE kişi-yıl/maliyeti | var | kod değişmedi; grup kartı "hizmet verilen hastaneler" tutarları ARGE hastanesi işaretliyken Kural B ile (ARGE parçası ARGE hastanesinde); işaret yokken aynı | B `rdSplit.test`, `chartData.test` (değişmeden) | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Dağıtım | Kurulum, kaynak hastane, dağıtıcı anahtarı, Dağıt, matris sonucu, Excel indirme | var | aynı; ARGE hastanesi işaretliyken ARGE parçası ARGE hastanesi satırına (kaynak ARGE hastanesiyse `retained`), dağıtılamayan yalnız ARGE dışı tutar; işaret yokken aynı | B `rdSplit.test`, E `allocation.spec` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Bütçe → Personel | Hastane başına personel maliyeti | var | kod değişmedi; `byEffortHospital` Kural B ile (işaret yokken aynı) | B `rdSplit.test` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Kişi düzenleme penceresi | Ad, Soyad, Unvan, İşe başlama, Özel durum, fotoğraf, İşten ayrıldı, Kişinin verisini indir, senaryo bağlantısı, Kaydet/Vazgeç | var | hepsi aynı | E `live-edits.spec`, `arge.spec` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Kişi düzenleme penceresi | "ARGE süresi (%)" | yazılabilir alan (main) | değer salt okunur ("%40") + yanında "Efor ve ARGE'yi düzenle" düğmesi: birleşik düzenleyici pencerenin üstünde açılır, hemen kaydeder; pencereye dönülür, yazılmış alanlar korunur (dokunuş: alan + Kaydet yerine düğme + Kaydet) | E `arge.spec` 1–2 | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| İşe giriş (Yeni kişi) | Mevcut alanlar, önizleme, "ARGE süresi (%)" | var | aynı; varsayılan efor kadro hastanesine ARGE'den kalan pay, ipucu toplamı gösterir | B `rdInput.test` (`hireRdSplit`), E `arge.spec` | hayır (e2e/birim) |
| İçe aktar | Şablon, önizleme, hata listesi, onay; 13 ve 14 sütunlu Personel | var | aynı; Efor + ARGE = %100 denetimi (`effortSum` satır hatası), ARGE değişince varsayılan efor uyar, özel efor korunur; `is_rd`'ye dokunulmaz | B `excel-parse.test`, `excel-api.test` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Excel dışa aktarım | Sütunlar ve "Efor Dağılımı" metni | var | sütunlar aynı; "Efor Dağılımı" metnine ", ARGE %x" eklendi (yalnız ARGE'li kişide) | B `excel-api.test` | hayır (e2e/birim) |
| Ayarlar / hastane penceresi | Ad, kod, dağıtıcı anahtarı, Kaydet/Vazgeç | var | aynı; "ARGE hastanesi" anahtarı eklendi (başka hastanede açıksa uyarı) | B `orgEntityForm.test`, E `arge-teknopark` 4 | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Senaryolar | Değişiklik listesi, geri al, onay | var | aynı; `setEffort` ARGE'li işlemde "…, ARGE %x" yazar; `setRd` "ARGE süresi %x" | B `model.test` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |
| Roller | `user` hiçbir yazma girişi görmez | var | aynı; yeni girişler (`list.effortEdit`, `personEdit.effortAction`, `hospitals.effortAction`, sıra girişleri) sızma listesinde | E `roles.spec`, `support/write-controls.ts` | ekran açıldı, hata yok; giriş elle denenmedi (e2e/birim) |

Özellik anahtarı yok. ARGE hastanesi işaretli de değilken de bütün eski işlevler erişilebilir (işaret yokken sayılar
eskisiyle birebir: `rdSplit.test`, `overview.test` ilk testleri, `hospital-summary.spec`).

### Dalda değişen eski testler (neden)

- Task 1: `tests/authz.test.ts` rota envanterine `['PUT', '/api/hospitals/order', 'admin']` (yeni uç her `/api` ucunun
  tabloda olmasını şart koşan teste eklenmek zorunda). `ops.test.ts`'e yalnız `import`.
- Task 2: yok (`orgEntityForm.test.ts` import satırına `rdHolder`; yeni bloklar sona).
- Task 2b (Kural A): `tests/org-api.test.ts` "PATCH rdBp: admin 200…" gövdesi eforu da yazar (yalnız `{ rdBp }` artık
  400) ve Task 1 dal testi efor %60; `tests/scenarios-api.test.ts` dal testleri `setEffort { effort, rdBp }`;
  `packages/domain/src/ops.test.ts` `setRd` testinde p3 eforu %60; `tests/excel-api.test.ts` ARGE gidiş-dönüşü eforla;
  `tests/db.test.ts` "large: efor toplamı" = efor + rd_bp; `effortInput.test.ts`, `rdInput.test.ts` yalnız import
  satırı; e2e `arge-teknopark.spec` 5–6, `arge.spec` 1 ve 3, `hospitals.spec` / `inventory.spec` / `cost-zero.spec`
  menü adı "Eforu düzenle…" → "Efor ve ARGE…", `support/write-controls.ts` `hospitals.rdAction` → `hospitals.effortAction`.
- Task 3:
  - `e2e/arge.spec.ts` test 1: kişi penceresinde ARGE artık salt okunur; test "Efor ve ARGE'yi düzenle" → düzenleyicide
    ARGE %40 + Eşit böl → Kaydet yolunu yürür ve ayrıca yazılmış unvanın düzenleyiciden dönünce korunup kaydedildiğini
    denetler (Task 2b yolu: alan + `effortSum` uyarısı + "birlikte düzenle" kaldırıldı, çünkü ARGE alanına yazıp Kaydet
    her zaman reddediliyor ve aynı kayıttaki ad/unvan değişiklikleri kayboluyordu). Sonraki adımlar (Liste, Şema, Hastane
    özeti, CEO cümlesi) değişmedi.
  - `e2e/arge.spec.ts` test 2 (101 reddedilir): ARGE alanı düzenleyiciye taşındığı için giriş orada yapılır; aynı
    `rd.invalid` metni, Kaydet kapalı, değer yazılmaz beklentileri aynı.
  - `web/src/hospitals/effortGrid.test.ts`, `overview.test.ts`: yalnız import satırı (yeni bloklar sona).
  - `e2e/support/write-controls.ts`: yönetici denetim listesine `list.effortEdit`, `personEdit.effortAction` eklendi
    (kullanıcıya sızma denetimi genişledi).
- Task 2b'nin ertelenen maddesi (efor tablosu toplamı ARGE'yi saymıyordu) Task 3'te kapandı.

### Bilinen sınırlar

- `rdChange` (`web/src/rdInput.ts`) artık uygulamada kullanılmıyor; eski birim testi değişmeden geçsin diye bırakıldı.
- Liste'de efor düğmesi ayrı bir sütun değil, "Hizmet verdiği hastaneler" hücresinin kendisidir (768 px tablet
  düzeninde yan kaydırma olmasın diye; `tablet-fit.spec` Z6).
- Kişi düzenleme penceresinden açılan düzenleyici hemen kaydeder; pencerede Vazgeç ARGE değişikliğini geri almaz
  (ipucunda yazılı).


### Son inceleme (2026-12-10) ve gerçek yürüyüş

- C1 (kritik) düzeltildi: ARGE hastanesi işaretli değilken ARGE %100 ve eforu boş kişi hastane rakamlarından kayboluyordu; artık tutarı kadro hastanesinde (`effortSplit`, `buildOverview`). Testler: `rdSplit.test.ts` "ARGE hastanesi yokken ARGE %100, efor boş…", `overview.test.ts` "ARGE %100, efor boş, ARGE hastanesi yok" (önce kırmızı, sonra yeşil).
- M1 düzeltildi: Hastane kadroları efor rozeti ARGE payını da yazar ("ARGE %40"); e2e `arge-teknopark` canlı testinde doğrulanır (bu düzeltmede kırmızı adım çalıştırılmadı).
- Gerçek veri: kullanıcının "Efor ve ARGE" dosyası canlıya yazıldı (78 kişi, `PATCH /api/people/:id {effort, rdBp}`, denetimde `person.update`); Teknopark ARGE hastanesi işaretlendi ve KUH ile BAH arasına alındı. Hastane özeti genel toplamı önce/sonra aynı (307,1 Mn ₺); ARGE payı 124,9 Mn ₺ Teknopark'ta. 12 ekran iki rolde hatasız açıldı. ARGE hastanesi işaretsizken gerçek veride yürünmedi (birim + e2e).
- Ertelenen küçük bulgular: Liste'nin "hizmet verdiği hastane" süzgeci ARGE hastanesini saymaz; migration öncesi kaydedilmiş taslak senaryolardaki eski efor işlemleri onayda `effortSum` verebilir; dar Liste satırında ARGE iki kez görünür; yöneticide Liste'nin hastaneler hücresine tıklamak satır seçmek yerine düzenleyiciyi açar; sütun tutamacı Enter/Boşluk ile çalışmaz (ok tuşları ve sütun menüsü çalışır); kişi penceresinde Vazgeç gömülü düzenleyicide kaydedilmiş ARGE değişikliğini geri almaz; `rdChange` artık kullanılmıyor; "ARGE" kodlu bir hastane Excel efor metninde belirsiz olur; ölçeklenen eforlarda hastane tutarları ~%0,01 kayabilir. Şema kişi kartının efor listesi ARGE'yi yazmaz.

## Yedekleme ve geri yükleme (2026-12-11)

Kullanıcı isteği: "içerdeki verinin yedeğini al, fotoğraflarla beraber … dataları hiç bir şey kaybolmadan geri getir. Bunun için
içeride bir backup restore alanı ekle." Ekran: Yönetim › Yedekleme (`/yonetim/yedekleme`, yalnız yönetici; raydaki en son giriş).

### Biçim ve kurallar
- Dosya `.osyedek`: düz başlık (`ORGSEMA-YEDEK` + sürüm, anahtar parmak izi, tarih) + gzip'li JSON yükün AES-256-GCM şifresi,
  anahtar `PAY_ENC_KEY`. Ücretler zaten bu anahtarla şifreli olduğundan yedek yalnız aynı anahtarlı sunucuda açılır; farklı
  anahtar `backupKeyMismatch`, bozuk/kırpılmış dosya `backupInvalid` (GCM etiketi), daha yeni sürümün yedeği `backupNewer`.
- İçerik: `sessions`, `oidc_flows`, `schema_migrations` dışındaki tüm tablolar (şemadan okunur; yeni tablo/sütun kendiliğinden
  girer) PostgreSQL `json_agg` metniyle (sayı, tarih, bytea kayıpsız) + `has_photo` işaretli kişilerin fotoğrafları.
- Geri yükleme tek transaction: iş tabloları değiştirilir; `users` birleşir (yedekte olmayan hesap kalır; aynı e-posta/Entra
  kimliği farklı kimlikle varsa güncel kayıt yer açar); `audit_log` birleşir (silinmez; kimlik çakışıp içerik farklıysa yeni
  kimlikle eklenir). Diziler `nextval` ile ilerletilir; uygulama rolünün (org_sema_rw) yetkileri yeter (TRUNCATE/setval yok).
- Geri yüklemeden hemen önce güncel verinin tam yedeği depoya (`geri-yukleme-oncesi.osyedek`) yazılır; ekrandan indirilir.
- Önizleme (`/api/backup/preview`) hiçbir şey yazmaz; karşılaştırma tablosu (şu an / yedekte) onaydan önce görünür.
- Denetim: `backup.export`, `backup.restore` (yalnız kişi/fotoğraf sayısı).

### Kanıt
- `tests/backup-api.test.ts` (7): yetki, gidiş-dönüş (her tablo + fotoğraf + ücret birebir), sonradan eklenen fotoğrafın
  silinmesi, boş kuruluma geri yükleme (aynı e-postalı yeni yönetici, çakışan denetim kimlikleri), bozuk/başka anahtar/yeni
  sürüm, 8 MB dosya. `TEST_APP_ROLE=org_sema_rw` ile de geçer.
- `e2e/backup.spec.ts`: indir → boz → dosyayı seç → karşılaştırma → onay → veri geri; otomatik yedek indirilir; bozuk dosya
  hatası; kullanıcı rolü. chromium 1280/768/375, webkit 1280/768.
- Gerçek veri: canlı `org_sema` yedeği boş veritabanına (`org_sema_e2e`) geri yüklendi: 22 tablo, 3.875 satır, 114 fotoğraf,
  125 şifreli ücret birebir aynı.

### Dalda değişen eski testler (neden)
- `web/src/components/nav.test.ts`: yönetici yönetim girişleri listesine en sona `/yonetim/yedekleme` eklendi (mevcut sıra aynı).
- `tests/authz.test.ts` rota envanterine 5 yeni uç; `e2e/a11y.spec.ts` ve `e2e/title.spec.ts` yönetici ekran listelerine
  yeni ekran eklendi; `shellModel.test.ts` yeni başlık ve ipucu satırları. Eski beklentilerin hiçbiri değişmedi.

### Bilinen sınırlar
- Yedek bellekte kurulur (bugün ~1,7 MB; 512 MB yükleme sınırı). Çok büyürse akışlı biçime geçilmeli.
- Anahtar (`PAY_ENC_KEY`) kaybolursa yedek açılamaz: anahtar yedekten ayrı ve güvenli saklanmalı.

## Canlıya hazırlık: tek sunucu kurulumu (2026-12-11)

Kullanıcı kararı: canlı ortam Azure değil, başka bir sunucu; veri canlıda kullanıcının kendisi tarafından, geliştirmede alınan
yedekten yüklenecek. Geliştirme verisi temizlendi.

Ne değişti:
- **Geliştirme yedeği canlıda açılır:** `openBackupForServer` (format.ts) yedeği sunucunun anahtarıyla, olmazsa geliştirme
  anahtarıyla açar; ikincisinde `rekeyPayload` (backup.ts) ücretleri (`people.pay_amount_enc`), senaryo ücret işlemlerini
  (`payAmountEnc`) ve içe aktarma önizlemelerini (`payload.enc`) sunucu anahtarına çevirir. Başka anahtar yine 400
  `backupKeyMismatch`. Önizleme `keyConverted` döner, ekran bir not gösterir; denetim kaydına `keyConverted` yazılır.
- **Üretimde yerel fotoğraf deposu** yalnız `DATA_DIR` mutlak yol olarak açıkça verildiğinde (`dataDirPersistent`); aksi hâlde
  eskisi gibi başlatılmaz. Azure kurulumu değişmedi (`PHOTO_STORE=azure`).
- İmajda `/data` (node kullanıcısına ait, 700). `deploy/docker-compose.yml` (PostgreSQL 16 + migrate + uygulama, iki kalıcı birim),
  `deploy/canli.env.example`, `docs/runbooks/sunucu-kurulumu.md`. `deploy/canli.env` `.gitignore`'da.

Kanıt:
- `tests/backup-api.test.ts` +1: geliştirme anahtarıyla alınan yedek (setPay işlemli senaryo dahil) başka anahtarlı sunucuya
  yüklenir; kişiler ve senaryo işlemleri aynı, eski anahtarla artık çözülmez. Eski "yanlış anahtar" testi aynı amaçla üçüncü bir
  anahtarla yazıldı (eski hâli geliştirme anahtarlı yedeği yabancı anahtarlı sunucuya yüklüyordu; bu artık bilinçli olarak
  kabul edilen durum). `server/src/config.test.ts` +1 (`dataDirPersistent`, yerel depo üretim kuralı).
- Gerçek yedek dosyası rastgele bir "canlı" anahtarla geçici veritabanına yüklendi: 125 ücretin 125'i aynı, 114 fotoğraf.
- Üretim imajı + `docker compose up`: migrate (16 migration, `org_sema_app` açıldı), ilk yönetici, `/api/health` 200, giriş
  ekranı CSP/HSTS ile 200, `/data` node kullanıcısıyla yazılabilir. Gerçek Entra ve gerçek sunucuda denenmedi.

### Bilinen sınırlar
- Geliştirme anahtarı herkesçe bilinir (koddadır); geliştirme yedeği bu yüzden gizli değildir. Taşındıktan sonra o dosya
  silinmeli; canlıda alınan yedekler canlı anahtarla şifrelidir.
- Tek sunucu kurulumunda yedek otomatik değil: Yönetim › Yedekleme'den elle (kılavuz §7).

## Departman yetkisi (2026-12-11)

Kullanıcı isteği: kullanıcı yetkisinde departman bazlı ayrım; seçenekler tek departman, birden çok departman, tüm
departmanlar; yönetici ilk departman eklendikten sonra sınırlayabilir. Kararlar (kullanıcı): yalnız `user` rolüne uygulanır
(yönetici her zaman tümü); ortak ekranlarda kendi payı; Bütçe ve Excel dışa aktarmaları yalnız tümünü görene; mevcut ve
yeni kullanıcılar varsayılan "Tüm departmanlar". Tasarım: `docs/superpowers/specs/2026-12-11-departman-yetkisi-design.md`.

### Ne yapıldı

- Veri: `017_user_departments.sql` (`users.all_departments` varsayılan true + `user_departments`; departman silinince
  satır düşer). Yedek tabloyu ve sütunu kendiliğinden içerir; sütunsuz eski yedek varsayılanı (tümü) alır.
- Sunucu: oturum her istekte kapsamı okur (değişiklik açık oturumda bir sonraki istekte geçerli). `/api/org` kapsama
  süzülür (`server/src/scope.ts`); diğer departmanların kişi, ücret ve maliyeti tarayıcıya hiç gitmez. Senaryo ayrıntısı
  sunucuda tam canlıya uygulanıp süzülür (`scoped`), yalnız kapsama dokunan işlemler gönderilir; liste `opCount`'u da öyle.
  Bütçe GET uçları ve Excel personel/dağıtım dışa aktarması kapsamlı kullanıcıya 403; kapsam dışı fotoğraf 404.
  `POST/PATCH /api/users` isteğe bağlı `departments: 'all' | uuid[]` (boş dizi ve bilinmeyen departman 400), denetim
  kaydına önce/sonra yazılır.
- Web: Kullanıcılar ekranına "Departmanlar" sütunu (telefonda satır içinde "Departmanlar: …"); satır menüsünde
  "Departman yetkisi" (yalnız kullanıcı rolündeki satırlarda) → "Tüm departmanlar" / "Seçili departmanlar" + onay
  kutuları; yeni kullanıcı formunda aynı seçim (varsayılan tümü; yönetici rolünde gizli). Departman yokken "Seçili"
  kapalı ve nedeni yazılı. Kapsamlı kullanıcıda: rayda Bütçe yok, `/butce` adresinde açıklayıcı durum, Liste ve Dağıtım'da
  Excel'e aktar düğmesi yok, üst çubukta "Departmanlar: …". Senaryo ekranları sunucunun süzdüğü sonucu kullanır
  (işlemleri yeniden uygulamaz); onay özeti hesaplanmaz (kapsamlı kullanıcı onaylayamaz).

### Önce / sonra işlev envanteri

Yönetici ve "Tüm departmanlar" kullanıcısı için hiçbir ekran, giriş, düğme ya da veri değişmedi (tam e2e takımı aşağıda).
Kullanıcılar ekranında mevcut her şey yerinde: Ad, E-posta, Rol, Durum, Son giriş sütunları ve sıralamaları; Yönetici yap /
Kullanıcı yap, Pasifleştir / Etkinleştir menü girişleri, son yönetici koruması, Kullanıcı ekle formu (e-posta, ad, rol).
Yeni: Departmanlar sütunu, "Departman yetkisi" menü girişi, formdaki departman seçimi. Kapsamlı kullanıcıda Bütçe ve Excel
dışa aktarmalarının gizlenmesi kullanıcının kararıdır (bütçe departmana bölünmez).

### Kanıt

- Birim: `server/src/scope.test.ts` 11, `tests/department-scope-api.test.ts` 13 (ayrıca kısıtlı `org_sema_rw` rolüyle),
  `web/src/admin/deptScopeModel.test.ts` 4, `web/src/scenario/data.test.ts` +2, `web/src/components/nav.test.ts` +1.
  `web/src/admin/auditModel.test.ts` +1 (denetimde "Departman yetkisi: N departman / tüm departmanlar"; kimlik gösterilmez).
  Tam takım 1709 / 1709 (bu dal öncesi 1701); tür denetimi temiz.
- Tam e2e takımı: 555 geçti / 178 atlandı / 1 kararsız (WebKit 768 `move-dialog` arama seçeneği "stabil değil";
  departman koduna dokunmuyor, ayrı koşuda 3/3 geçti).
- e2e: `e2e/department-scope.spec.ts` (yönetici ekrandan tek departmana sınırlar → kullanıcı yalnız onu görür, Bütçe ve
  Excel yok, `/butce` açıklama, API 403 → birden çok departman → tümüne dönüş; yeni kullanıcı formu). Chromium 1280 /
  768 / 375 ve WebKit 1280 / 768'de geçti; Firefox bu makinede açılamıyor (bilinen).
- Gerçek yürüyüş (tarayıcı, sentetik örnek veriyle ayrı veritabanında; yerel `org_sema` boş bırakıldı): boş veritabanında
  formun "Seçili" seçeneği kapalı ve açıklamalı; yönetici iki departman seçip kaydetti, sütun adları gösterdi; kullanıcı
  oturumunda Şema 2 departman / 53 kişi, Hastane özeti 4 hastane / 53 kişi, Dağıtım kapsamında yalnız iki departman,
  Liste'de Excel yok, `/butce` açıklama, senaryo listesinde 2 işlemli taslak "1 değişiklik", senaryo görünümünde yalnız
  kendi payının farkı.

### Dalda değişen eski testler (neden)

- `tests/auth.test.ts` (3 yer): `/api/auth/me` yanıtı tam biçimle karşılaştırılıyor; yanıta `scope` alanı eklendi
  (`{ all: true }`). Başka değişiklik yok.
- `web/src/admin/tableRoles.test.ts`: kullanıcı tablosundaki sütun başlığı sayısı 6 → 7 (yeni "Departmanlar" sütunu).
- `web/src/components/shellModel.test.ts`: Kullanıcılar ekranı üst notu "kullanıcı her şeyi görür" artık doğru değil;
  metin "kullanıcı yetkili olduğu departmanları görür" oldu.

### Bilinen sınırlar

- Dar pencerede (~800 px) kullanıcı tablosu eskisinden biraz daha fazla yatay kayar (tablo zaten 44rem en az genişlikte);
  satır menüsü sağa yapışık kalır, hiçbir işlem gizlenmez. 1280'de tümü sığar; ≤720'de satırlar yığılır.
- Kapsamlı kullanıcının değişiklik listesi, kapsam dışındaki bir yöneticiye ya da birime işaret eden işlemde adı
  "bilinmeyen" metniyle gösterir (veri sızdırmamak için ad gönderilmez).
- Hastaneler herkese görünür (departmana bağlı değil); kapsamlı kullanıcı yalnız kendi departmanlarının kişilerini ve
  maliyet payını görür.

## Fatura tutarları ve çoklu kaynaklı dağıtım (2026-12-14)

Kullanıcı isteği: Hastaneler ekranında hastane adının altındaki finansal özete iki başlık: dağıtıcıda "Fatura edilebilir
tutar", dağıtıcılardan gelecek tutar için "Gelecek fatura tutarı"; değişikliklerle anında değişsin. Dağıtım ekranında birden
çok hastane seçilebilsin, her seferinde "Dağıt"a basmadan seçtikçe sonuç gelsin. Kararlar (kullanıcı): seçili kaynaklar
arasındaki paylar "dağıtılan" sayılır; varsayılan seçim bütün dağıtıcılar. Tasarım:
`docs/superpowers/specs/2026-12-14-fatura-tutarlari-coklu-dagitim-design.md`.

### Ne yapıldı

- Alan paketi (`packages/domain/src/allocation.ts`): `allocateMany` (kaynak başına `allocate`, satırlar birleşir; tek
  kaynakta `allocate` ile birebir), `allocationTargets` (tek kaynakta kaynak dışındakiler, çokta hepsi), `invoiceTotals`
  (dağıtıcı başına fatura edilebilir, hastane başına gelecek).
- Hastaneler: sütun başlığına "Fatura edilebilir tutar (12 ay)" (yalnız dağıtıcıda) ve "Gelecek fatura tutarı (12 ay)"
  (kendisi dışında dağıtıcı varsa). Gösterilen taraftan hesaplanır; senaryodaki her değişiklikte sayarak güncellenir.
- Dağıtım: kaynak kartları onay kutulu (birden çok), varsayılan bütün dağıtıcılar; "Dağıt" düğmesi, ikinci (şerit)
  düzen ve "Dağıtıma hazır" durumu kalktı: sonuç hep görünür ve seçim/kapsam/senaryo ile kendiliğinden güncellenir.
  Yöneticide her kartta dağıtıcı anahtarı. Hiç kaynak yoksa açıklama. Excel `/api/excel/allocation` `hospitalId`'yi
  tekrarlı kabul eder (en çok 200), başlıkta "Kaynak hastaneler".

### Önce / sonra işlev envanteri

| Önce | Sonra |
|---|---|
| Kaynak seçimi (tek; ≤6 kart, fazlasında seçim kutusu; şeritte bölümlü seçim) | Kartlar onay kutulu; bir ya da çok kaynak; her sayıda hastanede kart (dokunuş aynı: 1) |
| Varsayılan kaynak: ilk dağıtıcı | Bütün dağıtıcılar (tek dağıtıcılı kuruluşta aynı sonuç) |
| Departman / Birim kapsamı | Aynı (aynı kurallar) |
| "Dağıt" (1 dokunuş) → sonuç | Kullanıcı isteğiyle kaldırıldı: sonuç dokunmadan gelir (0 dokunuş) |
| Yöneticide seçili kaynağın dağıtıcı anahtarı / şeritte düğme (1 dokunuş + onay) | Her kartta anahtar (1 dokunuş + onay; seçili olmayan hastanede önceki 2 dokunuştan az) |
| Üst rakamlar, akış şeritleri, matris, gizli grup notu | Aynı; çok kaynakta toplamlar ve bütün hastane sütunları |
| Excel'e aktar (antet; telefonda İşlemler), not ve artışsız etiket kuralları | Aynı; çok kaynak dosyada da |
| Canlı bölge dört rakamı okur (Dağıt'ta) | Her değişiklikte 0,7 s sonra okur |
| Hastaneler başlığı: kadro maliyeti, efor payı, ARGE payı, sıfırlanan maliyet | Aynı + iki fatura satırı |

### Kanıt

- Birim: `packages/domain/src/allocation.test.ts` +7, `tests/excel-api.test.ts` +1 (çoklu kaynak dosyası),
  `web/src/allocation/model.test.ts` +4, `web/src/allocation/exportScope.test.ts` +1, `web/src/hospitals/board.test.ts` +2.
  Tam takım 1724 / 1724 (bu dal öncesi 1709); tür denetimi temiz.
- Tam e2e takımı: 559 geçti / 180 atlandı / 1 başarısız: WebKit 768 `move-dialog` "bilgi kartından taşı" zaman aşımı
  (önceki daldan bilinen kararsız test; dağıtıma dokunmuyor; ayrı koşuda 3/3 geçti). Firefox bu makinede açılamıyor.
- e2e: `e2e/allocation.spec.ts` +2 (varsayılan bütün dağıtıcılar, "Dağıt" yok, iki kaynak = toplamları, sütunlar, boş
  seçim; Hastaneler'de fatura edilebilir = Dağıtılan, Σ gelecek = Σ kesilen, dağıtıcı işaretiyle satırların anında gelmesi).
- Gerçek yürüyüş (tarayıcı, sentetik örnek veriyle ayrı veritabanında; yerel `org_sema` dokunulmadı): Hastaneler'de
  Genel Müdürlük "Fatura edilebilir" ₺30.416.588,54, Merkez "Gelecek fatura" ₺9.444.897,31; senaryoda %10 artışla
  sayfa yenilenmeden ₺33.603.007,31 / ₺10.413.281,25. Dağıtım'da Genel Müdürlük seçili açıldı; Merkez eklenince sonuç
  kendiliğinden "2 hastane · 118 kişi", matriste dört hastane sütunu. Telefonda (375) kullanıcı rolünde kartlar 2 sütun,
  rozet var, anahtar yok.

### Dalda değişen eski testler (neden)

- `e2e/allocation.spec.ts`, `e2e/a11y.spec.ts`, `e2e/csp.spec.ts`, `e2e/inventory.spec.ts`: "Genel Müdürlük kartına bas →
  Dağıt" adımı, kullanıcı isteğiyle kalkan "Dağıt" düğmesine ve radyo kartlarına bağlıydı; yerine ortak yardımcı
  `onlySources(['Genel Müdürlük'])` (yalnız o kart işaretli). Doğrulanan şeyler (toplamlar, Excel, axe, CSP) değişmedi.
  `csp.spec.ts`'te test işlevi `info` parametresini alır (yardımcı dokunmatik projede dokunur).

## Çıkışı planlananlar özeti (2026-12-14)

Kullanıcı isteği: çıkışı planlanan çalışanlar için resimli bir özet sayfası. Kararlar (kullanıcı): bütün açık taslaklar tek
sayfada (tek taslağa daraltılabilir); çıkış = yalnız "Maliyeti sıfırla (çıkış)" işareti. Tasarım:
`docs/superpowers/specs/2026-12-14-cikis-ozeti-design.md`.

### Ne yapıldı

- `/cikislar` ("Çıkışlar", rayda Senaryolar'ın altında; iki rol, departman yetkisinde de; salt okunur). Taslak ayrıntıları
  istemcide canlıya uygulanır (`scenarioSide`), `web/src/exits/model.ts` `buildExitView` kişileri toplar.
- Üstte kişi sayısı, yıllık maliyet (12 ay), taslak sayısı; kadro hastanesine ve senaryoya göre dağılım (senaryo adına basınca
  daralır). "Senaryo" seçimi. Kişiler departman gruplarında kart olarak: fotoğraf (yoksa baş harf rozeti), ad, görev,
  birim, kadro hastanesi, yıllık maliyet, çıktığı taslaklar (her biri o taslağı Hastaneler'de açar).
- Tutar: bütün taslaklarda kişinin bugünkü (canlı, artışsız) maliyeti, kişi bir kez sayılır; tek taslakta senaryonun bordro
  yılı ve ücret artışıyla.

### Önce / sonra işlev envanteri

Yalnız ekleme: yeni ekran, yeni ray girişi ("Çıkışlar", en sonda; diğer girişlerin yeri ve sırası aynı). Çıkış işaretleme
Hastaneler / Hastane özeti'nde olduğu gibi kaldı.

### Kanıt

- Birim: `web/src/exits/model.test.ts` 7. Tam takım 1731 / 1731; tür denetimi temiz.
- e2e: `e2e/exits.spec.ts` 2 test (boş durum; iki taslakta kişi bir kez; bağlantılar; seçimle ve satırla daraltma; toplam =
  kart tutarları; Hastaneler'e geçiş; kullanıcı rolü rayda görür, yazma denetimi yok). Chromium 1280 / 768 / 375 ve
  WebKit 1280 / 768'de geçti. `a11y.spec.ts` sayfa listesine `/cikislar` eklendi; a11y, başlık, tablet sığma, tam ekran ve
  rol testleri Chromium 1280 ve 375'te geçti.
- Gerçek yürüyüş (sentetik örnek veriyle ayrı veritabanında): iki taslak, 5 kişi (biri iki taslakta, bir kez sayıldı),
  hastane ve senaryo dağılımı; "Birleşme planı" seçilince %10 artışlı tutarlar ve satır vurgusu; telefonda (375) yatay
  taşma yok, kartlar tek sütun.

### Dalda değişen eski testler (neden)

- `web/src/components/nav.test.ts`: ray girişleri listesine `/cikislar` eklendi (yeni giriş; mevcutların sırası aynı).
- `e2e/a11y.spec.ts`: denetlenen sayfalara `/cikislar` eklendi (yalnız ekleme). `e2e/playwright.config.ts`: CORE'a
  `exits.spec.ts` eklendi.

### Bilinen sınırlar

- Örnek veride fotoğraf yok (baş harf rozeti); fotoğraflı kişide şemadaki fotoğraf bileşeni (`PersonAvatar`) kullanılır.

## Hastaneler: sıfırlanan maliyet kadroda, efor payı satırı kaldırıldı (2026-12-14)

Kullanıcı: "Hastaneler ekranındaki sıfırlanan maliyeti paylaştırma ilgili hastanede eksi olarak göster, toplam tutarlardan
düş, dağıtılan giderlerden de otomatik olarak düş. Efor payı maliyetini kaldır kafa karıştırıyor." Seçimler: eksi tutar
kadro hastanesinde (Önerilen); dağıtılan giderlerde yalnız net tutar.

### Ne yapıldı
- `summarize` yeni alan `zeroedByPayrollHospital`: sıfırlanan kişinin özgün tutarının tamamı kadro hastanesinde
  (efor bölüşümlü `zeroedByHospital` Hastane özeti matrisinde aynen kullanılmaya devam eder).
- Hastaneler sütun başlığı: senaryoda çıkış varsa "Kadro maliyeti (12 ay)" önceki tutar, kırmızı "Sıfırlanan maliyet"
  eksi (kadrosunda çıkış yoksa "—"), "Kalan kadro maliyeti (12 ay)" = önceki − sıfırlanan (= `byPayrollHospital`, Hastane
  özeti satır toplamıyla aynı). Çıkış yoksa başlık eskisi gibi tek "Kadro maliyeti".
- Dağıtılan giderler: "Fatura edilebilir" ve "Gelecek fatura" zaten sıfırlananı 0 maliyetle sayıyordu (sayısal düşüş
  vardı, görünmüyordu); şimdi açıklamalarında "sıfırlananların payı düşülmüştür" yazar ve bunu bir birim testi korur.
- "Efor payı maliyeti (12 ay)" satırı ve `hospitals.effortCost*` metinleri kaldırıldı (kullanıcı kararı; sıfır gerileme
  kuralına bilinçli istisna: kullanıcının açık isteği). Efor payına göre maliyet Hastane özeti matrisinin sütun
  toplamlarında görünmeye devam eder.

### Önce / sonra işlev envanteri
| Önce | Sonra |
|---|---|
| Kadro maliyeti (net) | Çıkış yoksa aynı; çıkış varsa önceki → sıfırlanan → kalan (net aynı tutar) |
| Efor payı maliyeti | Kaldırıldı (kullanıcı isteği); Hastane özeti sütun toplamında duruyor |
| ARGE payı | Aynı |
| Sıfırlanan maliyet (efor bölüşümü, en altta, "dahil değil") | Kadro hastanesinde, kadro maliyetinin altında, kalandan düşülmüş |
| Fatura edilebilir / Gelecek fatura (net) | Aynı net tutar; açıklama düşüşü söyler |

### Kanıt
- Birim: 1733/1733 (`costzero.test` +1: kadro hastanesine göre; `board.test`: sıfırlanan kadroda, önceki − sıfırlanan =
  kalan, dağıtılanlar kişinin payı kadar düşer). Tip denetimi temiz.
- E2e: `cost-zero.spec` (eksi yalnız kadro hastanesinde, önceki − sıfırlanan = kalan, efor payı satırı yok; kaldırınca
  kalan satırı da gider) + hospitals, hospital-summary, allocation, tablet-fit, a11y, arge-teknopark: chromium-1280 42
  geçti; cost-zero, hospitals, tablet-fit, exits: chromium-768/375 ve webkit-1280/768 65 geçti.
- Yürüyüş (sentetik 200 kişi, geçici sunucu, silindi): Genel Müdürlük (dağıtıcı) kadrosunda eforu dört hastaneye %25
  bölünmüş kişi + Merkez kadrolu bir kişi sıfırlandı. GM: önceki 120.056.145,70 − 4.496.751,63 = kalan 115.559.394,07;
  fatura edilebilir 3.372.563,72 (kişinin diğer üç hastane payı) azaldı; her hastanenin gelecek faturası 1.124.187,91
  azaldı. 768 ve 375'te kesik tutar ya da yatay taşma yok; konsol hatası yok.

### Dalda değişen eski testler (neden)
- `board.test`: `effortAnnual` beklentileri kaldırıldı (alan kullanıcı isteğiyle yok); ARGE testleri yalnız ARGE payını
  sınar. Sıfırlanan testi efor bölüşümünden kadro hastanesine çevrildi (kullanıcı seçimi).
- `cost-zero.spec`: başlık beklentileri yeni yerleşime göre genişletildi (eski beklentiler aynen duruyor).

## Çıkışta yasal haklar ve maliyet–fayda (2026-12-15)

Kullanıcı: çıkış özetinde, çıkışta personele ödenmesi gereken yasal hakları göster; parametrik olsun, doğrulanmayı
beklesin; kaç kişi çıktığını, maliyet faydasını ve ödenecek toplamları ayrı bir tabloda özetle. Seçilen yol (kullanıcı
onayı): giriş tarihi kişi kaydından; tek çıkış tarihi (varsayılan bugün); kullanılmamış izin = son yılın hakkı × parametre;
planlanan çıkışlar işveren feshi (kıdem + ihbar + izin); brüt ücret, yan haklarsız. Kaynak: 1475 s. Kanun m.14 (kıdem),
4857 s. İş Kanunu m.17 (ihbar), m.53 / m.59 (izin). Not: bunlar iş hukukudur, TCK değil. Tasarım:
`docs/superpowers/specs/2026-12-15-cikis-haklari-design.md`, plan: `docs/superpowers/plans/2026-12-15-cikis-haklari.md`.

### Ne yapıldı
- Hesap: `packages/cost/src/exitPay.ts` (`exitEntitlements`, `serviceSpan`, `ceilingAt`, `exitParamsSchema`). Kıdem en az
  1 tam yılda, aylık brüt tavanla sınırlanır (fesih gününde geçerli dönem), artan gün oranlı; ihbar ay basamaklarıyla; izin
  yıl basamaklarıyla × varsayım çarpanı. Kuruş, yarım yukarı (BigInt).
- Parametre: ayrı tablo `exit_params` (göç 018; bordro parametreleri ve formu değişmedi), 2026 satırı tohumda
  doğrulanmamış (tavan 01.01–30.06: 64.948,77 ₺; 01.07–31.12: 73.729,87 ₺; kaynak notunda bağlantılar). Uçlar
  `GET /api/exit-params` (kullanıcı), `PUT /api/exit-params/:year` (yönetici, CSRF, Zod, revizyon başlığı, denetim kaydı
  `exit_params.update` önce/sonra). Yedekte tablo yoksa (eski yedek) satırlar korunur (`KEEP_IF_ABSENT`).
- Yönetim ekranı `/yonetim/cikis-haklari` ("Çıkış hakları", rayda Parametreler'in altı; iki rol, kullanıcı salt okur).
- Çıkışlar ekranı: çıkış tarihi, doğrulama / eksik parametre uyarısı, kadro hastanesine göre maliyet–fayda tablosu
  (`web/src/exits/entitlements.ts` `buildExitPay`), uygulanan kurallar, hesaplanamayanlar listesi, kartta kişi hakları.
  Brüt çıkış ayının bordro satırından (`annualCost`; seçili taslakta ücret artışıyla); bordro parametresi çıkış yılı ya da
  öncesindeki en son yıldan. Hesaplanamayan (giriş tarihi yok, doğrudan maliyet, parametre yok…) toplamlara girmez,
  nedeniyle listelenir.

### Önce / sonra işlev envanteri
| Önce | Sonra |
|---|---|
| Çıkışlar: bant, başlık, açıklama, 3 rakam, hastane ve senaryo listeleri, senaryo seçimi, departman grupları, kartlar (fotoğraf/rozet, ad, görev, birim, kadro, yıllık maliyet, senaryo bağlantıları), boş / yükleniyor / hata durumları | Hepsi aynı yerde; yeni bölüm özet listelerle senaryo seçiminin arasında; kartlara haklar satırı eklendi |
| Ray: yönetim girişleri | Aynı sıra; Parametreler'in altına "Çıkış hakları" eklendi |
| Parametreler ekranı | Aynı (yalnız `YearBar`, `ParamField`, `NewYearDialog` dışa açıldı) |
| Yedek / geri yükleme | Aynı; yeni tablo yedeğe girer, eski yedekte yoksa korunur |

### Kanıt
- Birim + sunucu: 1769 / 1769 (`exitPay.test` 13, `entitlements.test` 7, `exitParamsForm.test` 5, `exit-params-api.test`
  4, `authz` yeni iki uç, `shellModel` her ray girişinin başlığı). Tip denetimi temiz.
- e2e `exit-pay.spec.ts` (2 test × Chromium 1280 / 768 / 375, WebKit 1280 / 768: 10 geçti): tablo toplamı = kart toplamları,
  kart içi kıdem + ihbar + izin = toplam, net fayda = tasarruf − ödeme; yönetici kıdem gününü 60 yapıp doğrulayınca kıdem iki
  katı ve uyarı kalkar; 2027'de kırmızı uyarı ve "—"; geçersiz gün; kullanıcı rolü görür, parametre ekranında alan/düğme yok.
  "—" düzeltmesi geçici bozulunca test kırmızıya döndü (mutasyon denetimi).
- Gerçek yürüyüş (sentetik 200 kişi, geçici veritabanı ve sunucu, sonra kapatıldı): 5 kişilik taslak; Uğur Kara (14 yıl 10
  ay) kıdemi tavandan 1.096.252,07 ₺ (73.729,87 × 14,868 yıl, elle doğrulandı), ihbar 8 hafta, izin 20 gün; 6 aylık kişide
  kıdem ve izin 0, ihbar 4 hafta; doğrudan maliyetli kişi "hesaplanamadı" ve toplamlara girmedi. 30.06.2026'da önceki tavan
  (64.948,77) uygulandı; 15.01.2027'de parametre yok uyarısı. 375 px'te sayfa taşması yok (tablo kendi içinde kayar);
  kullanıcı rolü salt okur.

### Dalda değişen eski testler (neden; hepsi yalnız ekleme)
- `web/src/components/nav.test.ts`: yönetim girişlerine `/yonetim/cikis-haklari`, kullanıcı listesine aynı giriş (yeni ekran).
- `web/src/components/shellModel.test.ts`: yeni test eklendi (her ray girişinin sekme başlığı var; ilk sürümde yeni ekran
  "Sayfa bulunamadı" başlığını taşıyordu, bu test yakaladı).
- `tests/authz.test.ts`: rota tablosuna iki yeni uç.
- `e2e/title.spec.ts`, `e2e/a11y.spec.ts`: sayfa listelerine `/yonetim/cikis-haklari`. `e2e/playwright.config.ts`: CORE'a
  `exit-pay.spec.ts`. `e2e/support/db.ts`: kurulumda `exit_params` da tohum hâline döner.

### Bilinen sınırlar
- Tutarlar brüt; işçiden kesilecek vergi/prim ve izin ücretinin işveren SGK payı hesaplanmaz (ekranda yazılı).
- Kullanılmamış izin gerçek kayıttan değil varsayımdan (son yılın hakkı × çarpan); 18 yaş altı / 50 yaş üstü en az 20 gün
  kuralı uygulanmaz (doğum tarihi tutulmuyor).
- Kıdemde giydirilmiş ücret (yan haklar) yok; yalnız aylık brüt.
- Tüm çıkışlar işveren feshi sayılır; istifa, emeklilik gibi nedenler ayrılmaz.
- Gerçek veritabanında 125 kişinin tamamında giriş tarihi boş; tarih girilene kadar bu kişiler "hesaplanamadı" görünür.

### Dal incelemesi düzeltmeleri (2026-12-15, önce kırmızı test)
- Net fayda / geri dönüş, hesaplanamayan kişi varken onun tasarrufunu da sayıyordu (fazla iyimser). Artık yalnız hakları
  hesaplananların tasarrufuyla (`computedAnnual`); tasarruf sütunu herkesi göstermeye devam eder. Test:
  `entitlements.test` "hesaplanamayan varken net fayda…".
- Çıkış günü hizmete dahil değildi (yıldönümünden bir gün önce çıkan kişi 0 yıl → kıdemsiz). Karar: tarih son çalışılan gün
  (SGK çıkış tarihi), hizmete dahil; alan ipucu bunu söyler. Test: `exitPay.test` "çıkış günü … hizmete dahil". Aynı dalda
  eklenmiş basamak testlerinin giriş tarihleri bir gün kaydırıldı (sınırlar aynı).
- Parametre ucu hata verince ya da yüklenirken bütün Çıkışlar ekranı hata / iskelet oluyordu (gerileme). Artık yalnız haklar
  bölümü iskelet ya da "yüklenemedi + Yeniden dene" gösterir; rakamlar, listeler, kartlar eskisi gibi. Test:
  `exit-pay.spec` "parametre ucu hata verirse…".

### Ertelenen küçük bulgular (inceleme)
- Ay sonu / 29 Şubat girişleri TBK m.92'ye göre ay sonuna kıstırılmıyor (31.08 → 28.02 = 5 ay sayılır).
- İhbarda tam 36 ay 8 hafta veriyor; kanun metni "üç yıldan fazla" diyor (≥ ile > ayrımı hukukçuya sorulacak).
- Aynı yeni yılı iki yönetici aynı anda açarsa kaybedenin taslağı sunucu değerleriyle değişir (mevcut yılda düzenleme korunur).
- Kadro hastanesi olmayan kişi Toplam satırında, hiçbir hastane satırında değil (mevcut özetle aynı davranış).
- "Bütün taslaklar" görünümünde brüt ilk taslaktaki kişi kaydından, tasarruf canlı maliyetten.
- Tavan başlangıç günü istemcide yalnız biçimce denetleniyor; olmayan gün sunucuda reddedilir (genel hata iletisiyle).

## İzinler ve işe giriş tarihleri (2026-12-15)

Spec: `docs/superpowers/specs/2026-12-15-izin-girisi-design.md`; plan: `docs/superpowers/plans/2026-12-15-izin-girisi.md`.

- Yeni ekran Yönetim > İzinler (`/yonetim/izinler`, iki rol; kullanıcı salt okunur). Listeden kişiler seçilip toplu ya da
  satır satır işe giriş tarihi ve kalan izin günü (itibarıyla tarihiyle) girilir; tek "Kaydet" yalnız değişen hücreleri
  `PUT /api/people-leave` ile yazar. `GET /api/leave-balances` departman yetkisine göre süzer.
- **Göç 019 (`leave_balances`) canlı kurulumda çalıştırılmalı.** Tabloda kişiye yabancı anahtar yok (bilerek): eski bir yedek
  geri yüklenince kişi silinip yeniden eklendiğinde girilen günler silinmesin; okuma kişilerle birleştirilir. (Tohum
  yeniden kurulursa tablo boşaltılır; tohum yalnız geliştirme ve test içindir.) Yedekte tablo yoksa geri yükleme tabloyu korur (`KEEP_IF_ABSENT`).
- Eşzamanlılık satır başına: her satır okunan işe giriş tarihini ve kalan gün kaydının `updated_at` değerini geri gönderir;
  biri değişmişse 409 `stale`, hiçbir şey yazılmaz, ekranda taslak kalır. (Örgüt sürümüyle değil: ilgisiz canlı yazmalar da
  sürümü artırdığı için yanlış ret olurdu.)
- Çıkışlar: kalan günü girilmiş kişide izin ücreti girilen günle (gün × brüt / 30, yarım gün adımlı); girilmeyen kişide eski
  varsayım (son yılın hakkı × çarpan). Girildiği tarihten çıkış gününe kadar yıldönümü geçerse gün olduğu gibi kullanılır
  (kullanıcı kararı), kartta uyarı ve özette not çıkar. 29 Şubat girişlerinde yıldönümü 1 Mart (mevcut hizmet süresi kuralı).
- Denetim kaydında yeni işlem "Kalan izin günü güncellendi" (gün ve tarih; silmede "Kalan gün kaldırıldı"); işe giriş tarihi
  değişikliği mevcut "Kişi bilgisi düzeltildi" kaydıyla.

### İşlev envanteri (önce → sonra)
- Yönetim rayı, yönetici: Kullanıcılar, Parametreler, Çıkış hakları, İçe aktar, Denetim, Ayarlar, Yedekleme → aynıları,
  aynı sırada; Çıkış hakları'nın altına İzinler eklendi.
- Yönetim rayı, kullanıcı: Parametreler, Çıkış hakları → aynıları + İzinler.
- Çıkışlar ekranı: tarih alanı, parametre uyarıları ve bağlantı, hastane tablosu ve Toplam, not, uygulanan kurallar,
  hesaplanamayanlar listesi, kişi kartlarında kıdem / ihbar / izin / toplam, parametre ucu hatasında "yüklenemedi + Yeniden
  dene" → hepsi duruyor. Değişen: izin satırının etiketi "İzin (d gün)" → "İzin (d gün, varsayım)" ya da "(…, girilen)";
  eklenen: kural satırı, yıldönümü uyarısı ve notu, kalan izin ucu hatasında aynı "yüklenemedi" yolu.
- Çıkış hakları ekranı, Denetim ekranı (süzgeçler, liste), kişi düzenleme penceresindeki işe giriş tarihi: değişmedi
  (Denetim'in işlem süzgecine yeni kod eklendi).

### Dalda değişen eski testler (neden)
- `packages/cost/src/exitPay.test.ts` '10 yıl 36 gün…': beklenen nesneye `leaveSource: 'assumed'` eklendi (sonuca yeni alan).
- `web/src/components/nav.test.ts`: iki rolün yönetim listesine `/yonetim/izinler` (yeni ekran; diğerlerinin sırası aynı).
- `tests/authz.test.ts`: rota tablosuna iki yeni uç. `e2e/title.spec.ts`, `e2e/a11y.spec.ts`: sayfa listelerine
  `/yonetim/izinler`. `e2e/playwright.config.ts`: CORE'a `leave.spec.ts`. `e2e/exit-pay.spec.ts`: iki yeni test (eskiler
  değişmedi). `server/src/seed.ts`: boşaltılan tablolara `leave_balances`.

### Bilinen sınırlar
- Kalan gün girildikten sonraki yıldönümünde yeni hak eklenmez; uyarı gösterilir, yönetici günü güncellemeli.
- Kişi işten ayrıldığında kalan gün kaydı silinmez (geri dönerse görünür); İzinler ekranı yalnız etkin kişileri listeler.

### Dal incelemesi düzeltmeleri (önce kırmızı test, `e2e/leave.spec.ts`)
- Arka planda yeniden okuma (bağlantı geri gelince) araya giren yöneticinin değişikliğini sessizce ezdirebiliyordu; okuma
  hata verirse taslak siliniyordu. Artık düzenleme sürerken tablo ilk okunan hâlle sabit, kayıt 409 alır; okuma hatası
  taslağı silmez, sarı uyarı ve "Yeniden dene" gösterir. Test: "düzenlerken arka planda yeniden okuma…".
- Kayıttan sonra seçim temizlenmiyordu (sonraki toplu uygulama kaydedilmiş, süzgeçte gizli kişilere de yazabiliyordu).
  Artık kayıttan sonra seçim boş; araç çubuğu süzgeçte gizli kalan seçili kişi sayısını gösterir. Test: "kayıttan sonra…".
- Süzgeçte gizli satırdaki hata Kaydet'i durdurup düzeltilecek alanı göstermiyordu. Artık süzgeç açılır, odak hatalı alana
  gider. Test: "süzgeçte gizli satırdaki hata…".
- Uçtan uca testteki denetim satırı sayısı varsayımı (tam 2) kaldırıldı: denetim kaydı testler arasında sıfırlanmıyor.

### Gerçek yürüyüş (geliştirme sunucusu, gerçek veri; 2026-12-15)
- Yönetici, 1280: İzinler ekranı 125 kişi (giriş tarihi eksik 122, kalan gün girilmemiş 125); iki satır seçildi, toplu 12,5
  uygulandı, "Kaydet (2 değişiklik)"; Şema'ya geçişte onay penceresi, "Vazgeç" ile ekranda kalındı, "Değişiklikleri geri
  al" ile taslak silindi. Kayıt yapılmadı (gerçek veri). 375'te sayfa taşmıyor, tablo kendi içinde kayıyor.
- Kullanıcı, 1280: salt okunur notu, alan ve Kaydet yok; rayda Parametreler, Çıkış hakları, İzinler. Çıkışlar'da 13 kart,
  izin satırı "İzin (20 gün, varsayım)", kurallarda yeni satır.
- Yürüyüşte bulunan, önce kırmızı testle düzeltilen: İzinler tablosu 1280'de sayfayı 30 px taşırıyordu (birim ayrı satıra,
  alanlar daraltıldı; 1025–1279'da tablo kendi kabında kayar). Çıkışlar'daki maliyet–fayda tablosu gerçek veride 1280'de
  17 px taşıyordu (önceki çıkış hakları işinden; ana dalda da var): tablo her genişlikte kendi kabında kayar. İki kapta da
  başlık kaba göre durur. Testler: `leave.spec` taşma denetimi her genişlikte, `exit-pay.spec` "kalan izin günü girilen
  kişi…" içinde 1100'de taşma denetimi.

### Ertelenen küçük bulgular (inceleme)
- İlk satır seçilince toplu araç çubuğu tablonun üstüne eklenip satırları aşağı iter (yürüyüşte görüldü).
- Yıldönümü uyarısı, çıkış gününün ertesi gününe düşen yıldönümünü kaçırıyor (bir günlük sınır).
- Kayıtta 404 (kişi bu arada ayrıldı) yeniden yükleme yolu sunmuyor ve kişiyi adlandırmıyor.
- Toplu "Uygula" boş kutuyla seçili satırların değerini temizler (ekranda görünür; Kaydet'e kadar Vazgeç ile geri alınır).
- Toplu araç kutularının görünür etiketi yok (ekran okuyucu etiketi var); gün kutusunda yer tutucu yok.
- Kayıttan hemen sonra tablo bir an eski değerleri gösterir.
- Kalan gün olmadan yazılan "itibarıyla" tarihi kayıtta sessizce düşer.
- KVKK saklama temizliği anonimleştirilen ayrılanın kalan gün satırını silmez.
- Hücre kayıtlı değere geri yazılınca "değişti" vurgusu kalır.


## Çıkışlar PDF karar raporu (2026-12-22)

Spec: `docs/superpowers/specs/2026-12-22-cikis-pdf-raporu-design.md`; plan: `docs/superpowers/plans/2026-12-22-cikis-pdf-raporu.md`.

### Ne yapıldı
- Çıkışlar başlığında "PDF raporu indir" düğmesi (iki rol; yalnız çıkışı planlanan kişi varken). Rapor tarayıcıda üretilir
  (pdfmake 0.3, MIT; Archivo statik TTF, OFL). pdfmake ve yazı tipleri ilk tıklamada ayrı parça olarak yüklenir (ana paket
  +0,4 kB; pdfmake parçası ~850 kB, Vite'in 500 kB uyarısı yalnız bu parça için). CSP değişmedi: eval/WebAssembly yok;
  yazı tipi URL'leri yalnız aynı köke izinli.
- İçerik: kapak (başlık, kapsam, çıkış tarihi, tutar esası, hazırlanma zamanı, hazırlayan; 5 gösterge kartı, sonuç
  cümlesi, uyarılar) → özet tablolar (yatay sayfa: kadro hastanesine göre maliyet–fayda + Toplam, bütün taslaklarda
  senaryoya göre, departmana göre) → kişiler (departmana göre gruplu, iki sütun kart: fotoğraf ya da baş harf rozeti, ad,
  unvan, birim, kadro, yıllık maliyet, yasal haklar ya da hesaplanamama nedeni, izin uyarısı, senaryolar) → uygulanan
  kurallar, not, hesaplanamayanlar. A4, 18 mm kenar; üst bilgi "başlık · kapsam · Gizli", alt bilgi tarih ve "Sayfa n / N".
- Rakam tabanı ekranla aynı: yıllık tasarruf bütün çıkanların; ödenecek toplam, net fayda, geri dönüş yalnız hakları
  hesaplananların ("Hakları hesaplanan k / n kişi üzerinden" notu). Bilinmeyen tutar "—", hiçbir yerde uydurma ₺0,00 yok.
- Fotoğraflar mevcut uçtan oturum çereziyle, en fazla 6 eşzamanlı; 192 px daire maskeli JPEG'e küçültülür; yüklenemeyen
  kişide rozet. İlerleme düğme metninde ve canlı bölgede ("Fotoğraflar hazırlanıyor i/n", "PDF hazırlanıyor…").
- Dosya adı `cikis-plani-<yyyy-aa-gg>.pdf` (İstanbul günü); tek senaryoda sadeleştirilmiş ad araya girer. Tutar yok.
- **Kural istisnası (kullanıcı onayı 2026-12-22):** `POST /api/audit/export` iki role açık (oturum + CSRF + Zod); veri
  değiştirmez, yalnız kendi denetim satırını yazar ("Rapor indirildi · Çıkış planı PDF raporu · n kişi"). CLAUDE.md'ye işlendi.
- "Uygulanan kurallar" metni ortak işlev `ruleLines` (ekran ve PDF aynı metin; ekran çıktısı değişmedi).

### Önce / sonra işlev envanteri (Çıkışlar ekranı)
- Başlık, kapsam şeridi, giriş cümlesi, üç özet rakam, iki kırılım (hastane, senaryo; senaryo düğmeleri), haklar bölümü
  (tarih, uyarılar, tablo + Toplam, not, kurallar, hesaplanamayanlar), senaryo süzgeci, departman grupları, kartlar
  (rozet/fotoğraf, ad, unvan, birim, kadro, tutar, haklar, senaryo bağlantıları), boş durum, hata + Yeniden dene → hepsi
  duruyor (kaynak farkı yalnız düğme ve `ruleLines`). Eklenen tek öğe: başlık satırında düğme (375 px'te alt satıra iner).

### Kanıt
- Birim: `pnpm vitest run web` 988 test geçti (rapor modeli 17, belge 8, fotoğraf 6, akış 9, denetim etiketi);
  `tests/report-export-api.test.ts` 6 test (iki rol 204, oturumsuz 401, CSRF'siz 403, hatalı gövde 400, örgüt sürümü aynı).
- E2e: `e2e/exits-pdf.spec.ts` 6 test × chromium-1280 ve chromium-375-touch (ad, %PDF imzası, > 20 kB, ≥ 3 sayfa, < 1 MB,
  meşgul durumu, kullanıcı rolü, denetim satırının aktörü); `e2e/csp.spec.ts` üretim paketinde PDF indirme: CSP ihlali 0,
  yakalanmamış hata 0; inceleme düzeltmesinden sonra 7 test × 2 proje = 14/14 (haklar yüklenirken düğme pasif testi dahil).
- Tam e2e takımı (`pnpm e2e`, 47,5 dk): 642 geçti / 194 atlandı / 1 başarısız: WebKit 768 `move-dialog.spec.ts:101`
  "bilgi kartından taşı" zaman aşımı; yeniden koşuda da düştü. Önceki dallarda da kayıtlı (yukarıda 2026-12-1x notları);
  bu dal şema/taşıma koduna dokunmuyor.
- Gerçek yürüyüş (geliştirme sunucusu, gerçek veri, yönetici): 16 kişi, 15 fotoğraf gömülü, 5 sayfa, 141 kB; kapak
  rakamları ve "Senaryoya göre" tutarı ekranla aynı; Türkçe harfler, rozetler, "Sayfa n / 5" doğru. Bulunan kusur
  (10 sütunlu tablo dikey A4'te sağ kenarı aşıyor, "Çıkan kişi" başlığı kelime ortasından kırılıyordu) önce testle
  yakalandı, özet tablolar yatay sayfaya alındı. Yürüyüş geliştirme veritabanına yalnız iki "Rapor indirildi" denetim
  satırı yazdı; geçici PDF ve görüntüler silindi.

### Dalda değişen eski testler (neden; hepsi yalnız ekleme)
- `e2e/csp.spec.ts`: yeni test (üretim paketinde PDF indirme); mevcut sayfa listeleri ve testler aynı.
- `e2e/playwright.config.ts`: `exits-pdf.spec.ts` chromium-1280 ve chromium-375-touch projelerine eklendi; e2e'nin kendi
  Vite sunucusuna (5390) `--bypass-lock` (Vite 8, aynı projede çalışan geliştirme sunucusu varken ikinci süreci reddediyor;
  kullanıcının 5380 sunucusuna dokunulmaz).
- `web/src/admin/auditModel.test.ts`: yeni test ("Rapor indirildi" etiketi); var olan "her işlem kodunun Türkçe adı var"
  testi yeni kod eklenince kırmızıydı, eşleme eklenince geçti (test değişmedi).

### Bilinen sınırlar
- Kişi kartları iki sütunda yan yana; aynı satırdaki iki kartın yüksekliği farklı olabilir (bölünmezlik için satır birim).
- 300 kişiye kadar hedeflendi; çok büyük raporda üretim birkaç saniye sürer (ilerleme gösterilir).
- Webkit/Firefox'ta PDF indirme e2e'de koşmuyor (chromium projeleri); pdfmake tarayıcıdan bağımsız saf JS.

### Dal incelemesi düzeltmeleri (önce kırmızı test)
- Haklar ve bordro parametreleri yüklenirken düğme etkindi; o anda üretilen rapor "Yasal haklar yüklenemedi" diyor ve
  kartları "—" gösteriyordu. Düğme artık hazır olana kadar pasif (`reportReady`, birim + e2e testi).
- Yanıt vermeyen tek bir fotoğraf isteği düğmeyi "Fotoğraflar hazırlanıyor" durumunda kilitliyordu; istek 10 sn'de
  bırakılır, kişi rozetle çıkar.

### Ertelenen küçük bulgular (inceleme)
- PDF kartında hesaplanamama nedeni çıplak; ekrandaki gibi "Yasal haklar hesaplanamadı: …" önekiyle yazılabilir.
- Artış yüzdesi `formatPercentTR` yerine elle biçimleniyor (eksi ve yuvarlama farkı).
- Haklar yüklenemezse senaryo artışı uyarısı düşüyor.
- Denetim isteği sürerken düğme bir an "PDF hazırlanıyor…" diyor (dosya zaten inmiş).
- Alt bilgideki saat etiket eşleştirmesiyle bulunuyor; `preparedAt` alanı daha sağlam olur.
- CSRF testi yalnız Origin kontrolünü sınıyor, belirteç dalını değil.
- Fotoğraflı yol üretim CSP'si altında e2e ile sınanmadı (tohumda fotoğraf yok; gerçek yürüyüşte 15 fotoğraf gömüldü).
- Kullanıcı rolü genel 300/dk sınırı içinde çok sayıda denetim satırı yazabilir; uca özel sınır yok.

### Birleştirme sonrası düzeltme: yetki tablosu (2026-12-22)
- PDF dalında yalnız web birim testleri koşulmuştu; `tests/authz.test.ts` "rota envanteri" main'de düştü (yeni
  `POST /api/audit/export` tabloda yoktu). Kök takım (`pnpm test`) dal doğrulamasında koşulmamıştı; ders: kök takım.
- Değişen eski test ve nedeni: tabloya `POST /api/audit/export` (`user`) eklendi; "durum değiştiren her uç admin"
  kuralına onaylı istisna (CLAUDE.md, 2026-12-22) açık listeyle (`USER_WRITES`) yazıldı; `user` erişim testi yazma
  uçlarında CSRF başlıklarıyla istek atıyor. Yeni uç için oturumsuz 401 ve CSRF (belirteç yok / Origin yok) testleri de
  böylece koşuyor.
- Kanıt: `pnpm test` 121 dosya / 1867 test geçti; tür denetimi temiz.

## Elle dağıtım (2026-12-22, kullanıcı isteği)

Tasarım `docs/superpowers/specs/2026-12-22-elle-dagitim-design.md`, plan `docs/superpowers/plans/2026-12-22-elle-dagitim.md`.
Özet şeridinde (senaryo ya da canlı artışlı görünüm) dağıtıcı başına "Dağıtılan · {ad}" hücresi: dağıtılan toplam (ARGE dahil,
"Fatura edilebilir" ile aynı rakam) ve en büyük üç hedef payı. Yönetici taslak senaryoda "Düzenle" ile payları elle girer
(`setManualSplit` işlemi); kural etkinken senaryo çubuğunda ve Bütçe başlığında "Manuel dağıtım uygulandı" etiketi çıkar,
tıklayınca salt okunur ayrıntı açılır. Kural her yerde geçerli (hastane kadroları, özet, dağıtım, Excel, Bütçe): dağıtıcı
kadrosundaki kişilerin ARGE dışı, kendi hastanesi dışına düşen payı kurala göre bölünür; ARGE payı kurala girmez; efor
yüzdeleri değişmez. Canlıya yalnız onayla yazılır (`hospital_manual_split`, göç 020).

### Önce / sonra işlev envanteri
| Yer | Önce | Sonra |
|---|---|---|
| Özet şeridi (Hastane kadroları, Şema, Hastane özeti) | Yıllık maliyet, kişi sayısı, artış notu, "Ayrıntı" kırılımı | Aynıları aynı sırada + not ile "Ayrıntı" arasında dağıtıcı hücresi |
| Senaryo çubuğu (her sayfada) | Seçici, canlıya dön, yeni senaryo, artış alanı/anahtarı | Aynıları + kural etkinse etiket |
| Bütçe başlığı | Başlık, yıl, hastane seçici | Aynıları + canlıda kural etkinse etiket |
| Hastane özeti efor tablosu | Süzgeçler, tablo | Aynıları + kural etkinse üstte not |
| "Fatura edilebilir" açıklaması | Efora göre metni | Kural yoksa aynı; kural varsa "elle girilen paylara göre" |
| Excel dağıtım dosyası | Başlık satırları, matris | Aynıları + kural etkinse "Manuel dağıtım: Uygulandı" satırı |
| Kural yokken tüm rakamlar | — | Birebir aynı (alan testi: kuralsız çıktı değişmez) |

### Doğrulama
- Birim + API: `packages/domain/src/manualSplit.test.ts`, `packages/domain/src/manualSplitOp.test.ts`,
  `server/src/manualSplit.test.ts`, `tests/manual-split-api.test.ts`, `web/src/allocation/manualSplit.test.ts`.
  Eski testler değiştirilmeden geçti.
- Uçtan uca: `e2e/manual-split.spec.ts` (yönetici düzenle/eksik uyarısı/kaydet/etiket/değişiklik listesi/otomatiğe dön/axe;
  onay sonrası canlı etiket ve salt okunur ayrıntı, Bütçe etiketi, 1100 ve 768 px'te taşma yok; user rolünde yalnız Ayrıntı).
  chromium-1280 ve webkit-1280'de geçti; Firefox bu makinede açılamıyor (atlandı).
- Bulunan ve düzeltilen (önce kırmızı test): tohum `hospital_manual_split`'i boşaltmıyordu; onaylanan kural sonraki teste
  ve yeniden tohumlanan veritabanına taşınıyordu.

### Son inceleme düzeltmeleri (2026-12-22, her biri önce kırmızı test)
- Hastane özeti matrisi kural hedeflerine düşen tutarı kaybediyordu (kişinin eforu olmayan hedef sütunu 0); sütun/hücre
  seçimi o kişileri listelemiyordu. Matris ve seçim artık kişinin tutar düştüğü tüm hastaneleri sayar
  (`web/src/hospitals/overviewManualSplit.test.ts`).
- Pencerenin tutar sütunu yuvarlanmış yüzdeden yeniden bölünüyor, kartlardaki rakamdan kayıyordu; düzenlenmemişken gerçek
  tutar gösterilir (`web/src/allocation/splitAmounts.test.ts`).
- Pencere kapanınca odak açan düğmeye/etikete döner (e2e `toBeFocused`, Chromium ve WebKit).

### Tarayıcı yürüyüşü (2026-12-22, e2e veritabanı, büyük örnek, 1280 px)
- Yönetici: yeni senaryo → şeritte "Dağıtılan · Genel Müdürlük 30,4 Mn ₺, GNY %40,84 MRK %31,4 KZY %27,76" (kartın fatura
  edilebilir tutarıyla aynı) → Düzenle: tutarlar + ARGE = 30.416.588 → %50/%20/%20 girince "Toplam %90 · %10 eksik", Kaydet
  kapalı → %30 ile kaydet → senaryo çubuğunda etiket, Değişiklikler (1), kartlarda gelecek fatura tutarları değişti, toplam
  aynı → Hastane özeti matrisinde GM satırı hücreleri toplamı = satır toplamı, farklar +5,2 / −2,2 / −3 → onayla → canlıda
  ve Bütçe başlığında etiket.
- Kullanıcı (salt okunur): canlıda etiket görünür; klavyeyle açılan ayrıntı salt okunur, Escape ile kapanınca odak etikete
  döner.
- Bulunan ve düzeltilen (önce kırmızı e2e): salt okunur ayrıntıda ilk satır (Merkez %50) görünmüyordu; genel `.table th`
  yapışkan `top: 56px` pencere gövdesinde başlığı ilk satırın üstüne itiyordu. `toBeVisible` örtülmeyi yakalamadığı için
  e2e'ye isabet denetimi eklendi. Düzeltmeden sonra yalnız e2e (Chromium + WebKit) ile doğrulandı; yürüyüş yeniden
  yapılmadı.
- Not: etiket senaryo çubuğuna eklenince 1280 px'te "Hastane özeti" düğmesi ikinci satıra kayıyor (erişim aynı, tek tık).

### Test sonuçları (birleşik dal, bcd82a3 üzerinde)
- `pnpm test`: 128 dosya / 1909 test geçti; tür denetimi temiz.
- Tam e2e (chromium-1280 + chromium-768-touch): 266 geçti, 18 atlandı, 0 düştü.
- Yürüyüş düzeltmesinden sonra `e2e/manual-split.spec.ts` chromium-1280 + webkit-1280: 6/6.

### Bilinen sınırlar
- Birden çok dağıtıcıda kural varsa etiket ilk kurallı dağıtıcının ayrıntısını açar (şeritte her dağıtıcının hücresi ayrı).
- Düzenleme penceresinde boş alan %0 sayılır (hedefi çıkarmak için); biçimsiz metin Kaydet'i kapatır.
- Dağıtıcı bayrağı kaldırılırsa kural silinmez, etkisiz kalır; yeniden dağıtıcı yapılınca geri gelir.
- Kural ARGE hastanesi yokken ARGE payını eforla böler; kişi başı ±1 kuruşluk yuvarlama farkı ARGE satırında kalabilir.
- Telefon genişliğinde (375) ayrıca uçtan uca test yok; hücre şerit içinde satıra kırılır.
