# Fatura tutarları ve çoklu kaynaklı dağıtım (kısa tasarım, 2026-12-14)

## Amaç
Dağıtıcı hastanelerin keseceği ve diğer hastanelere gelecek faturaları, değişiklik yaptıkça (senaryoda kişi taşıma,
efor, dağıtıcı işareti) anında görmek. Dağıtım ekranında birden çok kaynağı birlikte görüp her seçimde "Dağıt"a
basmadan sonucu almak.

## Kullanıcı kararları
- Hastaneler ekranı, sütun başlığındaki finansal özet:
  - **Fatura edilebilir tutar (12 ay)**: yalnız dağıtıcı hastanede; kadrosundaki kişilerin maliyetinden eforlarına
    göre başka hastanelere düşen tutar (= Dağıtım ekranında o hastane tek kaynakken "Dağıtılan").
  - **Gelecek fatura tutarı (12 ay)**: dağıtıcı hastanelerden bu hastaneye düşen tutarların toplamı. Kendisi dışında
    en az bir dağıtıcı varsa gösterilir (dağıtıcı başka dağıtıcıdan pay alıyorsa iki satır da görünür).
  - Tutarlar gösterilen taraftan (canlı ya da açık senaryo, senaryo artışı dahil) hesaplanır; değişiklikle anında güncellenir.
- Dağıtım ekranı:
  - Birden çok kaynak hastane seçilir. Seçililer arasındaki paylar **dağıtılan** sayılır (her kaynak ayrı hesaplanıp
    toplanır; A'nın B'ye payı B sütununda). Tek kaynakta bugünkü sonuçla birebir aynı.
  - Varsayılan seçim **tüm dağıtıcılar** (dağıtıcı yoksa ilk hastane).
  - "Dağıt" düğmesi kalkar; seçim ve kapsam değiştikçe sonuç kendiliğinden güncellenir (ilk açılışta hareketle açılır,
    sonra sakin geçer; ekran okuyucuya kısa gecikmeyle özet duyurulur).

## Yaklaşımlar
1. **Alan modelinde çoklu kaynak (seçilen):** `allocateMany` (kaynak başına `allocate`, satırlar birleşir) ve
   `invoiceTotals` alan paketinde; ekran, Hastaneler sütunu ve Excel aynı hesabı kullanır.
2. Yalnız istemcide toplama: Excel tek kaynakta kalırdı (gerileme) ya da sunucu ayrı hesaplardı (iki hesap).
3. Seçililer tek grup (aralarındaki paylar "kaynakta kalan"): kullanıcı fatura mantığını seçti, elendi.

## Ayrıntılar (yapımcının kararları)
- Hedef sütunları: tek kaynakta kaynak dışındaki hastaneler (bugünkü gibi); iki ve daha çok kaynakta bütün hastaneler.
- Excel `/api/excel/allocation`: `hospitalId` tekrar edilebilir (1..hastane sayısı); başlıkta "Kaynak hastane(ler)".
- Seçim kartları onay kutusu; yöneticide her kartta dağıtıcı anahtarı (önceki tek anahtarın yerine; dokunuş sayısı
  aynı ya da az). Hiç kaynak seçili değilse "En az bir kaynak hastane seçin" notu.
- Kapsamlı (departman yetkili) kullanıcıda tutarlar kendi payıdır (durum sunucuda süzülü gelir); Excel yine yalnız tüm
  departmanlı kullanıcıya.

## Kapsam dışı
Hastane özeti ekranı ve Bütçe değişmez.
