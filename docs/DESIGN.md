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
  bordo: "#7b1e34"
  bordo-hover: "#6a1a2d"
  bordo-deep: "#5a1427"
  bordo-rail-active: "#7a2840"
  bordo-tint: "#f7ecef"
  on-bordo: "#ffffff"
  on-bordo-2: "#e8c6d0"
  danger: "#b3261e"
  danger-tint: "#fcedec"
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
    backgroundColor: "{colors.bordo-deep}"
    textColor: "{colors.on-bordo-2}"
    width: "88px"
  rail-item-active:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.bordo}"
  title-block:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    height: "56px"
---

# Tasarım sistemi: Organizasyon şeması ve kadro maliyeti

Kaynak dosyalar: `web/src/styles/tokens.css` (tokenlar), `base.css`, `components.css`, `shell.css`, `login.css`,
`web/src/motion.ts` (Motion yayları). Bu belge yapılmış olanı anlatır; token değeri değişirse önce `tokens.css`,
sonra burası güncellenir.

## Overview

**Dünya: çizim paftası.** Bir hastane grubunun yapısı mimari bir pafta gibi okunur: açık kâğıt zemin, koyu mürekkep,
ince çizgiler, köşede başlık bloğu (antet). Bordo, paftadaki "kesit" rengi gibi yalnız iş gören yerlerde: kabuğun
sol rayı, birincil eylem, seçili durum. Spec §10'un istediği ton (açık zemin, koyu mürekkep, bordo vurgu, büyük kalın
başlıklar, ferah boşluk, sakin kurumsal) buradan gelir; referans sitenin logosu, adı ya da fotoğrafı kullanılmaz.

**İmza hamlesi: başlık bloğu.** Kabuğun üstündeki senaryo çubuğu bir pafta antedi gibi hücrelere bölünür
(küçük alan adı + kalın değer, aralarında ince dikey çizgi): "Çalışma bağlamı: Canlı yapı", sonraki görevlerde
"Senaryo: … / Sürüm n". Senaryo = paftanın revizyonu; kullanıcı hangi bağlamda olduğunu her an bu bloktan okur.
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

## Colors

Strateji: **Kısıtlı + kabuk rengi.** Nötr zemin ve mürekkep; bordo kabuğu (ray) ve birincil eylemi taşır.
Departman aksanları yalnız departmanı tanıtmak için (şerit, rozet halkası, çizim çubuğu), süs için değil.

### Primary

- **Bordo** `#7b1e34` — birincil düğme, seçili öğe, odak halkası, ray etkin öğesinin yazısı.
- **Bordo derin** `#5a1427` — sol ray zemini. **Bordo üstü** `#6a1a2d`, **ray etkin** `#7a2840`, **bordo açık** `#f7ecef`.

### Neutral

- **Zemin** `#f3f4f6` (soğuk açık gri; krem değil), **yüzey** `#ffffff`, **gömük** `#eceef1`.
- **Mürekkep** `#17181c`, **ikincil** `#474b54`, **üçüncül** `#646973`.
- **Çizgi** `#d9dce1` (ayırıcı, metin değil), **güçlü çizgi** `#80858f` (denetim kenarı), **ızgara** `#e3e5e9`.

### Durum

Tehlike `#b3261e` / `#fcedec`, uyarı `#8a5300` / `#fbf1e0`, başarı `#1e6b3a` / `#e8f3ec`. Durum rengi her zaman ikon ve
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
| mürekkep | gömük `#eceef1` | 15,26 | rozet harfleri |
| ikincil `#474b54` | yüzey / zemin | 8,74 / 7,94 | ikincil metin |
| üçüncül `#646973` | yüzey / zemin / gömük | 5,51 / 5,01 / 4,74 | ipucu, alan adı, yer tutucu |
| güçlü çizgi `#80858f` | yüzey / zemin / gömük | 3,70 / 3,37 / 3,19 | giriş kenarı (UI ≥3) |
| bordo `#7b1e34` | yüzey / zemin | 10,11 / 9,19 | bağlantı, ray etkin öğe yazısı |
| bordo | bordo açık `#f7ecef` | 8,76 | seçili satır |
| mürekkep | bordo açık | 15,37 | seçili satır metni |
| beyaz | bordo | 10,11 | birincil düğme |
| beyaz | bordo üstü `#6a1a2d` | 11,68 | birincil düğme (üstünde) |
| beyaz | bordo derin `#5a1427` | 13,43 | ray, ray odak halkası |
| ray ikincil `#e8c6d0` | bordo derin | 8,58 | ray etiketleri |
| ray ikincil | ray etkin `#7a2840` | 6,09 | (üstüne gelince yazı beyaza döner: 9,52) |
| tehlike `#b3261e` | yüzey / açık tonu | 6,54 / 5,75 | hata metni |
| mürekkep | tehlike açık `#fcedec` | 15,60 | uyarı kutusu metni |
| uyarı `#8a5300` | yüzey / açık tonu | 6,33 / 5,65 | uyarı metni |
| başarı `#1e6b3a` | yüzey / açık tonu | 6,52 / 5,73 | başarı metni |
| beyaz | mürekkep | 17,74 | bildirim metni |
| `#9fd8b2` | mürekkep | 10,93 | başarı bildirimi ikonu |
| beyaz | tehlike | 6,54 | hata bildirimi |
| dept-1…8 | beyaz | 6,07 · 6,44 · 7,77 · 7,59 · 6,17 · 6,26 · 6,20 · 6,56 | departman adı/şerit |
| dept-1…8 | kendi açık tonu | 5,17 · 5,46 · 6,57 · 6,35 · 5,23 · 5,36 · 5,30 · 5,60 | rozet, etiket |
| mürekkep | dept açık tonları | 14,85–15,18 | açık ton üzerinde metin |
| dept-1…8 | zemin | 5,51–7,06 | şerit/işaret (≥3) |

### Named Rules

- **Bordo iş görür.** Bordo yalnız kabuk, birincil eylem, seçim ve odakta. Bir ekranda birden çok birincil düğme yok.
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
| Antet alan adı | 11 px | 520 | 88% | 1,2 | — |

Ölçek: 12 · 13 · 15 · 17 · 20 · 24 · 30 · 38 · 48 (`--fs-xs` … `--fs-5xl`). Gövde ölçüsü en çok 68ch (`--measure`).

### Named Rules

- **Büyük harf etiket yok.** Etiketler cümle düzeninde, darlık (wdth 88) ve ağırlıkla ayrışır.
- **Başlık üstü küçük etiket (eyebrow) yok.** Başlık kendi ağırlığıyla durur.

## Layout

- Kabuk ızgarası: `88px | 1fr` sütun, `56px | 1fr` satır. Ray yapışkan, tam yükseklik; antet yapışkan.
- İçerik: `--s-6` iç boşluk, en çok 90rem; şema tuvali tam genişlik.
- Boşluk ölçeği 4 px tabanlı: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. Başlığın üstü altından geniş.
- **Tablet (≤1024):** antet ipucu gizlenir; ray aynı kalır (88 px; tablet genişliğinde tam kullanım).
- **Telefon (≤720, yalnız okuma):** ray üstte yatay kaydırılan şerit olur; antet altında; içerik tek sütun.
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
yuvarlak. Ray etkin öğesi sol köşeleri yuvarlak, sağda içbükey kavislerle sayfa zeminine bağlanır (sekme).
Giriş sayfasındaki pafta çerçevesi 1 px mürekkep, 2 px köşe.

## Components

### Buttons

Birincil: bordo dolgu, beyaz yazı, 40 px (büyük 48 px). İkincil: beyaz, güçlü çizgi kenar. Basınca 1 px iner.
Devre dışı %55 opaklık. Metin eylemi söyler ("Microsoft ile giriş", "E-postayla giriş"); oka (→) yer yok.

### Inputs / Fields

40 px, beyaz, güçlü çizgi kenar; üstüne gelince ikincil; odakta bordo kenar + 3 px bordo hale. Hata: tehlike kenarı,
alan altında `role=alert` ileti, `aria-invalid`. Etiket alanın üstünde, ipucu `aria-describedby` ile bağlı.

### Navigation (ray)

Bordo derin zemin, ikon (22 px) üstte, etiket altta. Ana grup: Şema, Liste, Hastaneler, Dağıtım, Senaryolar.
"Yönetim" grubu: Kullanıcılar, Parametreler, İçe aktar, Denetim — **iki role de görünür** (kullanıcı her şeyi salt
okunur görür; yazma denetimleri ekranlarda gizlenir). Etkin öğe zemine kesilir (`aria-current=page`). Altta baş harf
rozeti ve "Çıkış yap". Odak halkası rayda beyaz, etkin öğede bordo.

### Başlık bloğu (senaryo çubuğu) — imza bileşeni

`TitleCell` (küçük alan adı + kalın değer). Varsayılan içerik: "Çalışma bağlamı / ■ Canlı yapı" + ipucu; sağda
"Oturum / Yönetici" ya da "Kullanıcı · Salt okunur" hücresi. Ekranlar `<ScenarioBar>…</ScenarioBar>` ile kendi
içeriklerini yuvaya koyar (portal); ayrılınca varsayılan geri gelir. Bağlam işareti: canlı = mürekkep kare,
senaryo = bordo kare (`.context-mark--scenario`).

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

### Toast

Sağ altta, en çok 4; mürekkep zemin (hata: tehlike zemin). Süre: bilgi 5 s, başarı 4 s, hata 9 s; üzerine gelince
durur. Duyuru sürekli var olan `aria-live` bölgelerinden (hata `assertive`, diğerleri `polite`).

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

`--focus-ring`: 2 px yüzey + 2 px bordo (`box-shadow`, yalnız `:focus-visible`). Koyu zeminde (ray)
`inset 0 0 0 2px #fff`; bildirimde beyaz. Bordo yüzeye karşı 10,11:1 (UI ≥3:1).

## Tarayıcı yüzeyleri

Seçim bordo zemin + beyaz; imleç bordo; ince kaydırma çubuğu (`#b9bdc4`); bağlantı alt çizgisi 0,18em ofset;
`color-scheme: light`; tema rengi bordo derin.

## Do's and Don'ts

### Do:

- Tüm metni `t()` ile `web/src/i18n/tr.ts`'ten al; sunucu hata kodunu `errorMessage(code)` ile Türkçeye çevir.
- Parayı `fmt.money` / `fmt.moneyCompact` (kuruş tamsayı), eforu `fmt.pct` (baz puan) ile yaz; yıllık maliyete
  "Yıllık maliyet (12 ay)" etiketi.
- Departmanı `.tone-N` ile tanıt; rengin yanında adı yaz.
- Yeni ekranın bağlamını başlık bloğuna koy (`<ScenarioBar>`).

### Don't:

- Fotoğraf, stok görsel, insan illüstrasyonu ya da üretilmiş portre kullanma (kişi = baş harf rozeti).
- Mor gradyan, kart ızgarası SaaS kalıbı, emoji ya da Unicode simge ikon kullanma (ikonlar `Icon.tsx`, 1,6 px çizgi).
- Satır içi `<script>`/`<style>` ya da CDN ekleme (CSP: yalnız 'self'); stil dosyada, dinamik değer CSSOM ile.
- Büyük harf etiket, başlık üstü etiket, 01/02/03 numaralandırma, gradyan metin, renkli kalın sol kenar kullanma.
- Maaş/maliyet değerini URL'ye, localStorage/sessionStorage/IndexedDB'ye, `console`'a ya da hata iletisine yazma.
