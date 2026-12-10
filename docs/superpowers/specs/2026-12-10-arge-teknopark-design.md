# ARGE payı Teknopark'ta, ARGE ve efor girişi, hastane sırası (tasarım)

Tarih: 2026-12-10. Kullanıcı istekleri (aynen): "Hastane kadrolarında kişinin satır menüsüne arge süresi girişi ekle,
Arge payını hastanelere dağıtma teknoparkta kalsın, listede kişi eforları editlenebilsin, hastaneler ekranında teknoparkı
KUH - BAH arasına al, bu ekranda hastaneler sürükle bırakla yer değiştirebilsin. Hastane özetinde kişi ve hastane
yüzdelerindeki kişi detayına ARGE'yi de ekle." Onaylanan örnek: yıllık 1 Mn ₺, ARGE %40, efor %50 AH / %50 KUH →
400 B ₺ Teknopark, 300 B ₺ AH, 300 B ₺ KUH ("Evet, Teknopark'a").

## Neden

CEO sunumunda hastane başına BT maliyeti sorulduğunda ARGE'ye giden zaman hastanelere yük olarak görünmemeli; o pay
Teknopark'ın (ARGE şirketi) maliyetidir. ARGE ve efor bilgisi kolay girilebilmeli (kullanıcı ARGE alanını bulamadı).

## Kararlar

1. **ARGE hastanesi.** Hastaneye yeni işaret `isRd` ("ARGE maliyeti bu hastaneye yazılır"). En çok bir hastanede açık
   (birini açmak diğerini kapatır). Hastane düzeltme penceresinde dağıtıcı işaretinin yanında. Hiçbirinde açık değilse
   eski davranış sürer (ARGE payı efora göre bölünür). Geliştirme verisinde Teknopark'ta açılır (arayüzden, yürüyüşte).
2. **Maliyet bölme kuralı (tek yer: `effortSplit`).** ARGE hastanesi varsa ve kişinin `rdBp > 0` ise:
   ARGE tutarı = `rdAnnualOf(yıllık, rdBp)` ARGE hastanesine; kalan (yıllık − ARGE tutarı) efor paylarıyla bölünür
   (en büyük kalan, mevcut sıra). Efor ARGE hastanesini de içeriyorsa iki parça aynı hastanede toplanır. Parçaların
   toplamı her zaman tam yıllık tutar. Bu kural Hastane özeti matrisi, Hastaneler sütun başlıkları, Dağıtım, Bütçe
   (hastane bazlı personel), sıfırlanan maliyet satırı ve efor tablosu için aynı anda geçerli olur.
   "ARGE payı" satırı/rakamı: tamamı ARGE hastanesinde görünür. Efor yüzdeleri değişmez (kişinin ARGE dışı zamanının
   dağılımıdır, toplam %100 kalır).
3. **Dağıtım.** Kaynak hastane kadrosundaki kişinin ARGE parçası, hedef ARGE hastanesi olan satıra gider (kaynak ARGE
   hastanesiyse `retained`). "Dağıtılamayan" yalnız ARGE dışı kalan tutar için geçerlidir.
4. **ARGE girişi, Hastane kadroları satır menüsü.** Yöneticiye "ARGE süresi…" girişi; küçük pencere, alan "ARGE süresi
   (%)", kişi düzenleme penceresiyle aynı doğrulama (0–100, en çok bir ondalık). Canlıda: hemen yazılır
   (`PATCH /api/people/:id { rdBp }`); canlıda satır menüsü bugün yok, yöneticiye yalnız bu girişle görünür. Senaryo
   taslağında: yeni senaryo işlemi `setRd` eklenir, onayda canlıya geçer. Kullanıcı rolü giriş görmez.
5. **Liste'de efor düzenleme.** Yönetici kişi satırında "Efor" düğmesi → mevcut efor düzenleyici (kaydırıcı, yüzde,
   Eşit böl, toplam %100 değilse Kaydet kapalı). Canlıda: `PATCH /api/people/:id { effort }` (hemen yazılır; toplam
   10000 bp, hastaneler var olmalı, sunucuda da denetlenir). Senaryo taslağında: `setEffort` işlemi. Kişi düzenleme
   penceresindeki "Ücret, efor, birim ve yönetici değişiklikleri senaryoda denenir" metni "efor"suz güncellenir.
6. **Hastane sırası.** Hastaneler ekranında yönetici, sütun başlığındaki tutamaçtan sürükleyip bırakarak sütunların
   yerini değiştirir; klavye/dokunma için sütun menüsünde "Sola taşı" / "Sağa taşı". Sıra herkes için kaydedilir
   (`PUT /api/hospitals/order { ids }`, tek transaction, denetim kaydı `hospital.reorder`) ve bütün ekranlarda aynıdır.
   Canlıda da senaryoda da çalışır (hastane ana verisi, dağıtıcı işareti gibi). Kullanıcı rolü sürükleyemez.
   Geliştirme verisinde Teknopark KUH ile BAH arasına alınır (arayüzden, yürüyüşte).
7. **Hastane özeti kişi detayı.** Kişi × hastane tablosunda (efor tablosu) her kişi için "ARGE" sütunu: ARGE süresi
   (ör. "%40"); ARGE'si 0 olanda boş. ARGE hastanesi sütununda o kişinin ARGE tutarı görünür (kural 2'den).

## Hedef dışı

ARGE hastanesinin otomatik seçilmesi (koda gömülü "Teknopark" kodu yok); toplu Excel uygulaması (kullanıcı dosyayı
verince ayrı iş); Şema/Liste'de rozet.

## Kısıtlar

CLAUDE.md'nin tamamı: yalnız Türkçe metin `tr.ts`'ten, para kuruş tamsayı, efor bp, her yazma ucu oturum + admin + CSRF
+ Zod + denetim, maaş/maliyet log/URL/hata/yerel depoya yazılmaz, `Cache-Control: no-store`, yay animasyonu
reduced-motion'da ≤120 ms. Sıfır gerileme: mevcut her işlev kalır; değişen eski test nedeniyle yazılır (ör. `arge.spec.ts`
3. test "ARGE girişi hastane hücrelerini değiştirmez" artık kural 2 gereği değişir).

## Yaklaşımlar

- **Seçilen:** kuralı tek fonksiyonda (`effortSplit`) uygulamak; bütün ekranlar aynı sayıyı görür.
- Reddedilen: ARGE'yi ayrı bir "sanal efor" olarak efor listesine eklemek (efor %100 kuralını ve Excel biçimini bozar).
- Reddedilen: yalnız Hastane özeti ekranında göstermek (Dağıtım ve Bütçe farklı sayı verirdi).
