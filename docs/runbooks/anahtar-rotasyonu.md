# Çalıştırma kılavuzu: anahtar ve sır rotasyonu

> **Durum:** Hiç uygulanmadı (dağıtım yok). `PAY-ENC-KEY` için rotasyon **aracı yoktur**; aşağıdaki yöntem bir açık iştir.

| Sır | Nerede | Rotasyon | Kesinti |
|---|---|---|---|
| `ENTRA-CLIENT-SECRET` | Key Vault → Container Apps sırrı `entra-client-secret` | Basit (aşağıda §1) | Yok / birkaç saniye |
| `DATABASE-URL` (veritabanı yönetici parolası) | Key Vault → `database-url` | Basit (§2) | Kısa (yeniden başlatma) |
| `PAY-ENC-KEY` (ücret şifreleme anahtarı) | Key Vault → `pay-enc-key` | **Araç yok** (§3) | Bakım penceresi gerekir |

## 1. Entra istemci sırrı

Entra sırları süreli üretilir (ör. 12–24 ay); süresi dolarsa giriş durur. Takvime süre bitiminden en az 30 gün önce hatırlatma koyun.

1. Entra → Uygulama kayıtları → uygulama → Sertifikalar ve gizli diziler → **Yeni gizli dizi**. Değeri kopyalayın (bir kez görünür).
2. `az keyvault secret set --vault-name <kv> --name ENTRA-CLIENT-SECRET --value '<yeni-değer>'` (yeni sürüm oluşur).
3. Container Apps sırrı Key Vault başvurusudur; yeni sürümün alınması için revizyonu yeniden başlatın:
   `az containerapp revision restart -g <rg> -n <api> --revision <etkin-revizyon>`.
4. Doğrulama: yeni bir tarayıcı oturumunda Microsoft ile giriş. Açık oturumlar etkilenmez (oturum uygulamanın kendi çerezidir).
5. Eski sırrı Entra'da silin. Sızıntı şüphesinde sırayı tersine çevirin: önce eskiyi iptal edin (giriş birkaç dakika durur), sonra 1–3.

## 2. Veritabanı parolası

Uygulama bugün veritabanına **yönetici kullanıcıyla** bağlanır (tehdit modeli açık riski: ayrı, en az yetkili uygulama rolü
önerilir).

1. `az postgres flexible-server update -g <rg> -n <pg> --admin-password '<yeni-parola>'`.
2. Key Vault `DATABASE-URL` sırrını yeni parolayla yeniden yazın (parola URL içinde yüzde kodlu olmalı; Bicep `uriComponent`
   kullanır). Biçim: `postgres://<kullanıcı>:<parola>@<sunucu>:5432/org_sema?sslmode=verify-full`.
3. API revizyonunu yeniden başlatın; migrate işi de aynı sırrı kullanır, ayrıca bir şey gerekmez.
4. Doğrulama: `/api/health` 200 ve bir yönetici ekranı (şema) açılır.

Bicep yeniden dağıtılırsa `dbAdminPassword` parametresi de yeni parola olmalıdır; yoksa parola eskiye döner.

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
2. Bekleyen içe aktarma önizlemelerini düşürün: `update import_batches set payload = null, status = 'discarded' where status = 'preview';`
   (yönetici dosyayı yeniden yükler).
3. Yeni anahtar üretin: `openssl rand -base64 32`. Çevrimdışı kopyasını kurum sır kasasına koyun.
4. Tek bir veritabanı işlemi içinde, eski ve yeni anahtarı bilen tek seferlik bir betikle:
   - her `people` satırında `pay_amount_enc` → eski anahtarla `decryptPay`, yeni anahtarla `encryptPay`;
   - her `scenario_ops` satırında `body.payAmountEnc` ve `body.person.payAmountEnc` alanları için aynı işlem (base64);
   - sayım: dönüştürülen satır sayıları önceki sayımlarla aynı olmalı; hata olursa işlem geri alınır.
   Betik `server/src/crypto.ts` işlevlerini kullanmalı; ücret değerini ekrana ya da günlüğe yazmamalıdır.
5. Key Vault `PAY-ENC-KEY` yeni sürümü yazın; API'yi başlatın; şema toplam maliyeti işlem öncesi değerle karşılaştırın.
6. Eski anahtarı Key Vault'ta **devre dışı** bırakın (silmeyin) ve çevrimdışı kopyayı son PITR yedeği süresi dolana kadar
   (35 gün) saklayın.

Önerilen kalıcı çözüm (son dal incelemesinde değerlendirilecek): şifreli değere anahtar kimliği öneki, birden çok anahtarı
okuyabilen yapılandırma ve sürümlü bir `pnpm pay-key:rotate` komutu (testli).
