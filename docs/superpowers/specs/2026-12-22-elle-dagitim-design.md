# Elle dağıtım: tasarım

Tarih: 2026-12-22 · Dal: `feat/elle-dagitim` (main'den) · Durum: onaylı (kullanıcı, 2026-12-22)

## Amaç ve neden

Dağıtıcı hastanenin (bugün tek: kodu dağıtıcı olarak işaretli 1 hastane) maliyetinin diğer hastanelere nasıl
paylaştırıldığını kullanıcı senaryo özet şeridinde görmek ve **elle değiştirmek** istiyor. Elle girilen paylar
yalnız gösterim değildir: kullanıcı kararıyla (2026-12-22) **her yerde geçerlidir**: hastane kartları, hastane
özeti, departman × hastane tablosu, efor tablosu tutarları, Maliyet dağıtımı ekranı, fatura toplamları,
karşılaştırma ve Excel aynı rakamı gösterir. Senaryo onaylanınca kural canlıya geçer. Elle müdahale olduğunda
üstte "Manuel dağıtım uygulandı" etiketi görünür.

## Bugün nasıl çalışıyor

Her hastane rakamı tek kuraldan çıkar: `effortSplit(s, person, annual)` (`packages/domain/src/rollup.ts`). Kişinin
yıllık maliyeti önce ARGE parçasına (`rdAnnualOf`, ARGE hastanesine), kalanı efor paylarına bölünür (en büyük
kalan, hastane sırası). `summarize`, `allocate`/`allocateMany`/`invoiceTotals`, `web/src/hospitals/overview.ts`,
`effortGrid.ts`, `web/src/allocation/model.ts` ve Excel dışa aktarımı hep bu işlevi çağırır.

## Yaklaşımlar

1. **Elle dağıtım kuralı (seçildi, kullanıcı 2026-12-22).** Dağıtıcı hastaneye hedef hastane → baz puan tablosu
   eklenir. Dağıtıcı kadrosundaki kişilerin dağıtıcı dışına giden (ARGE dışı) payı kişinin eforuna göre değil bu
   tabloya göre bölünür. Efor kayıtları değişmez; "Otomatiğe dön" eski hesabı aynen geri getirir; sonradan eklenen
   kişi de kurala uyar. Bedeli: efor tablosu kişinin girilmiş yüzdesini gösterirken tutarlar kurala göre dağılır;
   orada not gösterilir.
2. Eforları yeniden yazmak (her kişiye `setEffort`). Reddedildi: kişi eforları kaybolur, geri alma yüzlerce
   değişiklik, yeni kişi kurala uymaz.
3. Yalnız hastane toplamlarını ölçeklemek. Reddedildi: departman/birim/kişi kırılımları hastane toplamıyla tutmaz.

## Hesap kuralı (tek yer: `effortSplit`)

Kişi `p`, kadro hastanesi `D`. Kural **etkin** sayılır: `D.isDistributor === true` ve `D.manualSplit` dolu.
Etkin değilse sonuç bugünküyle bit bit aynı (sıfır gerileme).

Etkinse:
1. `rd = rdAnnualOf(annual, p.rdBp)`, `rest = annual − rd`. ARGE parçası `rd` **her zaman** kuralın dışındadır ve
   bugünkü gibi gider: ARGE hastanesi varsa ona, yoksa efor paylarıyla (bugünkü davranış). *(Benim kararım: "ARGE
   kurala girmez" ARGE hastanesi olsa da olmasa da geçerli; geliştirme verisinde ARGE hastanesi var.)*
2. `rest` bugünkü gibi efor paylarına bölünür. `D`'ye düşen parça `own` (kaynakta kalan) aynen kalır.
3. `out = rest − own` (dağıtıcı dışına giden tutar, ARGE hariç) **kural tablosunun baz puanlarıyla** bölünür
   (`splitByBp`, en büyük kalan, hastane sırası).
4. Parçalar hastane başına toplanır, sıfırlar atılır, hastane sırasıyla döner. Σ parça = `annual` (kuruş kaybı yok).

ARGE sütunu için `effortSplit(s, p, rdAmount)` çağrıları (`summarize`, `overview.ts`; ARGE hastanesi yokken ARGE
tutarını eforla bölen yerler) kuraldan etkilenmez: işlev ARGE tutarı bölerken kuralı uygulamamalı (ayrı giriş ya da
seçenek; testle sabitlenir).

Sonuçlar:
- Dağıtılamayan kişi (eforu yalnız `D`'de ya da boş) dağıtılamayan kalır: `out = 0`.
- Toplam dağıtılan tutar kuralla değişmez; yalnız hedefler arasındaki paylaşım değişir. Bu yüzden şeritte toplam
  salt okunurdur.
- ARGE parçası kurala girmez. Eforu ARGE hastanesinde olan kişinin o efor parçası ise normal dağıtılan tutardır ve
  kurala girer (ARGE hastanesi tabloda sıradan bir hedeftir).
- Hastane toplamındaki yüzde, kişi başı kuruş yuvarlaması yüzünden girilen yüzdeden en çok birkaç kuruş sapabilir;
  ekranlar gerçekleşen tutarı gösterir.
- `costZeroed` (çıkan kişi) tutarları da aynı kuralla bölünür (bugün `effortSplit` ile bölünüyor).

## Veri

- Alan modeli: `Hospital.manualSplit?: EffortShare[]` (yalnız doluyken taşınır; `isRd` gibi). Hedefler dağıtıcının
  kendisi dışındaki **bütün** hastaneler; başka bir dağıtıcı da hedef olabilir (`invoiceTotals` dağıtıcılar arası payı
  zaten tanıyor; sonradan dağıtıcı işaretlenen hedef kuralı bozmaz). *(Benim kararım.)* bp tamsayı, Σ = 10000;
  yinelenen hedef yok; bp'si 0 olan hedef saklanmaz.
- Canlı tablo (migration `020_manual_split.sql`):
  `hospital_manual_split(distributor_id, target_hospital_id, bp int check 1..10000,
  primary key (distributor_id, target_hospital_id), check distributor_id <> target_hospital_id)`. **Yabancı anahtar
  yok** (`leave_balances` gibi): yedek geri yüklemesi `hospitals`'ı silip yazar; tablo `KEEP_IF_ABSENT`'e eklenir.
- `loadLive` doldurur. Bilinmeyen hastaneye başvuran ya da Σ ≠ 10000 olan bir dağıtıcının kuralı **yüklenmez**
  (etkin değil, hata vermez; geri yüklemeden sonra kalıntı kural sayıları bozmaz). *(Benim kararım.)*
- `persistStateDiff` dağıtıcı başına tabloyu sil-yaz ile eşitler (onay transaction'ının içinde).
- Excel içe aktarma kuralı korur (canlı durumun kopyası üzerinde çalışıyor; testle sabitlenir).
- Maaş/maliyet değeri değildir; şifrelenmez. Yine de tutarlar log/URL'ye yazılmaz.

## Senaryo işlemi

- Yeni op: `{ kind: 'setManualSplit'; hospitalId: Id; split: EffortShare[] | null }` (`null` = otomatiğe dön).
  Zod şeması `types.ts` op birliğine; uygulama `ops.ts` `apply`'da: hastane var ve `isDistributor`, hedefler var ve
  dağıtıcı değil, bp kuralları; aksi halde `invalidTarget`/`notFound` (mevcut hata türleri). Uygulanamayan op mevcut
  çakışma akışıyla gösterilir.
- Yazma ucu mevcut senaryo op ekleme ucudur (oturum + admin + CSRF + Zod + denetim kaydı hazır).
- Değişiklik listesinde: "Manuel dağıtım: {dağıtıcı}" / "Otomatik dağıtıma dönüldü: {dağıtıcı}" (tr.ts).
- Onay: `finalizeForApproval` → `persistStateDiff` kuralı canlıya yazar (tek transaction, mevcut akış).
- Canlıda doğrudan düzenleme yok (CLAUDE.md: senaryo değişikliği canlıya yalnız onayla). Canlı kuralı kaldırmak
  için senaryoda "Otomatiğe dön" + onay.

## Arayüz

### Özet şeridi (`DiffStrip`; Hastane kadroları, Şema, Hastane özeti)

Ücret artışı notunun sağındaki boş alana, her dağıtıcı için bir hücre (bugün bir):

```
Dağıtılan · {Dağıtıcı adı}          [Manuel]
48,2 Mn ₺  →  A %32 · B %21 · C %15 · +5 hastane     [Düzenle]
```

- Tutar: dağıtıcının **dağıtılan** toplamı, Maliyet dağıtımı ekranındaki ve hastane kartındaki "Fatura edilebilir"
  ile aynı sayı (ARGE dahil, `allocate` satırları toplamı). Altında "ARGE payı {tutar} dahil, kurala girmez".
  Yüzdeler kuralın konusu olan ARGE dışı dağıtılan tutarın hedeflere payıdır; büyükten küçüğe ilk üç ve kalan sayı.
  *(Benim kararım: aynı adın iki farklı sayısı olmasın.)* Kural etkinken "Fatura edilebilir" açıklamasındaki
  "eforlarına göre" ifadesi "elle girilen paylara göre" olur.
- "Düzenle" (yalnız admin ve senaryo açıkken) bir pencere açar: her hedef hastane için ad, tutar (canlı hesap) ve
  yüzde girişi (iki ondalık, tr biçimi). Açılışta mevcut kural ya da otomatik payların yüzdeleri dolu gelir. Altta
  "Toplam %100,00" göstergesi; tam %100 değilse Kaydet kapalı ve fark yazılır ("%3,50 eksik"). Düğmeler: Kaydet,
  "Otomatiğe dön" (yalnız kural varken), Vazgeç. ARGE payı varsa ayrı salt okunur satır: "ARGE payı (kurala girmez)".
- `user` rolü ve canlı artışlı görünüm: hücre salt okunur; "Düzenle" yerine "Ayrıntı" aynı tabloyu salt okunur açar.
- Şerit yalnız bugün göründüğü yerde (senaryo açık ya da canlı artışlı görünüm) çıkar; düz canlı görünüme yeni
  şerit eklenmez. Düz canlıda kural ayrıntısına etiketten ulaşılır (aşağıda). *(Benim kararım.)*
- Departman kapsamlı kullanıcı (`user_departments`): diğer ekranlardaki gibi yalnız kendi departmanlarının tutarlarını
  görür (hücre "kapsamınızdaki" diye etiketlenir); `setManualSplit` işlemi rakamlarını etkilediği için değişiklik
  listesinde herkese görünür. *(Benim kararım.)*
- Şerit dar ekranda (tablet) alta kayar; metinler tr.ts'ten.

### "Manuel dağıtım uygulandı" etiketi

- Görüntülenen durumda (senaryo ya da canlı) etkin bir kural varsa, sayfa başlığı satırında (senaryo seçicinin
  yanında, `ScenarioSwitcher`'ın bulunduğu her ekranda: Hastane kadroları, Şema, Hastane özeti, Liste, Maliyet
  dağıtımı) ve Bütçe ekranının başlığında görünür. Etiket rengi uyarı tonu, metin ve simgeyle (yalnız renk değil).
  Etiket bir düğmedir: tıklanınca kural ayrıntısını salt okunur açar (düz canlı görünümde de tek dokunuş).
- Bütçe: personel satırı `summarize(...).byEffortHospital`'dan geldiği için onaydan sonra kurala uyar ("her yerde
  geçerli"); bu yüzden etiket orada da var.
- Efor tablosunda (Hastane kadroları efor görünümü) dağıtıcı kadrosundaki satırların üstünde not: "Manuel dağıtım
  uygulandı: {dağıtıcı} kadrosundaki tutarlar elle girilen paylara göre bölünür; efor yüzdeleri değişmedi."
- Excel dağıtım dışa aktarımında, kural etkinse başlığa aynı not satırı.

## Hedefler / hedef dışı / olmaması gerekenler

- Hedef: kural etkinken her ekran ve Excel aynı hastane rakamını verir; kural yokken hiçbir rakam değişmez.
- Hedef dışı: toplam dağıtılan tutarı değiştirmek; departman/birim bazlı kural; dağıtıcı olmayan hastaneye kural;
  canlıda doğrudan düzenleme; ARGE payını kurala sokmak.
- Olmaması gereken: herhangi bir ekranın kural yokken farklı sayı göstermesi; kuruş kaybı; kişi eforlarının
  değişmesi; yedek geri yükleme ya da Excel içe aktarmanın kuralı sessizce silmesi; maliyet değerinin log/URL'ye
  yazılması.

## Kısıtlar

CLAUDE.md: kuruş tamsayı, bp tamsayı (%100 = 10000), metinler `tr.ts`, yazma ucu admin+CSRF+Zod+denetim,
`Cache-Control: no-store`, `prefers-reduced-motion` uyumu. Sıfır gerileme: önce/sonra işlev envanteri, eski testler
değiştirilmeden geçer, gerçek tarayıcıda yürüyüş (admin ve user).

## Yapana bırakılanlar

- Kural sorgusunu `effortSplit` içinde kişi başı arama yerine önceden hesaplanmış haritayla yapmak (performans).
- Pencerenin bileşen yapısı, yüzde girişinin ayrıştırıcısı (mevcut efor düzenleyicisindeki yüzde girişini yeniden
  kullanmak önerilir).
- Dağıtıcı işareti kapatılırsa kayıtlı kural saklanır ama etkin sayılmaz (etiket görünmez); işaret yeniden açılınca
  geçerli olur. *(Benim kararım.)*
