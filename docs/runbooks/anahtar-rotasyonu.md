# Çalıştırma kılavuzu: anahtar ve sır rotasyonu

> **Durum:** Hiç uygulanmadı (dağıtım yok). `PAY-ENC-KEY` için rotasyon **aracı yoktur**; aşağıdaki yöntem bir açık iştir.
>
> **Erişim yolu:** Key Vault internete kapalıdır; sır yazma yönetim düzleminden (Bicep yeniden dağıtımı ya da ARM), SQL psql
> işiyle yapılır: `erisim-yolu.md` §1, §2. Aşağıdaki "Key Vault'a yaz" adımları hep bu yolla.

| Sır | Nerede | Rotasyon | Kesinti |
|---|---|---|---|
| `ENTRA-CLIENT-SECRET` | Key Vault → Container Apps sırrı `entra-client-secret` | Basit (aşağıda §1) | Yok / birkaç saniye |
| `DATABASE-URL` + `DATABASE-APP-PASSWORD` (API girişi `org_sema_app`) | Key Vault → API `database-url`, migrate işi `database-app-password` | Basit (§2a) | Kısa (yeniden başlatma) |
| `DATABASE-URL-MIGRATE` (sunucu yöneticisi) | Key Vault → migrate ve psql işleri | Basit (§2b) | Yok (API kullanmaz) |
| `PAY-ENC-KEY` (ücret şifreleme anahtarı) | Key Vault → `pay-enc-key` | **Araç yok** (§3) | Bakım penceresi gerekir |

## 1. Entra istemci sırrı

Entra sırları süreli üretilir (ör. 12–24 ay); süresi dolarsa giriş durur. Takvime süre bitiminden en az 30 gün önce hatırlatma koyun.

1. Entra → Uygulama kayıtları → uygulama → Sertifikalar ve gizli diziler → **Yeni gizli dizi**. Değeri kopyalayın (bir kez görünür).
2. Key Vault `ENTRA-CLIENT-SECRET` yeni sürüm: `erisim-yolu.md` §1a (Bicep `entraClientSecret` parametresiyle yeniden dağıtım)
   ya da §1b (ARM ile tek sır).
3. Container Apps sırrı Key Vault başvurusudur; yeni sürümün alınması için revizyonu yeniden başlatın:
   `az containerapp revision restart -g <rg> -n <api> --revision <etkin-revizyon>`.
4. Doğrulama: yeni bir tarayıcı oturumunda Microsoft ile giriş. Açık oturumlar etkilenmez (oturum uygulamanın kendi çerezidir).
5. Eski sırrı Entra'da silin. Sızıntı şüphesinde sırayı tersine çevirin: önce eskiyi iptal edin (giriş birkaç dakika durur), sonra 1–3.

## 2. Veritabanı parolaları

API en az yetkili `org_sema_app` girişiyle bağlanır (`org_sema_rw` rolü; `audit_log` yalnız ekle/oku). Sunucu yöneticisini
yalnız migrate işi ve acil durum psql işi kullanır (`ops` kimliği; API kimliği bu sırrı okuyamaz).

### 2a. Uygulama girişi (`org_sema_app`)

1. Yeni parola: `openssl rand -base64 32` (en az 24 karakter).
2. Bicep `dbAppPassword` parametresiyle yeniden dağıtım (`erisim-yolu.md` §1a): `DATABASE-URL` ve `DATABASE-APP-PASSWORD`
   birlikte yeni sürüm alır. (ARM ile tek tek yazılacaksa ikisi de aynı parolayla yazılmalı; `DATABASE-URL`'de parola yüzde kodlu.)
3. Migrate işini çalıştırın (`kurulum.md` §5): girişin parolasını yeni değere eşitler (`org_sema_app girişi güncellendi`).
   Bu andan API yeniden başlayana kadar API'nin **yeni** bağlantıları eski parolayla reddedilir (havuzdaki açık bağlantılar sürer):
   2. ve 3. adımı ve 4. adımı arka arkaya yapın.
4. API revizyonunu yeniden başlatın; `/api/health` ve bir ekran (şema) açılır.

### 2b. Sunucu yöneticisi

1. `az postgres flexible-server update -g <rg> -n <pg> --admin-password '<yeni-parola>'` (yönetim düzlemi).
2. Bicep `dbAdminPassword` parametresiyle yeniden dağıtım ya da ARM ile `DATABASE-URL-MIGRATE` (`erisim-yolu.md` §1). Biçim:
   `postgres://<yönetici>:<yüzde-kodlu-parola>@<sunucu>:5432/org_sema?sslmode=verify-full`.
3. Doğrulama: migrate işi `güncel` ile biter. API etkilenmez.

Bicep yeniden dağıtılırsa `dbAdminPassword` ve `dbAppPassword` parametreleri de güncel olmalıdır; yoksa sırlar eski değere döner
(giriş parolaları değişmez, uyumsuzluk çıkar: 2a/2b'yi yineleyin).

## 3. `PAY-ENC-KEY` (ücret şifreleme anahtarı) — açık iş

### Bugünkü durum (kod okunarak)

- Tek anahtar, AES-256-GCM, biçim `iv(12) | tag(16) | şifreli` (`server/src/crypto.ts`). **Anahtar kimliği yok**: bir şifreli
  değerin hangi anahtarla yazıldığı anlaşılmaz; uygulama aynı anda yalnız bir anahtar bilir.
- Anahtarla şifreli veriler:
  - `people.pay_amount_enc` (her kişinin ücreti; saklama işi silinenlere `0` yazar, o da şifreli).
  - `scenario_ops.body` içinde `payAmountEnc` (base64): `setPay` ve `addPerson` işlemleri — onaylanmış ve arşivlenmiş senaryolar
    dahil.
  - `import_batches.payload.enc` (base64): yalnız `preview` durumundaki içe aktarma önizlemeleri; içe alma/vazgeçme/24 saat
    sonrası erişimde `null` yapılır.
- Anahtar değiştirilip uygulama yeniden başlatılırsa eski değerler çözülemez: şema, liste, senaryolar ve Excel ücret içeren her
  uçta hata verir. **Rotasyon aracı yazılmadı.**
- Veritabanı yedekleri (PITR 35 gün) yazıldıkları andaki anahtarla şifrelidir: eski anahtar, son yedek süresi dolana kadar
  saklanmalıdır (`yedek-geri-donus.md`).

### Ne zaman gerekir

Anahtarın sızdığı ya da sızmış olabileceği her durumda (`veri-ihlali-72-saat.md`). Periyodik rotasyon için önce araç gerekir.

### Elle yöntem (taslak, hiç denenmedi)

Yalnız bir geliştirici tarafından, önce staging'de üretimin kopyasıyla denenerek uygulanmalıdır.

1. Bakım penceresi duyurun. API kopya sayısını 0 yapın (yazma olmasın). PITR için anı not edin.
2. Bekleyen içe aktarma önizlemelerini düşürün (psql işi, olağan kip; `erisim-yolu.md` §2):
   `SQL=update import_batches set payload = null, status = 'discarded' where status = 'preview'` (yönetici dosyayı yeniden yükler).
3. Yeni anahtar üretin: `openssl rand -base64 32`. Çevrimdışı kopyasını kurum sır kasasına koyun.
4. Tek bir veritabanı işlemi içinde, eski ve yeni anahtarı bilen tek seferlik bir betikle:
   - her `people` satırında `pay_amount_enc` → eski anahtarla `decryptPay`, yeni anahtarla `encryptPay`;
   - her `scenario_ops` satırında `body.payAmountEnc` ve `body.person.payAmountEnc` alanları için aynı işlem (base64);
   - sayım: dönüştürülen satır sayıları önceki sayımlarla aynı olmalı; hata olursa işlem geri alınır.
   Betik `server/src/crypto.ts` işlevlerini kullanmalı; ücret değerini ekrana ya da günlüğe yazmamalıdır. VNet içinde, API
   imajıyla tek seferlik bir Container Apps işi olarak (migrate işi kalıbında; iki anahtar o işe geçici sır olarak) çalışmalıdır;
   `org_sema_app` yetkisi (`people`, `scenario_ops` güncelleme) yeter.
5. Key Vault `PAY-ENC-KEY` yeni sürümü yazın (`erisim-yolu.md` §1); API'yi başlatın; şema toplam maliyeti işlem öncesi değerle karşılaştırın.
6. Eski anahtarı Key Vault'ta **devre dışı** bırakın (silmeyin) ve çevrimdışı kopyayı son PITR yedeği süresi dolana kadar
   (35 gün) saklayın.

Önerilen kalıcı çözüm (son dal incelemesinde değerlendirilecek): şifreli değere anahtar kimliği öneki, birden çok anahtarı
okuyabilen yapılandırma ve sürümlü bir `pnpm pay-key:rotate` komutu (testli).
