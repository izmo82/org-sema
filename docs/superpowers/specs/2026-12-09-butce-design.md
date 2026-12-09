# BT bütçe yönetimi: tasarım

Tarih: 2026-12-09. Boyut: proje. Ön koşul: `2026-12-09-arge-design.md`. ARGE ayrı ve önce yapılır (kendi planı, kendi
göçü 012); bütçe planı ARGE birleştikten sonra başlar ve personel satırının ARGE payını oradan alır (denetçi sorusu 5). Ayrıntılı karar günlüğü ve 2027 dosyalarının çözümlemesi: `2026-12-09-butce-kararlar.md`.

## 1. Amaç ve neden
Kullanıcı (BT yöneticisi) 2027 BT bütçesini CEO'ya anlatacak ve CEO'nun sorularına **çok hızlı** cevap vermek istiyor.
Bütçe bugün iki ağır Excel'de duruyor (OPEX 426 satır × 75 sütun, CAPEX 161 satır × 58 sütun, 8 hastane × 2 sayfa).
Uygulama bu dosyaları en sade haliyle gösterecek: tek kalem tablosu, birkaç süzgeç, soruları tek tıkla cevaplayan bir pano.

CEO'nun soracağı sorular (kullanıcının sözleri):
- Hangi kategoriye en çok harcama yapıyoruz?
- Hangi firmaya en çok harcama yapıyoruz?
- En maliyetli kalemler neler?
- Nasıl azaltabiliriz?
- Para nereye gidiyor (OPEX / CAPEX)?
- Hangi hastane ne kadar?

## 2. Hedefler
1. OPEX ve CAPEX Excel'lerini yükleme (önizle → onayla), aylık tutarları TL'ye çevirerek saklama.
2. OPEX ve CAPEX'i **ayrı süzgeçlerle** yönetme ve gösterme; her iki listede hastane süzgeci (kadro listesindeki gibi).
3. Firma ve tip (kategori) bazlı rapor ve pano.
4. Dağıtılması gereken kalemleri hastanelere yüzdeyle dağıtma; dağıtılan kalemleri ve sonuçlarını anlık gösterme.
5. Tasarruf senaryosu: kalemlere hedef tasarruf; mevcut → tasarruflu bütçe anında.
6. Personel maliyeti ve ARGE payı bütçede bir satır olarak (kadrodan canlı).
7. Excel'in yeni sürümü gelince uygulamadaki düzenlemeler korunarak yeniden yükleme.

## 3. Hedef olmayanlar
- Gerçekleşen harcama takibi (fatura, satın alma, sapma). Yalnız plan bütçesi.
- Kur senaryosu ekranı (kullanıcı seçmedi). Orijinal para birimi ve aylık kur yine de saklanır, ileride eklenebilsin.
- "Ortak alım / ertelenebilir / alternatifi olan" otomatik tasarruf işaretleri (kullanıcı seçmedi).
- Hazır dağıtım anahtarları (kullanıcı her kaleme elle yüzde istedi).
- Bütçeyi Excel'e geri yazma / dışa aktarma (istenmedi; ileride).
- Kadro ekranlarında, kadro Dağıtımında ve hastane listesinde değişiklik.

## 4. Karşı hedefler (çalışsa bile başarısızlık sayılır)
- CEO toplantısında bir soruya cevap için 2'den fazla tıklama ya da Excel'e dönme gereği.
- Pano toplamının Excel'in onaylanmış toplamından (fark kararları uygulanmış haliyle) kuruşu kuruşuna farklı olması.
- Yeniden yüklemenin elle yapılmış firma/tip/dağıtım/tasarruf düzenlemelerini sessizce silmesi.
- Var olan herhangi bir ekranın, menü girişinin, testin ya da akışın bozulması (SIFIR GERİLEME).
- Bütçe tutarlarının log'a, URL'ye, hata mesajına, localStorage/IndexedDB'ye düşmesi.

## 5. Kısıtlar (proje kuralları)
- Yalnız web; arayüz yalnız Türkçe, tüm metin `web/src/i18n/tr.ts`.
- Para kuruş tamsayı (`Number.isSafeInteger`); gösterim `Intl.NumberFormat('tr-TR', TRY)`; büyük tutarlar panoda kısaltılmış
  ("53,9 Mn ₺") ama tam değer ipucu/ayrıntıda.
- Yüzdeler baz puan (bp) tamsayı, %100 = 10000.
- Roller: `admin` yazar, `user` her şeyi görür hiçbir şey yazamaz. Her yazma ucu: oturum + admin + CSRF + Zod + denetim kaydı.
- API yanıtları `Cache-Control: no-store`. Tutarlar log/URL/hata/localStorage'a yazılmaz.
- `prefers-reduced-motion: reduce` iken animasyonlar ≤120 ms ya da anlık.
- Excel verisi kullanıcının özel iş verisi: yalnız yerelde işlenir, dış servise gönderilmez; örnek/tohum veride gerçek
  kalem kullanılmaz (testler sentetik veriyle).
- Mevcut kalıplar izlenir: `server/src/routes/excel.ts` önizle/onayla/vazgeç hattı, `server/src/audit.ts`, göçler
  `server/migrations/NNN_*.sql` (sıradaki 012 ARGE'de, bütçe 013+).

## 6. Yaklaşımlar (seçilen: A)
- **A. Uygulama içinde ayrı Bütçe modülü (seçildi).** Yeni tablolar, var olan önizle → onayla yükleme kalıbı, kenar çubuğunda
  "Bütçe" sayfası. Tek uygulama, roller/CSRF/denetim hazır, personel ve ARGE kadrodan canlı. En büyük iş.
- B. Tek seferlik dönüştürme aracı + yalnız gösterim: yükleme ekranı yok, yeni Excel her seferinde geliştirici ister; reddedildi.
- C. Ayrı bütçe uygulaması: ayrı giriş/yetki, kadroyla bağ yok; amaca ters; reddedildi.

## 7. Kaynak Excel'ler (2027 çözümlemesi özeti)
- **CAPEX** sayfaları `<H> Donanım`, `<H> Yazılım` (KUH için `KUH Hastane …`, `KUH Eğitim …`); başlık 2. satırda; sütunlar:
  Maliyet Merkezi, Talep Eden, Açıklama, Kategori, Öncelik, Para Birimi, 12 ay Br. Fiyat, Yıl Sonu, 12 ay Adet, Yıl Sonu,
  12 ay Tutar (Orijinal), Yıl Sonu, 12 ay Tutar (TL), Yıl Sonu. Firma sütunu yok.
- **OPEX** sayfaları `<H> BT Bakım`, `<H> BT Eğitim`; 23 açıklayıcı sütun (Maliyet Merkezi, İş Birimi/Fonksiyon, Alt Kategori,
  Ana Kategori, Bütçe Kalem Adı, Kullanım Amacı/Kapsam, BT Sahibi, Maliyet Türü (Run/Grow – Opex/Capex), Faturalayan,
  Faturalayan Diğer ise Giriniz, Üretici/Tedarikçi/Hizmet Sağlayıcı, Tedarikçi Diğer ise Giriniz, Lisans Sayısı, Sözleşme
  Başlangıç/Bitiş, Grup Kontratı Var mı?, Ürün/Çözüm Adı, Benzer Çözüm Var mı?, Mevcut Alternatif Çözüm, Ortak Kullanım/Alım
  Potansiyeli, Açıklama, Öncelik, Para Birimi) + aynı 4 × 13 aylık blok.
- `Parametreler` sayfasında aylık USD/EUR/GBP (dosyada "GPB" yazımı da var) kurları; sütun konumu iki dosyada farklı,
  başlık adına göre bulunur.
- Özet sayfaları (`… Özet`, `Konsolide Özet`) okunmaz; uygulama kendi toplar.
- Şablon/başlık tekrarı satırları ("Ana Kategori", "Maliyet Türü", "Para Birimi" yazan satırlar) ve adı boş satırlar atlanır.
- Düzeltilmiş 2027 toplamı ≈ OPEX 897 Mn ₺ (425 kalem) + CAPEX 532 Mn ₺ (161 kalem).

## 8. Alan modeli (sade kalem)
Her bütçe kalemi tek satır:

| Alan | OPEX kaynağı | CAPEX kaynağı | Uygulamada düzenlenir mi |
|---|---|---|---|
| Tür | OPEX | CAPEX | hayır |
| Hastane | sayfa öneki → hastane eşlemesi | aynı | hayır (eşleme yüklemede) |
| Alt birim etiketi | "KUH Hastane" / "KUH Eğitim" (yalnız KUH) | aynı | hayır |
| Sayfa grubu | BT Bakım / BT Eğitim | Donanım / Yazılım | hayır |
| Tip 1 (üst) | Ana Kategori | Donanım / Yazılım | **evet** |
| Tip 2 (alt) | Alt Kategori | Kategori | **evet** |
| Firma | Faturalayan (ya da "Diğer ise" metni); boşsa Tedarikçi; boşsa "Firma belirtilmemiş" | "Firma belirtilmemiş" | **evet** |
| Kalem adı | Bütçe Kalem Adı | Açıklama | hayır |
| Maliyet merkezi | Maliyet Merkezi | Maliyet Merkezi | hayır |
| Öncelik | Öncelik (1., 2., … ; boş olabilir) | Öncelik | hayır |
| Run/Grow | Maliyet Türü | — | hayır |
| Para birimi | Para Birimi (büyük/küçük harf ve boş → TL; GPB = GBP) | aynı | hayır |
| Aylık tutar | 12 ay: fiyat × adet (orijinal) ve × o ayın kuru (TL, kuruş) | aynı | yalnız fark kararıyla |
| Ek bilgiler | Talep eden/BT sahibi, sözleşme tarihleri, grup kontratı, ortak kullanım, benzer çözüm, alternatif, ürün, lisans sayısı, açıklama, kullanım amacı | Talep eden | hayır (ayrıntıda gösterilir) |
| Dağıtım | — | — | **evet** (yüzdeler) |
| Tasarruf | — | — | **evet** |

## 9. Tutar hesabı ve fark kararları (kullanıcı kararı)
- Kalemin her ayı: `Br. Fiyat[ay] × Adet[ay]` (orijinal para birimi) × `kur[para birimi][ay]` → TL; kuruşa yuvarlanır
  (yarım yukarı, mevcut `roundKurus`). Yıllık = 12 ayın toplamı (yıl sonu sütunları kullanılmaz; Excel'de tutarsız).
- Excel'in kendi "Tutar (TL)" 12 ay toplamı ile hesaplanan yıllık tutar **%1'den ve 1.000 ₺'den fazla** farklıysa kalem
  "fark var" olur ve önizlemede **tek tek** sorulur. Seçenekler:
  1. Hesaplanan (fiyat × adet × kur),
  2. Excel'in TL değerleri (Excel'deki aylık TL hücreleri),
  3. Elle tutar: para birimi (TL/USD/EUR/GBP) + yıllık tutar + ay (tek ay) ya da "12 aya eşit böl"; döviz ise TL o ayın
     kuruyla hesaplanır ve kur değişince yeniden hesaplanır (kurucu kararı, denetçi sorusu 4),
  4. Satırı çıkar (kalem yüklenmez; çıkarılanlar listesinde görünür, sonra geri alınabilir).
- Excel'in TL hücreleri **boş** (formül sonucu kayıtlı değil) ve hesap doluysa soru sorulmaz, hesaplanan alınır ve
  önizleme özetinde "Excel TL boştu, hesaplanan alındı" listesine yazılır.
- Kararlar kalemde saklanır (`amount_source`: computed | excel | manual | excluded, + manual ay/tutar) ve yeniden yüklemede
  kaynak değerler değişmediyse korunur; kaynak fiyat/adet/kur değiştiyse karar düşer ve kural yeniden uygulanır.
- Onaydan sonra da yönetici, kalem ayrıntısında fark kararını değiştirebilir ve çıkarılan satırı geri alabilir (kurucu kararı,
  denetçi sorusu 2): çıkarılan satırlar silinmez, `amount_source = excluded` ile saklanır ve OPEX/CAPEX sekmelerinde
  "Çıkarılanlar" süzgeciyle görünür; toplamlara girmez. Uç: `PUT /api/budget/items/:id/amount` (admin + CSRF + Zod + denetim).
- 2027 dosyalarında kullanıcının verdiği 10 karar `2026-12-09-butce-kararlar.md` içinde; uçtan uca yürüyüşte bu cevaplar
  verilerek doğrulanır. (Uygulama bunları önceden doldurmaz.)

## 10. Hastane eşlemesi
- Sayfa öneki → uygulama hastanesi. Varsayılan öneriler: AH→AH, KUH Hastane→KUH (etiket "KUH Hastane"),
  KUH Eğitim→KUH (etiket "KUH Eğitim"), BAH, ATM, ANT, KSY aynı kodla; IAH→İZAH; VET→VETA (kodla, yoksa ada göre eşleşir).
- Eşleşmeyen önek önizlemede sorulur (açılır liste: uygulama hastaneleri); cevap bütçe ayarında saklanır, sonraki
  yüklemelerde sorulmaz.
- Teknopark'ın Excel'de kalemi yok; dağıtımdan pay alırsa hastane görünümlerinde çıkar.
- Hastane listesi (kadro) değişmez; bütçe yalnız var olan hastanelere yazar.

## 11. Sürümler ve yeniden yükleme (kullanıcı kararı: eşleştir, önizle, onayla)
- Bütçe yıla göre tutulur (2027). Her onaylanmış yükleme bir **sürüm** oluşturur (etiket: dosya adı + tarih, ör. "OPEX
  2027_v1"). OPEX ve CAPEX dosyaları ayrı ayrı yüklenebilir; bir dosya yalnız kendi türünü (OPEX ya da CAPEX) günceller.
  Tür, sayfa adlarından tanınır (Donanım/Yazılım → CAPEX; BT Bakım/BT Eğitim → OPEX); ikisi de değilse hata.
- Yeniden yüklemede eşleştirme anahtarı: tür + hastane + alt birim etiketi + sayfa grubu + maliyet merkezi + kalem adı
  (normalize: kırp, büyük/küçük harf ve Türkçe karakter duyarsız). Aynı anahtarlı birden çok kalem varsa yıllık tutar ve
  aylık dağılım benzerliğiyle eşlenir; tek anlamlı değilse önizlemede kullanıcıya sorulur.
- Kullanıcı önizlemede bir **Kaldırılan** kalemi bir **Yeni** kalemle elle eşleyebilir ("bu kalem şu oldu"; ad, maliyet
  merkezi ya da sayfa değişse bile). Eşlenen kalem kalıcı kimliğini ve tüm düzenlemelerini korur (kurucu kararı, denetçi
  sorusu 3). Önizleme, kaldırılan kalemlerde düzenleme varsa bunu öne çıkarır.
- Önizleme dört grup gösterir: **Yeni**, **Değişen** (tutar ya da açıklayıcı alan farkı), **Kaldırılan** (yeni dosyada yok),
  **Eşleşmeyen/belirsiz** (kullanıcı seçer). Ayrıca fark kararları (bölüm 9) ve hastane eşlemesi soruları.
- Onaylanınca tek transaction'da yazılır; eşleşen kalemlerin firma, tip, dağıtım, tasarruf ve geçerli fark kararları korunur.
  Kaldırılan kalemin dağıtımı/tasarrufu da kalkar (önizlemede uyarılır).
- Önceki sürümler salt okunur saklanır; "Sürümler" görünümünde iki sürüm arasında toplam ve kalem farkı (yeni/değişen/
  kaldırılan) görülür. Panolar her zaman güncel sürümü gösterir.
- Önizleme verisi tutar içerir: onay/vazgeç sonrası silinir, 24 saatten eski önizlemeler temizlenir (mevcut kalıp).

## 12. Ekranlar
Kenar çubuğuna yeni giriş: **Bütçe** (`/butce`), "Dağıtım"ın altında. Var olan girişlerin yeri ve sırası değişmez.
Sayfanın üstünde yıl seçici (şimdilik 2027) ve **hastane seçici** (Tümü / bir ya da çok hastane, kadro listesindeki süzgeç
davranışıyla). Hastane seçimi bütün sekmelere uygulanır. URL'de yalnız sekme ve hastane/süzgeç kimlikleri olur, tutar olmaz.

Sekmeler:

### 12.1 Pano (varsayılan)
- Üst şerit (sayı kutuları): **Toplam BT bütçesi** (OPEX + CAPEX + Personel), **OPEX**, **CAPEX**, **Personel** (içinde
  ARGE payı), **Dağıtılan tutar**, **Tasarruf senaryosu** (hedef tasarruf ve tasarruflu toplam; hedef yoksa gizli).
- CEO cümlesi (ARGE tasarımından): "BT kadrosunun %X'i (Y kişi-yıl, Z ₺) ARGE'ye gidiyor."
- **Kategoriye göre**: sıralı yatay çubuk; OPEX (Tip 1) ve CAPEX (Tip 2) iki ayrı grafik; çubuğa tıklama → ilgili listeye
  o süzgeçle gider.
- **Firmaya göre ilk 10**: sıralı çubuk, OPEX+CAPEX birlikte (tür rengiyle), "Firma belirtilmemiş" ayrı ve en altta
  "firması belirsiz tutar" notuyla; tıklama → listede o firma.
- **En maliyetli 10 kalem**: tablo (kalem, hastane, tür, tip, firma, yıllık); tıklama → kalem ayrıntısı.
- **Hastane başına**: yığılmış çubuk (OPEX / CAPEX / Personel; dağıtımdan gelen kısım taralı, dağıtımla giden kısım
  kaynak hastanede ayrı işaretli). Hastane seçili değilken gösterilir.
- **Aylık dağılım**: 12 aylık küçük çubuk (OPEX/CAPEX), nakit akışı sorusu için.
- Tasarruf senaryosu açıksa her grafik "mevcut / tasarruflu" arasında tek düğmeyle geçer.
- Tam ekran (mevcut tam ekran özelliği) Bütçe sayfasında da çalışır (sunum için).

### 12.2 OPEX ve 12.3 CAPEX (ayrı sekmeler, ayrı süzgeçler)
- Kalem tablosu: kalem adı, hastane (+ KUH alt etiketi), Tip 1, Tip 2, firma, öncelik, (OPEX: Run/Grow), para birimi,
  yıllık TL, dağıtım rozeti, tasarruf rozeti, fark kararı rozeti.
- Süzgeçler (kadro listesindeki FilterBar davranışı): hastane, Tip 1, Tip 2, firma, öncelik, para birimi, (OPEX) Run/Grow,
  "dağıtılan", "tasarruf hedefi olan", "firma belirtilmemiş"; arama kutusu (kalem/firma/ürün).
- Altta süzülmüş toplam (adet + yıllık TL).
- Satıra tıklama → kalem ayrıntı paneli: tüm ek bilgiler, 12 ay tutar (orijinal ve TL), fark kararı geçmişi; yönetici için
  düzenlenebilir alanlar: firma, Tip 1, Tip 2, dağıtım, tasarruf.
- **Toplu işlem** (yönetici): seçili kalemlere firma ata, tip ata, tasarruf hedefi koy.
- **Firma yönetimi** (yönetici): firma adlarını birleştir/yeniden adlandır (ör. "Turkcell" + "Turkcell Iletisim Hizmetleri
  A.S." → "Turkcell"); tüm kalemlere uygulanır, yeniden yüklemede eşanlam kuralı korunur.
- Elle firma/tip düzenlemesi Excel değerinin üstüne yazılır; ayrıntıda "Excel'deki değer: …" gösterilir.

### 12.4 Dağıtım
- Dağıtılan kalemler listesi: kalem, kaynak hastane, yıllık tutar, hedef hastaneler ve yüzdeleri (rozet).
- Bir kalemi dağıtıma alma: kalem ayrıntısında ya da bu sekmede "Kalem ekle" → hastane yüzdeleri editörü
  (yüzde girilir, bp saklanır, toplam %100 olmadan kaydedilmez; "eşit böl" kısayolu; kaynak hastane de pay alabilir).
- Editör yazarken **anlık** sonuç: her hastaneye düşen TL; sağda hastane toplamlarının "önce → sonra" tablosu.
- Sekmenin üstünde dağıtım özeti: toplam dağıtılan tutar; hastane başına "doğrudan" + "dağıtımdan gelen" − "dağıtımla giden"
  = "dağıtım sonrası".
- Hesap: kalemin her ayı yüzdelerle bölünür (`splitByBp`, kuruş tam toplanır); dağıtım sonrası hastane toplamları pano ve
  listelerde hastane süzgecine uygulanır. Kural: hastane süzgeci "dağıtım sonrası" toplamı gösterir; listede bir hastane
  seçiliyken o hastaneye dağıtımdan pay düşen başka hastanelerin kalemleri de "dağıtımdan gelen" etiketiyle ve payı kadar
  tutarla listelenir.

### 12.5 Tasarruf
- Kaleme "kısılabilir" işareti + hedef: tutar (TL) ya da yüzde. Yüzde/tutar yıllık tutara uygulanır, aylara orantılı.
- Sekme: tasarruf hedefli kalemler, toplam hedef, mevcut → tasarruflu toplam; tür/kategori/hastane kırılımı.
- Tasarruf dağıtımdan sonra uygulanır (dağıtılan kalemde tasarruf hedeflerin hepsine orantılı yansır).
- Senaryo yalnız gösterim katmanıdır; asıl bütçe tutarları değişmez. "Tasarrufları temizle" (yönetici, onaylı).

### 12.6 Yükleme ve Sürümler (yalnız yönetici; user yalnız sürüm listesini ve farkları görür)
- Dosya seç (bir ya da iki .xlsx) → önizleme: tanınan tür, sayfa/kalem sayıları, toplam, hastane eşlemesi soruları,
  fark kararları (tek tek, kalem kalem; büyükten küçüğe), yeniden yükleme grupları (bölüm 11), atlanan satırlar.
- Tüm sorular cevaplanmadan "Onayla" kapalı. "Vazgeç" önizlemeyi siler.
- Sürüm listesi ve sürüm farkı görünümü.

### 12.7 Personel satırı
- Personel = aktif kadronun bütçe yılı için yıllık maliyeti (12 ay; kullanıcı kararı): bütçe yılının bordro parametreleri
  (`payroll_params`, ör. 2027) varsa onlar kullanılır; yoksa en son yılın parametreleri + bütçe ayarındaki "<yıl> maaş artışı
  %" (senaryolardaki zam hesabıyla aynı `costPeople(…, raisePct)`), panoda "tahmini: 2026 parametreleri + %X artış" notuyla.
  Artış alanı yalnız yönetici düzenler (CSRF + Zod + denetim), varsayılan %0. Hastane kırılımı Hastane özeti ile
  aynı (efora göre). ARGE payı içinde ayrı gösterilir. Kadro senaryoları bütçeye yansımaz (yalnız canlı kadro).
- Pano ve hastane çubuğunda yer alır; OPEX/CAPEX listelerinde kalem olarak görünmez. Ücret/maliyet görme kuralları aynen.

### 12.8 Çift sayım kontrolü (denetçi sorusu 6, veriden cevaplandı)
- 2027 OPEX'inde "Maliyet Türü" yalnız "Run - Opex", "Grow - Opex" ya da boş; Capex işaretli OPEX satırı yok. Gelecekte
  "… - Capex" işaretli OPEX satırı gelirse önizlemede uyarı olarak listelenir, yine OPEX sayılır.
- Dış kaynak hizmetleri (ör. "Outsource Developer Danışmanlık") OPEX'te kalır; kadroda yalnız bordrolu kişiler olduğu için
  Personel ile çift sayım yoktur. Pano bunu "Personel = bordrolu kadro" notuyla belirtir.

## 13. Veri (öneri, kurucu inceltir)
- `budget_versions` (id, year, kind opex|capex, label, source_filename, committed_by, committed_at, is_current).
- `budget_fx_rates` (version_id, currency, month 1..12, rate_micro tamsayı: kur × 1.000.000).
- `budget_items` (id kalıcı kimlik — sürümler arası aynı kalem aynı id; year, kind, hospital_id, sub_label, sheet_group,
  cost_center, name, tip1_source, tip2_source, vendor_source, priority, run_grow, currency, details jsonb,
  monthly_orig bigint[12] (orijinal × 100), monthly_try bigint[12] (kuruş), excel_monthly_try bigint[12] null,
  amount_source, manual jsonb, first_version_id, last_version_id, removed_in_version_id null).
- `budget_item_overrides` (item_id, tip1, tip2, vendor) — elle düzenlemeler, kaynaktan ayrı tutulur.
- `budget_vendor_aliases` (from_name normalize, to_name).
- `budget_allocations` (item_id, hospital_id, bp) — toplam 10000.
- `budget_savings` (item_id, mode amount|percent, value).
- `budget_hospital_map` (sheet_prefix, hospital_id, sub_label).
- Önizleme: mevcut `import_batches` kalıbı (ayrı tür ya da ayrı tablo, kurucunun kararı); payload onay sonrası null.
- Hesaplar saf fonksiyon paketinde (`packages/budget` ya da `packages/domain/src/budget*.ts`): ayrıştırma sonrası satır →
  kalem, tutar/fark kuralı, eşleştirme, dağıtım, tasarruf, pano toplamları. Sunucu ve web aynı fonksiyonu kullanır.

## 14. API (öneri)
- `GET /api/budget/:year` (güncel sürüm kalemleri + düzenlemeler + dağıtım + tasarruf + kurlar; user ve admin).
- `POST /api/budget/import/preview` (multipart, admin), `POST /api/budget/import/:batchId/answers` (soru cevapları),
  `POST /api/budget/import/:batchId/commit`, `POST /api/budget/import/:batchId/discard`.
- `PATCH /api/budget/items/:id` (firma/tip), `POST /api/budget/items/bulk`, `PUT /api/budget/items/:id/allocation`,
  `DELETE …/allocation`, `PUT /api/budget/items/:id/saving`, `DELETE …/saving`, `PUT /api/budget/vendors/alias`.
- `GET /api/budget/:year/versions`, `GET /api/budget/versions/:a/diff/:b`.
- Hepsi: oturum; yazmalar admin + CSRF + Zod + denetim kaydı (denetim ayrıntısında tutar yok, yalnız alan adları ve kimlik).

## 15. Kurucuya kalanlar
- Tablo/sütun adları, paket yeri, önizleme deposu (bölüm 13 öneridir).
- Grafik kütüphanesi kullanımı (projede var olan çizim yaklaşımı izlenir), renkler (dataviz kuralları), yerleşim ayrıntıları.
- Belirsiz eşleşme benzerlik ölçütünün ayrıntısı (yeter ki tek anlamlı olmayan her durum kullanıcıya sorulsun).
- Büyük tutar kısaltma biçimi.

## 16. Doğrulama ("bitti" ölçütü)
- Birim: ayrıştırıcı (sentetik OPEX/CAPEX dosyaları: başlık satırları, boş/küçük harf para birimi, GPB, şablon satırları,
  boş TL hücreleri, elle yazılmış TL farkları), tutar ve fark kuralı, eşleştirme (aynı adlı çok kalem), dağıtım (kuruş tam
  toplanır), tasarruf, pano toplamları.
- API: tüm yazma uçları admin/user/CSRF/Zod/denetim; `no-store`; tutar log'a yazılmıyor.
- e2e (Chromium 1280/768/375, WebKit 1280/768): yükleme → soruları cevapla → onay; pano altı sorunun her biri ≤2 tıklama;
  dağıtım editörü anlık; tasarruf; yeniden yükleme düzenlemeleri koruyor; user rolü salt okur.
- Gerçek dosyalarla yerel yürüyüş: Masaüstü'ndeki iki 2027 Excel'i yüklenir, 10 fark kararı `butce-kararlar.md`'deki gibi
  verilir, toplam ≈ OPEX 897 Mn + CAPEX 532 Mn çıkar (kesin sayı yürüyüşte kaydedilir). Gerçek veri repoya girmez.
- Sıfır gerileme: işlev envanteri önce/sonra; eski testler değişmeden geçer; kenar çubuğundaki tüm eski girişler yerinde.
