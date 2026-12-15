# Çıkış özetinde yasal haklar ve maliyet–fayda (2026-12-15)

## İstek

Kullanıcı: "çıkış özeti ekranında, çıkış sırasında personele ödenmesi gereken hukuki hakları da gösteren bir özet veri
koy, bu hakları iş hukukundan bul al ve uygula, parametrik yap yine doğrulanmasını bekle, çıkış özetinde yine kaç kişi
çıktığı maliyet faydasını ve ödenmesi gerekecek toplam tutarları ayrı bir tabloda özetle".

Onaylanan öneri (kullanıcı, 2026-12-15, "evet önerdiğin yolla devam et"):
- İşe giriş tarihi kişi kaydından; yoksa kişi "hesaplanamadı", toplamın yanında "eksik" uyarısı (yanlış toplam yok).
- Çıkış tarihi ekranın üstünde tek seçici, varsayılan bugün (İstanbul).
- Kullanılmamış izin: o yılın yasal hakkının tamamı kullanılmamış varsayılır; varsayım parametrede (çarpan, 1 = tam).
- Planlanan çıkışlar işveren feshi sayılır: kıdem + ihbar + izin ücreti ödenir.
- Ücret: brüt ücret (yan haklar eklenmeden, "giydirilmiş" değil).

## Hukuki kurallar (parametreli; doğrulanana dek ekranda uyarı)

| Hak | Dayanak | Kural (parametre adı) |
|---|---|---|
| Kıdem tazminatı | 1475 s. Kanun m.14 | En az `severanceMinYears` (1) tam yıl; her yıl için `severanceDaysPerYear` (30) günlük brüt; artan gün oranlı (365'e bölünür); aylık esas ücret, çıkış tarihindeki `severanceCeilings` tavanıyla sınırlı. |
| İhbar tazminatı | 4857 s. İK m.17 | Hizmet tam ay sayısına göre `noticeTiers` (≥0 ay 2 hf, ≥6 ay 4 hf, ≥18 ay 6 hf, ≥36 ay 8 hf); hafta × 7 günlük brüt. |
| Kullanılmamış yıllık izin ücreti | 4857 s. İK m.53, m.59 | Tam yıl sayısına göre `leaveTiers` (≥1 yıl 14 gün, ≥6 yıl 20 gün, ≥15 yıl 26 gün) × `unusedLeaveYears` (1); gün × günlük brüt. |

Günlük brüt = aylık brüt / 30. Tutarlar brüt (işverenin ödeyeceği); kıdemden yalnız damga vergisi, ihbar ve izinden
gelir + damga vergisi (izinden ayrıca SGK) işçiden kesilir; bu ekran net tutar ve izin ücretinin işveren SGK payını
göstermez (ekranda not). Yaş kuralı (18 altı / 50 üstü en az 20 gün) doğum tarihi tutulmadığından uygulanmaz (not).

2026 değerleri: kıdem tavanı 01.01–30.06: 64.948,77 ₺; 01.07–31.12: 73.729,87 ₺ (Hazine ve Maliye Bakanlığı genelgesi;
kaynaklar parametre notunda). `verified: false` ile gelir; yönetici doğrulayınca uyarı kalkar.

## Yaklaşımlar

1. **Ayrı tablo `exit_params` (yıl başına) + ayrı yönetim ekranı (seçildi).** Bordro parametre şemasına, formuna ve
   kayıt yoluna dokunulmaz (sıfır gerileme); kendi "Doğrulandı" anahtarı, sürümü (409), denetim kaydı var.
2. Bordro parametrelerinin içine `exit` bloğu: tek ekran ama bordro formunun kayıtta bloğu düşürmesi, eski satırların
   şeması ve tek "Doğrulandı" anahtarının iki ayrı şeyi kapsaması riskli. Elendi.
3. Kodda sabit kurallar: "parametrik yap" isteğine ve CLAUDE.md'ye aykırı. Elendi.

## Tasarım

- Hesap: `packages/cost/src/exitPay.ts` saf fonksiyon `exitEntitlements(input, params)`; tamsayı kuruş, yarım yukarı.
  Hizmet: giriş tarihinden çıkış tarihine; tam yıl = yıldönümü sayısı, artan gün son yıldönümünden; tam ay benzer.
- Ücret: kişinin çıkış ayındaki brüt ücreti, çıkış yılının (yoksa önceki en son) bordro parametresiyle (`annualCost`
  ay satırı); seçili senaryoda o senaryonun artışıyla. Ücret tipi "doğrudan maliyet" ise brüt bilinemez → hesaplanamadı.
- Hesaplanamama nedenleri: işe giriş tarihi yok · giriş tarihi çıkıştan sonra · ücret tipi doğrudan maliyet · bordro
  parametresi yok · çıkış hakları parametresi yok (o yıl).
- Ekran `/cikislar` (mevcut her şey yerinde kalır):
  - Üstte "Çıkış tarihi" seçici (varsayılan bugün) ve çıkış hakları parametresi doğrulanmamışsa uyarı bandı.
  - Yeni "Maliyet–fayda özeti" tablosu: çıkan kişi · yıllık maliyet tasarrufu (12 ay) · kıdem · ihbar · izin ücreti ·
    ödenecek toplam (brüt) · ilk yıl net fayda (tasarruf − ödeme) · geri dönüş süresi (ay). Hesaplanamayan kişi varsa
    "N kişi hesaplanamadı; toplamlara dahil değil" uyarısı ve bu kişilerin nedenleriyle listesi.
  - Yeni "Yasal haklar" kutusu: üç hakkın kuralı ve dayanağı (parametreden okunur).
  - Her kişi kartında: kıdem / ihbar / izin / toplam ödeme, ya da "Hesaplanamadı: <neden>".
- Parametre ekranı `/yonetim/cikis-haklari` (rayda Parametreler'in altında): iki rol açar, yönetici düzenler; yıl
  seçimi, yeni yıl, tavan dönemleri (başlangıç tarihi + tutar), ihbar ve izin basamakları, kıdem gün/yıl ve en az yıl,
  izin çarpanı, Doğrulandı, kaynak notu. Kayıt PUT `/api/exit-params/:yıl` (admin + CSRF + Zod + denetim + sürüm).
- Migration 018: tablo + 2026 satırı (doğrulanmamış). Seed aynı değeri yazar. Eski yedek geri yüklenirse (tabloyu
  içermez) mevcut çıkış parametreleri silinmez.
- Gizlilik: tutar yalnız ekranda; çıkış tarihi URL'ye yazılmaz (bellekte).

## Kapsam dışı

Giriş tarihlerinin toplu yüklenmesi (Excel), net (vergiler sonrası) tutar, işveren SGK'sı, giydirilmiş ücret, kişi
başına farklı fesih türü veya izin günü.
