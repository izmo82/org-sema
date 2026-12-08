# KVKK teknik belgesi

Organizasyon şeması ve kadro maliyeti uygulamasının kişisel veriyi nasıl işlediğini anlatır. Teknik bir belgedir:
**aydınlatma metni, hukuki dayanaklar, saklama süreleri ve yurt dışı aktarım değerlendirmesi avukat onayı bekler.**
"Avukat onayı bekler" yazan her hücre, kurumun hukuk birimi karar verene kadar açıktır.

Kaynak: tasarım belgesi §9 (`docs/superpowers/specs/2026-12-07-organizasyon-semasi-design.md`). Kod başvuruları bu
belgenin yazıldığı sürüme göredir (2026-12-08).

## 1. Roller

- **Veri sorumlusu:** kurum (hastane grubu). Uygulama, verinin işlendiği araçtır.
- **Veri işleyenler / alt işleyenler:** bkz. §6.
- **İlgili kişiler:** kadrodaki çalışanlar (personel kaydı) ve uygulamayı kullanan yöneticiler/kullanıcılar (hesap kaydı).

## 2. İşlenen veri envanteri

Hukuki dayanak sütunundaki her satır **avukat onayı bekler**. Saklama sütunu uygulamanın bugün ne yaptığını yazar.

| Alan | Nerede | Amaç | Hukuki dayanak | Saklama (bugün) |
|---|---|---|---|---|
| Sicil no (kurum içi; TC kimlik değil) | `people.employee_no` | kişiyi içe aktarmada eşleştirmek | avukat onayı bekler | süresiz (saklama işi de silmez; yapı bütünlüğü) |
| Ad, soyad | `people.first_name/last_name` | şema, liste, kartlar | avukat onayı bekler | aktifken; ayrılanlarda saklama ayarı açıksa süre sonunda silinir (§7) |
| Unvan (görev) | `people.title` | şema ve kartlar | avukat onayı bekler | ad ile aynı |
| Departman, birim, yönetici, kadro hastanesi | `people.department_id/unit_id/manager_id/payroll_hospital_id` | yapı, kime bağlı | avukat onayı bekler | süresiz (saklama işi bağları korur) |
| Efor dağılımı (hastane başına %) | `efforts` | hastane maliyeti, dağıtıcı | avukat onayı bekler | süresiz |
| İşe başlama tarihi, ayrılış tarihi | `people.start_date/left_at` | kıdem, ayrılış, saklama süresi | avukat onayı bekler | süresiz |
| Net/brüt aylık ücret ve türü | `people.pay_amount_enc` (AES-256-GCM), `people.pay_type` | işveren maliyeti | avukat onayı bekler | aktifken; saklama işi tutarı şifreli 0 yapar |
| Türetilen işveren maliyeti | kaydedilmez; her istekte hesaplanır | maliyet ekranları, Excel | avukat onayı bekler | — |
| SGK teşviki (evet/hayır) | `people.sgk_incentive` | maliyet hesabı | avukat onayı bekler | süresiz |
| Özel durum (serbest metin) | `people.special_case` | "maliyet yaklaşık" uyarısı | avukat onayı bekler — **bkz. §3 özel nitelikli veri riski** | saklama işi siler |
| Fotoğraf (isteğe bağlı) | Blob `photos/<kişi-kimliği>.webp`; `people.has_photo` | kişi kartı | avukat onayı bekler (aydınlatma şart) | silinene ya da saklama işine kadar; Blob yumuşak silme 7 gün |
| Kullanıcı hesabı: e-posta, görünen ad, Entra kiracı (tid) ve nesne (oid) kimliği, rol, etkin, son giriş | `users` | giriş ve yetki | avukat onayı bekler | süresiz (pasifleştirilir, silinmez) |
| Oturum (belirteç özeti, CSRF, zaman) | `sessions` | oturum | avukat onayı bekler | 30 dk boşta / 12 saat mutlak; süresi dolan silinir |
| OIDC akış durumu (state, nonce, PKCE) | `oidc_flows` | giriş akışı | avukat onayı bekler | 10 dakika |
| Denetim kaydı | `audit_log` | hesap verebilirlik (§5) | avukat onayı bekler | süresiz (§7 kalıntı) |
| Senaryo işlemleri | `scenario_ops.body` (ücret alanı şifreli) | senaryo, karşılaştırma, onay | avukat onayı bekler | süresiz (§7 kalıntı) |
| İçe aktarma önizlemesi | `import_batches.payload` (şifreli) ve `summary` | önizleme → onay | avukat onayı bekler | payload onay/vazgeçte null, önizleme 24 saatte silinir; `summary` sicil listeleri süresiz |
| Sunucu günlüğü: istek yolu (sorgu dizesi yok), IP, durum kodu | Container Apps → Log Analytics | işletim, güvenlik | avukat onayı bekler | Log Analytics 30 gün (prod 90) |
| Veritabanı yedekleri | PostgreSQL PITR | felaket kurtarma | avukat onayı bekler | 35 gün |

### İşlenmeyen veriler

TC kimlik no, doğum tarihi, adres, telefon, sağlık verisi **işlenmez**: şemada bu alanlar yok, Excel şablonunda sütunu yok.

## 3. Özel nitelikli veri riski: "Özel durum" alanı

`people.special_case` serbest metindir. Ekran ipucu ve Excel şablonu örnek olarak **"engelli indirimi"** yazar
(`web/src/i18n/tr.ts` `person.specialCaseHint`; `server/src/excel/template.ts`). Bir kişinin engelli olduğunu gösteren not
**sağlık verisi**, yani KVKK m.6 kapsamında özel nitelikli kişisel veri sayılabilir; bu, tasarımın "sağlık verisi işlenmez"
ilkesiyle çelişir. Bu alanın maaş gibi tüm kullanıcılara görünmesi riski büyütür.

Açık karar (kurum + avukat): ya (a) alana yalnız "yarı zamanlı" gibi sağlık içermeyen notlar yazılır ve ipucu/şablon metni
buna göre değiştirilir, ya da (b) engellilik indirimi maliyete etki eden ayrı bir evet/hayır alanı olarak m.6 dayanağıyla
işlenir ve erişimi ayrıca değerlendirilir. Karar verilene kadar yöneticilere bu alana sağlık bilgisi yazmamaları söylenmelidir.
(Kodda değişiklik yapılmadı; son dal incelemesine taşındı.)

## 4. Erişim — dar tutulmalı

- Giriş yalnız yöneticinin eklediği kişilere açıktır (Entra ID; kayıtlı olmayan, pasif ya da konuk hesap reddedilir).
- İki rol vardır: `admin` ve `user`. **İkisi de maaş ve maliyet dahil her şeyi görür**; `user` hiçbir şey yazamaz.
  Bu yüzden erişim listesi **dar tutulmalıdır**: yalnız kadro maliyetini görmesi gereken kişiler eklenir, ayrılan ya da görev
  değiştiren kullanıcı aynı gün pasifleştirilir (Kullanıcılar ekranı). Rol değişikliği ve pasifleştirme bir sonraki istekte
  geçerlidir.
- Her yazma ucu sunucuda oturum + `admin` + CSRF (Origin + belirteç) + Zod doğrulaması + denetim kaydı ister; menü gizlemek
  güvenlik sayılmaz (`tests/authz.test.ts` rota envanteri).
- Personel Excel'i (`GET /api/excel/staff`, maaş ve maliyet içerir) **her oturumlu kullanıcı** indirebilir ve denetime yazılır.
  İndirilen dosya uygulamanın denetim alanının dışına çıkar: kurum içi dosya paylaşım kuralı gerekir.

## 5. Denetim kaydı

`audit_log` şu işlemleri aktör, zaman ve kaynakla yazar (ayrıntı yüklerinde ücret/maliyet değeri yoktur):
giriş/çıkış/ret (`auth.login`, `auth.logout`, `auth.denied`); Excel dışa aktarma (`excel.export`, tür + satır sayısı) ve
içe aktarma (`excel.preview`, `excel.import`, `excel.discard`); senaryo (`scenario.create`, `.update`, `.op.add`, `.op.remove`,
`.approve`, `.archive`); kullanıcı/rol (`user.create`, `user.update`); parametre ve ayar (`params.update`, `settings.update`);
doğrudan düzeltmeler (`person.create`, `person.update`, `person.leave`, `photo.set`, `photo.delete`, `hospital.*`,
`department.update`, `unit.update`); KVKK (`privacy.subject_export`, `privacy.retention`). Denetim ekranı: `/yonetim/denetim`.

## 6. Alt işleyenler ve Türkiye dışı aktarım

| Alt işleyen | Hizmet | Veri | Konum |
|---|---|---|---|
| Microsoft Azure | Container Apps, PostgreSQL Flexible Server, Blob Storage, Key Vault, Log Analytics, Application Insights | §2'deki tüm veri | Bicep yalnız AB bölgelerine izin verir (`infra/azure/main.bicep` `location`, varsayılan `westeurope`) |
| Microsoft Azure Front Door + WAF | TLS sonlandırma, WAF denetimi | tüm HTTP trafiği (geçerken) | küresel kenar ağı: istek kullanıcıya en yakın Microsoft noktasında işlenir (Türkiye/AB dışı nokta olabilir) |
| Microsoft Entra ID | kimlik doğrulama | e-posta, ad, kiracı/nesne kimliği | kurumun Entra kiracısı (kurumun mevcut sözleşmesi) |

**Türkiye dışı aktarım (KVKK m.9):** Uygulama verisi Azure AB bölgesinde tutulur; bu, kişisel verinin yurt dışına
aktarılmasıdır. Hangi m.9 yolunun kullanılacağı (ör. Kurul'un yayımladığı standart sözleşme, Microsoft'un veri işleme
ekleri, Kurul'a bildirim yükümlülüğü) ve aydınlatma metnindeki ifade **avukat onayı bekler**. Coğrafi yedekli yedek
(`geoRedundantBackup`) varsayılan kapalıdır; açılırsa yedek eşlenik AB bölgesine de kopyalanır.

## 7. Saklama ve silme

**Ayrılış:** Admin kişiyi "ayrıldı" işaretler (`POST /api/people/:id/leave`, ayrılış tarihi ile); kişi pasifleşir, ekibi üst
yöneticiye geçer.

**Süre sonunda silme (açık karar — kurum belirler):** `/yonetim/ayarlar` "Süre dolunca sil" varsayılan **kapalıdır**.
Açılırsa (30–3650 gün) saklama işi (`purgeLeavers`, `server/src/retention.ts`; sunucu açılışında ve 24 saatte bir) ayrılış
tarihi + süre geçmiş kişilerin ad (→ "Silinmiş"), soyad, unvan, özel durum, fotoğraf (Blob'dan da) alanlarını siler, ücreti
şifreli 0 yapar ve `privacy.retention` denetimi (yalnız sayı) yazar. Sicil no, yapı bağları, efor, işe başlama/ayrılış
tarihi kalır (geçmiş maliyet ve şema bütünlüğü). Sürenin ne olacağı **kurum kararıdır, avukat onayı bekler.**

**Saklama kalıntısı (bilinen; işin kapsamı dışında):**
- **Denetim kaydı:** `person.update` önce/sonra ad ve unvan içerir; kullanıcı kayıtları e-posta içerir. Silinmez.
- **Senaryo işlemleri:** `addPerson`, ad/unvan değişikliği gibi işlemler ad ve unvan taşır (ücret şifreli). Onaylanmış ve
  arşivlenmiş senaryolar silinmez.
- **Ayrılış tarihi olmayan pasif kişiler** (`left_at` boş) saklama işince **silinmez** (ekranda yazılı).
- **İçe aktarma özetleri:** `import_batches.summary` sicil listelerini (dosyada olmayan, yeniden etkinleşen, değişen) süresiz tutar.
- **Kullanıcı hesapları** pasifleştirilir, silinmez.
- **Yedekler:** PITR 35 gün; silinen alanlar bu süre boyunca yedekte durur. Blob yumuşak silme 7 gün.
- **Günlükler:** IP adresleri Log Analytics'te 30 gün (prod 90).
- Silmeyi zamanlayan iş yalnız doğrudan çağrılarak test edildi (`tests/org-api.test.ts` "saklama"); zamanlayıcı yalnız elle
  gözlenmeli (docs/IMPLEMENTATION_STATUS.md).

Bu kalıntıların her biri için süre ve yöntem **avukat onayı bekler**; son dal incelemesinde değerlendirilecek.

## 8. İlgili kişi başvurusu (m.11) — adımlar

Başvuruya en geç 30 gün içinde yanıt verilir (m.13). Uygulamadaki adımlar:

1. **Kişinin kaydını dışa aktarma (tek kişi):** Admin şemada ya da listede kişiyi açar → "Düzenle" → **"Kişinin verisini
   indir"**. Sunucu ucu `GET /api/people/:id/export` (yalnız admin). Dosya adı `kvkk-<sicil>-<gün>.json` (adında yalnız sicil ve
   tarih). İçerik: kişinin tüm kaydı (ücret dahil, çözülmüş), departman/birim/yönetici/kadro hastanesi adları, efor, ayrılış ve
   silinme zamanı, denetimde kişiye değinen kayıt sayısı. Her indirme `privacy.subject_export` olarak denetime yazılır.
2. **Toplu personel dökümü:** `GET /api/excel/staff` (Liste ekranında "Excel'e aktar"; her oturumlu kullanıcı) tüm kadroyu
   maaş/maliyetle verir; `excel.export` (tür + satır sayısı) olarak denetlenir. Tek kişinin başvurusu için 1. adım kullanılır.
3. **Düzeltme:** ad, unvan, işe başlama tarihi, fotoğraf "Düzenle" penceresinden (denetimli); ücret ve yapı değişikliği
   senaryo ile.
4. **Silme:** kişi ayrıldıysa ayrılış tarihiyle işaretlenir; saklama süresi açıksa süre sonunda silinir. Hemen silme aracı
   yoktur (açık iş): gerekiyorsa veritabanı yöneticisi `docs/runbooks/` altındaki prosedürle elle yapar ve denetime not düşer.
5. Başvuru yazışması uygulama dışında (kurumun KVKK süreci) tutulur.

## 9. Fotoğraf

- Yalnız admin yükler/siler (`PUT|DELETE /api/people/:id/photo`, `requireAdmin`); görüntüleme oturum ister.
- Yükleme penceresinde not: **"Kişinin fotoğraf için aydınlatılmış olması gerekir."** (`personEdit.photoConsent`).
  Aydınlatma metni ve gerekiyorsa açık rıza **avukat onayı bekler.**
- Yalnız JPEG/PNG/WebP (içerikteki sihirli baytlara göre), en çok 3 MB; 512×512 kare WebP'ye çevrilir; **EXIF, ICC, XMP
  atılır** (`server/src/storage/photo.ts`, `tests/org-api.test.ts` "EXIFli JPEG ... EXIF yok").
- Blob kapsayıcısı özeldir, paylaşılan anahtar kapalıdır; uygulama yönetilen kimlikle okur ve fotoğrafı kendi üzerinden
  `private, no-store` ile verir; SAS bağlantısı verilmez. (Azure Blob deposu gerçek Azure'da denenmedi: IMPLEMENTATION_STATUS.)
- Örnek veride fotoğraf yoktur; baş harf rozeti gösterilir.

## 10. Şifreleme ve istemci

- Aktarımda TLS: Front Door HTTPS'e yönlendirir; PostgreSQL `require_secure_transport=on`, en az TLS 1.2; bağlantı dizesi
  `sslmode=verify-full`.
- Depolamada: Azure varsayılan depolama şifrelemesi + net ücret sütunu, senaryo işlemlerindeki ücret ve içe aktarma
  önizlemesi uygulama düzeyinde **AES-256-GCM**; anahtar Key Vault'ta `PAY-ENC-KEY` (rotasyon: `docs/runbooks/anahtar-rotasyonu.md`).
- İstemci: maaş verisi localStorage/IndexedDB'ye yazılmaz (`localStorage.setItem` semgrep kuralıyla yasak; IndexedDB kullanılmaz); tüm yanıtlar `Cache-Control: no-store`; maaş
  değeri günlüğe, URL'ye, hata iletisine yazılmaz (`tests/security.test.ts` günlük maskeleme).

## 11. Veri ihlali

72 saat bildirim prosedürü: `docs/runbooks/veri-ihlali-72-saat.md`.
