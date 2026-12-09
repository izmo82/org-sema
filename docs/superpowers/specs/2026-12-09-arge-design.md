# Kişi başına ARGE süresi: kısa tasarım

Tarih: 2026-12-09. Boyut: küçük değişiklik (kısa tasarım, denetçi okuması yok).

## Amaç ve neden
Kullanıcı, kişilerin ARGE'ye harcadığı zamanı görmek ve CEO'ya "BT kadrosunun ne kadarı ARGE'ye gidiyor" sorusunun cevabını
tek cümleyle verebilmek istiyor (kullanıcı: "CEO'ya ARGE payı").

## Hedefler
- Her kişiye bir "ARGE süresi %" girilebilir (yönetici).
- ARGE maliyeti = kişinin yıllık maliyeti × ARGE oranı; kişi, birim, departman, kadro hastanesi ve toplamda görünür.
- ARGE kişi-yıl (FTE) = ARGE oranlarının toplamı (ör. 3 kişi × %40 = 1,2 kişi-yıl).
- Hastane kırılımı: kişinin ARGE maliyeti, kişinin hastane eforu oranlarıyla bölünür ("hangi hastaneye hizmet eden ARGE").
- CEO cümlesi: "BT kadrosunun %X'i (Y kişi-yıl, Z ₺) ARGE'ye gidiyor." Hastane özetinin başında; bütçe panosunda da kullanılacak.

## Hedef olmayanlar / karşı hedefler
- Hastane efor dağılımı, Dağıtım ekranı ve hastane maliyetleri **değişmez** (kullanıcı kararı: "Ayrı oran" modeli).
  ARGE oranı eforun bir parçası değildir; efor toplamı yine %100'dür.
- ARGE için ayrı proje/zaman çizelgesi yok.
- ARGE oranı girilmemiş kişi %0 sayılır; eski ekranlarda hiçbir değer değişmez (sıfır gerileme).

## Yaklaşımlar (seçilen: 1)
1. **Ayrı oran (seçildi):** kişiye bağımsız ARGE yüzdesi; mevcut maliyetler aynı kalır, ARGE yalnız bir "pay" göstergesi.
2. ARGE'yi efor içinde sanal bir "hastane" yapmak: hastane maliyetlerini ve Dağıtımı değiştirir; reddedildi.
3. Departman/birim düzeyinde tek oran: kişi farkını kaybeder; reddedildi.

## Kararlar
- Veri: `people.rd_bp integer not null default 0 check (rd_bp between 0 and 10000)` (yeni göç `012_people_rd.sql`);
  alan modeli `Person.rdBp: number` (baz puan, %100 = 10000). Zod: tamsayı 0..10000.
- Düzenleme: `PersonEditDialog` içine "ARGE süresi (%)" alanı (yüzde girilir, bp saklanır, 0–100, ondalık bir hane);
  canlı düzenleme `PATCH /api/people/:id` ile (admin + CSRF + Zod + denetim; denetim önce/sonra alanlarına `rdBp` eklenir).
  Yeni kişi ekleme formunda da alan var, varsayılan 0.
- Senaryolar: kişi anlık görüntüsü `rdBp` taşır (OrgState içinde); yeni senaryo işlemi eklenmez (gerekmiyor).
  Eski senaryo kayıtlarında alan yoksa 0 sayılır.
- Excel: Personel sayfasına **isteğe bağlı** "ARGE %" sütunu. Şablon ve dışa aktarma bu sütunu içerir; sütunu olmayan eski
  dosyalar hata vermeden yüklenir ve var olan kişilerin ARGE değeri korunur. Değer biçimi efor yüzdesiyle aynı ayrıştırıcıdan.
- Gösterim:
  - Liste: "ARGE %" ve "ARGE maliyeti" sütunları (sıralanabilir; sütun seçicide, varsayılan görünür).
  - Kişi bilgi kartı (HoverCard) ve kişi paneli: "ARGE: %40 · 1,2 M ₺/yıl" satırı; %0 ise satır gösterilmez.
  - Departman ve birim toplamları (şema kartları, liste grup satırları): ARGE kişi-yıl ve ARGE maliyeti.
  - Hastane özeti: her hastane için "ARGE payı" sütunu (efora göre bölünmüş ARGE maliyeti) ve sayfa başında CEO cümlesi.
  - Ücret/maliyet görme kuralları ARGE maliyetine de aynen uygulanır (maliyet göstermeyen yerde ARGE maliyeti de yok).
- Hesap: `packages/domain` `summarize` çıktısına `rdBp` toplamı ve `rdAnnual` eklenir; para bölmeleri mevcut
  `splitByBp` ile (kuruş, tam toplanır). Yüzde ve kişi-yıl gösterimi tr-TR biçiminde.
- Metinler yalnız `web/src/i18n/tr.ts`.

## Kurucuya kalanlar
- Liste sütun sırası, kartlardaki satırın tam yerleşimi, CEO cümlesinin görsel biçimi.
- `summarize` iç yapısı.

## Doğrulama
- Birim testleri: rdBp şeması, summarize ARGE toplamları (kuruş tam toplanır), Excel isteğe bağlı sütun (var/yok/hatalı).
- API: PATCH rdBp (admin geçer, user 403, sınır dışı 400, denetim kaydı).
- e2e: yönetici bir kişiye %40 girer → liste, kart, departman toplamı, hastane özeti ve CEO cümlesi güncellenir; user rolü
  alanı göremez/düzenleyemez ama değerleri görür.
- Sıfır gerileme: eski testler değişmeden geçer; ARGE'si %0 olan veride tüm ekranlar önceki değerleri gösterir.
