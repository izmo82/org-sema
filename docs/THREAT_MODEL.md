# Tehdit modeli (STRIDE)

Kapsam: tarayıcı (React SPA) → Azure Front Door + WAF → Container Apps (Fastify API, derlenmiş web'i de sunar) →
PostgreSQL / Blob / Key Vault; kimlik Microsoft Entra ID. Kod başvuruları 2026-12-08 sürümüne göredir. Bir kontrolün
"test" sütunundaki dosya o kontrolü otomatik sınar; "—" otomatik test olmadığını, "elle" yalnız elle gözlendiğini söyler.
Dağıtım kontrolleri (Bicep) yazıldı ama **derlenmedi ve dağıtılmadı** (docs/IMPLEMENTATION_STATUS.md).

## Varlıklar

| Varlık | Neden değerli |
|---|---|
| **Maaş verisi** | net ücret, türetilen işveren maliyeti; en hassas iş verisi (KVKK) |
| **Fotoğraf** | kişinin yüzü; kimliği doğrudan belirler |
| **Oturum** | oturum çerezi + CSRF belirteci; ele geçen oturum maaş verisine erişir |
| **İçe aktarma dosyası** | yöneticinin yüklediği .xlsx; tüm kadro + ücretler; ayrıştırıcıya saldırı yüzeyi |
| **Senaryo onayı** | canlı yapıyı ve ücretleri tek işlemde değiştirir |

Güven sınırları: (1) internet ↔ Front Door, (2) Front Door ↔ Container Apps girişi, (3) API ↔ veri hizmetleri (VNet içi),
(4) API ↔ Entra ID.

## STRIDE tablosu

| # | Varlık | STRIDE | Tehdit | Kontrol | Test / kanıt |
|---|---|---|---|---|---|
| S1 | Oturum | Spoofing | Kayıtsız ya da başka kiracıdan Microsoft hesabıyla giriş | Dizine özgü Entra ucu, code + PKCE S256, nonce, state çerezi; `tid` kiracıya eşit olmalı; yalnız adminin eklediği (tid, oid) ya da aynı kiracıda bekleyen e-posta kaydı; konuk (`acct=1`/yabancı `idp`) ve pasif hesap reddi | `tests/auth.test.ts` "Entra ID girişi (sahte OIDC)" (gerçek Entra değil) |
| S2 | Oturum | Spoofing | Geliştirme girişinin üretimde açık kalması | `POST /api/auth/dev-login` yalnız `NODE_ENV` açıkça development/test ve publicUrl yerelse kayıtlı; üretim paketinde dev giriş formu yok (`import.meta.env.DEV`) | `tests/auth.test.ts` "production config'te uç yok: 404"; `server/src/config.test.ts` "devLoginAllowed"; T16 tarayıcı: üretim imajında `.dev-login` yok (`task-16-evidence/prod-csp-browser.md`) |
| S3 | Oturum | Spoofing | Oturum sabitleme | Girişte eski oturum silinir, yeni rastgele belirteç; çerez HttpOnly, SameSite=Lax, üretimde Secure | `tests/auth.test.ts` "oturum sabitleme yok", "çerez HttpOnly + SameSite=Lax", "cookieSecure iken çerez Secure" |
| T1 | Maaş verisi | Tampering | `user` rolünün ya da oturumsuz isteğin yazma ucu çağırması | Her yazma ucu `requireAdmin`; rota envanteri testi her `/api` ucunu tabloyla eşler | `tests/authz.test.ts` "rota envanteri", "user oturumuyla 403", "oturumsuz 401" |
| T2 | Maaş verisi | Tampering | CSRF ile adminin tarayıcısından yazma | Durum değiştiren her istekte Origin = PUBLIC_URL kökeni + `x-csrf-token` = oturum CSRF; yüzde kodlu yol atlatamaz | `tests/auth.test.ts` "CSRF ve çıkış"; `tests/authz.test.ts` "CSRF belirteci yok → 403", "Origin yok → 403"; `tests/org-api.test.ts` "yazma uçları Origin olmadan 403" |
| T3 | Maaş verisi | Tampering | Geçersiz/fazla alanlı gövdeyle beklenmeyen yazma | Zod sıkı şemalar (bilinmeyen alan 400); canlı ücret/yapı yalnız senaryoyla | `tests/org-api.test.ts` "ücret, birim, yönetici canlıda değiştirilemez (sıkı şema 400)"; `tests/security.test.ts` "ZodError → 400" |
| T4 | Senaryo onayı | Tampering | Eşzamanlı iki admin; eski görüntüyle onay canlıyı bozar | Revizyon numarası (eski → 409), onayda canlı sürüm + çakışma denetimi, tek transaction | `tests/scenarios-api.test.ts` "eski revizyon 409", "eski revizyonla onay 409 staleRevision", "çakışma ... canlı değişmez" |
| T5 | Senaryo onayı | Tampering | Senaryo değişikliğinin onaysız canlıya sızması | Senaryo = canlı + işlem günlüğü (kopya yok); canlı tablolara yalnız `approve` yazar | `tests/scenarios-api.test.ts` "onay ... tek transaction'da uygulanır" |
| T6 | İçe aktarma dosyası | Tampering | Zip bombası, makro, ZIP64, bozuk kapsayıcı; formül değerlendirme | Yalnız .xlsx + zip imzası, 5 MB gövde, açılmış boyut ≤64 MB ve girdi sayısı sınırı, `vbaProject` reddi, hücre değerleri (formül değerlendirilmez, önbellekli sonuç) | `server/src/excel/excel-parse.test.ts` "sıkıştırma bombası ... makro reddedilir", "zip olmayan içerik", "bozuk zip"; `tests/excel-api.test.ts` "6 MB dosya 413; .xls 400" |
| T7 | İçe aktarma dosyası | Tampering | Önizleme ile onay arasında canlının değişmesi | Önizleme canlı sürümünü saklar; onayda farklıysa 409 stale; 24 saat sonra batchExpired | `tests/excel-api.test.ts` "409 stale", "24 saatten eski önizleme: onay 409 batchExpired" |
| T8 | Maaş verisi | Tampering | Dışa aktarılan Excel'de formül enjeksiyonu (`= + - @`) | `safeCell` kaçışı | `server/src/excel/excel-parse.test.ts` "formül başlatan karakterler kaçışlanır"; `tests/excel-api.test.ts` "\"=\" ile başlayan ad kaçışlı" |
| T9 | Fotoğraf | Tampering | Görüntü diye zararlı dosya; dev boyutlu görüntü | Sihirli bayt denetimi (ad/başlık değil), JPEG/PNG/WebP, 3 MB, 40 MP sınırı, sharp ile yeniden kodlama 512×512 WebP | `tests/org-api.test.ts` "adı/türü PNG gösterilen .exe 400; GIF 400 ... 3 MB üstü 413", "sihirli bayt denetimi" |
| R1 | Tüm varlıklar | Repudiation | Kimin neyi değiştirdiğinin inkârı; ele geçirilmiş uygulamanın denetim kaydını silmesi/değiştirmesi | Her yazma aynı transaction'da `audit_log` (aktör, işlem, kaynak, ayrıntı); CLI işlemleri aktörsüz + `source: cli`; denetim ekranı süzgeçli. API en az yetkili `org_sema_app` girişiyle bağlanır (`org_sema_rw`: `audit_log` yalnız INSERT/SELECT, DDL yok; `007_app_role.sql`); yönetici girişi yalnız migrate/psql işlerinde, ayrı yönetilen kimlikle (API kimliği o sırrı okuyamaz) | `tests/admin-api.test.ts` "denetim kaydı", "admin:add ... sistem aktörüyle denetlenir"; `web/src/admin/auditModel.test.ts`; `tests/app-role.test.ts` "audit_log: ekler ve okur; değiştiremez, silemez, boşaltamaz", "olağan uygulama yazmaları geçer"; API test takımı `TEST_APP_ROLE=org_sema_rw` ile 292/292 (`task-16-evidence/round1-app-role-api-suite.txt`); Bicep sır düzeyi RBAC (derlenmedi) |
| R2 | Maaş verisi | Repudiation | Toplu maaş dökümünün izsiz alınması | `excel.export` (tür + satır sayısı), `privacy.subject_export` | `tests/excel-api.test.ts` "denetimde tür + satır sayısı (maaş yok)"; `tests/org-api.test.ts` "privacy.subject_export yazılır" |
| I1 | Maaş verisi | Information disclosure | Maaşın günlüğe, URL'ye, hata iletisine düşmesi | pino maskeleme (çerez, CSRF, `payAmount`), sorgu dizesi günlüğe yazılmaz, hata işleyici iç ayrıntı vermez (500 → correlationId), Zod hataları değer içermez; semgrep `maas-log-sizintisi` | `tests/security.test.ts` "günlük maskeleme (gerçek pino çıktısı)", "500 yanıtı yığın izi ve ileti içermez", "bozuk JSON 400, değer yansıtılmaz" |
| I2 | Maaş verisi | Information disclosure | Tarayıcı/vekil önbelleği, istemci depolaması | Her `/api` yanıtında ve `index.html`'de `Cache-Control: no-store`; yalnız maaş içermeyen karma adlı `/assets/*` `public, max-age=31536000, immutable`; localStorage yazımı semgrep ile yasak | `tests/security.test.ts` "her /api yanıtında cache-control: no-store"; `tests/web-dist.test.ts` "CSP, no-store, nosniff", "karma adlı /assets/* bir yıl immutable …", "/api yanıtları no-store kalır" |
| I3 | Maaş verisi | Information disclosure | Veritabanı ya da yedek sızıntısı | Net ücret, senaryo işlemlerindeki ücret ve içe aktarma önizlemesi AES-256-GCM (anahtar Key Vault); Azure depolama şifrelemesi; PG özel ağda, TLS zorunlu | `server/src/crypto.test.ts`; `tests/db.test.ts` "ücretler şifreli: ham bytea düz metin içermez"; `tests/excel-api.test.ts` "payload şifreli"; Bicep (derlenmedi) |
| I4 | Maaş verisi | Information disclosure | XSS ile oturumdaki verinin çalınması | Sıkı CSP (`script-src 'self'`, `style-src 'self'`, satır içi yok, `frame-ancestors 'none'`), React kaçışı, HttpOnly çerez, nosniff | `tests/security.test.ts` CSP başlığı; `tests/web-dist.test.ts`; T16 tarayıcı: üretim paketi gerçek CSP altında 0 ihlal + pozitif kontrol (`task-16-evidence/prod-csp-browser.md`) |
| I5 | Fotoğraf | Information disclosure | Herkese açık Blob bağlantısı ya da EXIF'te konum | Kapsayıcı özel, paylaşılan anahtar kapalı, özel uç nokta; API `private, no-store` ile verir, SAS yok; EXIF/ICC/XMP atılır | `tests/org-api.test.ts` "EXIFli JPEG yüklenir; ... EXIF yok; private, no-store"; Azure Blob **gerçekte denenmedi** |
| I6 | Maaş verisi | Information disclosure | Geniş erişim listesi (her rol maaşı görür) | Tasarım kararı; erişim dar tutulur, pasifleştirme anında etkili | `tests/auth.test.ts` "pasifleştirilen kullanıcının açık oturumu bir sonraki istekte 401"; süreç: `docs/KVKK.md` §4 |
| I7 | Oturum | Information disclosure | Oturumun uzun süre geçerli kalması | 30 dk boşta, 12 saat mutlak; süresi dolan satır silinir | `tests/auth.test.ts` "31 dk boşta kalan oturum 401", "12 saat mutlak süre" |
| D1 | Tüm varlıklar | Denial of service | İstek seli, kaba kuvvet; aynı NAT arkasındaki hastane kullanıcılarının ortak kovayı tüketmesi | Uygulama: `/api` genel 300/dk/IP, `/api/auth/*` 20/dk/IP, gövde 1 MB (içe aktarma 5 MB); bellekten sunulan statik web hız sınırı dışı (DB'ye dokunmaz); kenar: WAF + `/api/auth/` 60/dk/IP | `tests/security.test.ts` "hız sınırı", "gövde sınırı 1 MB"; `tests/web-dist.test.ts` "statik rotalar hız sınırına girmez …"; WAF kuralı Bicep'te (derlenmedi) |
| D2 | İçe aktarma dosyası | Denial of service | Büyük zip açılışı olay döngüsünü bloklar | 64 MB açılmış sınırı; yalnız admin | `server/src/excel/excel-parse.test.ts` (sınır); bilinen sınır: eşzamanlı `inflateRawSync` (ertelendi) |
| E1 | Senaryo onayı | Elevation of privilege | `user`ın kendini admin yapması; son adminin kendini düşürmesi | Kullanıcı uçları admin; rol bir sonraki istekte geçerli; son admin 409 | `tests/admin-api.test.ts` "kendini pasifleştiren/düşüren son admin 409"; `tests/authz.test.ts` |
| E2 | Tüm varlıklar | Elevation of privilege | Front Door'u (WAF, kenar hız sınırı) atlayıp kaynağa doğrudan istek; o yolda X-Forwarded-For sahteciliğiyle hız sınırını atlatma ve günlükteki IP'yi sahteleme | Kaynak kilidi: `FRONT_DOOR_ID` verilince `X-Azure-FDID` bu profilin kimliği değilse 403 (yalnız `GET /api/health` muaf), hız sınırından önce; Container Apps girişi `AzureFrontDoor.Backend` IPv4 aralıklarıyla sınırlı (Bicep `ipSecurityRestrictions`). `trustProxy` yalnız yapılandırılan sayıda vekile (asla `true`); `TRUST_PROXY_HOPS=2` yalnız kaynak kilitliyken doğru (gerekçe Bicep `appEnv`) | `tests/front-door.test.ts` (başlık yok/yanlış/çift 403, doğru geçer, sağlık muaf, reddedilen istek sınır kovasına girmez, yapılandırma yoksa etkisiz); `tests/security.test.ts` "ters vekil güveni"; gerçek süreç: `task-16-evidence/round1-fdid-live.txt`; Front Door'un gerçek başlığı ve IP kısıtı **dağıtımda denenmedi** |
| E3 | Tüm varlıklar | Elevation of privilege | Yanlış veritabanına bağlanma / üretimde tohum | `assertOrgDb` yalnız `org_sema(_test)`; üretimde tohum reddi; üretimde geliştirme anahtarı reddi | `tests/db.test.ts` "assertOrgDb", "üretimde tohum reddedilir"; `server/src/config.test.ts` |

## Açık riskler (dağıtım öncesi kapatılmalı ya da kabul edilmeli)

İşletim erişimi: veri hizmetleri internete kapalı; çalıştırma kılavuzları psql işi, yönetim düzlemi ve geri alınan geçici kurallar
üzerinden çalışır (`docs/runbooks/erisim-yolu.md`); geçici kural açık kalırsa veri düzlemi internete açılır (geri alma adımı ve
olay kaydı zorunlu).

1. **Kaynak kilidi dağıtımda doğrulanmadı** (fix round 1'de eklendi; E2): uygulama `X-Azure-FDID` denetler ve giriş Front Door
   arka uç aralıklarıyla sınırlı, ama Container Apps girişi hâlâ `external: true`. Aralık listesi elle yenilenir (Microsoft
   değiştirir); liste boş verilirse yalnız başlık denetimi kalır. `FRONT_DOOR_ID` gizli değildir: başka bir Front Door profili
   başlığı taklit edemez (Front Door gelen `X-Azure-FDID`'yi kendi değeriyle ezer; Microsoft belgesine göre, denenmedi), ama IP kısıtı yoksa doğrudan istekte
   başlık sahtelenebilir — kimlik bilinirse. Daha sıkı seçenek: `internal` ortam + Front Door Premium Private Link kaynağı.
2. **WAF ↔ yükleme:** Microsoft_DefaultRuleSet ikili .xlsx ve görüntü gövdelerinde yanlış pozitif verebilir; staging'de
   Detection kipinde denenmeli.
3. **Veritabanı rolleri** (fix round 1'de eklendi; R1): API `org_sema_app` (`org_sema_rw`) ile bağlanır. Kalan: yönetici
   parolası yine parola tabanlı (Entra ile yönetilen kimlik girişi açık iş); `org_sema_rw` uygulama tablolarında DELETE yapabilir
   (uygulama gerektirir); gelecekteki migration'ların açacağı tablolar varsayılan yetkiyle tam yazılabilir olur (yalnız-ekleme
   tablo açan migration yetkiyi kendisi daraltmalı). Gerçek Azure'da (azure_pg_admin, CREATEROLE) migration ve giriş açılışı denenmedi.
4. **Anahtar rotasyonu aracı yok** (`docs/runbooks/anahtar-rotasyonu.md`).
5. **Özel nitelikli veri:** "Özel durum" serbest metni sağlık verisi taşıyabilir (`docs/KVKK.md` §3).
6. **Gerçek Entra kiracısı, Azure Blob, Front Door ve TLS zinciri** hiç denenmedi.
7. Application Insights kaynağı açılır ama uygulama telemetri göndermez; alarm kuralı yok.
