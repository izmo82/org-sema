# Senaryoda "Maliyeti sıfırla" (çıkış) — tasarım

Kullanıcı isteği (2026-12-10): "personel kadrolarında kişilerin yanına maliyeti sıfırla diye bir check box koy, bu kişinin bu
senaryoda işten çıkarılacağı anlamına geliyor, hastane özetlerinde sıfırlanan maliyet şeklinde görünsün".

## Kullanıcı kararları
- Kutu iki yerde: Hastane özeti "Kişi ve hastane yüzdeleri" tablosu ve Hastane kadroları kartları.
- Senaryo onaylanınca kişi canlıda **çıkış yapmış sayılır** (bugünkü "kişiyi çıkar" ile aynı sonuç).
- Hastane özetinde matrisin altında ayrı **"Sıfırlanan maliyet"** satırı; kişinin maliyeti hastane yüzdelerine (efor) göre
  bölünür; toplamlar sıfırlananı içermez.

## Yaklaşım (seçilen tek makul yol)
Yeni senaryo işlemi `setCostZero { personId, on: boolean }`. Kişi senaryoda görünür kalır (aktif), maliyeti 0 sayılır,
düşen tutar ayrı izlenir. Elenenler: mevcut `removePerson` kişiyi gizler (sıfırlanan tutar gösterilemez); `setPay 0` özgün
tutarı kaybeder ve onayda çıkış olmaz.

## Davranış
- Yalnız açık senaryoda yönetici kutuyu değiştirir; işaretli kişide "Çıkış (senaryo)" rozeti. Kullanıcı rozeti görür,
  kutu yok/salt okunur. Canlı görünümde kutu yok.
- Maliyet tek yerden (`@os/domain` maliyet hesabı): senaryodaki bütün toplamlar (Şema, Liste, Hastane özeti, Hastane
  kadroları, Karşılaştır) sıfırlanan kişiyi 0 sayar; ARGE payı da 0.
- Hastane özeti: "Sıfırlanan maliyet" satırı, hastane başına `effortSplit` ile; toplam hücresi de var.
- Değişiklik listesi: "{ad}: maliyet sıfırlandı (çıkış)"; geri alınabilir (işaret kaldırılınca ya da işlem silinince).
- Onay: son durumda `costZeroed` olan her kişi canlıda `removePerson` ile aynı biçimde çıkar (aktif değil, yönetici/birim
  başı bağları aynı kuralla), onayın tek transaction'ı içinde.
- Kapsam dışı: kıdem/ihbar gibi çıkış maliyeti; Bütçe ekranının Personel kutusu (canlı kadroyu kullanır).

## Kısıtlar
Sıfır gerileme (önce/sonra envanter), yalnız Türkçe metin `tr.ts`, maaş/maliyet log/URL/storage'a yazılmaz, yazma uçları
oturum + admin + CSRF + Zod + denetim, eski testler değişmez (değişirse nedeni yazılır).
