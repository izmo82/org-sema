# Bütçe: uygulama sırasında senin yerine verdiğim kararlar

Plan ve senin kararların bir konuda sessiz kaldığında ya da çeliştiğinde verdiğim kararlar. Her birinde "yanlışsa
bedeli" var; değiştirmek istediğini söylemen yeterli.

## Tutar ve Excel okuma
1. Kurla hesaplanan tutar için kur yoksa sessizce 0 TL yazılmaz, yükleme "kur yok" hatası verir. Yanlışsa: kur girilmemiş
   para biriminde yükleme durur (0 TL ile geçmez).
2. Metin olarak yazılmış sayılar yalnız Türkçe biçimde okunur (1.234,5). "12.5" gibi İngilizce yazım uyarı verir ve 0
   sayılır. Yanlışsa: o hücreler uyarı listesinde görünür.
3. Formülün sonucu yoksa fiyat/adet 0 sayılır ve satır "uyarılar"a düşer (atlanmaz).
4. Tutar düşünce (elle karar ya da yeni yükleme) tutar türündeki tasarruf hedefi yeni yıllık tutara kısılır; tutar 0 ise
   hedef silinir. Yanlışsa: hedefin kısıldığını kalem panelinde görürsün.

## Yeniden yükleme ve eşleşme
5. Aynı adlı iki aday aynı uzaklıktaysa soru sorulur, rastgele seçilmez. Birebir aynı (ikiz) satırlar ise dosya sırasıyla
   sorusuz eşlenir; kur değişse de. Yanlışsa: ikizlerden birindeki düzenleme ilk yüklemede diğerine geçebilir (tutarlar aynı).
6. Kalemin açıklayıcı alanları (tip, alt birim vb.) değişmişse kalem "değişen" sayılır.
7. Kaynak imzası fiyat, adet ve para biriminden oluşur; kur dahil değil (senin kararın). Kur değişince Excel/elle
   kararların korunur; elle tutar yeni kurla yeniden hesaplanır.
8. Daha önce cevapladığın hastane eşlemeleri ve adından tahmin edilen hastaneler soru sormadan eşlenir; önizlemede
   "Otomatik eşlenen sayfalar" / "Kayıtlı eşlemeli sayfalar" satırında görünür ve "Değiştir" ile düzeltilir. Yanlışsa: bir
   eşleme yanlış tahmin edilirse önizlemede görmeden onaylarsan o sayfa yanlış hastanede kalır (bir sonraki yüklemede
   "Değiştir" ile düzelir).
9. Yönetici kararın (Excel / hesaplanan / elle / çıkar) "yüklemede verildi" izi, panelden değiştirildiğinde silinir.
10. Elle tutar formunda yalnız TL ve dosyada kuru olan para birimleri sunulur.
11. Yeniden yüklemede "kararın düştü" vurgusu tarayıcıda hesaplanır (sunucudaki kuralla aynı). Yanlışsa: ekran eskiyse
    vurgu yanlış olabilir; yükleme sonrası veri yenilenir.

## Süzgeç, pano ve dağıtım
12. "Dağıtılan", "Tasarruf hedefi olan" gibi bayraklar birlikte seçilince kesişir (VE). Tip, firma gibi değerler kendi
    içinde birleşir (VEYA). Yanlışsa: iki bayrak seçince beklediğinden az satır görürsün.
13. KUH alt birimi ("KUH Hastane", "KUH Eğitim") ayrı bir süzgeç oldu (senin "etiket saklanır ve süzgeç olur" kararın).
14. Firma birleştirmede zincir çökertilir: A→B varken B'yi C ile birleştirirsen A da C'ye gider.
15. Firma çubukları OPEX ve CAPEX diye iki parçadır; her parça kendi listesine götürür, böylece tıkladığın sayı açılan
    listenin toplamıyla aynıdır.
16. "Tasarruflu" görünümdeki pano grafiği ile listelerdeki mevcut tutarlar farklıdır; ekranda not var. Listeler kalemin
    gerçek tutarını, tasarruf bir senaryoyu gösterir.
17. Dağıtım ekranına "toplam dağıtılan tutar" eklendi (tasarımda vardı, planda eksikti).
18. Tasarruf sekmesi hastane seçiliyken Pano ile aynı payları kullanır (son incelemede düzeltildi).
19. Personel maliyeti bütçe yılının bordro parametresiyle, yoksa ondan önceki en yakın yılınkiyle hesaplanır.

## Erişilebilirlik ve süreç (davranışı değiştirmez)
20. Yükleme sorularında her cevaptan sonra klavye odağı sıradaki soruya geçer; önizleme yenilenirken kartlar kapanır.
21. Kalem panelinde "geri al"dan sonra eski seçim kalmaz (yanlışlıkla yeniden çıkarmayı önler).
22. Yeni API uçları yetki envanteri testine eklendi (testin amacı bu; denetimler değişmedi).
23. Uçtan uca testler geliştirme sunucusundan ayrı portlarda ve ayrı veritabanında koşar.
24. Gerçek Excel dosyalarınla yürüyüşü yalnız ben, bu makinede yaptım; alt ajanlar dosyalarını açmadı, repoya gerçek veri
    girmedi.
25. Son incelemede "küçük" denen dört bulguyu (kur değişince ikiz soruları, personel yılı, tasarrufun tutarı aşması,
    çıkarılan kalemin korunma testi) düzeltmeye aldım; her biri CEO'ya giden bir sayıyı etkiliyordu.
26. Son incelemenin "değerlendirmedim" dediği konular (gerçek dosya ayrıntısı, renk/biçim, Firefox, 2027 varsayılanı,
    veritabanında tutarların şifresiz durması vb.) senin ya da planın önceki kararları olarak kaldı.

Ertelenen bilinen sınırlar: `docs/IMPLEMENTATION_STATUS.md` → "Bilinen sınırlar / ertelenenler (Bütçe)".
