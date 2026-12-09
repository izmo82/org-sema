# Hastane özeti: kadro yeri × hizmet verilen hastane, düzenlenebilir efor tablosu

Tarih: 2026-12-09. Durum: taslak, kullanıcı onayı bekliyor.
Üst belge: `2026-12-07-organizasyon-semasi-design.md` (bütün genel kısıtlar geçerli).

## Amaç ve neden

Kullanıcının sözü: "hizmet verdiği hastane ve kadro hastanelerini önce genel olarak göster, filtresiz olarak hepsini; sonra
bunlar arasında da değişiklik yaparak maliyet değişkenlerini görebileyim."

Gerçek BT verisi (125 kişi, 9 kadro yeri, 8 hizmet hastanesi) yüklendikten sonra görüldü ki bugünkü ekranlar bu soruya
doğrudan cevap vermiyor:
- Hastaneler sayfası hastane başına bir sütun; tablet genişliğinde 2–3 sütun sığıyor, gerisi yana kaydırılıyor.
- Dağıtım sayfası önce tek bir kaynak hastane seçtiriyor.
- Kullanıcının elindeki veri zaten "kişi satırları × hastane yüzdeleri" biçiminde bir Excel tablosu. Kişi düzeyinde
  değişikliği o tanıdık biçimde yapmak istiyor.

Kullanıcı yaklaşım B'yi seçti: genel bakış matrisi ve altında kişi × hastane efor tablosu, senaryoda hücreden düzenlenebilir.

## Hedefler

1. Tek ekranda, filtresiz: her kadro yerinden her hizmet hastanesine giden yıllık maliyet (12 ay), satır ve sütun toplamlarıyla.
2. Aynı ekranda her kişinin kadro yeri ve hastane yüzdeleri; senaryoda hücreden değiştirilebilir.
3. Değişiklik anında matrise, toplamlara ve kişi maliyetine yansır; senaryoda canlıya göre fark görünür.

## Hedef olmayanlar

- Yeni senaryo işlemi, yeni sunucu ucu ya da veritabanı değişikliği yok. Mevcut `setPayrollHospital` ve `setEffort`
  işlemleri ve senaryo ekleme/geri alma/onay akışı kullanılır.
- Ücret (tutar, ücret tipi) bu ekranda düzenlenmez.
- Bu ekrandan Excel dışa aktarma yok (mevcut dışa aktarmalar yerinde kalır).
- Kişi ekleme/çıkarma, birim/departman değişikliği bu ekranda yok.
- Tam zamanlı eşdeğer (FTE) görünümü yok (ileride istenirse eklenir).

## Kaçınılacaklar (başarısızlık sayılır)

- Mevcut herhangi bir ekranın, menü girişinin ya da akışın kaldırılması, gizlenmesi ya da bir dokunuş uzaklaşması
  (SIFIR GERİLEME). Hastaneler sayfası ve Dağıtım sayfası olduğu gibi kalır.
- Canlı veriye senaryo dışında yazmak.
- Toplamı %100 olmayan eforun senaryoya yazılması.
- Maaş/maliyet değerinin URL'ye, log'a ya da tarayıcı deposuna yazılması.

## Kısıtlar

Üst belgedekiler aynen: yalnız web, yalnız Türkçe (`tr.ts`), para kuruş tamsayı ve tr-TR TRY gösterim, efor baz puan
(10000 = %100), "Yıllık maliyet (12 ay)" etiketi, roller (admin yazar, user yalnız görür), reduced-motion, tablet
genişliğinde tam, telefonda okunur, `Cache-Control: no-store`.

## Yaklaşımlar (kullanıcı B'yi seçti)

- **A. Yalnız genel bakış matrisi.** Değişiklikler mevcut araçlarla (Hastaneler sütunları arası sürükleme, efor penceresi).
  Küçük iş; ama kişi düzeyinde değişiklik başka sayfada kalır.
- **B. Matris + kişi × hastane efor tablosu (seçilen).** Kullanıcının Excel düzeniyle aynı; değişiklik ve sonucu aynı
  ekranda. En büyük iş.
- **C. Dağıtım sayfasına "Tüm hastaneler" kaynağı.** En küçük iş; akış çizimi, düzenleme yok.

## Tasarım

### Yer ve gezinme

- Yeni sayfa `/hastane-ozeti`, sol menüde "Hastane özeti" adıyla, "Hastaneler"in hemen **üstünde** (kullanıcı "önce genel"
  dedi). Simge mevcut ikon setinden seçilir.
- Hastaneler sayfası varsayılan görünümü ve yeri değişmez. Hastaneler sayfasının başlık eylemlerine "Hastane özeti"
  bağlantısı, özet sayfasına "Hastane kadroları" bağlantısı eklenir (iki yönlü, açık senaryo korunarak).
- Senaryo seçimi diğer sayfalardaki gibi URL'deki senaryo kimliğiyle taşınır (mevcut `ScenarioProvider` davranışı).

### Sayfa başı

Hastaneler sayfasıyla aynı bileşenler ve davranış: `ParamsBand`, senaryo seçici (`ScenarioSwitcher`), "Yeni senaryo",
"Artışlı görünüm" anahtarı, senaryo açıkken değişiklik listesi (`ChangeList`), onay/arşiv pencereleri, telefon komutları.
Canlı yapıda bilgi satırı: "Canlı yapı salt okunur. Kadro yerini ve eforu değiştirmek için senaryo açın" ve yanında
"Yeni senaryo" düğmesi (admin). User rolü için Hastaneler'deki `liveHintUser` metninin karşılığı.

### Bölüm 1: Genel bakış matrisi

- **Satırlar:** kadro yerleri = bütün hastaneler (`hospitalOrder` sırası). Kadrosunda kimse olmayan satır soluk,
  "kadro yok" yazar; gizlenmez (filtresiz).
- **Sütunlar:** hizmet verilen hastaneler = bütün hastaneler aynı sırayla. Hiç efor almayan sütun (ör. Teknopark) soluk,
  gizlenmez.
- **Hücre:** o kadro yerindeki aktif kişilerin, o hastaneye düşen yıllık maliyet payları toplamı. Hesap: kişi maliyeti
  (`costPeople`, artışlı görünümde artışlı) `effortSplit` ile bölünür. Kuruş kaybı yok: satır toplamı = o kadronun
  kadro maliyeti (`byPayrollHospital`), sütun toplamı = o hastanenin efor payı maliyeti (`byEffortHospital`); köşe =
  genel toplam. Bu eşitlikler model testinde sabitlenir.
- Hücrede tutar kısa biçimde (Mn ₺, mevcut `fmt` kısaltması); tam tutar `title`/ekran okuyucu etiketiyle. Satır ve sütun
  başlığında kişi sayısı: satırda kadro kişi sayısı, sütunda o hastaneye eforu olan kişi sayısı.
- **Senaryo farkı:** senaryo açıkken hücre, satır ve sütun toplamlarında canlıya göre fark (+/−, kısa biçim) ikinci
  satırda; işaret metinle de verilir (yalnız renk değil). Fark 0 ise gösterilmez.
- **Tıklama:** hücre seçilince alttaki tablo "kadro = satır VE o hastaneye efor > 0" kişilerine süzülür; satır başlığı
  seçilince yalnız kadro süzgeci, sütun başlığı seçilince yalnız "efor > 0" süzgeci. Seçim süzgeç çipi olarak görünür,
  çipten kaldırılır. Seçim URL'ye hastane kimliğiyle yazılabilir (para yok); yazılıp yazılmayacağı uygulayıcıya kalmıştır.
- Klavye: matris bir `table`; hücreler düğme, Tab ile gezilir.

### Bölüm 2: Kişi × hastane efor tablosu

- **Satırlar:** aktif kişiler. Varsayılan sıra: birim sırası (Hastaneler panosuyla aynı: birimsizler önce, birimler ada
  göre), birim içinde soyada göre. Sütun başlığından ad, birim, kadro, yıllık maliyete göre sıralanabilir.
- **Sütunlar:** kişi (baş harf rozeti ya da fotoğraf, ad soyad, görev), birim, kadro yeri, her hastane için yüzde
  (bütün hastaneler, matris sırasıyla), toplam %, yıllık maliyet (12 ay).
- **Alt satır (yapışkan):** her hastane sütununda o hastaneye düşen yıllık maliyet (süzgeç varsa süzülen kişiler için,
  bunu söyleyen etiketle) ve senaryoda canlıya göre fark.
- **Süzgeç:** ad arama, birim, kadro yeri; matristen gelen seçim. "Süzgeci temizle" her zaman bir tıkta.
- **Canlıda ve user rolünde:** hücreler salt okunur metin.
- **Senaryoda (admin):**
  - Kadro yeri hücresi bir seçim kutusu; değişince `setPayrollHospital { personIds: [id], hospitalId }` eklenir.
    Hastaneler panosundaki taşımayla aynı kural: efor değişmez (efor korunduysa aynı uyarı/anlatım).
  - Yüzde hücreleri sayı girişi (0–100, en çok 2 ondalık, Türkçe virgül; mevcut `effortInput` ayrıştırıcısı yeniden
    kullanılır). Satır düzenleme taslağı istemcide tutulur; toplam %100 olduğu anda ve satırdan çıkıldığında (odak satır
    dışına geçince ya da Enter) `setEffort { personId, effort }` eklenir. %0 olan hastaneler efor listesine yazılmaz.
  - Toplam %100 değilken: satırın toplam hücresi "%95 · %100 olmalı" uyarısı gösterir (metin + simge), işlem
    gönderilmez, satır taslağı korunur; Esc taslağı geri alır. Sayfadan çıkarken gönderilmemiş taslak varsa uyarı.
  - Her işlem sonrası matris, alt satır, kişi maliyeti ve değişiklik listesi senaryo görünümünden yeniden hesaplanır
    (mevcut `useScenario` akışı). Geri alma değişiklik listesinden (mevcut).
  - Değişen hücreler işaretlenir (canlıdan farklı: ince çerçeve + ekran okuyucu metni "değişti").

### Boyut ve başarım

Hedef 500 kişi × 10 hastane. 125 kişide düz tablo. 500 kişide ilk çizim ve bir hücre değişikliği sonrası yeniden
hesap < 100 ms hedeflenir (ölçülür, `IMPLEMENTATION_STATUS`'a yazılır); gerekirse satır sanallaştırma uygulayıcının
kararıdır.

### Dar ekran

Tablet (768): matris tam sığmazsa yatay kaydırma, kadro sütunu yapışkan. Efor tablosunda kişi sütunu yapışkan, hastane
sütunları yatay kaydırılır. Telefon (375): okunur ve düzenlenebilir; matris ve tablo yatay kaydırılır.

### Erişilebilirlik

axe temiz; tablo başlıkları `th scope`; düzenlenebilir hücrelerin erişilebilir adı "<Ad Soyad>, <Hastane> yüzdesi";
toplam uyarısı `aria-live="polite"`; değişiklik bildirimi mevcut duyuru katmanıyla.

### Hareket

Hücre değer değişiminde kısa vurgu; reduced-motion'da yok ya da ≤120 ms.

## Uygulayıcıya kalanlar

- Bileşen ve dosya bölünmesi, matris seçiminin URL'de tutulup tutulmaması, sanallaştırma gerekip gerekmediği, simge seçimi.
- Kısa tutar biçimi için mevcut `fmt` yardımcılarından hangisinin kullanılacağı.

## Doğrulama (bitti sayılmadan)

- Model testleri: matris toplam eşitlikleri, fark hesabı, satır taslağı doğrulaması (%100, ondalık, sıfırların atılması).
- E2e: canlıda salt okunur; senaryo aç → yüzde değiştir → matris ve alt satır değişir → değişiklik listesinde görünür →
  geri al; kadro yeri değiştir; %95'te işlem gönderilmez; user rolünde düzenleme yok; 1280/768/375, WebKit,
  reduced-motion, axe.
- Sıfır gerileme: menü, Hastaneler ve Dağıtım sayfalarının işlev envanteri önce/sonra aynı; eski testler değişmeden geçer.
- Gerçek BT verisiyle tarayıcıda uçtan uca yürüyüş (admin ve user).

## Yazarın kararları (yapımcı okumasından sonra; kullanıcı onayında görülsün diye işaretli)

1. **Kadro yeri değişince efor:** mevcut `setPayrollHospital` kuralı aynen geçerli. Kişinin eforu hâlâ varsayılansa (eski
   kadro yerine %100) efor yeni kadro yerine %100 taşınır; başka türlü dağıtılmışsa efor korunur ve Hastaneler panosundaki
   `effortKept` anlatımı gösterilir. Tabloda o satırın değişen yüzde hücreleri de "değişti" işareti alır. E2e her iki
   durumu da sınar. (Tasarımdaki "efor değişmez" ifadesinin yerine bu geçer.)
2. **`setEffort` ne zaman gönderilir:** yalnız odak satırın dışına çıktığında ya da Enter'da, toplam tam %100 ise. Tuş
   vuruşunda gönderilmez.
3. **Aynı kişide tekrar düzenleme:** her gönderim bir işlemdir; değişiklik listesinde ayrı satır olur, sonuncusu geçerlidir.
   Bu, Hastaneler sayfasındaki efor penceresiyle aynı davranıştır. Birleştirme bu işte yok.
4. **Maliyeti hesaplanamayan kişi:** bütün aktif kişiler tabloda görünür. Seçili yılın bordro parametresi yoksa maliyet
   hücreleri ve matris tutarları "—" gösterir (sayfa başındaki parametre şeridi zaten uyarır); kişi sayıları yine görünür.
5. **Sıralama düzenleme sırasında:** düzenlenen satır yerinde kalır; sıra, kullanıcı sıralamayı yeniden seçince ya da sayfa
   yeniden açılınca uygulanır.
6. **Bilinmeyen hastaneye efor:** olamaz; `validateState` (`unknownHospital`) ve senaryo işlem doğrulaması bunu reddeder.
   Ek gizli sütun yok.
