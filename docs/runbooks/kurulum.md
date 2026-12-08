# Çalıştırma kılavuzu: kurulum (Azure) ve ilk açılış

> **Durum:** Bu kılavuz yazıldı ama **hiç uçtan uca uygulanmadı.** Abonelik yok; `az` bu geliştirme makinesinde kurulu değil,
> `infra/azure/main.bicep` derlenmedi ve dağıtılmadı. Docker imajı yerelde derlendi ve production kipinde çalıştırıldı
> (docs/IMPLEMENTATION_STATUS.md "Task 16"). Aşağıdaki `az` komutları ilk gerçek kurulumda denenip bu belge düzeltilmelidir.

## 0. Önkoşullar ve kararlar

- Azure aboneliği ve bir kaynak grubu; **AB bölgesi** seçimi (KVKK m.9 değerlendirmesi: `docs/KVKK.md` §6).
- Entra ID'de uygulama kaydı açabilen yetki (kurumun kiracısı).
- Kurulumu yapan makinede `az` (Azure CLI, Bicep dahil) ve Docker.
- Kurum kararları: saklama süresi (`docs/KVKK.md` §7), kullanıcı listesi (dar tutulmalı), "Özel durum" alanının kullanımı (§3).

## 1. Sırlar

```sh
openssl rand -base64 32        # PAY_ENC_KEY: net ücret şifreleme anahtarı (32 bayt)
openssl rand -base64 24        # PostgreSQL yönetici parolası (örnek)
```

**PAY_ENC_KEY kaybolursa veritabanındaki ücretler çözülemez.** Anahtarın bir kopyasını Key Vault dışında, kurumun sır
kasasında (çevrimdışı) saklayın. Rotasyon: `anahtar-rotasyonu.md`. Sırları kabuk geçmişine yazmamak için ortam
değişkeninden verin (`read -s` ile).

## 2. Entra ID uygulama kaydı

1. Entra yönetim merkezi → Uygulama kayıtları → Yeni kayıt. Hesap türü: **yalnız bu kuruluş dizinindeki hesaplar**
   (tek kiracı).
2. Platform: **Web**. Yönlendirme adresi: `https://<genel-adres>/api/auth/entra/callback`. Genel adres dağıtımdan sonra
   belli olur (Bicep çıktısı `entraRedirectUri`); 4. adımdan sonra buraya yazılır. Kurum alan adı bağlanırsa o adres de eklenir.
3. Sertifikalar ve gizli diziler → yeni istemci gizli dizisi → değer `entraClientSecret` parametresi olur (Key Vault
   `ENTRA-CLIENT-SECRET`). Süresi dolmadan yenileyin: `anahtar-rotasyonu.md`.
4. **`ENTRA_TENANT_ID` bir GUID olmalıdır** (Genel bakış → "Dizin (kiracı) kimliği", ör. `1b2c3d4e-…`). `common`,
   `organizations` ya da alan adı (`kurum.com.tr`) yazılmaz: uygulama dizine özgü uç kullanır ve kimlik belirtecindeki `tid`
   talebini bu değerle birebir karşılaştırır. `ENTRA_CLIENT_ID` = "Uygulama (istemci) kimliği".
5. Belirteç yapılandırması → isteğe bağlı talep (ID belirteci): **`acct`** eklenmesi önerilir. Uygulama `acct=1` olan
   (konuk) hesabı ya da başka kimlik sağlayıcısından (`idp`) geleni reddeder; `acct` yoksa yalnız `idp` denetimi kalır.
   `email` talebi de eklenebilir.
6. API izinleri: yalnız `openid`, `profile`, `email` (uygulamanın istediği kapsam). Yönetici onayı gerekmez.
7. Önerilir: Kurumsal uygulamalar → bu uygulama → Özellikler → **"Atama gerekli mi?" = Evet** ve yalnız uygulamayı kullanacak
   kişileri atayın (Entra katmanında ikinci kapı).

**İlk girişte bağlama nasıl çalışır:** Admin bir kullanıcıyı e-postayla ekler (Kullanıcılar ekranı ya da `admin:add`); kayıt
"bekleyen" durumdadır (Entra nesne kimliği yok). Kişi ilk Microsoft girişinde, **aynı kiracıdan** geliyorsa ve belirtecindeki
`preferred_username` ya da `email` talebi kayıttaki e-postayla (büyük/küçük harf duyarsız) eşleşiyorsa kayda bağlanır; sonraki
girişler (tid, oid) ile eşleşir. Yani bağlama, kiracı içindeki bu taleplere güvenir: kullanıcıyı Entra'daki **UPN/e-posta
adresiyle birebir** ekleyin; kiracı yöneticileri bu talepleri değiştirebildiği için kiracı yönetimi güvenilir kabul edilir.
Başka kiracıdan, konuk, kayıtsız ya da pasif hesap reddedilir ve `auth.denied` olarak denetlenir.

## 3. İmaj

```sh
az acr create -g <rg> -n <acr> --sku Standard --admin-enabled false
az acr login -n <acr>
docker build --platform linux/amd64 -f deploy/Dockerfile -t <acr>.azurecr.io/org-sema:<sürüm> .
docker push <acr>.azurecr.io/org-sema:<sürüm>
```

İmaj: API + derlenmiş web (`WEB_DIST_DIR=/app/web/dist`), `node` kullanıcısı (root değil), port 4380, sağlık `GET /api/health`.
Derleme adımı paket içinde "harness" geçerse durur (geliştirme sayfası üretimde olmamalı).

## 4. Altyapı (Bicep)

```sh
cp infra/azure/main.parameters.example.json main.parameters.json   # değerleri doldurun; sır yazmayın
az bicep build --file infra/azure/main.bicep                       # uyarısız olmalı (henüz hiç çalıştırılmadı)
az deployment group what-if -g <rg> -f infra/azure/main.bicep -p @main.parameters.json \
  -p payEncKey="$PAY_ENC_KEY" entraClientSecret="$ENTRA_CLIENT_SECRET" dbAdminPassword="$DB_ADMIN_PASSWORD"
az deployment group create  -g <rg> -f infra/azure/main.bicep -p @main.parameters.json \
  -p payEncKey="$PAY_ENC_KEY" entraClientSecret="$ENTRA_CLIENT_SECRET" dbAdminPassword="$DB_ADMIN_PASSWORD"
```

Çıktılar: `publicUrl` (Front Door adresi; uygulamanın `PUBLIC_URL`'i), `entraRedirectUri` (2. adımdaki yönlendirme adresine
yazılır), `migrateJobName`, `apiAppName`, `keyVaultName`. Açılanlar: VNet, PostgreSQL Flexible Server (`org_sema`, özel
erişim, TLS zorunlu, 35 gün PITR), Storage (`photos` kapsayıcısı özel, paylaşılan anahtar kapalı), Key Vault (RBAC;
`DATABASE-URL`, `PAY-ENC-KEY`, `ENTRA-CLIENT-SECRET`), Container Apps ortamı + API (en az 1 kopya) + migration işi, Log
Analytics + Application Insights, Front Door Premium + WAF.

Dağıtımda doğrulanacaklar (hiç denenmedi): Key Vault başvurularının özel uç nokta üzerinden çözülmesi; `TRUST_PROXY_HOPS=2`'nin
gerçek istemci IP'sini verdiği (hız sınırı); WAF'ın (dev/staging Detection) .xlsx ve fotoğraf yüklemesini engellemediği;
`sslmode=verify-full` ile PostgreSQL sertifikasının Node'un kök deposuyla doğrulandığı.

## 5. Veritabanı şeması (migration)

API ilk açıldığında tablolar yoktur; önce migration işi çalışır:

```sh
az containerapp job start -g <rg> -n <migrateJobName>
az containerapp job execution list -g <rg> -n <migrateJobName> -o table   # Succeeded olmalı
az containerapp revision restart -g <rg> -n <apiAppName> --revision <etkin-revizyon>
```

Komut `node server/src/migrate.ts`; çıktı `uygulandı: 001_core.sql, …` ya da `güncel`. Eşzamanlı çalıştırma danışma kilidiyle
sıralanır. Yerelde: `pnpm db:migrate`.

**Üretimde tohum (örnek veri) çalışmaz** (`seed.ts` production'da reddeder). Veri yalnız içe aktarma ve ekranlardan girer.

## 6. İlk yönetici: `admin:add`

Kapsayıcıda pnpm yoktur; komut doğrudan Node ile çalışır:

```sh
az containerapp exec -g <rg> -n <apiAppName> --command "node server/src/cli/addAdmin.ts ad.soyad@kurum.com.tr Ad Soyad"
```

Yerelde (depo kökünde): `DATABASE_URL=postgres://… pnpm admin:add <e-posta> [ad soyad]`.

Çıktılar (`server/src/cli/addAdmin.ts` kaynağından birebir; `<e-posta>` verilen adres):

| Durum | Çıkış kodu | İleti |
|---|---|---|
| Yeni kayıt | 0 | `Bekleyen yönetici kaydı açıldı: <e-posta>. Kişi ilk Microsoft girişinde bu kayda bağlanır.` |
| Zaten etkin yönetici | 0 | `<e-posta> zaten etkin bir yönetici; değişiklik yapılmadı.` |
| `user` rolünde ya da pasif | 0 | `<e-posta> yönetici yapıldı ve etkinleştirildi.` |
| Argüman yok | 2 | `Kullanım: pnpm admin:add <e-posta> [ad soyad]` |
| Geçersiz e-posta | 1 | `Geçerli bir e-posta adresi yazın.` |
| Ad 200 karakteri aşıyor | 1 | `Ad soyad en çok 200 karakter olabilir.` |
| Yapılandırma hatası | 1 | `Yönetici eklenemedi: yapılandırma geçersiz (<kural>).` |
| Veritabanı hatası | 1 | `Yönetici eklenemedi: veritabanına bağlanılamadı ya da kayıt yazılamadı.` |

Kiracı: Entra yapılandırılmışsa `ENTRA_TENANT_ID`, değilse `dev`. Her yazma tek transaction ve denetim kaydıdır (aktör yok,
`source: cli`; Denetim ekranında "Sistem"). Adres ve parola hiçbir iletide yazdırılmaz. Kurtarma için de aynı komut kullanılır
(pasif ya da düşürülmüş yöneticiyi yeniden yönetici yapar).

## 7. İlk giriş ve bordro parametreleri (maliyetler bundan önce anlamsızdır)

1. Yönetici `publicUrl` adresinde "Microsoft ile giriş" yapar; Denetim ekranında `auth.login` görünür.
2. **Bordro parametreleri:** üretimde tohum çalışmadığı için hiçbir yıl tanımlı değildir; maliyetler hesaplanmaz ve ekranlar bunu
   bildirir (ör. "Bu yıl için bordro parametresi tanımlı değil. Önce Parametreler ekranından yılı ekleyin."). Yönetim → **Parametreler** → **"İlk yılı ekle"**
   → yılın değerlerini girin (asgari ücret, SGK işçi/işveren ve işsizlik oranları, teşvik puanı, PEK üst sınırı, SGDP oranları,
   gelir vergisi dilimleri, damga vergisi, asgari ücret istisnası) → **Kaydet**.
3. Değerler kaydedildiğinde **"Doğrulandı" kapalıdır** (`verified: false`); tüm maliyet ekranlarında "… bordro parametreleri henüz
   doğrulanmadı" bandı görünür. Bir yönetici her değeri resmî kaynakla karşılaştırır, kaynak bağlantılarını ve erişim tarihini
   **"Kaynak notu"** alanına yazar (ekran bağlantıları tıklanır gösterir), sonra **"Doğrulandı"**yı açıp kaydeder.
   Geliştirmede kullanılan 2026 kaynakları (erişim 2026-12-08; yöneticinin yeniden doğrulaması gerekir):
   - Asgari ücret: GİB "Asgari ücretten yapılan kesintiler" PDF; ÇSGB https://www.csgb.gov.tr/poco-pages/asgari-ucret/
   - SGK prim oranları: https://www.sgk.gov.tr/Content/Post/c7812ea8-5087-413f-aeb5-d3c1d153e11a/Isveren-Prim-Oranlari-2026-01-13-04-52-38
   - PEK: https://www.sgk.gov.tr/Content/Post/2e0c9e1a-2cfe-4456-af10-49d3de0c58ba/Prime-Esas-Kazanc-Miktarlari-2026-01-14-10-35-39
   - Gelir vergisi tarifesi, damga vergisi, asgari ücret istisnası: GİB yayınları (tam adresler `server/src/seed.ts`
     `SEED_PARAMS_2026.sourceNote` ve IMPLEMENTATION_STATUS "2026 bordro parametreleri").
   - Bilinen not: ÇSGB sayfasının dipnotu işveren SGK'yı %20,75 yazıyor; SGK tablosu %21,75. Doğrularken bakın.
4. Sonraki yıllar için Parametreler → **"Yeni yıl"** seçili yılın değerlerini kopyalar (doğrulandı kapalı, kaynak notu boş).

## 8. Veri: Excel içe aktarma

Yönetim → **İçe aktar** → şablonu indir → doldur (sicil kurum içi numaradır, TC kimlik değil; "Özel durum"a sağlık bilgisi
yazmayın: `docs/KVKK.md` §3) → yükle (≤5 MB .xlsx) → satır/sütun hatalarını düzelt → önizleme → içe al. İçe alma tek işlemde
canlıya yazar ve denetlenir.

## 9. Kullanıcılar ve saklama

- Yönetim → **Kullanıcılar**: yalnız kadro maliyetini görmesi gereken kişileri ekleyin (iki rol de maaşı görür).
- Yönetim → **Ayarlar**: saklama süresi kurum kararıdır; varsayılan kapalı.

## 10. Duman denetimi

```sh
curl -sS https://<publicUrl>/api/health           # {"ok":true}
curl -sSI https://<publicUrl>/ | grep -i -E 'content-security-policy|strict-transport|cache-control'
```

Tarayıcıda: giriş ekranı, geliştirme girişi yok, konsolda CSP ihlali yok; giriş → Şema; Denetim'de `auth.login`.

## 11. Sürüm güncelleme

1. Yeni imaj etiketini derleyip itin (3. adım).
2. Migration işinin imajını güncelleyip çalıştırın:
   `az containerapp job update -g <rg> -n <migrateJobName> --image <imaj>` → `az containerapp job start …` → Succeeded.
3. `az containerapp update -g <rg> -n <apiAppName> --image <imaj>`; `/api/health` ve tarayıcı denetimi.
4. Geri dönüş: önceki etiketle 3. adım (migration'lar yalnız ileri gider; şema değiştiren sürümde `yedek-geri-donus.md`).

## Yerelde imajı denemek (T16'da yapılan)

```sh
docker build -f deploy/Dockerfile -t org-sema:yerel .
docker run --rm --env-file <dosya> -p 127.0.0.1:4380:4380 org-sema:yerel
```

`<dosya>`: `NODE_ENV=production`, `DATABASE_URL=postgres://<kullanıcı>@host.docker.internal:5432/org_sema`, rastgele
`PAY_ENC_KEY`, GUID biçimli `ENTRA_TENANT_ID` + `ENTRA_CLIENT_ID` + `ENTRA_CLIENT_SECRET`, `PUBLIC_URL=http://localhost:4380`,
`PHOTO_STORE=azure` + `AZURE_STORAGE_ACCOUNT_URL=https://<hesap>.blob.core.windows.net` (üretimde yerel fotoğraf deposu
başlatılmaz). Gerçek Entra olmadan yalnız giriş ekranı açılır. Geliştirme veritabanındaki ücretler geliştirme anahtarıyla
şifreli olduğundan bu kipte maliyet ekranları açılmaz; bu yalnız imajın başladığını ve web'i doğru başlıklarla sunduğunu gösterir.
