# Product

<!-- impeccable:product-schema 1 -->

> Kaynak: `docs/superpowers/specs/2026-12-07-organizasyon-semasi-design.md` (kullanıcı onaylı tasarım belgesi) ve proje
> `CLAUDE.md`. Görüşme yapılamadı (Task 9 alt ajanı, soru aracı yok); aşağıdaki her şey bu iki belgeden çıkarıldı.
> "(çıkarım)" ile işaretli satırlar belgede açıkça yazmayan, yorumlanmış bilgilerdir.

## Platform

web

## Users

- **Yönetici (admin):** hastane grubunun üst yönetimi / İK-finans sorumlusu. Kadroyu, kim kime bağlı olduğunu ve
  kuruma maliyetini tek yerden görür; değişiklikleri senaryoda dener, karşılaştırır, onaylar.
- **Kullanıcı (user):** her şeyi görür (maaş dahil), hiçbir şeyi değiştiremez.
- Kullanım yeri: masaüstü ve tablet; telefonda yalnız okuma düzeyi (çıkarım: toplantıda ekrana yansıtılarak da bakılır).

## Product Purpose

Bir hastane grubunda departman → birim → personel yapısını, raporlama çizgilerini, hastane kadrolarını, efor
dağılımını ve işveren maliyetini göstermek; asıl soru "bir değişiklik olursa maliyet nasıl değişir?" sorusuna
senaryo + karşılaştırma + onay akışıyla yanıt vermek. Başarı: yönetici bir taşıma/artış kararının maliyet etkisini
dakikalar içinde, güvenilir sayılarla görür.

## Positioning

Kendi şema bileşeni (hazır org-chart kalıbı değil): sürükle-bırakla senaryo kurulur, tüm toplamlar anında ve doğru
(net → işveren maliyeti, ay ay kümülatif vergi) yeniden hesaplanır; canlı yapı ancak onayla değişir.

## Operating Context

- Veri Excel içe aktarma ile gelir; Excel'e dışa aktarılır.
- Giriş Microsoft Entra ID ile (kurumun Microsoft hesabı).
- Ekranlar: Şema (ilk ekran), Liste, Hastaneler, Dağıtım, Senaryolar (+ karşılaştır), Yönetim (kullanıcılar,
  parametreler, içe aktarma, denetim).

## Capabilities and Constraints

- Arayüz yalnız Türkçe; tüm metin tek sözlükten (`web/src/i18n/tr.ts`).
- Para kuruş tamsayı, gösterim `tr-TR` TRY; efor baz puan; yıllık maliyet her zaman 12 ay.
- Maaş/maliyet değeri URL'ye, log'a, tarayıcı deposuna yazılmaz.
- Sunucu CSP: yalnız 'self' betik/stil; satır içi `<script>`/`<style>` yok, CDN yok; yazı tipleri kendi barındırılır.
- Ölçek: 5–10 kişiden ~500 kişiye kadar akıcı.

## Brand Commitments

- Referans ton: açık zemin, koyu mürekkep, bordo vurgu, büyük kalın başlıklar, ferah boşluk, sakin kurumsal ton
  (spec §10). Referans sitenin logosu, marka adı ve fotoğrafları alınmaz.
- Anti-hedefler (spec §4): hazır şablon görünümü, mor gradyan, kart-ızgara SaaS kalıbı, emoji ikonlar.

## Evidence on Hand

- Sentetik örnek veri (4 hastane, 8 departman, ~200 kişi; küçük örnek ~8 kişi). Fotoğraf yok.
- Kişi görseli yok: yalnız baş harf rozeti. Mila dışında yapay zekâ ile üretilmiş kadın görseli asla yok; stok
  fotoğraf, insan illüstrasyonu ya da üretilmiş portre de kullanılmaz (giriş sayfası dahil).

## Product Principles

1. Sayı güveni önce: maliyet her zaman doğru, birimli ve etiketli ("Yıllık maliyet (12 ay)").
2. Canlı ile senaryo hiç karışmaz; kullanıcı hangi bağlamda olduğunu her an görür.
3. Hareket anlam taşır: yeniden düzen, sürükle-bırak ve değişen rakamlar akarak gösterilir; azaltılmış harekette kısalır.
4. Okuma herkese açık, yazma yalnız admin'e: salt okunur kullanıcı eksik ekran görmez, yalnız yazma denetimlerini görmez.

## Accessibility & Inclusion

WCAG 2.2 AA; klavye ile sürükle-bırak, ekran okuyucu duyuruları; `prefers-reduced-motion` desteği.
