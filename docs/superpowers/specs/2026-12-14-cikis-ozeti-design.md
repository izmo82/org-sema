# Çıkışı planlananlar özeti (2026-12-14)

## İstek

Kullanıcı: "çıkışı planlanan çalışanlar için de bir özet sayfası yap resimli olarak göster kişileri".

Kararlar (kullanıcı):
- Kapsam: **bütün açık taslak senaryolar** tek sayfada; her kişinin hangi senaryo(lar)da çıktığı yazar; tek senaryoya
  daraltılabilir.
- Çıkış = yalnız **"Maliyeti sıfırla (çıkış)"** ile işaretlenen kişi (`costZeroed`). "Kişiyi kaldır" sayılmaz.

## Yaklaşımlar

1. **İstemcide, taslak ayrıntılarından (seçildi).** Senaryolar ekranının yaptığı gibi her taslağın ayrıntısı
   (`/api/scenarios/:id`) çekilir, canlıya uygulanır (`scenarioSide`), sonuçta `costZeroed` olan etkin kişiler toplanır.
   Yeni sunucu ucu yok; departman yetkisi kendiliğinden geçerli (sınırlı kullanıcıya sunucu süzülmüş senaryo gönderir);
   maliyet hesabı diğer ekranlarla aynı yerden.
2. Sunucuda yeni uç (`/api/exits`): tek istek, ama işlemlerin uygulanması ve maliyet sunucuda ikinci kez yazılır; yetki
   süzmesi de. Bu ölçekte (birkaç taslak) gereksiz.
3. Senaryo seçicisine bağlı tek senaryo ekranı: kullanıcı "bütün taslaklar" dedi; elendi.

## Tasarım

- Adres `/cikislar`, rayda "Çıkışlar" (Senaryolar'ın altında), iki rol, departman yetkisinde de görünür. Salt okunur.
- Üstte özet: çıkışı planlanan kişi sayısı, yıllık maliyetleri (12 ay), kaç taslakta; kadro hastanesine göre dağılım
  (kişi + tutar); "Bütün taslaklar"da senaryo başına satır (ad · kişi · tutar), satıra basınca o senaryoya daralır.
- Süzgeç: "Senaryo" seçimi: "Bütün taslaklar" + çıkışı olan her taslak.
- Kişiler departman gruplarında (departman etiketi + kişi sayısı + grup tutarı), ad sırasıyla; her kart: fotoğraf
  (yoksa baş harf rozeti, departman rengi), ad soyad, görev, birim (yoksa "Doğrudan departmana bağlı"), kadro hastanesi,
  yıllık maliyet; bütün taslaklarda hangi senaryo(lar)da çıktığı, her biri o senaryoyu Hastaneler'de açan bağlantı.
- Tutar: "Bütün taslaklar"da kişinin **bugünkü** (canlı, artışsız) yıllık maliyeti; aynı kişi iki taslakta olsa da bir
  kez sayılır. Tek senaryoda o senaryonun parametre yılı ve ücret artışıyla (Hastaneler'deki "Sıfırlanan maliyet" ile
  aynı). Senaryoda eklenip çıkışı işaretlenen (canlıda olmayan) kişide senaryodaki tutar. Parametre yoksa "—".
- Boş durum: çıkış yoksa açıklama ve nasıl işaretleneceği.
- Gizlilik: tutar yalnız ekranda; URL'de yalnız senaryo kimliği (diğer ekranlardaki gibi).

## Kapsam dışı

Excel dışa aktarma, yazma işlemi (işaretleme Hastaneler/Hastane özeti'nde kalır).
