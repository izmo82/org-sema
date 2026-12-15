---
name: Organizasyon şeması ve kadro maliyeti
description: Hastane grubu için departman, birim, kişi ve işveren maliyeti; senaryoyla dene, karşılaştır, onayla.
colors:
  ground: "#f3f4f6"
  surface: "#ffffff"
  surface-sunken: "#eceef1"
  ink: "#17181c"
  ink-2: "#474b54"
  ink-3: "#646973"
  line: "#d9dce1"
  line-strong: "#80858f"
  grid: "#e3e5e9"
  grid-scenario: "#ead5db"
  bordo: "#7b1e34"
  bordo-hover: "#6a1a2d"
  bordo-deep: "#5a1427"
  bordo-rail-active: "#7a2840"
  bordo-tint: "#f7ecef"
  on-bordo: "#ffffff"
  on-bordo-2: "#e8c6d0"
  danger: "#b3261e"
  danger-tint: "#fcedec"
  danger-on-ink: "#f28b82"
  warning: "#8a5300"
  warning-tint: "#fbf1e0"
  success: "#1e6b3a"
  success-tint: "#e8f3ec"
  dept-1: "#0e6e6b"
  dept-1-tint: "#e4efef"
  dept-2: "#1f5fa8"
  dept-2-tint: "#e6edf5"
  dept-3: "#4b45a6"
  dept-3-tint: "#ebebf5"
  dept-4: "#8a2f7a"
  dept-4-tint: "#f2e8f0"
  dept-5: "#a3441c"
  dept-5-tint: "#f5eae6"
  dept-6: "#7e5a06"
  dept-6-tint: "#f1ede4"
  dept-7: "#2f6e2a"
  dept-7-tint: "#e8efe8"
  dept-8: "#4d5f73"
  dept-8-tint: "#ebedf0"
typography:
  display:
    fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif"
    fontSize: "clamp(2.375rem, 4.6vw, 4.25rem)"
    fontWeight: 820
    lineHeight: 1.02
    letterSpacing: "-0.025em"
  page-title:
    fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif"
    fontSize: "2.375rem"
    fontWeight: 820
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  heading:
    fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 760
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  body:
    fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "Archivo Variable, Archivo, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0.01em"
rounded:
  control: "3px"
  surface: "6px"
  pop: "8px"
  round: "999px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
components:
  button-primary:
    backgroundColor: "{colors.bordo}"
    textColor: "{colors.on-bordo}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.bordo-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "40px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "40px"
  rail:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-2}"
    width: "88px"
  rail-item-active:
    backgroundColor: "{colors.bordo-tint}"
    textColor: "{colors.bordo}"
  title-block:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    height: "56px"
  title-block-scenario-context:
    backgroundColor: "{colors.bordo-tint}"
    textColor: "{colors.bordo}"
  table-row:
    height: "48px"
  table-row-compact:
    height: "40px"
  panel:
    backgroundColor: "{colors.surface}"
    width: "clamp(26rem, 30vw, 28rem)"
---

# Tasarım sistemi: Organizasyon şeması ve kadro maliyeti

Kaynak dosyalar: `web/src/styles/tokens.css` (tokenlar), `base.css`, `components.css`, `shell.css`, `login.css`,
`web/src/motion.ts` (Motion yayları). Bu belge yapılmış olanı anlatır; token değeri değişirse önce `tokens.css`,
sonra burası güncellenir.

## Overview

**Dünya: çizim paftası.** Bir hastane grubunun yapısı mimari bir pafta gibi okunur: açık kâğıt zemin, koyu mürekkep,
ince çizgiler, köşede başlık bloğu (antet). Bordo, paftadaki "kesit" rengi gibi yalnız iş gören yerlerde: birincil
eylem ve senaryo bağlamı (paftanın revizyonu). Kabuk (ray, antet) nötrdür. Spec §10'un istediği ton (açık zemin, koyu mürekkep, bordo vurgu, büyük kalın
başlıklar, ferah boşluk, sakin kurumsal) buradan gelir; referans sitenin logosu, adı ya da fotoğrafı kullanılmaz.

**İmza hamlesi: başlık bloğu.** Kabuğun üstündeki senaryo çubuğu bir pafta antedi gibi hücrelere bölünür
(küçük alan adı + kalın değer, aralarında 1 px çizgi, altında 1 px mürekkep çizgi): "Çalışma bağlamı: Canlı yapı"
ya da senaryoda "△ Senaryo: <ad> · Sürüm n" (bordo). Senaryo = paftanın revizyonu; canlı ile senaryoyu karıştırmak bu
ürünün en pahalı hatası olduğundan senaryo bağlamı antetin tamamını ve tuval ızgarasını işaretler.
Giriş sayfasındaki örnek yapı çizimi de aynı antedi taşır. Şema tuvali (`.page--canvas`) 24 px pafta ızgarasıdır;
ızgara yalnız gerçek çizim yüzeyinde kullanılır, süs olarak değil.

**Mod: Operate.** Ekranlar iş görmek içindir; dünya yalnız yazı, palet, yoğunluk ve imza hamlesini verir.
Gezinme, düğme, alan, tablo standart kalır.

Karar kaydı (impeccable / frontend-design): alt ajan olarak çalışıldı, kullanıcıya soru sorulamadı; görünüm spec §10
ve kontrolcü kararıyla sabitlenmişti. `concept-seed` (operate) çalıştırıldı; kendi listemdeki 7. aday "çizim paftası"
atandı. Rakip dünyalar (veri yüceliği siyah-beyaz, bilet cüzdanı, dikey akış, yıldız atlası, tasarım yıllığı plakası,
botanik folyo) bordo/açık zemin sabitine ya da Operate moduna uymadığı için reddedildi; iki disiplin alındı:
bilet cüzdanından "hiçbir şey kaybolmaz, iptal edilir" (senaryoda silinen öğe üstü çizili görünür — Task 11),
botanik folyodan "karşılaştırılan durumlar aynı ölçekte yan yana" (senaryo karşılaştırma — Task 12).

`seed: 959a6689490f7b8cd94a686fb9126ec3` (concept-seed, scope direction, mode operate, source api).

**Karar (Fix round 1, geri alınabilir): açık ray.** İlk sürümde sol ray tam boy bordo derindi (`#5a1427`); tasarım
incelemesi bunun istenen "bordo vurgu"yu kabuk rengine çevirdiğini söyledi ve kontrolcü açık raya geçilmesine karar
verdi. Ray artık beyaz yüzey + 1 px çizgi; bordo yalnız birincil eylem ve senaryo bağlamında. Eski ray tokenları
(`--bordo-deep`, `--bordo-rail-active`, `--on-bordo-2`) `tokens.css`'te saklı duruyor; karşılaştırma görüntüleri
`task-9-screens/r1-ray-koyu.jpg` (önce) ve `r1-ray-acik.jpg` (sonra). Kullanıcı isterse koyu raya dönülebilir: yalnız
`shell.css` ray bölümü ve bu karar değişir. Açık rayda etkin öğenin sayfa zeminine bağlanan içbükey "sekme" kesiği
artık okunmadığı için kaldırıldı (etkin öğe ray içinde dolgulu bir hücre; zemine değil, rayın kendisine ait).

## Colors

Strateji: **Kısıtlı.** Nötr zemin, nötr kabuk ve mürekkep; bordo yalnız birincil eylemi ve senaryo bağlamını taşır.
Departman aksanları yalnız departmanı tanıtmak için (şerit, rozet halkası, çizim çubuğu), süs için değil.

### Primary

- **Bordo** `#7b1e34` — birincil düğme, senaryo bağlamı (antet çizgisi, değer, revizyon üçgeni), odak halkası,
  ray etkin öğesinin yazısı. **Bordo üstü** `#6a1a2d`.
- **Bordo açık** `#f7ecef` — senaryo bağlam hücresi, ray etkin öğesi, geçerli bırakma hedefi, senaryoda eklenen öğe.
  Seçili tablo satırı bordo değil, mürekkep diliyle işaretlenir (Task 12; bkz. Yoğun veri ilkelleri). **Senaryo ızgarası** `#ead5db` (yalnız tuval çizgisi, metin değil).
- Saklı (kullanılmıyor, koyu ray geri dönüşü için): bordo derin `#5a1427`, ray etkin `#7a2840`, ray ikincil `#e8c6d0`.

### Neutral

- **Zemin** `#f3f4f6` (soğuk açık gri; krem değil), **yüzey** `#ffffff`, **gömük** `#eceef1`.
- **Mürekkep** `#17181c`, **ikincil** `#474b54`, **üçüncül** `#646973`.
- **Çizgi** `#d9dce1` (ayırıcı, metin değil), **güçlü çizgi** `#80858f` (denetim kenarı), **ızgara** `#e3e5e9`.

### Durum

Tehlike `#b3261e` / `#fcedec` (mürekkep zeminde ikon: `#f28b82`), uyarı `#8a5300` / `#fbf1e0`, başarı `#1e6b3a` / `#e8f3ec`. Durum rengi her zaman ikon ve
metinle birlikte; tehlike kırmızısı bordodan bilinçli olarak daha parlak ve turuncuya yakın (vurgu ile hata karışmasın).

### Departman aksanları (8)

| Token | Renk | Açık ton | Ad |
|---|---|---|---|
| `--dept-1` | `#0e6e6b` | `#e4efef` | çam yeşili |
| `--dept-2` | `#1f5fa8` | `#e6edf5` | mavi |
| `--dept-3` | `#4b45a6` | `#ebebf5` | çivit |
| `--dept-4` | `#8a2f7a` | `#f2e8f0` | erik |
| `--dept-5` | `#a3441c` | `#f5eae6` | kiremit |
| `--dept-6` | `#7e5a06` | `#f1ede4` | hardal |
| `--dept-7` | `#2f6e2a` | `#e8efe8` | yaprak |
| `--dept-8` | `#4d5f73` | `#ebedf0` | arduvaz |

Kullanım: `.tone-N` sınıfı `--tone` ve `--tone-tint` verir. Açık ton = renk %11 + beyaz %89.

### Kontrast (WCAG 2.2 AA; hepsi ölçüldü, göreli parlaklık formülüyle)

Metin ≥ 4,5:1, büyük metin ≥ 3:1, UI bileşen kenarı ≥ 3:1.

| Ön plan | Arka plan | Oran | Kullanım |
|---|---|---|---|
| mürekkep `#17181c` | yüzey `#ffffff` | 17,74 | gövde metni |
| mürekkep | zemin `#f3f4f6` | 16,12 | gövde metni |
| mürekkep | gömük `#eceef1` | 15,26 | rozet harfleri, seçili tablo satırı metni |
| ikincil `#474b54` | yüzey / zemin | 8,74 / 7,94 | ikincil metin |
| üçüncül `#646973` | yüzey / zemin / gömük | 5,51 / 5,01 / 4,74 | ipucu, alan adı, yer tutucu; seçili satırın üst/alt çizgisi (UI ≥3) |
| güçlü çizgi `#80858f` | yüzey / zemin / gömük | 3,70 / 3,37 / 3,19 | giriş kenarı (UI ≥3) |
| bordo `#7b1e34` | yüzey / zemin | 10,11 / 9,19 | bağlantı, ray etkin öğe yazısı |
| mürekkep | bordo açık `#f7ecef` | 15,37 | senaryoda eklenen öğe metni |
| beyaz | bordo | 10,11 | birincil düğme |
| beyaz | bordo üstü `#6a1a2d` | 11,68 | birincil düğme (üstünde) |
| ikincil `#474b54` | yüzey / zemin | 8,74 / 7,94 | ray ikon ve etiketleri (üstüne gelince zemin) |
| bordo | bordo açık | 8,76 | ray etkin öğesi, senaryo bağlam değeri |
| üçüncül `#646973` | bordo açık | 4,78 | senaryo bağlam hücresinin alan adı |
| *(saklı)* beyaz / ray ikincil | bordo derin `#5a1427` | 13,43 / 8,58 | koyu ray (kullanılmıyor) |
| tehlike `#b3261e` | yüzey / açık tonu | 6,54 / 5,75 | hata metni |
| mürekkep | tehlike açık `#fcedec` | 15,60 | uyarı kutusu metni |
| uyarı `#8a5300` | yüzey / açık tonu | 6,33 / 5,65 | uyarı metni |
| başarı `#1e6b3a` | yüzey / açık tonu | 6,52 / 5,73 | başarı metni |
| beyaz | mürekkep | 17,74 | bildirim metni |
| `#9fd8b2` | mürekkep | 10,93 | başarı bildirimi ikonu |
| `#f28b82` | mürekkep | 7,43 | hata bildirimi ikonu (bildirim zemini mürekkep) |
| güçlü çizgi | yüzey | 3,70 | onay kutusu kenarı, kapalı anahtar zemini (UI ≥3) |
| mürekkep | yüzey | 17,74 | seçili düğüm çerçevesi, işaretli onay kutusu, açık anahtar |
| dept-1…8 | beyaz | 6,07 · 6,44 · 7,77 · 7,59 · 6,17 · 6,26 · 6,20 · 6,56 | departman adı/şerit |
| dept-1…8 | kendi açık tonu | 5,17 · 5,46 · 6,57 · 6,35 · 5,23 · 5,36 · 5,30 · 5,60 | rozet, etiket |
| mürekkep | dept açık tonları | 14,85–15,18 | açık ton üzerinde metin |
| dept-1…8 | zemin | 5,51–7,06 | şerit/işaret (≥3) |

### Named Rules

- **Bordo iş görür.** Bordo yalnız birincil eylemde ve senaryo bağlamında (ve odak halkasında, ray etkin öğesinin
  yazısında). Seçim mürekkeptir (bordo odak halkasıyla karışmasın). Bir ekranda birden çok birincil düğme yok.
- **Renk tek başına anlam taşımaz.** Durum ve departman her zaman metin ya da ikonla birlikte.

## Typography

**Aile: Archivo Variable** (`@fontsource-variable/archivo`, `wdth.css`: ağırlık 100–900 ve genişlik %62–125
eksenleri; latin + latin-ext alt kümeleri `unicode-range` ile, yalnız gereken dosya iner). Kendi barındırılır
(CDN yok; CSP `font-src` → `default-src 'self'`). Seçim nedeni: grotesk bir iş yazısı, çizim antedi yazısına yakın;
genişlik ekseni tek aileyle iki ses verir — geniş ve ağır başlık (`font-stretch: 106%`, 760–820), dar etiket
(`88%`, 520–600). ş ğ İ ı Ç Ö Ü ve ₺ latin-ext dosyasında; tarayıcıda `document.fonts.check` ile doğrulandı.
Inter/Roboto/Arial ve "eğitim verisi varsayılanı" aileler bilinçli olarak dışarıda.

Sayılar her yerde `tabular-nums lining-nums` (`.num`, `.count-up`, tablo hücreleri): değişen maliyet titremez.

### Hierarchy

| Rol | Boyut | Ağırlık | Genişlik | Satır | İz |
|---|---|---|---|---|---|
| Giriş başlığı | clamp(38→68 px) | 820 | 106% | 1,02 | −0,025em |
| Sayfa başlığı | 38 px (telefonda 30) | 820 | 106% | 1,08 | −0,025em |
| İletişim başlığı | 20 px | 760 | 100% | 1,25 | −0,012em |
| Gövde | 15 px | 400 | 100% | 1,5 | — |
| Etiket / düğme | 13–15 px | 600 | 88% | 1,25 | 0,01em |
| Ray etiketi | 12 px | 520 (etkinde 600) | 88% | 1,15 | — |
| Antet alan adı | 12 px | 520 | 88% | 1,2 | — |
| Antet değeri | 17 px | 600 (senaryo bağlamı 700, bordo) | 100% | 1,25 | — |

Ölçek: 12 · 13 · 15 · 17 · 20 · 24 · 30 · 38 · 48 (`--fs-xs` … `--fs-5xl`). Gövde ölçüsü en çok 68ch (`--measure`).

### Named Rules

- **Büyük harf etiket yok.** Etiketler cümle düzeninde, darlık (wdth 88) ve ağırlıkla ayrışır.
- **Başlık üstü küçük etiket (eyebrow) yok.** Başlık kendi ağırlığıyla durur.

## Layout

- Kabuk ızgarası: `88px | 1fr` sütun, `56px | 1fr` satır. Ray yapışkan, tam yükseklik; antet yapışkan.
- İçerik: `--s-6` iç boşluk, en çok 90rem; şema tuvali tam genişlik.
- Boşluk ölçeği 4 px tabanlı: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. Başlığın üstü altından geniş.
- **Tablet (721–1024):** antet ipucu gizlenmez, antetin ikinci satırına iner (tam genişlik, üstünde 1 px çizgi); ilk
  satırda bağlam hücresi kalan yeri alır. İlk satırın hücreleri ve eylemleri en az `--bar-h` (56 px): ipucu satırı
  yükseklik ekler, ilk satırı ezmez (antet 56 + ~34 px). `--sticky-top` antetin ölçülen alt kenarıdır (`Shell.tsx`, ResizeObserver).
  Ray aynı kalır (88 px).
- **Geniş ama sığmayan antet (≥1025, ör. 1025–1100 tablet yatayı):** `Shell` antedi tek satır ölçer
  (`useTitleFold` → `foldTitleBlock`, birim testli); oturum hücresi antedin dışına taşıyorsa `data-fold` ile tabletteki
  iki satırlı düzen uygulanır (ipucu ikinci satırda, gizlenmez). Ekranın kendi serbest içeriği varsa katlanmaz.
  Karar hep tek satır durumunda verilir; salınım yok. Örnek (büyük tohum): Şema'da kullanıcı rolü yaklaşık 1210,
  yönetici yaklaşık 1103 px'e kadar iki satır; Liste'de kullanıcı yaklaşık 1102'ye kadar; Senaryolar ve Karşılaştır tek
  satır. Senaryolar tablosunun sıkı düzeni (iki satırlı tarih, dar eylem yuvaları) 721–1199'a genişledi.
- **Kısa ekran (yükseklik ≤840, ör. 1366×768, 1280×800):** ray bağlantıları 44 px, aralık 3 px, ikon 20 px, grup
  aralığı dar; ≤680'de bağlantı 40 px. Alt kısım (rozet + çıkış) dahil ray her zaman sığar: yöneticinin 10 girişiyle
  (Task 15a Ayarlar) 640, 720, 768, 800, 841 ve 900 px yükseklikte ölçüldü (`task-15a-evidence/rail-fit.txt`).
- **Telefon (≤720, yalnız okuma):** ray üstte 56 px yatay şerit: kaydırma çubuğu gizli, sağ kenarda solma
  (`mask-image`), `scroll-snap`; rota değişince etkin öğe görünür alana kaydırılır (`railScrollTarget`, birim testli).
  Rolün bütün girişleri şeritte (yönetici 10, kullanıcı 6). Baş harf rozeti ve çıkış antetin "Oturum" hücresinde
  (bir dokunuş). Antet şeridin altında yapışkan; ekranın kapsam/eylem hücreleri ikinci satıra iner; senaryo adı iki
  satıra kadar sarar.
- Giriş: `1fr | 30rem` iki sütun; ≤960 alt alta; ≤560 örnek çizim gizlenir.

## Elevation & Depth

Derinlik azdır; yüzeyler çizgiyle ayrılır, gölge yalnız katman değişince.

### Shadow Vocabulary

- `--shadow-1`: düğme, giriş paftası (ince, 1–2 px).
- `--shadow-pop`: bilgi kartı, bildirim (12/28 px, −10 yayılma).
- `--shadow-lift`: sürüklenen kart (Task 10/11; 22/44 px).
- `--shadow-dialog`: iletişim kutusu.

Her gölgenin ofseti ve yumuşak bulanıklığı var; sıfır ofsetli renkli hale yok.

## Shapes

Köşe hiyerarşisi: denetimler keskin (`3px`, çizim hassasiyeti), yüzeyler `6px`, açılır katmanlar `8px`, rozet tam
yuvarlak. Ray öğeleri `6px` köşeli dolgulu hücre (içbükey sekme kesiği açık rayla kaldırıldı).
Giriş sayfasındaki pafta çerçevesi 1 px mürekkep, 2 px köşe.

## Components

### Buttons

Birincil: bordo dolgu, beyaz yazı, 40 px (büyük 48 px). İkincil: beyaz, güçlü çizgi kenar. Basınca 1 px iner.
Devre dışı %55 opaklık. Metin eylemi söyler ("Microsoft ile giriş", "E-postayla giriş"); oka (→) yer yok.

### Inputs / Fields

40 px, beyaz, güçlü çizgi kenar; üstüne gelince ikincil; odakta bordo kenar + 3 px bordo hale. Hata: tehlike kenarı
(odakta da tehlike kenarı + tehlike hale; odak hatayı saklamaz), alan altında `role=alert` ileti, `aria-invalid`.
Gönder düğmesi hep etkindir; denetim gönderince yapılır ve ilk hatalı alana odaklanılır. Etiket alanın üstünde, ipucu `aria-describedby` ile bağlı.

### Navigation (ray)

Beyaz yüzey, sağda 1 px çizgi; ikon (22 px) üstte, etiket altta, ikincil mürekkep. Ana grup: Şema, Liste,
Hastaneler, Dağıtım, Senaryolar. "Yönetim" grubu: Kullanıcılar, Parametreler, İçe aktar, Denetim, Ayarlar. Görünürlük
sunucunun yetki tablosunu izler (Task 15a): kullanıcı rolü okuyabildiği her şeyi salt okunur görür (ana grup +
**Parametreler**); sunucunun yalnız yöneticiye açtığı Kullanıcılar, İçe aktar, Denetim ve Ayarlar kullanıcının rayında
**yoktur** (ölü bağlantı olmaz; doğrudan adreste "Bu ekran yalnız yöneticilere açık" durumu). Yazma denetimleri
ekranlarda gizlenir. `/yonetim` rolün ilk yönetim girişine gider (yönetici Kullanıcılar, kullanıcı Parametreler).
Üstüne gelince zemin dolgusu;
etkin öğe (`aria-current=page`) bordo açık dolgu + bordo yazı, yan şerit yok. Altta baş harf rozeti ve "Çıkış yap"
(telefonda antetin "Oturum" hücresinde; rol adı orada da görünür). Odak halkası ray içinde içe çizilir (ray
taşmayı kırpar). Zorunlu renk kipinde etkin öğe 2 px Highlight kenarla, odak bunun içinde ayrı 2 px CanvasText
outline ile gösterilir; etkin öğe odaklanınca ikisi birlikte görünür.

### Başlık bloğu (senaryo çubuğu) — imza bileşeni

Pafta antedi dili (giriş sayfasındaki çizimle aynı): hücreler arası 1 px güçlü çizgi, altta 1 px mürekkep çizgi,
alan adı 12 px, değer 17 px. Hücre sırası (soldan sağa):

| Hücre | Sahibi | İçerik |
|---|---|---|
| Çalışma bağlamı | kabuk | "■ Canlı yapı" (nötr) ya da "△ Senaryo: <ad> · Sürüm n" |
| Kapsam | ekran (`<BarScope>`) | ekranın neyi gösterdiği, ör. `t('scenarioBar.scopeCount', { hospitals: 12, people: 214 })` → "12 hastane · 214 kişi"; 5–10 kişide de aynı biçim ("1 hastane · 7 kişi") |
| Serbest alan | ekran (`<ScenarioBar>`) | varsayılan: bağlam ipucu (canlı/senaryo metni); hiçbir genişlikte görsel olarak gizlenmez: en çok iki satıra sarar, 721–1024 px'te antetin ikinci satırına iner; telefonda (≤720) Task 10'daki gibi yer yok, gizli |
| Ekran eylemleri | ekran (`<BarActions>`) | ekranın düğmeleri (ayrı araç çubuğu icat edilmez); `role=group`, "Ekran eylemleri" |
| Oturum | kabuk | rol (kullanıcıda "Salt okunur" notu); telefonda + baş harf rozeti + çıkış |

Yuva API'si (`web/src/components/Shell.tsx`; sayaç ve bağlam yığını `shellModel.ts`, birim testli):

- `<BarScope>`, `<BarActions>`, `<ScenarioBar>`: çocuklarını ilgili yuvaya portal ile taşır; bağlıyken yuva görünür,
  ayrılınca gizlenir/varsayılana döner. Aynı yuvayı birden çok bileşen sayaçla paylaşır.
- `<ScenarioMode name revision />`: bağlıyken kabuk senaryo bağlamındadır (`.shell[data-context=scenario]`). Task 11
  gerçek senaryo açıkken bağlar; kabuk kendiliğinden senaryo göstermez. İç içe bağlanırsa son bağlanan geçerlidir.
- Senaryo görünümü: antet üstünde 2 px bordo çizgi, bağlam hücresi bordo açık zemin, değer bordo 17 px 700 + revizyon
  üçgeni, ipucu "Bu değişiklikler canlı yapıda değil; onaylanınca uygulanır.", tuval ızgarası `--grid-scenario`.
  Zorunlu renk kipinde bağlam hücresi çerçeveyle ayrışır.
- Antet her genişlikte yapışkandır (telefonda ray şeridinin altında, `--rail-h-phone`).
- **Genişlik önceliği (dar antet):** önce senaryo ADI "…" ile kısalır; "· Sürüm n" ayrı, küçülmeyen parçadır
  (`contextParts`, birim testli); Oturum ve Kapsam hücreleri küçülmez (`flex-shrink: 0`); ipucu iki satıra sarar;
  hâlâ yer yoksa (721–1024 hep; ≥1025'te ölçülerek) ipucu ikinci satıra iner. Telefonda ad iki satıra kadar sarar, sürüm altında kendi satırında.
- Task 11: senaryo seçici (`ScenarioSwitcher`) serbest alana değil sayfa başlığına konur (antet hücresinde seçici ve
  artış alanı sığmıyordu). 721–1024 px'te kapsam hücresi içeriğinden dar olmaz; uzun senaryo adı bağlam hücresinde
  üç noktayla kısalır (hücreler üst üste binmez).

### Avatar

Fotoğraf yok: baş harf rozeti (`initials`, tr-TR büyük harf: ş→Ş, ı→I, i→İ). Boyut sm 28 / md 36 / lg 56 px.
`tone` verilirse departman açık tonu zemin, departman rengi harf ve 1,5 px halka.

### HoverCard

Bağlı öğenin üzerine gelince **120 ms** sonra, klavye odağıyla (`:focus-visible`) hemen açılır; Esc ve odak kaybı
kapatır; karta geçince açık kalır. `role=tooltip`, açıkken bağlı öğede `aria-describedby`. Tercih edilen taraf
sığmazsa karşıya çevrilir, çapraz eksende 8 px kenar payıyla sıkıştırılır (`computePosition`, birim testli).
Giriş: `--spring-snappy`, 6 px bağlı öğeden doğru kayma + %97→100 ölçek.

### CountUp

Değişen tutar sayarak akar (`springs.count`, aşmasız); ekran okuyucu yalnız son değeri okur (görsel kareler
`aria-hidden`). Yarıda kesilirse görünen değerden devam eder.

### Dialog

Yerel `<dialog>` + `showModal` (odak hapsi, Esc, üst katman). Başlık + kapat; alt eylem satırı zeminde, birincil
sağda. Arka plana tıklama kapatır. Yalnız kesinti gereken işler (onay, geri alınamaz işlem).
Yükseklik en çok `100dvh − 2rem`; çerçeve `auto | minmax(0, 1fr) | auto` ızgarası: içerik uzunsa yalnız gövde kayar,
başlık/kapat ve eylem satırı ekranda kalır.

### Menü düğmesi

`<MenuButton>` (`web/src/components/Menu.tsx`; klavye modeli `menuModel.ts`, birim testli): WAI-ARIA menu button.
Düğme `aria-haspopup=menu` + `aria-expanded`; liste `role=menu`, öğeler `role=menuitem` (44 px dokunma satırı).
Enter/Boşluk/Aşağı ilk öğe, Yukarı son öğe; oklar sarmalı, Home/End; Esc kapatıp odağı düğmeye döndürür, Tab kapatır;
dışarı basmak kapatır. Öğe seçilince odak düğmeye döner (açılan iletişim kutusu kapanınca oraya gelir).
`.phone-only` yalnız ≤720 px'te görünür, `.phone-fold` ≤720 px'te gizlenir: telefonda çok sayıda yazma komutu tek
menüde toplanır, aynı komutlar geniş ekranda yerinde kalır (kaldırılmaz, yer değiştirir).

### Toast

Sağ altta, en çok 4; hepsi mürekkep zemin, ton ikonla verilir (başarı `#9fd8b2`, hata `#f28b82`). Kırmızı dolgu yalnız
satır içi uyarı kutusunda (`.notice--danger`). Süre: bilgi 5 s, başarı 4 s, hata 9 s; üzerine gelince
durur. Duyuru sürekli var olan `aria-live` bölgelerinden (hata `assertive`, diğerleri `polite`).

### Giriş sayfası durumları

"Giriş" başlığının hemen altında "Kurum hesabınızla giriş yapın." satırı. `?hata=entra_yok` iken "Microsoft ile giriş"
ikincil düğme olur (yine gerçek bağlantı, ama birincil eylem gibi durmaz); diğer hatalarda birincil kalır.

## Yoğun veri ilkelleri

Stiller `web/src/styles/data.css`, bileşenler `web/src/components/Data.tsx`; Task 12–15 bunları kullanır, kendi tablo
ya da panelini icat etmez. Metin her zaman `t()` ile.

- **Tablo (`.table`)**: başlık `position: sticky; top: var(--sticky-top)` (masaüstünde antet yüksekliği, telefonda
  ray + antet), altında 1 px mürekkep çizgi. Satır yüksekliği tek token `--row-h`: 48 px; `.density-compact` 40 px.
  Sayı sütunu `.num` (sağa yaslı, tablo rakamı). Üstüne gelince zemin; seçili satır `aria-selected=true` → gömük zemin + üstte ve altta 1 px
  üçüncül mürekkep çizgi (Task 12: seçim mürekkep diliyle, bordo yalnız eylem/senaryo içindir; yapışkan ilk hücre de
  aynı zemini ve çizgiyi alır; zorunlu renk kipinde `Highlight` 2 px kenar).
  Sıralama: `<SortHeader>` → `<th aria-sort>` + düğme (`nextSort`/`ariaSort`, birim testli; sayısal sütun azalan
  başlayabilir). Taşıyıcı `<TableWrap label>` (`.table-scroll > .table-wrap`): ≤1024 px'te yatay kayar, ilk (ad)
  sütunu sola yapışır, kaydırılacak içerik varken kenarda gölge (`--shadow-edge`; `data-more-start/end`); taşma varken
  bölge klavyeyle odaklanır (`role=region`). Bu genişlikte başlık taşıyıcıya göre durur (`top: 0`; dikeyde kaymaz).
  `.table-wrap` bu genişlikte `position: relative`: tablo içindeki mutlak konumlu ekran okuyucu metni (`.sr-only`)
  kayan taşıyıcıdan dışarı taşıp sayfayı genişletmez. Birden çok sütunu kapsayan satır (`colspan`, ör. grup başlığı)
  yapışmaz.
  Daha genişte taşmaz, başlık sayfaya yapışır. `<TableWrap stickyEnd>`: tablette (721–1024) son (eylem) sütunu da sağa
  yapışır; kenar gölgesi bu sütunun sol kenarına düşer, düğmeyi kesmez. Telefonda (≤720) bu tablolarda ne ad ne eylem
  sütunu yapışır (dar ekranda ad sütunu eylemleri örterdi): sona kaydırınca satırın bütün eylemleri birlikte görünür.
  Senaryo listesi 1024'te yatay kaymadan sığar: tablette hücre dolgusu 8 px, tarih hücresi iki satır (etiket / tarih,
  14 px), eylem yuvaları daralır. Satır eylemleri sabit yuvalarda (`.action-slot`): olmayan eylemin
  yuvası boş kalır, düğmeler satırdan satıra kaymaz. Karşılaştırma/kırılım/onay tabloları tam lira gösterir
  (`fmt.moneyWhole`: Intl tr-TR TRY, kuruş hanesi yok); kuruşlu tam tutar `title`'da.
- **Yan panel (`<Panel>`, `.panel`)**: genişlik `--panel-w` (26–28 rem); başlık ve eylem satırı iletişim kutusuyla
  aynı (eylemler zeminde, birincil sağda); gövde kendi içinde kayar. ≥1280 px'te `.with-panel` ızgarasıyla içeriği
  iter ve yapışkan durur; daha darda sağdan içeriğin üstüne açılır (`--shadow-dialog`); telefonda (≤720) tam ekran
  sayfa (üstte 0, antetin de üstünde; kendi başlığı ve kapat düğmesi).
  Katman kipinde (<1280 px; `createPanelFocus`, `panelFocus.ts`, birim testli) açılınca odak gövdedeki ilk odaklanabilir
  öğeye (yoksa panele) girer, Esc kapatır (açık `dialog[open]` varken ya da olay önceden işlendiyse değil), kapanınca
  odak açan düğmeye döner. İten kipte odak yerinde kalır.
- **Etiket (`<Tag tone>` → `.tag.tone-N`)**: departman açık tonu zemin, departman rengi yazı, %35 ton çerçeve;
  yazı her zaman departman adı.
- **Seçim kutusu (`<Select>`)**: yerel `<select>`, ok ikonu ayrı öğe (CSP gereği `data:` görsel yok).
- **Onay kutusu (`<Checkbox>`) / anahtar (`<Switch>`, `role=switch`)**: işaretli/açık = mürekkep (bordo değil);
  kenar güçlü çizgi (3,70:1); en az 40 px dokunma satırı; zorunlu renk kipinde yerel görünüme döner.
- **Boş durum (`<Empty>`)**: sıfır kayıt için kesik çizgili kutu, başlık + açıklama + tek eylem. Az kayıt (ör. 5–10
  kişi) için `compact`: listenin altında tek satır yönlendirme (ekran seyrek görünmesin, kullanıcı sonraki adımı bilsin).
- **İskelet (`<Skeleton rows>`)**: gömük gri çubuklar; ekran okuyucuya tek "Yükleniyor…" (`role=status`);
  azaltılmış harekette süpürme yok.

## Tuval etkileşim durumları

Sınıflar `web/src/styles/canvas.css`, sabitler `tokens.css` + `web/src/canvasMotion.ts` (birim testli). Davranışı
Task 10 (şema) ve Task 11 (senaryo) uygular.

| Durum | Sınıf | Görünüm |
|---|---|---|
| Kaldırıldı (sürükleniyor) | `.is-lifted` | `scale: var(--lift-scale)` (1,03), `rotate: var(--tilt)`, `--shadow-lift`, `will-change: transform` yalnız bu düğümde |
| Bırakınca oturma | `.is-settling` | konum/eğim `springs.gentle` ile yerine; gölge `--shadow-lift` → `--shadow-1`, `--dur-base` |
| Geçerli hedef | `.is-drop-valid` | sessiz: görsel işaret yok (yalnız geçersizler soluklaşır; güçlü çerçeveyi yalnız üzerinde durulan hedef alır) |
| Geçersiz hedef | `.is-drop-invalid` | opaklık 0,45 + doygunluk 0,2 |
| Aramaya/filtreye uymuyor | `.node__body.is-dimmed` (+ `.edge.is-dimmed`, `.minimap__node.is-dimmed`) | opaklık 0,32 (çizgi 0,3); "Kişi ara" ve birim/hastane filtresi ortak; eşleşen altında olan grup kartı soluklaşmaz. Geçersiz hedefin 0,45 sınıfı kullanılmaz |
| Seçili | `.is-selected` | 2 px mürekkep çerçeve, 3 px ofset (odakla birlikte 6 px; bordo halka arada kalır) |
| Senaryoda eklendi | `.diff-added` | bordo açık dolgu |
| Senaryoda kaldırıldı | `.diff-removed` | üstü çizili, üçüncül mürekkep, görseller soluk (silinmez, iptal edilir) |
| Senaryoda taşındı | `.diff-moved-ghost` | eski yerde hayalet: kesik çizgi çerçeve, soluk, tıklanmaz |

Fark durumlarında renk tek başına anlam taşımaz: ekran yanına "Yeni / Kaldırıldı / Taşındı" etiketini koyar.

**Eğim:** `tiltFromVelocity(vx, reduced)`: işaretçinin yatay hızı 1200 px/s'de ±3°'ye (`--tilt-max`) ulaşır, bu
sınırda kesilir; JS `--tilt` özelliğini CSSOM ile yazar (satır içi stil yok); işaretçi durunca ya da bırakınca 0'a
`springs.snappy` ile döner.

**FLIP sözleşmesi:** düğümler Motion `layout` (`transition: springs.gentle`) ile yer değiştirir; bağlantı çizgileri
aynı canlanan konumlardan hesaplanır (çizgi düğümden kopmaz); yalnız `transform` ve `opacity` canlanır (top/left,
width/height canlanmaz); `will-change` yalnız sürüklenen düğümde; hedef 200 düğümde 60 fps.

**Azaltılmış hareket:** eğim yok (`--tilt-max: 0deg`, `tiltFromVelocity` → 0), büyüme yok (`--lift-scale: 1`,
`liftScale(true)` → 1), yeniden düzen ≤120 ms düz geçiş (`reducedTransition`).

### Senaryo düzenleme (Task 11) — uygulanan sınıflar

Kaldırma ve oturma, kameranın içindeki kopya kartta (`DragCard`, `.drag-card__inner.is-lifted / .is-settling`) yapılır;
gerçek düğüm yerinde kalır. Bu yüzden yukarıdaki `.is-lifted`/`.is-settling` kopya karttadır. Sınıflar
`web/src/styles/canvas.css`, sözleşme `web/src/chart/dnd.ts` (birim testli), akış `useChartDrag.ts`.

| Durum | Sınıf / öznitelik | Görünüm |
|---|---|---|
| Sürüklenebilir | `.node.is-draggable`, `.node__grip` | tutma imleci; tutamak üzerine gelince/odakta (dokunmada %70) |
| Kaynak (kart elde) | `.node.is-drag-source` | yerinde %38 soluk, kesik çizgi iz; bordo çerçeve almaz. Klavyede odak kaynakta kalır: halka mürekkep (bordo yalnız hedefte) |
| Bırakıldı, kopya oturuyor | `.node.is-drag-hidden` | gerçek düğüm görünmez; kopya yeni yerine `springs.gentle` ile oturur |
| Üzerinde durulan geçerli hedef | `.node[data-drop-over=valid]` | 2 px bordo çerçeve + `--shadow-pop` (diğer geçerli hedefler sessiz) |
| Üzerinde durulan geçersiz hedef | `.node[data-drop-over=invalid]`, `html[data-drop-over=invalid]` | reddeden kart: soluk değil (opaklık 1, doygunluk tam) + 2 px kesik tehlike halkası, 2 px ofset (geçerli hedefin bordo çerçevesinin karşılığı); öbür geçersiz hedefler 0,45 soluk kalır. `no-drop` imleci; neden aria-live ile okunur. İşaret kipe bağlı değil; klavyede oklar yalnız geçerli hedeflerde gezdiği için bu durum yalnız fare/dokunmada oluşur |
| Kopya, geçersiz hedefte | `.drag-card[data-over=invalid]` | içerik soluk (doygunluk 0,15) + 1,5 px kesik tehlike çerçeve (dokunmada imleç yok) |
| İniş/neden etiketi | `.drag-card__chip` | kopyanın üstünde koyu hap: ok + "<ad> altına" (`dnd.chip.valid`) ya da kırmızı hap: reddeden kartın adı + kısa neden, "<ad>: <neden>" (`dnd.chip.refused`, `dragChipText` birim testli; "Zaten burada" ad almaz); ekranda sabit boyut (`--chip-scale`). En çok iki satır, hiç kesilmez, sözcük ortasından kırılmaz (`overflow-wrap: break-word`): genişlik 15 rem, uzun metinde harf sayısıyla büyür (`--chip-chars`), ekrandan geniş olmaz. Kopya hedefin solundaysa etiket sağ kenarla hizalı (`data-side=left`): hedefin hemen yanında biter |
| Kopyanın yeri | `COPY_OFFSET` | işaretçinin sağ üstü (fare 14/14 px, dokunma 22/48 px): hedef ve çerçevesi görünür; bırakınca kayma da yayla söner. Bir kartın üstüne gelince (fare ve dokunma) kopya o kartın yanına kısa yayla oturur (`springs.snappy`; azaltılmış harekette anlık), kart boşken parmağı izler. Klavyede de kopya hedefin kutusunun yanında. Yer `keyboardCopySpot` (birim testli): sağ, başka kart varsa sol, o da doluysa alt (telefonda önce alt); işaretçide görünür tuval sınırı da gözetilir (taşan yer boş sayılmaz, son seçenek üst; hiçbiri boş değilse hedefle en az örtüşen). Kopya üzerinde durulan karta ait görünmeli: başka bir kartın kopyaya (etiketiyle) hedeften yakın olduğu yer atlanır; ek seçenek olarak etiket payı kadar aşağı kaydırılmış sağ/sol yer denenir (etiket hedefin üst kenarı hizasında); hiçbiri sağlamıyorsa komşusuna en uzak boş yer. Boşluk 16 px (büyümüş kopyanın görünen kenarından), etiket payı en az 32 px (iki satırlık etikette ölçülen yükseklik), etiket genişliği de engel sayılır. Kopya ve etiketi her durumda görünür tuvalin içinde (`clampCopy`, kenar payı 8 px); hedefi ve adını örtmez |
| Sürükleme sürüyor | `html[data-dragging]` | her yerde `grabbing`, metin seçimi yok |
| Dokunmada uzun basış | `.node[data-pressing]` | 350 ms içinde 1,02 büyür + gölge (azaltılmış harekette büyüme yok) |
| Taşındı (yeni yer) | `.diff-moved` + `.node__diff--moved` | bordo kenar + "Taşındı" sekmesi |
| Fark etiketi | `.node__diff--{added,moved,removed,ghost}` | kartın üst kenarında küçük sekme: Yeni / Taşındı / Kaldırıldı / Eski yer |

**Sapma (dnd-kit eklentileri kapalı):** `@dnd-kit/react` 0.5.3 eklentileri (`Feedback`, `Cursor`, `PreventSelection`,
`Accessibility`, `AutoScroller`) satır içi `<style>` ekliyor (CSP `style-src 'self'` ihlali) ve treeitem düğümüne kendi
`role`/`aria-*` özniteliklerini yazıyordu. Hepsi kapalı (`DRAG_PLUGINS = []`). Yerlerine: kopya kart (`DragCard`),
`html[data-dragging]` CSS'i, kendi aria-live duyuruları (`dnd.*` metinleri) ve kenarda kamera kaydırma (56 px bant).
Duyurular işaretçi hedefi değiştikçe 450 ms bekletilerek okunur (her geçişte konuşmaz).

**Giriş modeli:** fare 6 px hareketten sonra başlar (tıklama seçer). Dokunma 350 ms uzun basışla başlar (6 px tolerans);
kısa dokunuş ve kaydırma şemayı kaydırır, iki parmak yakınlaştırır (iki parmakta sürükleme başlamaz). Klavye: odaktaki
kartta Boşluk kaldırır; ok tuşları geçerli hedefler arasında en yakın yöne gider (kamera hedefi gösterir); Enter ya da
Boşluk bırakır; Esc ya da Tab iptal eder. Kaldırmadan Enter eskisi gibi dalı açar/kapatır. Bırakınca odak karta döner.
Geçerlilik sürükleme başında bir kez hesaplanır (200 kişide sürükleme ≈60 fps, CPU ×4'te de).

**Kamera:** programla gidilen yer (arama, ayrıntıya inme, dal açma, sürüklemede izleme) de "kamera oynatıldı" sayılır.
Tuval boyutu değişince (değişiklik paneli, şerit) yalnız kullanıcı sığdırılmış görünümdeyse yeniden sığdırılır.

### Senaryo ilkelleri (Task 11)

Stiller `web/src/styles/scenario.css`; metin her zaman `t()`.

- **Düğmeler:** `.button--ghost` (kenarsız, üzerine gelince zemin), `.button--sm` (36 px). Bordo yalnız eylem/senaryo
  içindir (Onayla, Yeni senaryo); seçim mürekkep kalır.
- **Fark değeri (`<DeltaValue>`, `.delta--up/down/same`):** artış bordo, azalış başarı yeşili, değişmeyen ikincil
  mürekkep; her zaman ok simgesi + işaretli metin + ekran okuyucuya "artış/azalış" (renk tek başına anlam taşımaz).
- **Fark şeridi (`<DiffStrip>`):** "Yıllık maliyet (12 ay)" ve kişi sayısı: canlı → senaryo (CountUp) + fark.
  Çerçeve 1 px güçlü çizgi + üstte 2 px bordo çizgi (antetin senaryo dili; kalın sol şerit yok). Telefonda kırılım
  yalnız ad + Fark sütunu.
  "Ayrıntı" düğmesinin etiketi sabittir (açılınca yerleşim kaymaz), chevron döner, durum `aria-expanded`. Kırılım
  (departman, kadro hastanesi; yalnız değişen satırlar) şeridin altında `--z-pop` katmanı olarak açılır, şemayı itmez.
  Esc ya da dışarı basmak kapatır, odak düğmeye döner.
- **Değişiklik listesi (`<ChangeList>`, `.panel--changes`):** `<Panel>` üstüne kurulu; numaralı satır, metin düğmesi
  (şemada gösterir), geri al simge düğmesi (yalnız yönetici), durum satırı (Çakışma / Uygulanamıyor + neden,
  Kaydediliyor…). Çakışan satır tehlike açık zemin + "Çakışma" rozeti (renkli sol şerit yok).
- **Bölümlü seçim (`.segmented`):** ücret tipi gibi 2–4 seçenek; seçili mürekkep dolgu.
- **Para girişi (`.money-input`):** ₺ öneki, sağa yaslı tablo rakamı; `parseMoneyTR` kuruşa çevirir. Maliyet
  önizlemesi (`.cost-preview`) "Tahmini yıllık maliyet (12 ay)".
- **Durum rozeti (`.status--draft/approved/archived`):** taslak bordo çerçeve, onaylı başarı, arşiv nötr.
- **Telefon (≤720):** senaryo başlığı uzun olduğundan şema sayfası kayar; tuval yapışkan antetin altını tam dolduran
  kendi satırındadır (`.page--chart:has(.scenario-head)`). Görünür komutlar Değişiklikler ve Onayla; Yeni senaryo,
  Ücret artışı (küçük iletişim kutusu), Kişi ekle, Birim ekle ve Arşivle tek "Düzenle" menüsündedir.
  `.segmented` tam genişlik 2×2 ızgara.
- **Karşılaştırma:** iki seçici arasında değiştir düğmesi (`swap` ikonu) seçicilerin ortasında; telefonda alt alta,
  düğme dikey. Seçicilerde canlı + taslaklar; URL kapalı bir senaryoyu adlandırırsa rakam yerine açıklama.
- **Tarih alanı (`<DayInput>`):** tarayıcının tarih kutusu işletim sistemi diline göre ABD sırası gösterebildiği için
  gg.aa.yyyy metin alanı (`parseDayTR`/`dayInputTR`, birim testli); geçersizde alan hatası.

### Filtre ve personel listesi (Task 12)

Stiller `web/src/styles/list.css`, bileşenler `web/src/components/FilterBar.tsx`, `web/src/pages/ListPage.tsx`;
mantık `web/src/filter.ts`, `web/src/listModel.ts` (birim testli). Metin her zaman `t()`.

- **Filtre çubuğu (`<FilterBar>`, `role=search`):** şema ve liste ortak. Kategoriler: Departman, Birim (departmana göre
  gruplu; departman seçiliyse yalnız onun birimleri), Kadro hastanesi, Hizmet verdiği hastane (efor > 0), Ücret tipi.
  Her kategori bir açılır seçim listesidir (`.filter-menu`, açıklama düğmesi deseni: `aria-expanded`, Esc kapatıp odağı
  düğmeye döndürür, dışarı basmak ya da odak çıkınca kapanır; açılır kutu `tabIndex=-1`, etikete tıklayınca odak
  içinde kalır). Seçenek yanında etkin kişi sayısı. Seçim varken düğme mürekkep çerçeve + sayı rozeti (bordo değil).
  Altında kaldırılabilir seçim etiketleri (`.filter-chip`, "Kategori: ad") ve "Filtreyi temizle"; yanında
  `role=status` sonuç metni ("n kişi eşleşiyor" / "Filtreye uyan kişi yok"). Arama kutusu (ad, soyad, görev, sicil;
  Türkçe büyük/küçük harf ve aksan duyarsız) yalnız listede; WebKit'in kendi × düğmesi gizli, yerine "Aramayı
  temizle" simge düğmesi (metin varken; basınca odak kutuya döner). Şemada "Kişi ara" zaten var, URL'den gelen arama
  metni orada etiket olarak görünür.
- **Şemada tek satır (`variant="chart"`, ≥1025):** düğmeler, sonuç metni, etiketler ve "Filtreyi temizle" aynı
  satırda (36 px). Sığmayan etiketler "+n" etiketine (`.filter-more`, "n seçim daha") toplanır; o açılır kutu bütün
  seçimleri kaldırılabilir etiket olarak ve altında "Filtreyi temizle"yi listeler. Kaç etiketin sığdığını
  `inlineChips` (`web/src/filter.ts`, birim testli) ölçülen genişliklerden hesaplar; "Filtreyi temizle" yalnız her şey
  sığarsa satırda kalır. ≤1024'te şema da telefon düzenini kullanır: tek "Filtre (n)" düğmesi + sayfa. Liste iki
  satırlı düzeni korur (tablo tuval değil, üstte yer kaybı sorun değil).
- **Açılır kutuların görüntü alanında kalması:** menü listesi (`.menu__list`; "İşlemler", "Düzenle", satır "•••",
  hastane sütunu ⋮) üst katmanda açılır (`popover="manual"` + `showPopover`): tablo, satır ya da kayan kutu onu
  kırpmaz ya da örtmez. Yeri sabit konumla `floatPlacement` (düğmenin altında; altta yer yoksa üstünde; yatayda 8 px
  kenar payıyla görüntü alanında; birim testli); DOM'da düğmenin yanında kalır (olaylar, odak sırası değişmez). Kayan
  kutudaki satır menüleri (`float`) kutu ya da sayfa kayınca kapanır; ötekiler kaydırmada düğmeyi izler.
  `.filter-menu__pop` açılınca `useViewportClamp` ölçer, taşıyorsa CSS `translate: var(--pop-shift)` ile içeri iter
  (`clampShift` birim testli; satır içi stil yok, CSSOM özel özelliği). Ölçüm yerleşim kutusundan yapılır, açılış
  animasyonunun ölçeği sonucu değiştirmez. Menü genişliği içeriğe göre (`max-content`, en çok `min(20rem, 100vw − 1rem)`).
  Menü öğesinin altında isteğe bağlı açıklama satırı (`note`, `aria-describedby`); `disabled` öğe soluk ve
  `aria-disabled`, seçilince nedenini bildirimle söyler.
- **URL:** yalnız kimlikler ve arama metni (`departman`, `birim`, `kadro`, `hizmet`, `ucret`, `q`; virgülle). Maaş
  ya da maliyet asla. `?senaryo=` ile birlikte durur. Seçim değişikliği geçmişe yazılır (geri/ileri filtreyi geri
  getirir), arama metni yazılırken geçerli kayıt güncellenir. Ray, Şema ↔ Liste geçişinde senaryo ve filtreyi taşır.
  Senaryo açıkken senaryo seçicinin yanında "Canlıya dön" bağlantısı (hayalet düğme, sol ok): tek dokunuşla aynı
  sayfada `?senaryo=` düşer, filtre kalır (`liveSearch`, birim testli). Yönetici ve kullanıcı görür; klavyeyle
  erişilir (bağlantı, Enter).
- **Telefon (≤720):** filtre çubuğu tek "Filtre (n)" düğmesine iner; ortak `<Panel>` tam ekran sayfa olarak açılır
  (kategori başına `fieldset`, eylemler "Filtreyi temizle" + birincil "n kişiyi göster"). Şemada senaryo açıkken
  başlık sıkışır: sonuç metni sayfa başlığının yanında, "Canlıya dön" Senaryo satırında (seçici kalan genişliği
  alır), "Filtre (n)" senaryo komutları satırının başında (`.scenario-row`). Düzenleyebilen yönetici için o satır
  sığsın diye "Değişiklikler (n)" kendi simgesi (`history`: geriye dönen ok + saat; `CHANGES_ICON`, Liste girişinin
  simgesinden ayrı) + sayı (erişilebilir ad tam). Filtre huni simgesi ekran ≥384 iken kalır; 375'te 343 px'lik
  satıra simgeyle 351 px gerekir, orada simgesiz. Tuval kalan ekranı
  doldurur (ekranın altına taşmaz; Görünüm ve yakınlaştırma görünür); kısa telefonda en az 16rem kalır ve sayfa
  biraz kayar.
- **Şemada:** uymayan düğümler `.is-dimmed` ile soluklaşır; kamera eşleşenlere gider (`chooseFocus`: eşleşen kişiler
  kişi ayrıntısında sığıyorsa orada, değilse birim ya da departman ayrıntısında); kapalı dallar açılır. Tablet ve
  telefonda (≤1024) küçük bir eşleşme kümesi (kişi ayrıntısında en çok iki ekran alanı) yine kişi ayrıntısında açılır,
  ilk (en üst, sonra en sol) eşleşene ortalanır; yalnız büyük kümeler bir düzey iner. Kişi düzeyinin kutusu eşleşen
  kişiler ve üst birim kartlarıdır; dikeyde görünür tuvalin (tuval üstü → Görünüm/mini harita/düğme bandının üstü)
  ortasına, en üst kartın üstünde en az 24 px (`FOCUS_CLEAR`) kalacak biçimde yerleşir. Kişi eşiğinde tuvali en çok
  %5 aşan küme kaydırılmaz, biraz küçültülerek sığdırılır (düzey kişi kalır; eşiğin biraz altı yalnız yönlü
  yakınlaştırmada yeniden çözülür). Alt bant odaktan sonraki hâline göre hesaplanır (mini harita hedef düzeyin
  kutusuyla); sayfa kayıyorsa tuvalin ekran altında kalan kısmı görünür sayılmaz. 1280'de departman filtresi
  birim ayrıntısında kalır. Tuval boyu sonradan oturursa (filtre çubuğu, sayfa yerleşimi) odak yeniden hesaplanır;
  kullanıcı tuvale dokunur, kaydırır ya da yakınlaştırırsa bu bırakılır. Filtre temizlenince filtreden önceki görünüm
  (ayrıntı, kamera, açık dallar) geri gelir.
- **Personel listesi (`.list-table`):** birime göre gruplu (departmanın birimsiz kişileri "Doğrudan departmana bağlı"
  grubunda), her grup kendi `<tbody>`'si: başlık satırı (açılır/kapanır düğme `aria-expanded`, chevron döner, birim
  adı + departman `<Tag>` + kişi sayısı), kişi satırları, grup toplamı satırı; tabloda tfoot genel toplam (üstte 1 px
  mürekkep, altta 3 px çift çizgi). Sütunlar: kişi (baş harf rozeti + ad), görev, birim, kadro hastanesi, hizmet
  verdiği hastaneler (kısa kod + %; tam ad `title`'da ve ekran okuyucuda), ücret tipi, aylık ortalama, yıllık maliyet
  (12 ay). Bütün tutarlar `fmt.money`, kişi sayıları `fmt.count` (tr-TR). Hiçbir genişlikte sütun kaldırılmaz:
  ≤1279 px'te yatay kayar (1025–1279 arası yalnız liste için aynı kaydırma bandı), kişi sütunu yapışır (telefonda en
  çok 40vw). ≥1025'te sabit sütun genişlikleri (`<colgroup>`, `table-layout: fixed`); "Aylık ortalama" ve "Yıllık
  maliyet (12 ay)" başlıkları kırılmaz. Birim tek satır; kadro hastanesi kısa kodla (tam ad `title`'da ve ekran
  okuyucuda). Bir satıra basmak onu seçer (mürekkep); seçili ve üzerine gelinen satırın tonu kişi hücresini (satır
  başlığı `th`) de her genişlikte kaplar.
  Görünür eylemler en çok iki: "Tümünü daralt/aç" ve "Excel'e aktar"; telefonda ikisi tek "İşlemler" menüsünde
  (`align="start"`, görüntü alanında tutulur).
  Excel'e aktarma `/api/excel/staff` (senaryo açıksa `scenarioId` ile) tüm kadroyu indirir (filtre uygulanmaz).
  Ekran dosyadan farklıysa (filtre ya da canlıda "Artışlı görünüm" açık) etiket "Excel'e aktar (tüm kadro)" olur,
  filtre çubuğunun altında görünür not satırı dosyanın ne içerdiğini söyler, telefonda menü öğesi aynı etiket ve
  notu taşır, bildirim "… indirildi. Dosya tüm personeli içerir." der (`exportScope`, birim testli). Arşivlenmiş
  senaryoda düğme soluk (`aria-disabled`), görünür not nedeni söyler, basınca neden bildirimi çıkar.

### Hastane kadroları (Task 13)

Stiller `web/src/styles/hospitals.css`; ekran `web/src/pages/HospitalsPage.tsx`; bileşenler `web/src/hospitals/`
(`HospitalColumn`, `RosterGroup`, `EffortEditor`, `MoveDialog`, `useHospitalDrag`); saf mantık `board.ts`,
`hospitalDnd.ts`, `effortInput.ts` (birim testli). Metin her zaman `t()`.

- **Pano:** hastane başına bir sütun (`.hosp-col`, yüzey + `--shadow-1`, zemin `--ground`; ızgara deseni yok). Sütun
  kadro hastanesine göre etkin kişileri listeler; gruplar listeyle aynı sırada (departman → birimsizler → birimler).
  Başlık hep görünür, gövde kendi içinde kayar (`overscroll-behavior: contain`). Başlıkta ad, dağıtıcı hastanede
  `<Tag>` "Dağıtıcı" (açıklama `title` ve ekran okuyucuda), "n kişi" ve etiketli tutar "Kadro maliyeti (12 ay)"
  (`byPayrollHospital`; "Efor payı maliyeti" satırı 2026-12-14'te kaldırıldı, kullanıcı: kafa karıştırıyor). Senaryoda
  çıkış (maliyeti sıfırlanan kişi) varsa kadro maliyeti üç satır: önceki "Kadro maliyeti", kırmızı eksi "Sıfırlanan
  maliyet" (bu hastanenin kadrosundaki çıkışların tamamı, `zeroedByPayrollHospital`; kadrosunda çıkış yoksa "—") ve ince
  düz çizgiyle ayrılmış "Kalan kadro maliyeti (12 ay)" (`.hosp-fig--net`). Fatura tutarları sıfırlananı zaten düşülmüş
  gösterir, ayrı eksi satırı yok (kullanıcı). Tutarlar `fmt.money` ile `CountUp`
  (taşımadan sonra iki sütunun tutarı sayarak değişir, DiffStrip ile aynı toplamlar). Tutar hiç bölünmez. Başlık
  geometrisi panoda ortak: ad hücresi (ad + Dağıtıcı) esner, "n kişi" sağda tek satır (`minmax(0,1fr) auto`); iki
  tutar her zaman aynı düzende, genişte etiket solda/tutar sağda, dar başlıkta (kapsayıcı sorgusu, ≤22rem) ikisi
  birlikte etiket satırı + sağa yaslı tutar satırı. Pano ızgarası alt ızgarayla (`subgrid`) başlıkları aynı
  yükseklikte tutar: gövdeler aynı çizgiden başlar.
- **Fatura tutarları (2026-12-14, `invoiceTotals`):** dağıtıcı hastanede "Fatura edilebilir tutar (12 ay)" (kadrosunun
  maliyetinden eforla diğer hastanelere düşen; Dağıtım ekranında o hastane tek kaynakken "Dağıtılan"), kendisi dışında
  dağıtıcı varsa her sütunda "Gelecek fatura tutarı (12 ay)" (dağıtıcılardan bu hastaneye düşenlerin toplamı; 0 ise
  "—"). Maliyet satırlarından ince kesikli çizgiyle ayrılır; gösterilen taraftan (canlı ya da senaryo + artış)
  hesaplanır, taşıma/efor/artış/dağıtıcı işaretiyle anında sayarak değişir. Σ gelecek = Σ fatura edilebilir.
- **Gruplar:** departman etiketi (`<Tag tone>`) + sayı; altında birim grupları. Grup başlığı: chevron düğmesi
  (`aria-expanded`), birim adı, "n kişi · grup tutarı". Başlığa basmak da açar/kapar (sürüklemenin ardından gelen
  tıklama sayılmaz). Varsayılan: sütunda ≤24 kişi varsa gruplar açık (küçük tohum, 8 kişi), daha kalabalıksa kapalı
  (büyük tohum, hastane başına 33–81 kişi: birim başlıkları bir bakışta okunur, grup sürüklenebilir).
  "Tümünü aç/daralt" antetin eylem hücresinde (telefonda "İşlemler" menüsünde). Düzenlemede "Doğrudan departmana
  bağlı" başlığı boş tutamak yuvası alır: aç/kapa okları kardeşleriyle aynı hizada; menü yuvası yok, etiket menü
  sütununu da kullanır (1280'de tek satır).
- **Satır:** baş harf rozeti (departman tonu), ad + yıllık maliyet (sağda, sığmazsa alta), unvan; elle girilmiş efor
  varsa hastane kodu + yüzde (`fmt.pct`; tam adlar `title`'da ve ekran okuyucuda). Senaryoda kadro hastanesi canlıdan
  farklıysa "Taşındı" rozeti (bordo metin, `.node__diff--moved` ile aynı dil). `effortKept` uyarılı taşımada eforu
  hâlâ elle girilmiş kişide "Efor korundu" rozeti (uyarı tonu, düğme): basınca açıklama satırı açılır
  (`opWarn.effortKept`); uyarı sessiz kalmaz, değişiklik listesinde de yazılır. Eforu sonradan düzenlenen kişi rozeti
  kaybeder.
- **Düzenleme yalnız senaryo + yönetici:** satır ve birim başlığı odaklanır (Boşluk kaldırır), tutamak/imleç ve küçük
  "…" menüsü (`MenuButton variant="icon" float`: liste sabit konumla açılır, kayan sütunda kırpılmaz). Satır menüsü:
  "Başka hastaneye taşı…", "Eforu düzenle…"; birim başlığı menüsü: "Başka hastaneye taşı…". Canlıda ve kullanıcı
  rolünde tutamak, odak durağı ve menü yok; canlıda kısa ipucu (`.notice--neutral`) senaryo seçiciye yönlendirir.
  Tek hastaneli yapıda taşıma yok (tutamak yok, menü öğesi kapalı + "Taşınabilecek başka hastane yok.").
- **Sürükle-bırak (Task 11 sözleşmesi, ortak parçalar):** `DRAG_SENSORS`/`DRAG_PLUGINS` (fare 6 px, dokunma 350 ms
  uzun basış + `[data-pressing]` ipucu, klavye Boşluk), `DragCard` kopyası (burada `position: fixed` katmanda, ekran
  pikseli), `--lift-scale` 1,03, `tiltFromVelocity` (≤3°), `springs.gentle` oturma. Hedef sütunun tamamı; üzerinde
  durulan sütun `[data-drop-over='valid']` bordo çerçeve + `--shadow-pop`, kaynak sütun `noop` (gövde .45, etiket
  "Zaten burada"). Kopya işaretçinin sağ üstünde; sütun üstündeyken kopya ve iniş etiketi ("→ Hastane adı") sütun
  başlığının altında kalır (başlık ve iki toplam hiç örtülmez). Kaynak yerinde soluk kesik çerçeveli boşluk. Pano
  kenarında (56 px) yatay otomatik kaydırma. Bırakınca işlem senaryoya eklenir, hedefte ilgili grup açılır, satır
  hedefte gizli doğar ve kopya ona yayla oturur; iki sütunun kardeşleri Motion `layout="position"` ile kayar. Pano
  çizildikten sonra doğan içerik (açılan grubun listesi, taşınıp gelen satır/grup, yeni departman bölümü) yüksekliği
  0'dan açılarak ve solukluktan belirerek girer (`--dur-base`, `--ease-out`; azaltılmış harekette anlık,
  `hospitals/entry.ts`; kişi satırında dikey dolgu da 0'dan açılır): doğduğu çizimde kardeşleri itmez, açıldıkça akışla iter; kayan bir başlık hiçbir an yeni
  satırların üstünden geçmez. Ayrılan içerik anında kalkar, kardeşler boşalan yere kayar. Hedef
  görünmüyorsa (telefon) kopya o yöne süzülüp solar. Kare başına React durumu yok (DOM öznitelikleri + Motion
  değerleri). Hedef işareti, kopya etiketi, uçuş, eğim, kenar kaydırması, klavye okları ve uzun basış ipucu şemayla
  aynı işlevlerdir (`web/src/chart/dragShared.ts`). Klavye: Boşluk kaldırır, sol/sağ (yukarı/aşağı) oklar sütunlar arasında gezer (sütun görünür alana
  gelir), Boşluk/Enter bırakır, Esc/Tab vazgeçer; odak bırakınca taşınan satıra (yeni yerinde) döner. Türkçe canlı
  bölge duyuruları (`dnd.*`; bırakmada efor korunuyorsa uyarı da okunur).
- **"Başka hastaneye taşı…" (`MoveDialog`, küçük Dialog):** konu satırı ("Ad · şu an Hastane" ya da "Birim birimi ·
  n kişi · şu an Hastane"), hastane başına radyo satırı (mevcut hastane kapalı "Şu anki hastane", diğerlerinde kişi
  sayısı, dağıtıcı etiketi), elle eforlu kişi varsa efor korunur notu, birincil "Taşı". Seçince satır aynı uçuşla
  hedefe akar; bildirim yazma başarılı olunca çıkar. Telefonda birincil yol budur.
- **Efor düzenleyici (`EffortEditor`, Dialog):** hastane başına kaydırıcı (0–%100; oklar %1, PageUp/PageDown %10,
  sürüklerken %0,5 adım) + Türkçe yüzde alanı (`inputMode=decimal`, "33,33", "50", "%25"; nokta da ondalık; `%` ücret artışı
  alanındaki gibi solda önek, sayı sağa yaslı: "%33,33"). Taslak kişiye bağlıdır: açıkken kişi verisi yenilense de
  yazılan kalır. En çok
  iki ondalık tam karşılık bulur; fazlası baz puana yarım çifte yuvarlanır ve alan odak çıkınca yuvarlanmış değeri
  gösterir. Kadro hastanesi ve dağıtıcı etiketli. Toplam göstergesi: değer + durum ("Tam %100" başarı tonu, "%x
  eksik/fazla" tehlike tonu, simge + metin) + ölçek çubuğu. "Eşit böl" payı olan hastaneler arasında `splitEvenly`
  (ikiden azsa kapalı, nedeni yazılı). Kaydet toplam tam 10000 değilse, alan geçersizse ya da dağılım değişmediyse
  `aria-disabled` + görünür neden (eylem satırında, `aria-describedby`; canlı bölge yalnız toplam durumu). Dağılım
  kurala uymuyorsa (`validateEffort`) ayrı neden. Kaydet tek `setEffort` gönderir.
- **Yerleşim:** ≥1025 sütunlar yan yana (ızgara, sütun `minmax(17rem, 32rem)`; sığmazsa pano yatay kayar). 721–1024
  sütun `min(20rem, 82vw)`, yatay kayar, `scroll-snap-type: x proximity`. ≤720 tek sütun (tam genişlik, `mandatory`
  tutunma) + üstte hastane seçici (≤4 hastanede `.segmented` 2×2, fazlasında `<Select>`); kaydırınca seçici izler.
  Telefonda sayfa kayar, pano bir ekran boyu; grup tutamakları gizli (tek sütun ekranda, hedef görünmez; uzun basıp
  sürükleme ve kenar kaydırması yine çalışır, seçici birincil yol). Senaryo yazma komutları telefonda şemadaki gibi
  "Düzenle" menüsünde (Yeni senaryo, Ücret artışı, Arşivle; `useScenarioPhoneCommands`), "İşlemler" menüsünde
  "Tümünü aç/daralt". Sürüklerken tutunma kapalı. Değişiklik listesi paneli ≥1600'de açık
  başlar (dört sütun panelle sığsın), daha darda kapalı.

### Maliyet dağıtıcı (Task 14)

Stiller `web/src/styles/allocation.css`; ekran `web/src/pages/AllocationPage.tsx`; bileşenler `web/src/allocation/`
(`AllocationSetup`, `AllocationFigures`, `AllocationFlow`, `AllocationMatrix`, `DistributorToggle`); saf mantık
`model.ts` (görünüm modeli: rakamlar, akışlar, matris, kapsam temizliği) ve `exportScope.ts` (Excel kapsamı ve notu),
ikisi birim testli. Hesap istemcide `allocate()` ile, ekranın gösterdiği tarafta (canlı, canlıda artışlı görünüm, açık
senaryo + ücret artışı). Metin her zaman `t()`, tutar `fmt.money` (kuruş tamsayı).

- **Girdiler (`.alloc-setup`, tek yüzey; 2026-12-14):** solda "Kaynak hastaneler": her hastane bir kart, **birden çok
  seçilir** (`.alloc-card`; onay kutusu kartın seçim alanını kaplar, seçimde mürekkep kenar + sağ üstte dolu işaret
  kutusu, odak halkası kartta; `auto-fill minmax(11rem, 1fr)`, telefonda 2 sütun; hastane sayısı arttıkça satır satır,
  seçim kutusuna düşülmez). Dağıtıcılar önce; varsayılan seçim **bütün dağıtıcılar** (yoksa ilk hastane), ilk yüklemede
  sabitlenir. Kullanıcıda `<Tag>` "Dağıtıcı"; yöneticide rozet yerine kartın altında o hastanenin dağıtıcı anahtarı
  (`Switch` "Dağıtıcı", erişilebilir adı "<ad> dağıtıcı hastane"; seçim alanının dışında, tek dokunuş + onay). Kart
  sırası oturum boyunca sabittir. Sağda (≥1025 ince çizgiyle ayrık) "Kapsam": Departman ve Birim seçimleri (departman
  yokken birimler departmana göre gruplu; birim seçilince departmanı da gelir; departman değişince ona ait olmayan birim
  düşer). **"Dağıt" düğmesi yok**: seçim, kapsam ya da senaryo değişince sonuç kendiliğinden güncellenir. Bordro
  parametresi yoksa neden yazılı not. Hiç kaynak seçili değilse sonuç yerine "Kaynak hastane seçilmedi" açıklaması.
- **Çoklu kaynak:** kaynaklar ayrı hesaplanıp toplanır (`allocateMany`), seçili kaynaklar arasındaki paylar
  "Dağıtılan" sayılır (A'nın B'ye payı B sütununda; fatura mantığı). Tek kaynakta matris sütunları kaynak dışındaki
  hastaneler, çok kaynakta bütün hastaneler (`allocationTargets`; Excel ile aynı). Antet kapsamı tek kaynakta adı, çokta
  "N hastane · n kişi" (dar ekranda kırılmasın); akış panelinde adlar ("Kaynak: A ve B", üçten çoğunda "N hastane").
- **Açılış hareketi (yalnız sonucun ilk görünüşü):** rakamlar 0'dan sayar (`CountUp from=0`); akış paneli görünür alana
  girince (Motion `whileInView`, `once`, `amount: 0.3`) kaynak çubuğu soldan açılır (`springs.snappy`, `scaleX`),
  şeritler kendi dilimlerinden sırayla büyür (70 ms arayla) ve tutarları 0'dan sayar; matriste her departman grubu
  görünür alana girer girmez (`amount: 'some'`: yatay kayan geniş tabloda ya da ekrandan uzun grupta oran eşiği hiç
  dolmayabilir) satırlarını sırayla gösterir (grup içinde ilk 14 satır 25 ms arayla, sonrası birlikte). Güvenlik ağı:
  matris paneli görünür alana girdikten 1,5 s sonra bütün satırlar görünür hâle geçer (daha aşağıdaki gruplar o zaman
  hareketsiz gelir; satır hiçbir durumda opaklık 0'da kalmaz). Ekranın altında kalan kısım kaydırınca oynar. Sonra kaynak/kapsam/senaryo değişince yeniden oynamaz:
  rakamlar eski değerden yeniye sayar, şerit ve dilimler yeni konumlarına CSS geçişiyle kayar (`--dur-base`), yeni
  matris satırları anında gelir; düzen zıplamaz. Azaltılmış harekette hepsi anlık. Seçim/kapsam değişince canlı bölge
  dört rakamı 0,7 s sonra okur (art arda seçimlerde bir kez; ilk hesap okunmaz, sayfanın kendisidir).
- **Üst rakamlar (`.alloc-figures`):** bir yüzeyde üç hücre (ince ayırıcı): "Kaynak toplam", "Dağıtılan" (hedef sayısı
  ve kaynak payı), "Kaynakta kalan" (birden çok hastaneye hizmet verenlerin kaynağa ayırdığı pay); ayrı, kesik
  çerçeveli yüzeyde "Dağıtılamayan (efor girilmemiş)": tek satır kişi sayısı + kısa neden ("n kişi · efor yok ya da
  tümü kaynakta"), altında soluk ikinci satır ne yapılacağı. Kişi sayısı alan paketinin `isUndistributable`
  yüklemiyle (allocate ile aynı kural). Hücreler esnemez (`align-self: start`). Her etiketin önündeki işaret akış
  çubuğundaki dilimle aynıdır (renk tek başına anlam taşımaz; Kaynak toplam boş çerçeve = bütün). Kaynak toplam = kalan + dağıtılamayan + Σ matris
  (görünüm modeli testi).
- **Akış şeritleri (`.alloc-flow`, grafik kitaplığı yok):** üstte kaynak çubuğu (bütün = kaynak toplamı; dilimler:
  hedefler hastane sırasıyla — matris sütunları, Excel ve kartlarla aynı —, kaynakta kalan, dağıtılamayan), altında her biri için bir satır: ad | şerit | tutar + "kaynağın
  %x". Şerit kaynak toplamına oranlıdır ve kaynak çubuğundaki diliminin tam altında başlar (konum CSSOM `--x`/`--w`,
  baz puandan; dilim payları `splitByBp` ile toplamı tam %100). Dağıtılan en koyu mürekkep (`--ink`), kaynakta kalan
  çizgi grisi, dağıtılamayan açık tarama (`--line-strong` 1 px, 5 px boşluk; işaretler aynı). Fareyle satırın üstüne
  gelince satır ve dilimi öne çıkar (iç çerçeve), diğerleri geri çekilir (dokunmada yok). Satırlar alt ızgarayla aynı sütunlarda; ≤720 şerit adın ve tutarın altında tam genişlik.
- **Matris (`.alloc-matrix`, `TableWrap`):** satırlar departman (etiket + ara toplam, kalın) → birim (girintili;
  birimsizler "Doğrudan departmana bağlı"); sütunlar tek kaynakta kaynak dışındaki bütün hastaneler, çok kaynakta
  bütün hastaneler (hastane sırası, Excel ile aynı), son sütun "Toplam" (ince sol çizgi), altta muhasebe cetveli toplam satırı (= Dağıtılan). Sıfır hücre soluk
  "—" (ekran okuyucuya ₺0,00). Hedeflere dağıtımı olmayan gruplar gösterilmez; kaç tane olduğu tablonun altında yazılır
  (tutarları kalan/dağıtılamayan rakamlarındadır). ≤1024 yatay kayar, ilk sütun yapışık, tutar dolgusu daha dar;
  721–1024'te "Toplam" sütunu da sağa yapışık (kaydırılacak içerik varken sol kenarında gölge); ad sütunu da
  kaydırılmışken aynı kenarı taşır (ince sağ çizgi + gölge). Departman etiketi
  ekran okuyucudan gizli; satır başlığı "<ad> toplamı" okunur.
- **Excel'e aktar:** antetin eylem hücresinde (telefonda "İşlemler" menüsünde), yalnız sonuç varken. Aynı kapsamı ister
  (`/api/excel/allocation?hospitalId…&departmentId&unitId&scenarioId`; `hospitalId` her kaynak için tekrarlanır, başlıkta
  "Kaynak hastaneler"). Canlı artışlı görünümde dosya artışsızdır:
  etiket "Excel'e aktar (artışsız)", görünür not ve bildirim söyler (Task 12 deseni); arşivlenmiş senaryoda düğme
  `aria-disabled` + not; onaylanmış senaryoda ekran = dosya (canlı durum, senaryonun parametre yılı ve artışı), not
  yalnız açıklamada — anlamı sayfa bildirimi taşır. Not ve etiket kuralı `web/src/exportDisclosure.ts`'te Liste ile ortak.
- **Kapalı senaryo bildirimi (`scenario/closedNotice.ts`, şema/liste/hastaneler/dağıtım):** tek bildirim, tek terim
  ("canlı veri"). Onaylı: değişiklik listesi olan sayfalar (şema, hastaneler) "değişiklik listesi geçmiş olarak
  okunur", olmayanlar (liste, dağıtım) "salt okunur. Ekran ve Excel aynı tutarları gösterir"; senaryo artışlı ya da
  başka parametre yılıyla ise "Maliyetler senaryonun ücret artışı (%x) ve YYYY bordro parametreleriyle" eklenir.
  Arşivlenmiş: "Senaryo arşivlendi; salt okunur." Antet ipucu: onaylı "Onaylandı; değişiklikler canlı veride.",
  arşivlenmiş "Arşivlendi; salt okunur." (`shellModel.scenarioHintKey`).
- **Dağıtıcı işareti (yalnız yönetici):** burada her kartın anahtarı, `/hastaneler`'de sütun
  başlığının sağ iç boşluğunda dikey "⋮" menüsü (mutlak konumlu; başlık düzeni kullanıcı görünümüyle bire bir aynı:
  ad + rozet bir satırda, başlık yüksekliği ve rakam satırı bütün sütunlarda eşit; dokunma alanı üst boşluğa uzar)
  ("Hastane işlemleri": "Dağıtıcı olarak işaretle…" / "Dağıtıcı işaretini kaldır…"). İkisi aynı onay penceresini açar
  (`DistributorToggle`: soru + "canlı ana veri, senaryoya değişiklik olarak eklenmez" + etkisi). Onayla
  `PATCH /api/hospitals/:id`; rozet yalnız kaydedilmiş değeri gösterir (iyimser çizim yok: kayıttan sonra canlı yapı
  yeniden çekilir, sonra bildirim). Hata: hiçbir şey değişmez, neden bildirilir. Senaryo görünümü hastaneleri canlıdan
  aldığı için etki canlıda da senaryoda da hemen görünür. Kullanıcı rozetleri görür, anahtarı ve menüyü görmez.
- **Yerleşim:** ≥1025 girdiler iki sütun, rakamlar 3 + 1. 721–1024 girdiler alt alta, rakamlar üç hücre + altında
  dağıtılamayan, matris kayar. ≤720 kartlar ikişer, Dağıt tam genişlik, rakamlar alt alta (etiket solda, tutar sağda),
  şeritler tam genişlik, matris kayar; antette yalnız "İşlemler" (Excel'e aktar + senaryo komutları).

### Yönetim ekranları (Task 15a)

Stiller `web/src/styles/admin.css`; yalnız mevcut tokenlar (yeni renk yok). Hepsi `.page` düzeninde: başlık, bir
satırlık açıklama (`page-lead`), antette Kapsam ve eylem hücresi.

- **Uyarı bandı (doğrulanmamış bordro parametresi):** `ParamsBand` — Şema, Liste, Hastaneler ve Dağıtım'ın en üstünde
  tam genişlik. Ekranın maliyet için kullandığı yıl (canlıda seçilen yıl; senaryoda senaryonun yılı da) "doğrulandı"
  değilse görünür; metin yılı söyler (`paramsBand.text`). Renk **uyarı tokenları**: zemin `--warning-tint`, ikon ve
  1 px tam kenar `--warning` (kenar şeridi yok; dört yanda aynı çizgi), metin `--ink` (`#17181c` / `#fbf1e0` 15,85:1,
  bağlantı `#8a5300` / `#fbf1e0` 5,65:1). Yöneticide "Parametreleri gözden geçir" bağlantısı (`/yonetim/parametreler?yil=`
  — URL'de yalnız yıl). Telefonda metin ve bağlantı alt alta sarar, yatay taşma yok (375'te ölçüldü). `role="status"`.
- **Durum rozeti** (`.user-status`): yuvarlak, 12 px; etkin `--success`/`--success-tint`, bekliyor ve doğrulanmadı
  `--warning`/`--warning-tint`, pasif gömük zemin. Renk hep metinle (ve parametrede ikonla) birlikte.
- **Kullanıcılar:** sıralanabilir tablo (ad, e-posta, rol, durum, son giriş, işlemler); satır işlemleri `MenuButton`
  (simge, sabit konum): Yönetici yap / Kullanıcı yap, Pasifleştir / Etkinleştir. Yöneticilik kaldırma ve pasifleştirme
  onay kutusu ister; kendi hesabında ayrıca uyarı. Sunucunun 409 `lastAdmin` yanıtı onay kutusunda "Son yönetici
  korunuyor" başlıklı tehlike kutusuyla açıklanır ve onay düğmesi kapanır (sunucu hata koduyla tanınır). Ekleme
  iletişim kutusu: e-posta (zorunlu, `duplicateEmail` alanın altında), ad, rol (seçili rolün anlamı ipucunda).
  721–1024'te tablo kaymadan sığar (e-posta `@`'den sonra sarar; durum ve son giriş sarmaz). Telefonda (≤720) satırlar
  yığılır: ad + "siz", e-posta, "Rol · Durum rozeti", "Son giriş: …"; "•••" sağda; sıralama başlıkları tablonun üstünde
  satır olarak kalır. Yatay kaydırma yok.
- **Bordro parametreleri:** yıl seçici + doğrulama rozeti + "Ekranlarda bugün kullanılan yıl". Yönetici formu iki
  sütun kart (`fieldset`): asgari ücret ve tavan (türetilmiş SGK tavanı ipucu), işçi, işveren, SGDP, damga + istisna
  anahtarı; dilim tablosu ve doğrulama tam genişlik. Oranlar `%`, tutarlar `₺` birimli sağa hizalı alanlar. Dilim
  tablosu: alt sınır bir önceki üst sınırdan türetilir, son dilim "Sınırsız" ve silinmez, satır ekle/sil; tablo içerik
  genişliğinde, üst sınır ve oran başlıkları sağa hizalı; ≤1024'te alanlar daralır, alt sınır kalır, yatay kaydırma
  yok (768'de ölçüldü); telefonda alt sınır gizlenir. Hatalar alanın altında Türkçe (`role="alert"`, `aria-invalid`),
  ilk hatalı alana odak, alt şeritte özet; yeni eklenen satırın hatası satırdan ayrılınca ya da sonraki kayıt
  denemesinde görünür. Kayıt satırı formun altında
  yapışkan; "Kaydet" onay kutusu açar (maliyetlerin yeniden hesaplanacağı + doğrulama durumu). Kaydedilmemiş
  değişiklikle yıl değiştirmek, raydan başka ekrana geçmek ya da çıkış yapmak (ray altı ve telefondaki oturum
  hücresi) aynı onayı ister (sekme kapatmada tarayıcı uyarısı). Sunucu verisi düzenleme sırasında değişirse (başka
  yönetici; sekmeye dönünce yenilenir) değişiklik atılmaz: uyarı kutusu "kaydederseniz üzerine yazılır" der ve
  "Güncel değerleri yükle" sunar; yapışkan kayıt satırında da kısa bir satır ("Başka bir yönetici güncelledi; uyarıya
  git") uyarıya kaydırıp odaklar. "Yeni yıl" seçili yılı kopyalayan
  taslak açar (doğrulandı kapalı, not boş). Kullanıcı rolü aynı bilgileri salt okunur tanım listesi ve tabloyla görür
  (hücreler ortada, oran sütunu dar); kaynak notundaki adresler "alan adı › dosya adı" etiketli bağlantı (yeni sekme,
  `rel="noopener noreferrer"`, tam adres `title`'da); dosya adı kimlikten ibaretse ya da adres bir indirme ucuysa
  "alan adı › belge".
- **Denetim kaydı:** süzgeç satırı (kişi, işlem, başlangıç, bitiş; ≤1024 iki sütun, telefonda "Süzgeç (n)" düğmesiyle
  açılır) + tablo (zaman, kişi, işlem, kaynak) + "Daha eski kayıtları yükle". Kişi adıyla (e-posta altında soluk
  satır); kişi süzgeci ada göre sıralı. Kaynaktaki e-posta yalnız `@` ve `.` sonrasında sarar. "Süzgeci temizle"
  herhangi bir alanda değer varken açık. Telefonda satırlar yığılır: işlem kalın + zaman sağda; altında kişi (ad,
  altında küçük e-posta; telefonda da görünür); altında kendi satırında kaynak. Kullanıcı ve denetim tablolarında
  açık ARIA rolleri (table, rowgroup, row, columnheader, rowheader, cell): yığılmış düzende de tablo okunur,
  `aria-sort` sütun başlığında. İşlem adları ve kaynak özeti `admin/auditModel.ts`'ten; ham JSON ve ücret/tutar/maliyet değeri hiç
  gösterilmez.
- **Ayarlar:** tek kart: başlık, bir satır açıklama, "ayrılış tarihi olmayanlar silinmez" notu, anahtar + gün alanı
  (30–3650, ≈ay ipucu), durum satırı, Kaydet. Durum satırı anahtarın tersini hiç söylemez: kaydedilmemiş değişiklikte
  "Şu an: kapalı · kaydedince ayrılıştan 365 gün sonra silinir." (kalın). Açmak ya da süreyi kısaltmak onay ister.
- **Antet ipucu:** yönetim ekranlarında ekrana özgü (Parametreler: "Kaydedince tüm maliyet ekranları yeniden
  hesaplanır."; Kullanıcılar rol kuralı, sayfa girişini tekrar etmez; Denetim, Ayarlar kendi cümlesi; İçe aktar boş); maliyet ekranlarında çalışma bağlamı
  ipucu değişmedi (`barHint`, birim testli).

## Hareket

| Token | CSS | Motion (`web/src/motion.ts`) | Süre | Aşma | Kullanım |
|---|---|---|---|---|---|
| `--spring-snappy` | `linear(…)` 24 örnek | `{ type:'spring', stiffness:520, damping:40, mass:1 }` | 420 ms | %0,25 | açılır kart, iletişim kutusu, bildirim, seçim |
| `--spring-gentle` | `linear(…)` 24 örnek | `{ type:'spring', stiffness:180, damping:20, mass:1 }` | 660 ms | %2,9 | yeniden düzen (FLIP), bırakınca oturma, giriş çizimi |
| — | — | `springs.count`: `{ stiffness:180, damping:27 }` (kritik sönüm) | ~700 ms | yok | CountUp (tutar hedefini geçmez) |
| `--ease-out` | `cubic-bezier(0.16,1,0.3,1)` | — | 120/200 ms | — | renk, kenar, gölge geçişleri |

CSS `linear()` eğrileri aynı yayların sayısal benzetiminden (1 ms adım) örneklendi; CSS ile Motion aynı hissi verir.

**Azaltılmış hareket** (`prefers-reduced-motion: reduce`): CSS'te yay tokenları `linear(0, 1)` ve süre 0 (anlık),
`--dur-base` 120 ms, `--dur-fast` 80 ms; giriş çizimi animasyonu kapalı. Motion'da `useSpring()` / bileşenler
`useReducedMotion()` ile ≤120 ms düz geçişe (`reducedTransition`) ya da yalnız opaklığa düşer; CountUp anlık.
`MotionConfig reducedMotion="user"` ayrıca dönüşüm animasyonlarını kapatır.

İlke: tek, yönetilen an (giriş sayfasında çizginin bir kez çizilmesi); diğer hareketler yalnız kullanıcının eylemine
yanıt (açma, onay, değişen rakam). Her karta ayrı giriş animasyonu yok.

## Odak halkası

`--focus-ring`: 2 px yüzey + 2 px bordo (`box-shadow`, yalnız `:focus-visible`), yanında `outline: 2px solid
transparent; outline-offset: 2px`. Zorunlu renk kipinde (Windows Yüksek Karşıtlık) `box-shadow` düşer, saydam outline
sistem rengine boyanır; ayrıca `@media (forced-colors: active) { :focus-visible { outline-color: CanvasText } }`
(WCAG 2.4.7). Odak, denetimin köşe yarıçapını değiştirmez. Rayda halka içe çizilir; bildirimde beyaz. Bordo yüzeye
karşı 10,11:1 (UI ≥3:1). Headless Chromium'da `forcedColors: 'active'` ile doğrulandı (ray bağlantısı ve antet
düğmesinde 2 px düz outline).

## Tarayıcı yüzeyleri

Seçim bordo zemin + beyaz; imleç bordo; ince kaydırma çubuğu (`#b9bdc4`); bağlantı alt çizgisi 0,18em ofset;
`color-scheme: light`; tema rengi beyaz (açık ray ve antetle aynı).

## Do's and Don'ts

### Do:

- Tüm metni `t()` ile `web/src/i18n/tr.ts`'ten al; sunucu hata kodunu `errorMessage(code)` ile Türkçeye çevir.
- Parayı `fmt.money` / `fmt.moneyCompact` (kuruş tamsayı), eforu `fmt.pct` (baz puan) ile yaz; yıllık maliyete
  "Yıllık maliyet (12 ay)" etiketi.
- Departmanı `.tone-N` ile tanıt; rengin yanında adı yaz.
- Ekranın kapsamını `<BarScope>`, düğmelerini `<BarActions>` ile antete koy; tablo, panel, etiket, boş durum için
  `Data.tsx` ilkellerini kullan.
- Senaryo bağlamını yalnız gerçek bir senaryo açıkken `<ScenarioMode>` ile bildir.

### Don't:

- Fotoğraf, stok görsel, insan illüstrasyonu ya da üretilmiş portre kullanma (kişi = baş harf rozeti).
- Mor gradyan, kart ızgarası SaaS kalıbı, emoji ya da Unicode simge ikon kullanma (ikonlar `Icon.tsx`, 1,6 px çizgi).
- Satır içi `<script>`/`<style>` ya da CDN ekleme (CSP: yalnız 'self'); stil dosyada, dinamik değer CSSOM ile.
- Büyük harf etiket, başlık üstü etiket, 01/02/03 numaralandırma, gradyan metin, renkli kalın sol kenar kullanma.
- Maaş/maliyet değerini URL'ye, localStorage/sessionStorage/IndexedDB'ye, `console`'a ya da hata iletisine yazma.

### Çıkışı planlananlar (2026-12-14)

Ekran `web/src/pages/ExitsPage.tsx`, stiller `web/src/styles/exits.css`, saf model `web/src/exits/model.ts` (birim testli).
Rayda "Çıkışlar" (Senaryolar'ın altı). Üstte üç hücreli rakam yüzeyi (Dağıtım rakamlarıyla aynı dil): "Çıkışı planlanan",
"Yıllık maliyet (12 ay)" (altında tutarın dayanağı: canlı ya da senaryonun artışı), "Taslak senaryo"; altında iki liste
yüzeyi ("Kadro hastanesine göre", "Senaryoya göre"; senaryo adı düğme, basılıyken mürekkep dolgu, `aria-pressed`). ≥1025'te
iki liste yan yana. "Senaryo" seçimi. Kişiler departman başlığı (`<Tag>` + kişi · tutar) altında kart ızgarasında
(`auto-fill minmax(17rem, 1fr)`): solda 4,5 rem fotoğraf ya da baş harf rozeti (departman rengi; telefonda 3,75 rem), sağda
ad, görev, birim, "Kadro: …", kesik çizgiyle ayrık yıllık maliyet ve çıktığı taslakların hap bağlantıları.

### Çıkışta yasal haklar ve maliyet–fayda (2026-12-15)

Çıkışlar ekranında özet listelerle senaryo seçiminin arasına tek bir yüzey (`.exits-pay`, rakam yüzeyleriyle aynı kenar ve
gölge): başlık, "Çıkış (fesih) tarihi" gün alanı (gg.aa.yyyy, varsayılan bugün İstanbul; URL'ye yazılmaz; geçersiz gün alan
bırakılınca kırmızı hata, hesap son geçerli tarihle sürer), parametre doğrulanmamışsa sarı, yılın parametresi yoksa kırmızı
uyarı (parametre ekranına bağlantı), hesaplanamayan kişi varsa sarı bilgi; kadro hastanesine göre tablo (`TableWrap`,
telefonda yatay kayar; sütunlar: çıkan kişi, hesaplanamayan, yıllık tasarruf, kıdem, ihbar, izin, ödenecek toplam, ilk yıl
net fayda, geri dönüş ay) ve kalın üst çizgili "Toplam" satırı; kimse hesaplanamadıysa tutar hücreleri "—". Altında küçük
gri not (brüt; kesintiler; işveren SGK payı ve yan haklar dahil değil), "Uygulanan kurallar (yıl)" listesi (parametreden
okunur; kanun maddesi adıyla) ve "Yasal hakları hesaplanamayanlar" listesi (ad: neden). Kişi kartında yıllık maliyetin
altında kesik çizgiyle "Yasal haklar (brüt) · Hizmet: y yıl a ay" ve kıdem (tavandan ise belirtilir) / ihbar (hafta) /
izin (gün) / kalın "Toplam ödeme" satırları; hesaplanamıyorsa tek satır neden.

Yönetim > "Çıkış hakları" (`/yonetim/cikis-haklari`, rayda Parametreler'in altı, terazi simgesi): Parametreler ekranıyla
aynı yıl çubuğu, yeni yıl penceresi ve alan dili; bölümler kıdem (gün, en az yıl, tavan dönemleri tablosu), ihbar
basamakları, izin basamakları ve kullanılmamış izin varsayımı, doğrulama anahtarı ve kaynak notu. Kullanıcı rolü salt okur.

Yönetim > "İzinler" (`/yonetim/izinler`, rayda Çıkış hakları'nın altı, takvim simgesi; iki rol): başlık "İzinler ve işe
giriş tarihleri", kısa açıklama. Üstte arama (ad, soyad, sicil), departman seçimi, "Yalnız eksikler" kutusu ve sayaç satırı
("N kişi gösteriliyor · giriş tarihi eksik S · kalan gün girilmemiş L"). Satır seçilince tablonun üstünde gömük zeminli toplu
araç çubuğu: "Seçili N kişi", işe giriş tarihi + "Giriş tarihini uygula", kalan gün + itibarıyla tarihi + "Kalan günü uygula",
"Seçimi kaldır". Tablo: seçim kutusu, ad soyad, sicil, departman / birim, kadro hastanesi, işe giriş tarihi, kalan izin günü
(sağa yaslı), itibarıyla. Hücreler düz metin alanı (gg.aa.yyyy; gün virgül ya da noktayla yarım adımlı); değişen hücrede
bordo sol kenar. Hata alanın altında, aria-describedby ile. Altta Parametreler'deki ayak: ipucu, "Vazgeç", "Kaydet (N
değişiklik)". 409'da sarı uyarı ve "Güncel değerleri yükle"; taslak durur. Kaydedilmemiş değişiklikle ekrandan çıkış onay
penceresi açar. Kullanıcı rolü gri "Salt okunur" notu ve alansız tablo görür.

Çıkışlar kartında izin satırı "İzin (d gün, girilen)" ya da "İzin (d gün, varsayım)"; girildiği tarihten sonra işe giriş
yıldönümü varsa toplamın altında küçük gri uyarı, özette gri bilgi notu; "Uygulanan kurallar"a girilen gün satırı.
