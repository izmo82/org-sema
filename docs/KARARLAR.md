# Senin adına verilen kararlar

Uygulama planı yürütülürken plan ya da spec bir konuyu açık bıraktığında kararı ben verdim; işi durdurmadım. Hepsi aşağıda, verildiği sırayla. Her satırda karar, gerekçe ve yanlışsa maliyeti var. Katılmadığın her satır geri alınabilir.

## Hazırlık
1. **Git başlangıcı:** Task 1 yeniden `git init` yapmadı, var olan depoyu ve `.gitignore`'u genişletti. Yanlışsa maliyeti yok.
2. **Veritabanı tipleri:** `db.ts` `Db` ve `Queryable` tiplerini video-portal'daki gibi dışa verir. Yanlışsa maliyeti: tip adlarını değiştirmek.
3. **2026 bordro parametreleri:** Önce bilinen kamu değerleriyle "doğrulanmamış" olarak eklendi. Task 15'te resmî kaynaklardan güncellendi. Yanlışsa maliyeti: parametre ekranında düzeltme.
4. **Klasör adları:** Plandaki klasör düzeni (`server/`, `web/`) korundu. Spec klasör düzenini serbest bırakıyor. Yanlışsa maliyeti: klasörleri yeniden adlandırmak.

## Görev 8–10
5. **Sicil çakışması:** Yalnız canlı kayıtta ve onayda denetlenir. Senaryo önizlemesi uyarmaz, onay engeller. Yanlışsa maliyeti: önizlemede geç uyarı.
6. **Şema yerleşimi:** Küçük kurumda departman başına girintili liste kullanılır (768'de tam sığma için). Yakınlaştırmada yön gecikmesi (histerezis) var. Yanlışsa maliyeti: yerleşim ayarı.
7. **Telefon ipucu:** Telefonda başlık çubuğundaki ipucu satırı gizli kalır (Task 10'dan beri böyle). Yanlışsa maliyeti: telefon kullanıcısı bir ipucu satırını görmez.
8. **Klavyeyle taşıma:** Ok tuşları yalnız geçerli hedefleri gezer. Geçersiz hedef görüntüsü istenmedi. Yanlışsa maliyeti yok.
9. **Commit etiketi:** Bir commit'in etiketinde onu yazan model (Fable 5.2) yazıyor. Geçmiş yeniden yazılmadı. Yanlışsa maliyeti: günlükte tutarsız etiket.

## Görev 13–14
10. **Görev 13'ün küçük bulguları:** Düzenleyicide giriş kaybı, bildirim zamanı, sürükleme kopyası, satır etiketi ve birim sıçraması düzeltme turuna alındı. Yanlışsa maliyeti: biraz daha uzun bir tur.
11. **Satır girişi boşluğu:** Satır girişi boşluğu ve eski ekran görüntüleri ikinci turda düzeltildi. Yanlışsa maliyeti küçük.
12. **/dagitim hesabı:** /dagitim sayfası hesabı tarayıcıda yapar. Excel ile aynı sonucu verir. Excel ucuna isteğe bağlı birim filtresi eklendi. Yanlışsa maliyeti: sunucu tarafına taşımak.
13. **Onaylanmış senaryo görünümü:** Onaylanmış bir senaryo canlı durumla aynı gösterilir. Değişiklik listesi geçmiş olarak kalır. Böylece değişikliklerin iki kez uygulanması hatası kapandı. Yanlışsa maliyeti: onaylanmış senaryoda "neydi" görünümü kaybolur.
14. **Özet şeridi:** Kaynak ve kapsam seçimi doğrudan kullanılır kaldı; ek dokunuş yok. Telefonda üst başlık son dalgaya bırakıldı. Yanlışsa maliyeti küçük.
15. **Onaylanmış senaryonun maliyeti:** Canlı durumdan, senaryonun parametre yılı ve artış oranıyla hesaplanır. Ekran ile Excel aynı kalır. Yanlışsa maliyeti: artış etkisi canlıya göre görünür (etiketli).
16. **Dağıtıcı anahtarı:** Şeritte tek dokunuşla açılan bir düğme ve onay sorusuyla çalışır.

## Görev 15
17. **Görev 15'in bölünmesi:** Görev 15 ikiye bölündü. 15a: admin ekleme komutu, resmî 2026 parametreleri ("doğrulanmamış"), parametre, kullanıcı ve denetim ekranları, her maliyet sayfasında doğrulanmamış yıl uyarısı. 15b: işe giriş ve kalanlar. Yanlışsa maliyeti yok.
18. **Görev 15a'nın küçük bulguları:** Aynı dosyalardaki küçük bulgular, kaydedilmemiş değişikliğin sessizce kaybolması dahil, ilk tura alındı.
19. **Menü kesilmesi:** Bütün menüler için ortak menü bileşeninde tek seferde düzeltildi.
20. **Eksik ekran görüntüleri:** Eksik beş ekran görüntüsü 15b'nin ilk adımı yapıldı.
21. **Canlıda "Yeni kişi (işe giriş)":** Bu giriş eklendi. Spec işe girişi doğrudan admin düzeltmesi sayıyor ve bunun için arayüz yoktu. Yanlışsa maliyeti: bir pencere modu fazla.
22. **Senaryo açıkken doğrudan düzenleme:** Hastane ve kurum adlarını senaryo açıkken doğrudan düzenlemek serbest kaldı; spec buna izin veriyor. Yanlışsa maliyeti: bir menü girişini gizlemek.
23. **Boş kurum:** "Hastane ekle" ve "Yeni kişi" boş kurumda da görünür. Uygulama boş kurumla da çalışmalı. Yanlışsa maliyeti: iki düğmenin yeri.
24. **Telefon eksikleri:** Telefondaki şema girişleri ve envanter eşitlik hatası düzeltme turuna alındı.
25. **İçe aktarma partisi sahipliği:** Kullanıcı sayfadan ayrıldıktan sonra kayıt başarısız olabiliyordu; düzeltildi.
26. **0 birim ile işe giriş:** Neden gösterilir ve senaryoya ya da Excel'e yönlendirilir. Giriş kaldırılmadı.
27. **İki küçük düzeltme:** Geçersiz dosyada "Başka dosya seç" ve boş kurumda /liste filtresi ikinci tura alındı.
28. **İşe giriş kısmi engeli:** Kaydet yalnız 0 departman ya da 0 hastane varken kapalıdır. Departman var ama birim yoksa "Birimsiz" kayıt yine yapılabilir. Yanlışsa maliyeti: bir koşul.
29. **Üçüncü tur:** Telefonda eski durum hiç doğru gösterilmemişti. Bunun için ve sekme çubuğu, metin ve ikon düzeltmeleri için üçüncü tur açıldı.
30. **0 hastaneli işe giriş:** Ekran görüntüsü Görev 17'ye taşındı ve orada çekildi.

## Görev 16 (dağıtım, KVKK)
31. **/api/excel/staff:** Kullanıcı rolü de okuyabilir ("kullanıcı her şeyi görür" senin kararın). KVKK.md'de erişim notu olarak yazıldı. Yanlışsa maliyeti: bir admin kontrolü eklemek.
32. **Sayfa ve fotoğraf sunumu:** Web sayfası ve fotoğraflar API'den, tek adresten ve aynı CSP ile sunulur. Static Web Apps kullanılmadı. Sapma olarak belgelendi. Yanlışsa maliyeti: altyapı değişikliği.
33. **"Özel durum" alanı:** Sağlık verisi sayılıp sayılmayacağı **senin ya da avukatın kararı**. Açık soru olarak duruyor.
34. **Örnek metin:** "Engelli indirimi" örneği metinden ve Excel şablonundan çıkarıldı; yerine "yarı zamanlı" yazıldı (veri azaltma).
35. **Hız sınırı:** Statik dosyalar hız sınırından çıkarıldı; hastane ağı tek IP paylaşıyor. Varlık dosyaları uzun süre önbelleğe alınır, API önbelleğe alınmaz.
36. **Ucuz düzeltmeler:** Tanılama günlükleri, CA metni, KVKK m.11 notu ve MIME listesi aynı turda yapıldı.

## Görev 17 (uçtan uca testler, erişilebilirlik, envanter)
37. **Son incelemeyi kim yaptı:** Son dal incelemesini ben yaptım. Uygulayıcı testleri ve envanteri yaptı.
38. **Telefonda bilgi kartı:** Kartın komut çubuğunu örtmesi telefon kullanım hatası sayıldı ve düzeltildi.
39. **Kanıt görüntüleri:** 13 MB'lık kanıt görüntüleri `docs/evidence` içinde commit'li kaldı ("görmediğin şeyi geçti sayma"). Yanlışsa maliyeti: depo geçmişi büyür; LFS'e taşınabilir.
40. **Firefox:** Bu makinede açılmıyor; "denenmedi" olarak yazıldı. Genel kurulum yapılmadı. Yanlışsa maliyeti: yalnız Firefox'ta görülen bir hata gözden kaçabilir.
41. **"Taşı…" penceresi:** Sürüklemeye dokunarak alternatif olarak eklendi (WCAG 2.2 AA). Hiçbir şey kaldırılmadı.
42. **Küçük sınama düzeltmeleri:** Kullanıcı rolü kontrol listesi, 120 ms hareket sınırı ve ayrı e2e veritabanı.
43. **Ekran görüntüsü incelemesi:** İlk turda bakılmayan 95 ekran görüntüsünün hepsi açılıp incelendi.
44. **Onay penceresi:** Canlıya gerçekten yazılacak artışsız farkı gösterir. Ücret artışı ayrı bir "öngörü" kutusunda durur (spec: canlı artışsızdır). Yanlışsa maliyeti: pencere metni.
45. **İkinci tura alınanlar:** Kaplama düğmeleri, senaryo adının kesilmesi, 768 sütunları, pencere altında kalan bildirim, "Taşı…" ilk açılışı, E tuşu yardımı, sınama sertliği ve durum sayısı.
46. **Üçüncü tura alınanlar:** Bildirim odağı, öngörü etiketi (parametre yılı etkisi), ölü sınıf, 768 sütun aralığı, "(12 ay)" bölünmesi, sıralama ikonu ve bir ekran görüntüsü.

## Son dal incelemesi
47. **Bölünmüş inceleme:** Son inceleme üç paralel parçaya bölündü: sunucu/altyapı, şema/senaryo arayüzü, sayfalar/testler. Dal 52 bin satır, tek incelemeciye sığmıyor. Yanlışsa maliyeti: parçalar arası bir etkileşim hatası kaçabilir. Her parça diğer alanlara da bakabiliyordu.
48. **Son düzeltme dalgasına eklenenler:** İşe girişte "Hastane ekle" sonrası pencereye dönüş, kullanıcı rolü yazma testinin genişletilmesi, "·" kayması ve 744 px ölçümü. Geri kalan küçük notlar ertelendi.
49. **Ertelendi — yeni parametre yılı:** İki admin aynı yeni parametre yılını aynı anda kaydederse ikincisi birincinin üzerine yazar. Seyrek görülür; denetim kaydı eski ve yeni değeri tuttuğu için geri alınabilir.
50. **Ertelendi — çoklu bildirim:** Kısa ekranda birden çok bildirim varken bildirimler pencerenin düğmelerini birkaç saniye örtebilir. Bu gözlenmedi, koddan çıkarıldı.
51. **Değişen eski testler:** Listede olmayan iki eski test daha değişti (`tests/excel-api.test.ts:240`, `tests/org-api.test.ts:416`). İkisinde de gerekçe yazılı ve testler zayıflamadı.
52. **Kanıt dosyası:** Bir kanıt dosyası çıkış kodu 1 ile bitiyor. Hatanın nedeni daha sonra düzeltilen başka bir testti. Tam e2e koşusu temiz.
53. **Ertelendi — kod düzeni:** Ayrık bir yorum bloğu ve bir test listesinde eksik hata kodları.

Uygulayıcının son dalgada verdiği üç karar:
- Çakışma uyarısından sonra yeniden kaydetmek bilinçli üzerine yazmadır.
- Onay, her değişikliği sıkı kurallarla yeniden denetler; geçersizse hiçbir şey yazmaz.
- Eski ayrılış kayıtlarında silme süresi ayrılış tarihinden sayılır.

## Hastane özeti (2026-12-09)
54. **Hastane özeti, kişi başına taslak:** Tabloda her kişinin yazılmamış yüzdeleri ayrı tutulur. Başka satıra geçince geçersiz bir taslak kaybolmaz; sayfadan çıkarken hepsi için uyarı çıkar. Yanlışsa maliyeti yok.
55. **Hastane özeti, ekran okuyucu adı:** Yüzde kutularının adı "Ad Soyad, AH yüzdesi" biçimindedir; matris hücresiyle aynı metin kullanılmadı. Yanlışsa maliyeti yok.
56. **Hastane özeti, düzenlenen satır:** Süzgeç açıkken düzenlenen kişi, kadro yeri süzgeçten çıksa bile süzgeç değişene dek tabloda kalır. Yanlışsa maliyeti: satır süzgeç değişince düşer.
57. **Hastane özeti, vurgu:** Kaydedilen satır kısa süre bordo tonla parlar (CSS); hareket azaltılmışsa parlamaz. Yanlışsa maliyeti yok.
58. **Hastane özeti, süzgeç adreste değil:** Tablo süzgeci ve sıralaması sayfa yenilenince sıfırlanır; yalnız açık senaryo adreste taşınır. Yanlışsa maliyeti: yenilemede süzgeci yeniden seçmek.
59. **Hastane özeti, tam hastane adı:** BT verisinde tam hastane adları bilinmediği için ad kodla aynıysa ikinci kez yazılmaz. Yanlışsa maliyeti yok.
60. **Hastane özeti ↔ Hastaneler:** İki sayfa arasında geçerken açık senaryo taşınır (şema ↔ liste gibi). Yanlışsa maliyeti: senaryoyu yeniden seçmek.
