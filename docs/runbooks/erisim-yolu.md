# Çalıştırma kılavuzu: erişim yolu (özel ağdaki kaynaklara işletim erişimi)

> **Durum:** Yazıldı, **hiç denenmedi** (abonelik yok; `az` bu makinede yok; Bicep derlenmedi). İlk kurulumda her yol staging'de
> bir kez denenip bu belge düzeltilmelidir. Diğer kılavuzlardaki her veri düzlemi adımı bu belgeye başvurur.

`infra/azure/main.bicep` veritabanını, Key Vault'u ve Blob hesabını **internete kapatır** (`publicNetworkAccess: Disabled`,
yalnız VNet / özel uç nokta). Bu yüzden işletmecinin bilgisayarından `psql`, `az keyvault secret set`, `az storage blob …`
gibi veri düzlemi komutları **çalışmaz** (bağlanamaz ya da 403). Aşağıdaki yollar bunun için tanımlıdır. Yönetim düzlemi
komutları (`az containerapp …`, `az postgres flexible-server update/restore/parameter set`, `az deployment …`, `az rest` ile
ARM çağrısı) Azure Resource Manager üzerinden gider ve her yerden çalışır.

Ortak kural: geçici her değişiklik (ağ kuralı, rol ataması, acil durum yönetici kipi) **olay kaydına** yazılır: kim, ne zaman,
hangi IP, neden, ne zaman geri alındı. Azure Etkinlik günlüğü yönetim düzlemi değişikliklerini ayrıca tutar.

## 1. Key Vault sırrı yazmak

Container Apps sırları Key Vault **başvurusudur**; yeni sürüm, API ya da işin yeni revizyonu/çalıştırmasıyla okunur. Sırrı
yazdıktan sonra API'yi yeniden başlatın: `az containerapp revision restart -g <rg> -n <apiAppName> --revision <etkin-revizyon>`
(etkin revizyon: `az containerapp revision list -g <rg> -n <apiAppName> --query "[?properties.active].name" -o tsv`).

### 1a. Yeğlenen: Bicep ile yeniden dağıtım

Sır değerleri Bicep parametresidir (`payEncKey`, `entraClientSecret`, `dbAdminPassword`, `dbAppPassword`). Değişen parametreyle
`kurulum.md` §4 komutu yeniden çalıştırılır; ARM sırrı yönetim katmanından yazar (Key Vault ağa kapalıyken de). **Bütün**
sır parametreleri yeniden verilmelidir: verilmeyen parametreyle dağıtım yapılmaz (Bicep sırları yeniden yazar).

### 1b. Tek sır, dağıtımsız: ARM üzerinden

Gerekli rol: kasada `Microsoft.KeyVault/vaults/secrets/write` (ör. "Key Vault Contributor"); veri düzlemi rolü gerekmez.

```sh
umask 077; read -rs DEGER                     # değer ekrana ve kabuk geçmişine yazılmaz
printf '{"properties":{"value":"%s"}}' "$DEGER" > /tmp/sir.json; unset DEGER
az rest --method put \
  --url "https://management.azure.com/subscriptions/<abonelik>/resourceGroups/<rg>/providers/Microsoft.KeyVault/vaults/<kv>/secrets/<SIR-ADI>?api-version=2023-07-01" \
  --body @/tmp/sir.json --query "properties.secretUriWithVersion" -o tsv
rm -P /tmp/sir.json 2>/dev/null || shred -u /tmp/sir.json
```

Değerde `"` ya da `\` varsa JSON kaçışı gerekir (`jq -n --arg v "$DEGER" '{properties:{value:$v}}'` ile üretin). Sonraki Bicep
dağıtımı parametredeki değeri geri yazar: parametre dosyasını/kasasını da güncelleyin.

### 1c. Son çare: geçici IP kuralı (veri düzlemi)

Yalnız 1a/1b yetmediğinde (ör. sırrı **okumak** gerektiğinde). İşletmeci IP'si kurumun bildirdiği çıkış adresidir (`<ip>`).

```sh
az keyvault update -g <rg> -n <kv> --public-network-access Enabled --default-action Deny
az keyvault network-rule add -g <rg> -n <kv> --ip-address <ip>/32
az role assignment create --assignee <işletmeci-upn> --role "Key Vault Secrets Officer" --scope "$(az keyvault show -n <kv> --query id -o tsv)/secrets/<SIR-ADI>"
# … işlem (az keyvault secret set/show --vault-name <kv> --name <SIR-ADI>) …
```

**Geri alma (aynı oturumda, hemen):**

```sh
az role assignment delete --assignee <işletmeci-upn> --role "Key Vault Secrets Officer" --scope "$(az keyvault show -n <kv> --query id -o tsv)/secrets/<SIR-ADI>"
az keyvault network-rule remove -g <rg> -n <kv> --ip-address <ip>/32
az keyvault update -g <rg> -n <kv> --public-network-access Disabled
az keyvault show -g <rg> -n <kv> --query "{genel:properties.publicNetworkAccess, ip:properties.networkAcls.ipRules}"   # Disabled ve [] olmalı
```

## 2. SQL çalıştırmak: psql işi

Bicep, Container Apps ortamında elle tetiklenen bir **psql işi** tanımlar (çıktı `psqlJobName`; imaj ACR'deki
`tools/postgres:17-alpine`, `kurulum.md` §3). İş VNet içindedir, veritabanına özel DNS ile bağlanır, `ops` kimliğiyle Key
Vault'tan okur. SQL başlatırken `SQL` ortam değişkeniyle verilir; `DATABASE_URL` her seferinde açıkça verilir (geçersiz kılma
ortamı değiştirdiğinde gizli başvuru kaybolmasın).

**Olağan kip — en az yetkili `org_sema_app`** (okuma, olağan yazma; `audit_log` yalnız ekle/oku):

```sh
az containerapp job start -g <rg> -n <psqlJobName> \
  --container-name psql --image <acr>.azurecr.io/tools/postgres:17-alpine \
  --env-vars "DATABASE_URL=secretref:database-url" "SQL=select count(*) from people where active"
az containerapp job execution list -g <rg> -n <psqlJobName> -o table        # Succeeded / Failed
```

**Acil durum kipi — sunucu yöneticisi** (yalnız rol/giriş işlemleri, şema onarımı; her kullanım olay kaydına):

```sh
az containerapp job start -g <rg> -n <psqlJobName> \
  --container-name psql --image <acr>.azurecr.io/tools/postgres:17-alpine \
  --env-vars "DATABASE_URL=secretref:database-url-migrate" "SQL=select rolname from pg_roles where rolname like 'org_sema%'"
```

Çıktıyı okumak (Log Analytics; sütun adları ilk kurulumda doğrulanmalı):

```sh
az monitor log-analytics query -w <çalışma-alanı-kimliği> --analytics-query \
  "ContainerAppConsoleLogs_CL | where TimeGenerated > ago(30m) | where ContainerName_s == 'psql' | project TimeGenerated, Log_s | order by TimeGenerated asc"
```

Kurallar:
- Çıktı **Log Analytics'e yazılır** (30 / prod 90 gün). Ad, sicil, e-posta seçen sorgu yalnız gerektiğinde; sayım ve kimlik
  (uuid) yeğlenir. `pay_amount_enc` seçmeyin (şifreli de olsa).
- Tek `-c` içinde birden çok ifade tek işlem olarak çalışır; hata olursa hiçbiri yazılmaz (`ON_ERROR_STOP=1`).
- SQL çift tırnak içinde verilir; SQL'in kendi tek tırnakları olduğu gibi kalır. `$` içeren SQL'de kabuk kaçışına dikkat.
- Parola, anahtar gibi sırları **SQL'e yazmayın**: başlatma tanımı ARM'de çalıştırma geçmişinde görünür. Uygulama girişinin
  parolası yalnız migrate işiyle değişir (`anahtar-rotasyonu.md` §2).

Seçenek (Bicep'te yok): VNet'e bağlı Cloud Shell ya da sıçrama sunucusu. Kurulursa aynı kurallar geçerlidir.

## 3. Blob (fotoğraf)

Önce uygulama içi yol: fotoğrafı Düzenle penceresinden yeniden yüklemek ya da silmek (denetimli). Veri düzlemi gerekiyorsa
(ör. yumuşak silinmiş fotoğrafı geri almak) geçici kural + geçici rol:

```sh
HESAP=<depolama-hesabı>; KAPSAM="$(az storage account show -g <rg> -n $HESAP --query id -o tsv)/blobServices/default/containers/photos"
az storage account update -g <rg> -n $HESAP --public-network-access Enabled --default-action Deny
az storage account network-rule add -g <rg> --account-name $HESAP --ip-address <ip>
az role assignment create --assignee <işletmeci-upn> --role "Storage Blob Data Contributor" --scope "$KAPSAM"
# … işlem (ör. az storage blob undelete --account-name $HESAP -c photos -n <kişi-kimliği>.webp --auth-mode login) …
```

**Geri alma (hemen):**

```sh
az role assignment delete --assignee <işletmeci-upn> --role "Storage Blob Data Contributor" --scope "$KAPSAM"
az storage account network-rule remove -g <rg> --account-name $HESAP --ip-address <ip>
az storage account update -g <rg> -n $HESAP --public-network-access Disabled
az storage account show -g <rg> -n $HESAP --query "{genel:publicNetworkAccess, ip:networkRuleSet.ipRules}"   # Disabled ve [] olmalı
```

## 4. Uygulama kapsayıcısında komut

`az containerapp exec` yönetim düzleminden kapsayıcı konsoluna bağlanır (ağ kuralı gerekmez). API kapsayıcısı
`org_sema_app` ile bağlıdır: `admin:add` (`kurulum.md` §6) bu yolla çalışır.

## Doğrulanmamış

- `az containerapp job start --image/--env-vars` geçersiz kılmasının gizli başvuruyu (`secretref:`) kabul ettiği ve diğer
  ayarları koruduğu.
- `postgres:17-alpine` imajında `sslrootcert=system` ile Azure PostgreSQL sertifikasının doğrulandığı.
- ARM `vaults/secrets` PUT'unun genel ağa kapalı kasada sırrı yazdığı ve "Key Vault Contributor" rolünün yettiği.
- Log Analytics sorgusundaki sütun adları.
