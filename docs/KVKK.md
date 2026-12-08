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
| Kenar günlüğü: istemci IP, istek yolu ve sorgu dizesi, durum, WAF kararı | Front Door tanılama ayarı (`FrontDoorAccessLog`, `FrontDoorWebApplicationFirewallLog`, `FrontDoorHealthProbeLog`) → Log Analytics | güvenlik, ihlal incelemesi | avukat onayı bekler | Log Analytics 30 gün (prod 90) |
| Veritabanı günlüğü: bağlantı, hata; hatalı ifadenin metni | PostgreSQL tanılama ayarı (`PostgreSQLLogs`) → Log Analytics | işletim, güvenlik | avukat onayı bekler | Log Analytics 30 gün (prod 90) |
| İşletim sorgusu çıktısı (psql işi) | Container Apps iş günlüğü → Log Analytics | başvuru, ihlal, onarım (`docs/runbooks/erisim-yolu.md` §2) | avukat onayı bekler | Log Analytics 30 gün (prod 90) |
| Veritabanı yedekleri | PostgreSQL PITR | felaket kurtarma | avukat onayı bekler | 35 gün |

### İşlenmeyen veriler

TC kimlik no, doğum tarihi, adres, telefon, sağlık verisi **işlenmez**: şemada bu alanlar yok, Excel şablonunda sütunu yok.

## 3. Özel nitelikli veri riski: "Özel durum" alanı

`people.special_case` serbest metindir. Bir kişinin engelli olduğunu ya da bir hastalığını gösteren not **sağlık verisi**,
yani KVKK m.6 kapsamında özel nitelikli kişisel veri sayılabilir; bu, tasarımın "sağlık verisi işlenmez" ilkesiyle çelişir.
Alanın maaş gibi tüm kullanıcılara görünmesi riski büyütür.

**Yapılan (2026-12-08, düzeltme turu 1):** Ekran ipucu ve Excel şablonu artık yalnız sağlık içermeyen örnek verir ve uyarır:
"Ör. yarı zamanlı, stajyer. Sağlık bilgisi yazmayın." (`web/src/i18n/tr.ts` `person.specialCaseHint`;
`server/src/excel/template.ts`). Örnek veri ve test verisindeki eski "Engelli indirimli" örneği "Stajyer" oldu
(`server/src/seed.ts`). Uygulama alana yazılanı denetlemez: uyarı bir yönlendirmedir, engel değildir.

**Açık karar (kurum + avukat):** ya (a) alana yalnız sağlık içermeyen notlar yazılır (bugünkü yönlendirme) ve kurum bunu
yöneticilere yazılı bildirir, ya da (b) engellilik indirimi maliyete etki eden ayrı bir evet/hayır alanı olarak m.6
dayanağıyla işlenir ve erişimi ayrıca değerlendirilir. **Avukat onayı bekler.** Kurulumdan önce mevcut kayıtlarda sağlık
bilgisi olup olmadığı psql işiyle (`docs/runbooks/erisim-yolu.md` §2) gözden geçirilmelidir; ör.
`select count(*) from people where special_case is not null` ve gerekirse içerik, admin gözetiminde.

## 4. Erişim — dar tutulmalı

- Giriş yalnız yöneticinin eklediği kişilere açıktır (Entra ID; kayıtlı olmayan, pasif ya da konuk hesap reddedilir).
- İki rol vardır: `admin` ve `user`. **İkisi de maaş ve maliyet dahil her şeyi görür**; `user` hiçbir şey yazamaz.
  Bu yüzden erişim listesi **dar tutulmalıdır**: yalnız kadro maliyetini görmesi gereken kişiler eklenir, ayrılan ya da görev
  değiştiren kullanıcı aynı gün pasifleştirilir (Kullanıcılar ekranı). Rol değişikliği ve pasifleştirme bir sonraki istekte
  geçerlidir.
- Her yazma ucu sunucuda oturum + `admin` + CSRF (Origin + belirteç) + Zod doğrulaması + denetim kaydı ister; menü gizlemek
  güvenlik sayılmaz (`tests/authz.test.ts` rota envanteri).
- Veritabanında API, en az yetkili `org_sema_app` girişiyle bağlanır (`org_sema_rw` rolü; `server/migrations/007_app_role.sql`):
  `audit_log`'a yalnız ekleyip okuyabilir, değiştiremez ve silemez; şema değiştiremez. Yönetici girişi yalnız migration işinde ve
  acil durum psql kipindedir (`tests/app-role.test.ts`).
- Kaynak kilidi: API yalnız kurumun Front Door profilinden gelen isteği kabul eder (`FRONT_DOOR_ID`, `X-Azure-FDID`;
  `tests/front-door.test.ts`); Azure'da denenmedi (IMPLEMENTATION_STATUS).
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
| Microsoft Azure | Container Apps, PostgreSQL Flexible Server, Blob Storage, Key Vault, Log Analytics (uygulama, Front Door/WAF, PostgreSQL ve psql işi günlükleri), Application Insights | §2'deki tüm veri | Bicep yalnız AB bölgelerine izin verir (`infra/azure/main.bicep` `location`, varsayılan `westeurope`) |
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
- **Günlükler:** IP adresleri (uygulama ve Front Door/WAF günlükleri), PostgreSQL hata günlüğündeki ifade metni ve psql işi
  çıktısı Log Analytics'te 30 gün (prod 90).
- Silmeyi zamanlayan iş yalnız doğrudan çağrılarak test edildi (`tests/org-api.test.ts` "saklama"); zamanlayıcı yalnız elle
  gözlenmeli (docs/IMPLEMENTATION_STATUS.md).

Bu kalıntıların her biri için süre ve yöntem **avukat onayı bekler**; son dal incelemesinde değerlendirilecek.

## 8. İlgili kişi başvurusu (m.11) — adımlar

Başvuruya en geç 30 gün içinde yanıt verilir (m.13). Uygulamadaki adımlar:

1. **Kişinin kaydını dışa aktarma (tek kişi):** Admin şemada ya da listede kişiyi açar → "Düzenle" → **"Kişinin verisini
   indir"**. Sunucu ucu `GET /api/people/:id/export` (yalnız admin). Dosya adı `kvkk-<sicil>-<gün>.json` (adında yalnız sicil ve
   tarih). İçerik: kişinin tüm kaydı (ücret dahil, çözülmüş), departman/birim/yönetici/kadro hastanesi adları, efor, ayrılış ve
   silinme zamanı, denetimde kişiye değinen kayıt sayısı. Her indirme `privacy.subject_export` olarak denetime yazılır.

   **Dışa aktarmada olmayanlar:** denetim kaydındaki (`audit_log.detail`; ör. `person.update` önce/sonra ad ve unvan) ve
   senaryo işlemlerindeki (`scenario_ops.body`; ör. `addPerson`, ad/unvan değişikliği) **ad/unvan kopyaları** dosyaya girmez;
   dosyada yalnız denetim kayıt **sayısı** vardır. Başvuru bu kayıtları da kapsıyorsa (m.11 "kişisel verilerin işlenip
   işlenmediğini öğrenme", "işlenmişse bilgi talep etme") aşağıdaki iki sorgu psql işiyle, olağan kipte (`org_sema_app`,
   `docs/runbooks/erisim-yolu.md` §2) çalıştırılır. `<kişi-id>` dışa aktarma dosyasındaki `person.id` değeridir (uuid).
   Ücret alanı (`payAmountEnc`, şifreli) sorguda çıkarılır.

   ```sql
   select at, action, resource_type, resource_id, detail
     from audit_log
    where resource_id = '<kişi-id>' or strpos(detail::text, '<kişi-id>') > 0
    order by at;

   select s.name, s.status, o.seq, o.created_at,
          (o.body - 'payAmountEnc') #- '{person,payAmountEnc}' as body
     from scenario_ops o join scenarios s on s.id = o.scenario_id
    where strpos(o.body::text, '<kişi-id>') > 0
    order by o.created_at, o.seq;
   ```

   Çıktı Log Analytics'ten (`erisim-yolu.md` §2 sorgusu) alınır, başvuru dosyasına eklenir. **Uyarı:** bu çıktı, kişinin
   adı ve unvanıyla birlikte Log Analytics'te 30 gün (prod 90) kalır; sorgu başvuru kaydına not edilir. Sorgular
   `org_sema_test` üzerinde `org_sema_rw` rolüyle denendi (ücret alanının çıkarıldığı dahil:
   `.superpowers/…/task-16-evidence/round1-kvkk-sql.txt`); Azure'daki psql işinde denenmedi.
2. **Toplu personel dökümü:** `GET /api/excel/staff` (Liste ekranında "Excel'e aktar"; her oturumlu kullanıcı) tüm kadroyu
   maaş/maliyetle verir; `excel.export` (tür + satır sayısı) olarak denetlenir. Tek kişinin başvurusu için 1. adım kullanılır.
3. **Düzeltme:** ad, unvan, işe başlama tarihi, fotoğraf "Düzenle" penceresinden (denetimli); ücret ve yapı değişikliği
   senaryo ile.
4. **Silme:** kişi ayrıldıysa ayrılış tarihiyle işaretlenir; saklama süresi açıksa süre sonunda silinir. Hemen silme aracı
   yoktur (açık iş): gerekiyorsa SQL psql işiyle (`docs/runbooks/erisim-yolu.md` §2) çalıştırılır ve olay kaydına not düşülür.
   `audit_log` kayıtları uygulama girişiyle değiştirilemez ve silinemez; denetimdeki ad/unvan kopyalarını silmek ya da
   maskelemek acil durum kipini (yönetici girişi) ister ve **avukat onayı bekler** (denetim kaydının bütünlüğü ile silme
   hakkı çatışır).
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
- İstemci: maaş verisi localStorage/IndexedDB'ye yazılmaz (`localStorage.setItem` semgrep kuralıyla yasak; IndexedDB kullanılmaz); `/api` yanıtları ve `index.html` `Cache-Control: no-store`;
  parmak izli `/assets/*` dosyaları (derlenmiş kod, yazı tipi; kişisel veri ve maaş içermez) `public, max-age=31536000,
  immutable` (`tests/web-dist.test.ts`); maaş
  değeri günlüğe, URL'ye, hata iletisine yazılmaz (`tests/security.test.ts` günlük maskeleme).

## 11. Veri ihlali

72 saat bildirim prosedürü: `docs/runbooks/veri-ihlali-72-saat.md`.
