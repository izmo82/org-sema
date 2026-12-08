// Organizasyon şeması ve kadro maliyeti: Azure hedef topolojisi (AB bölgesi).
//
// DURUM: YAZILDI, DERLENMEDİ, DAĞITILMADI. Bu makinede `az` ve `bicep` yok; `az bicep build` çalıştırılmadı.
// Abonelik olmadığı için dağıtım yapılmadı ("dağıtıldı" denmez). Ayrıntı: docs/IMPLEMENTATION_STATUS.md, docs/runbooks/kurulum.md.
//
// Topoloji: Front Door Premium + WAF (Microsoft_DefaultRuleSet 2.1, OWASP CRS 3.3 tabanlı) → Container Apps (API, derlenmiş
// web'i de sunar) → PostgreSQL Flexible Server (VNet içi özel erişim, TLS zorunlu, 35 gün PITR) + Storage (fotoğraf kapsayıcısı
// özel, paylaşılan anahtar kapalı, özel uç nokta) + Key Vault (RBAC, özel uç nokta). Gözlem: Log Analytics + Application Insights.
// Uygulama tek kullanıcı atamalı yönetilen kimlikle Key Vault, Blob ve ACR'ye erişir; bağlantı dizesi ya da hesap anahtarı yok.
// Kaynak kilidi: API yalnız kendi Front Door profilinden gelen isteği kabul eder (X-Azure-FDID = FRONT_DOOR_ID; uygulama denetler),
// Container Apps girişi ayrıca AzureFrontDoor.Backend IPv4 aralıklarıyla sınırlanır (frontDoorBackendCidrs).
// Veritabanı: API en az yetkili `org_sema_app` girişiyle (org_sema_rw rolü; audit_log yalnız ekle/oku) bağlanır. Yönetici girişi
// yalnız migrate işinde ve acil durum psql işinde; bu iki iş ayrı bir kimlikle (ops) Key Vault'tan okur, API kimliği okuyamaz.
// Erişim yolu (özel ağdaki DB/Key Vault/Blob için işletim adımları): docs/runbooks/erisim-yolu.md.
//
// Sır değerleri bu dosyada ve parametre örneğinde yoktur: dağıtım anında güvenli parametre olarak verilir, ARM yönetim
// katmanından Key Vault'a yazılır; uygulama Key Vault başvurusuyla okur.

targetScope = 'resourceGroup'

@description('Ortam. prod: zon yedekli, daha büyük SKU, WAF engelleme kipi.')
@allowed(['dev', 'staging', 'prod'])
param env string

@description('Veri bölgesi: yalnız AB bölgeleri. Bölge seçimi kurum ve KVKK değerlendirmesine bağlıdır (docs/KVKK.md, m.9).')
@allowed([
  'westeurope'
  'northeurope'
  'swedencentral'
  'germanywestcentral'
  'francecentral'
  'italynorth'
  'polandcentral'
  'spaincentral'
])
param location string = 'westeurope'

@minLength(3)
@maxLength(12)
param namePrefix string = 'orgsema'

@description('Var olan Azure Container Registry adı (aynı kaynak grubunda). İmaj önce buraya itilir (runbooks/kurulum.md).')
param acrName string

@description('Tam imaj adı, ör. <acr>.azurecr.io/org-sema:<sürüm>. linux/amd64 için derlenmiş olmalı.')
param apiImage string

@description('Entra kiracı kimliği (GUID, ör. 1b2c...); "common" ya da alan adı değil.')
@minLength(36)
@maxLength(36)
param entraTenantId string

@description('Entra uygulama kaydının istemci (application) kimliği.')
param entraClientId string

@description('Entra istemci sırrı → Key Vault ENTRA-CLIENT-SECRET.')
@secure()
param entraClientSecret string

@description('Net ücret şifreleme anahtarı: base64 kodlu 32 bayt (openssl rand -base64 32) → Key Vault PAY-ENC-KEY. Kaybolursa ücretler çözülemez.')
@secure()
param payEncKey string

@description('PostgreSQL yönetici kullanıcı adı.')
param dbAdminLogin string = 'orgsema_admin'

@secure()
param dbAdminPassword string

@description('API girişi org_sema_app parolası (en az 24 karakter; openssl rand -base64 32). Migrate işi girişi bu değerle açar/eşitler.')
@secure()
@minLength(24)
param dbAppPassword string

@description('''AzureFrontDoor.Backend hizmet etiketinin IPv4 aralıkları (Container Apps ipSecurityRestrictions hizmet etiketi almaz).
Kurulumda: az network list-service-tags --location <bölge> --query "values[?name=='AzureFrontDoor.Backend'].properties.addressPrefixes[]" -o json
(yalnız IPv4 öğeleri). Microsoft aralıkları değiştirir: her dağıtımda yenilenmeli. Boş liste: IP kısıtı yok, yalnız X-Azure-FDID denetimi.''')
param frontDoorBackendCidrs array = []

@description('Coğrafi yedekli yedek (eşlenik bölge; westeurope → northeurope gibi AB içi). Varsayılan kapalı: kurum kararı.')
param geoRedundantBackup bool = false

var n = '${namePrefix}-${env}'
var isProd = env == 'prod'
var appPort = 4380
// assertOrgDb (server/src/db.ts) yalnız bu adı kabul eder.
var dbName = 'org_sema'

// ---------- Ağ: DB, Key Vault ve Blob internete kapalı ----------
resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${n}-vnet'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.60.0.0/16'] }
    subnets: [
      { name: 'apps', properties: { addressPrefix: '10.60.0.0/23', delegations: [{ name: 'aca', properties: { serviceName: 'Microsoft.App/environments' } }] } }
      { name: 'db', properties: { addressPrefix: '10.60.2.0/24', delegations: [{ name: 'pg', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }] } }
      { name: 'private-endpoints', properties: { addressPrefix: '10.60.3.0/24' } }
    ]
  }
}

resource pgDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: '${n}.private.postgres.database.azure.com'
  location: 'global'
}
resource pgDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: pgDns
  name: 'vnet'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: vnet.id } }
}

// ---------- Gözlem ----------
// Uygulama günlükleri (pino JSON; çerez, CSRF ve ücret alanları maskeli, sorgu dizesi yazılmaz) konsoldan Log Analytics'e gider.
// Application Insights kaynağı açılır; uygulamada SDK yok (bugün telemetri göndermez), bağlanması açık iş.
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${n}-logs'
  location: location
  properties: { retentionInDays: isProd ? 90 : 30, sku: { name: 'PerGB2018' } }
}
resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${n}-ai'
  location: location
  kind: 'web'
  properties: { Application_Type: 'web', WorkspaceResourceId: logs.id, DisableLocalAuth: true }
}

// ---------- Kimlik ----------
// app: API (Blob, ACR, yalnız kendi üç sırrı). ops: migrate ve psql işleri (ACR, yönetici sırları). Ayrı kimlik: API ele geçirilse
// de yönetilen kimlik belirteciyle yönetici veritabanı adresini Key Vault'tan okuyamaz.
resource appIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${n}-app-id'
  location: location
}
resource opsIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${n}-ops-id'
  location: location
}

// ---------- Key Vault: RBAC, özel uç nokta, silme koruması ----------
resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv${uniqueString(resourceGroup().id, namePrefix, env)}'
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Disabled'
  }
}
resource kvDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'privatelink.vaultcore.azure.net'
  location: 'global'
}
resource kvDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: kvDns
  name: 'vnet'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: vnet.id } }
}
resource kvPe 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: '${n}-kv-pe'
  location: location
  properties: {
    subnet: { id: '${vnet.id}/subnets/private-endpoints' }
    privateLinkServiceConnections: [{ name: 'kv', properties: { privateLinkServiceId: kv.id, groupIds: ['vault'] } }]
  }
}
resource kvPeDns 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: kvPe
  name: 'default'
  properties: { privateDnsZoneConfigs: [{ name: 'kv', properties: { privateDnsZoneId: kvDns.id } }] }
}
// Key Vault Secrets User sır düzeyinde verilir (kasa düzeyinde değil): aşağıda "Key Vault sırları".
var kvSecretsUser = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')

// ---------- Veri: PostgreSQL Flexible Server (özel erişim, TLS zorunlu, 35 gün PITR) ----------
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${n}-pg'
  location: location
  sku: { name: isProd ? 'Standard_D2ds_v5' : 'Standard_B1ms', tier: isProd ? 'GeneralPurpose' : 'Burstable' }
  properties: {
    version: '17'
    administratorLogin: dbAdminLogin
    administratorLoginPassword: dbAdminPassword
    storage: { storageSizeGB: 32, autoGrow: 'Enabled' }
    backup: { backupRetentionDays: 35, geoRedundantBackup: geoRedundantBackup ? 'Enabled' : 'Disabled' }
    highAvailability: { mode: isProd ? 'ZoneRedundant' : 'Disabled' }
    network: { delegatedSubnetResourceId: '${vnet.id}/subnets/db', privateDnsZoneArmResourceId: pgDns.id, publicNetworkAccess: 'Disabled' }
    authConfig: { activeDirectoryAuth: 'Disabled', passwordAuth: 'Enabled' }
  }
  dependsOn: [pgDnsLink]
}
resource pgDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: dbName
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}
// TLS zorunlu ve en az 1.2. Yapılandırmalar sırayla yazılır (aynı sunucuda eşzamanlı güncelleme reddedilir).
resource pgTls 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'require_secure_transport'
  properties: { value: 'on', source: 'user-override' }
}
resource pgTlsMin 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'ssl_min_protocol_version'
  properties: { value: 'TLSv1.2', source: 'user-override' }
  dependsOn: [pgTls]
}

// ---------- Fotoğraflar: Blob, özel kapsayıcı, paylaşılan anahtar kapalı, yalnız yönetilen kimlik ----------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: take('st${env}${uniqueString(resourceGroup().id, namePrefix)}', 24)
  location: location
  kind: 'StorageV2'
  sku: { name: isProd ? 'Standard_ZRS' : 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    minimumTlsVersion: 'TLS1_2'
    publicNetworkAccess: 'Disabled'
    supportsHttpsTrafficOnly: true
  }
}
// Sürümleme kapalı: silinen fotoğrafın eski sürümü kalmasın (KVKK saklama işi). Yumuşak silme 7 gün: yanlışlıkla silmeye karşı;
// bu sürede silinmiş fotoğraf hesapta durur (docs/KVKK.md "saklama kalıntısı").
resource blobSvc 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: { deleteRetentionPolicy: { enabled: true, days: 7 }, isVersioningEnabled: false }
}
resource photos 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobSvc
  name: 'photos'
  properties: { publicAccess: 'None' }
}
resource blobDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'privatelink.blob.${environment().suffixes.storage}'
  location: 'global'
}
resource blobDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: blobDns
  name: 'vnet'
  location: 'global'
  properties: { registrationEnabled: false, virtualNetwork: { id: vnet.id } }
}
resource blobPe 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: '${n}-blob-pe'
  location: location
  properties: {
    subnet: { id: '${vnet.id}/subnets/private-endpoints' }
    privateLinkServiceConnections: [{ name: 'blob', properties: { privateLinkServiceId: storage.id, groupIds: ['blob'] } }]
  }
}
resource blobPeDns 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  parent: blobPe
  name: 'default'
  properties: { privateDnsZoneConfigs: [{ name: 'blob', properties: { privateDnsZoneId: blobDns.id } }] }
}
// Storage Blob Data Contributor; kapsam hesap değil yalnız fotoğraf kapsayıcısı.
resource blobAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: photos
  name: guid(photos.id, appIdentity.id, 'blob-data-contributor')
  properties: {
    principalId: appIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
  }
}

// ---------- İmaj: var olan ACR; uygulama kimliği yalnız çekebilir ----------
resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: acrName
}
resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: acr
  name: guid(acr.id, appIdentity.id, 'acr-pull')
  properties: {
    principalId: appIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}
resource acrPullOps 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: acr
  name: guid(acr.id, opsIdentity.id, 'acr-pull')
  properties: {
    principalId: opsIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}

// ---------- Key Vault sırları (değerler dağıtım çıktısında görünmez) ----------
// Bu kaynaklar ARM yönetim katmanından yazılır: Key Vault genel ağa kapalıyken de yeniden dağıtım sırrı günceller
// (docs/runbooks/erisim-yolu.md §1).
var pgHost = pg.properties.fullyQualifiedDomainName
var appLogin = 'org_sema_app'
// API: en az yetkili giriş (server/migrations/007_app_role.sql, server/src/migrate.ts ensureAppLogin).
resource secretDbUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'DATABASE-URL'
  properties: { value: 'postgres://${appLogin}:${uriComponent(dbAppPassword)}@${pgHost}:5432/${dbName}?sslmode=verify-full' }
}
// Yalnız migrate işi ve acil durum psql işi: sunucu yöneticisi.
resource secretDbUrlMigrate 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'DATABASE-URL-MIGRATE'
  properties: { value: 'postgres://${dbAdminLogin}:${uriComponent(dbAdminPassword)}@${pgHost}:5432/${dbName}?sslmode=verify-full' }
}
// Migrate işi org_sema_app girişini bu parolayla açar/eşitler (DATABASE-URL ile aynı değer).
resource secretDbAppPassword 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'DATABASE-APP-PASSWORD'
  properties: { value: dbAppPassword }
}
resource secretPayKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'PAY-ENC-KEY'
  properties: { value: payEncKey }
}
resource secretEntra 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'ENTRA-CLIENT-SECRET'
  properties: { value: entraClientSecret }
}

// Sır düzeyinde okuma yetkisi. API kimliği: yalnız DATABASE-URL, PAY-ENC-KEY, ENTRA-CLIENT-SECRET. ops kimliği: DATABASE-URL-MIGRATE,
// DATABASE-APP-PASSWORD ve (psql'in olağan kipi için) DATABASE-URL; PAY-ENC-KEY ve Entra sırrını okumaz.
resource kvReadAppDb 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretDbUrl
  name: guid(secretDbUrl.id, appIdentity.id, 'kv-secrets-user')
  properties: { principalId: appIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}
resource kvReadAppPay 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretPayKey
  name: guid(secretPayKey.id, appIdentity.id, 'kv-secrets-user')
  properties: { principalId: appIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}
resource kvReadAppEntra 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretEntra
  name: guid(secretEntra.id, appIdentity.id, 'kv-secrets-user')
  properties: { principalId: appIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}
resource kvReadOpsMigrate 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretDbUrlMigrate
  name: guid(secretDbUrlMigrate.id, opsIdentity.id, 'kv-secrets-user')
  properties: { principalId: opsIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}
resource kvReadOpsAppPw 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretDbAppPassword
  name: guid(secretDbAppPassword.id, opsIdentity.id, 'kv-secrets-user')
  properties: { principalId: opsIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}
resource kvReadOpsAppDb 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: secretDbUrl
  name: guid(secretDbUrl.id, opsIdentity.id, 'kv-secrets-user')
  properties: { principalId: opsIdentity.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: kvSecretsUser }
}

var kvUri = 'https://${kv.name}${environment().suffixes.keyvaultDns}/secrets/'
// Container Apps sır adları küçük harf; Key Vault'taki adlara başvurur.
var appSecrets = [
  { name: 'database-url', keyVaultUrl: '${kvUri}DATABASE-URL', identity: appIdentity.id }
  { name: 'pay-enc-key', keyVaultUrl: '${kvUri}PAY-ENC-KEY', identity: appIdentity.id }
  { name: 'entra-client-secret', keyVaultUrl: '${kvUri}ENTRA-CLIENT-SECRET', identity: appIdentity.id }
]
var migrateSecrets = [
  { name: 'database-url-migrate', keyVaultUrl: '${kvUri}DATABASE-URL-MIGRATE', identity: opsIdentity.id }
  { name: 'database-app-password', keyVaultUrl: '${kvUri}DATABASE-APP-PASSWORD', identity: opsIdentity.id }
]
var psqlSecrets = [
  { name: 'database-url', keyVaultUrl: '${kvUri}DATABASE-URL', identity: opsIdentity.id }
  { name: 'database-url-migrate', keyVaultUrl: '${kvUri}DATABASE-URL-MIGRATE', identity: opsIdentity.id }
]

// ---------- Uygulama: Container Apps ----------
resource acaEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${n}-aca'
  location: location
  properties: {
    vnetConfiguration: { infrastructureSubnetId: '${vnet.id}/subnets/apps', internal: false }
    appLogsConfiguration: { destination: 'log-analytics', logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey } }
    zoneRedundant: isProd
  }
}

// Tarayıcının gördüğü adres: Front Door uç noktası. Kurum alan adı bağlanınca PUBLIC_URL o adres olur (runbooks/kurulum.md).
var publicUrl = 'https://${edgeEndpoint.properties.hostName}'
var appEnv = [
  { name: 'NODE_ENV', value: 'production' }
  { name: 'PORT', value: string(appPort) }
  { name: 'PUBLIC_URL', value: publicUrl }
  { name: 'COOKIE_SECURE', value: '1' }
  // Yol: istemci → Front Door kenarı (istemci IP'sini X-Forwarded-For'a ekler) → Container Apps girişi (envoy; Front Door arka uç
  // IP'sini ekler) → kapsayıcı (soket = envoy). hops=2: soket (i=0) ve en sağdaki XFF (i=1, Front Door) güvenilir; sonraki öğe
  // Front Door'un eklediği gerçek istemci IP'si olur. İstemcinin kendi gönderdiği XFF öğeleri daha soldadır, güvenilmez.
  // Bu yalnız kaynak kilitliyken doğrudur (FRONT_DOOR_ID + ipSecurityRestrictions); kilitsiz kaynakta i=1 saldırganın IP'si
  // olur ve sol öğe sahte olabilir. Gerçek zincir dağıtımda doğrulanmalı (docs/IMPLEMENTATION_STATUS.md).
  { name: 'TRUST_PROXY_HOPS', value: '2' }
  // Kaynak kilidi: yalnız bu profilin X-Azure-FDID değeri (server/src/security.ts; GET /api/health muaf).
  { name: 'FRONT_DOOR_ID', value: edge.properties.frontDoorId }
  { name: 'DATABASE_URL', secretRef: 'database-url' }
  { name: 'PAY_ENC_KEY', secretRef: 'pay-enc-key' }
  { name: 'ENTRA_TENANT_ID', value: entraTenantId }
  { name: 'ENTRA_CLIENT_ID', value: entraClientId }
  { name: 'ENTRA_CLIENT_SECRET', secretRef: 'entra-client-secret' }
  { name: 'PHOTO_STORE', value: 'azure' }
  { name: 'AZURE_STORAGE_ACCOUNT_URL', value: 'https://${storage.name}.blob.${environment().suffixes.storage}' }
  { name: 'AZURE_PHOTO_CONTAINER', value: photos.name }
  // DefaultAzureCredential kullanıcı atamalı kimliği bu değerle seçer.
  { name: 'AZURE_CLIENT_ID', value: appIdentity.properties.clientId }
]
var registries = [{ server: acr.properties.loginServer, identity: appIdentity.id }]

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${n}-api'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${appIdentity.id}': {} } }
  properties: {
    managedEnvironmentId: acaEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      // Dışa açık giriş (Front Door genel uç noktaya bağlanır); yalnız Front Door arka uç aralıkları (izin listesi verilirse
      // geri kalan her kaynak reddedilir). Container Apps yoklamaları girişten geçmez. Daha sıkı seçenek: internal ortam +
      // Front Door Premium Private Link kaynağı (iş yükü profilli ortam gerekir; açık iş).
      ingress: {
        external: true
        targetPort: appPort
        transport: 'auto'
        allowInsecure: false
        ipSecurityRestrictions: [for (cidr, i) in frontDoorBackendCidrs: {
          name: 'afd-backend-${i}'
          description: 'AzureFrontDoor.Backend'
          action: 'Allow'
          ipAddressRange: cidr
        }]
      }
      secrets: appSecrets
      registries: registries
    }
    template: {
      containers: [{
        name: 'api'
        image: apiImage
        resources: { cpu: json('0.5'), memory: '1Gi' }
        env: appEnv
        probes: [
          { type: 'Liveness', httpGet: { path: '/api/health', port: appPort } }
          { type: 'Readiness', httpGet: { path: '/api/health', port: appPort } }
        ]
      }]
      // En az 1 kopya: saklama işi (main.ts, 24 saatte bir) ve soğuk başlatma olmasın.
      scale: { minReplicas: 1, maxReplicas: isProd ? 3 : 1 }
    }
  }
  dependsOn: [kvReadAppDb, kvReadAppPay, kvReadAppEntra, kvPeDns, blobPeDns, blobAccess, acrPull, pgDb, pgTlsMin]
}

// ---------- Migration işi (elle tetiklenir; her sürümde uygulamadan önce) ----------
// Yönetici adresiyle migration'ları uygular, ardından org_sema_app girişini açar ve parolasını DATABASE-APP-PASSWORD'e eşitler
// (server/src/migrate.ts). PAY_ENC_KEY ve Entra sırrı gerekmez; ops kimliği yalnız bu iki sırrı okur.
var opsRegistries = [{ server: acr.properties.loginServer, identity: opsIdentity.id }]
resource migrateJob 'Microsoft.App/jobs@2024-03-01' = {
  name: '${n}-migrate'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${opsIdentity.id}': {} } }
  properties: {
    environmentId: acaEnv.id
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 900
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: opsRegistries
      secrets: migrateSecrets
    }
    template: {
      containers: [{
        name: 'migrate'
        image: apiImage
        command: ['node', 'server/src/migrate.ts']
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        env: [
          { name: 'NODE_ENV', value: 'production' }
          { name: 'DATABASE_URL', secretRef: 'database-url-migrate' }
          { name: 'APP_DB_PASSWORD', secretRef: 'database-app-password' }
        ]
      }]
    }
  }
  dependsOn: [kvReadOpsMigrate, kvReadOpsAppPw, kvPeDns, acrPullOps, pgDb, pgTlsMin]
}

// ---------- psql işi (elle tetiklenir; çalıştırma kılavuzlarının SQL adımları) ----------
// Veritabanı yalnız VNet içinden erişilir: kılavuzlardaki sorgular bu işle, aynı Container Apps ortamında çalışır
// (docs/runbooks/erisim-yolu.md §2). Olağan kip: org_sema_app (database-url). Acil durum (rol/giriş işlemi, audit_log dışında
// düzeltme): başlatırken DATABASE_URL=secretref:database-url-migrate verilir ve olay kaydına yazılır. SQL, başlatırken SQL ortam
// değişkeniyle verilir; çıktı Log Analytics'e (ContainerAppConsoleLogs_CL) gider: kişisel veri seçen sorgulardan kaçının.
// İmaj ACR'ye içe alınır (kurulum.md §3): az acr import --name <acr> --source docker.io/library/postgres:17-alpine --image tools/postgres:17-alpine
// sslrootcert=system: libpq (PG16+) sistem CA deposuyla verify-full; yalnız bu iş ekler (Node pg bu parametreyi dosya yolu sanır).
resource psqlJob 'Microsoft.App/jobs@2024-03-01' = {
  name: '${n}-psql'
  location: location
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${opsIdentity.id}': {} } }
  properties: {
    environmentId: acaEnv.id
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: opsRegistries
      secrets: psqlSecrets
    }
    template: {
      containers: [{
        name: 'psql'
        image: '${acr.properties.loginServer}/tools/postgres:17-alpine'
        command: ['sh', '-c', 'exec psql "$DATABASE_URL&sslrootcert=system" -X -v ON_ERROR_STOP=1 -c "$SQL"']
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        env: [
          { name: 'DATABASE_URL', secretRef: 'database-url' }
          { name: 'SQL', value: 'select current_user, now()' }
        ]
      }]
    }
  }
  dependsOn: [kvReadOpsAppDb, kvReadOpsMigrate, kvPeDns, acrPullOps, pgDb, pgTlsMin]
}

// ---------- Kenar: Front Door Premium + WAF ----------
// Tek kaynak: API (web'i de sunar). /api ve index.html no-store; yalnız karma adlı /assets/* immutable (kenarda önbelleğe
// alınabilir; rota önbelleği açılmadı). Kaynak kilidi: API X-Azure-FDID = bu profilin frontDoorId'si değilse 403 verir,
// Container Apps girişi Front Door arka uç aralıklarıyla sınırlı (docs/THREAT_MODEL.md E2).
resource edge 'Microsoft.Cdn/profiles@2024-02-01' = {
  name: '${n}-fd'
  location: 'global'
  sku: { name: 'Premium_AzureFrontDoor' }
  properties: { originResponseTimeoutSeconds: 60 }
}
resource edgeEndpoint 'Microsoft.Cdn/profiles/afdEndpoints@2024-02-01' = {
  parent: edge
  name: '${n}-ep'
  location: 'global'
  properties: { enabledState: 'Enabled' }
}
resource appOrigins 'Microsoft.Cdn/profiles/originGroups@2024-02-01' = {
  parent: edge
  name: 'app'
  properties: {
    loadBalancingSettings: { sampleSize: 4, successfulSamplesRequired: 3, additionalLatencyInMilliseconds: 50 }
    healthProbeSettings: { probePath: '/api/health', probeRequestType: 'GET', probeProtocol: 'Https', probeIntervalInSeconds: 60 }
    sessionAffinityState: 'Disabled'
  }
}
resource appOrigin 'Microsoft.Cdn/profiles/originGroups/origins@2024-02-01' = {
  parent: appOrigins
  name: 'aca-api'
  properties: {
    hostName: api.properties.configuration.ingress.fqdn
    originHostHeader: api.properties.configuration.ingress.fqdn
    httpsPort: 443
    priority: 1
    weight: 1000
    enforceCertificateNameCheck: true
  }
}
resource appRoute 'Microsoft.Cdn/profiles/afdEndpoints/routes@2024-02-01' = {
  parent: edgeEndpoint
  name: 'app'
  properties: {
    originGroup: { id: appOrigins.id }
    patternsToMatch: ['/*']
    supportedProtocols: ['Http', 'Https']
    httpsRedirect: 'Enabled'
    forwardingProtocol: 'HttpsOnly'
    linkToDefaultDomain: 'Enabled'
  }
  dependsOn: [appOrigin]
}
// WAF: staging/dev "Detection" (kural ayarı için kayıt), prod "Prevention". Microsoft_DefaultRuleSet 2.1, OWASP CRS 3.3.2
// tabanlıdır (Front Door'da ayrı "OWASP" kural seti tipi yoktur). Excel içe aktarma (≤5 MB xlsx) ve fotoğraf (≤3 MB) yüklemesi
// gövde denetimine takılabilir: dağıtımda Detection kipinde denenip gerekirse bu iki yol için dışlama eklenir.
resource waf 'Microsoft.Network/FrontDoorWebApplicationFirewallPolicies@2024-02-01' = {
  name: replace('${n}waf', '-', '')
  location: 'global'
  sku: { name: 'Premium_AzureFrontDoor' }
  properties: {
    policySettings: { enabledState: 'Enabled', mode: isProd ? 'Prevention' : 'Detection', requestBodyCheck: 'Enabled' }
    managedRules: {
      managedRuleSets: [
        { ruleSetType: 'Microsoft_DefaultRuleSet', ruleSetVersion: '2.1', ruleSetAction: 'Block' }
        { ruleSetType: 'Microsoft_BotManagerRuleSet', ruleSetVersion: '1.1' }
      ]
    }
    customRules: {
      rules: [
        {
          // Kimlik uçlarında istemci IP'si başına dakikada 60 istek; uygulamadaki sınırın (20/dk, kopya başına) kenar karşılığı.
          name: 'authRateLimit'
          priority: 10
          ruleType: 'RateLimitRule'
          rateLimitDurationInMinutes: 1
          rateLimitThreshold: 60
          action: 'Block'
          matchConditions: [{ matchVariable: 'RequestUri', operator: 'Contains', matchValue: ['/api/auth/'], transforms: ['Lowercase'] }]
        }
      ]
    }
  }
}
resource edgeSecurity 'Microsoft.Cdn/profiles/securityPolicies@2024-02-01' = {
  parent: edge
  name: 'waf'
  properties: {
    parameters: {
      type: 'WebApplicationFirewall'
      wafPolicy: { id: waf.id }
      associations: [{ domains: [{ id: edgeEndpoint.id }], patternsToMatch: ['/*'] }]
    }
  }
}

// ---------- Tanılama: WAF ve Front Door erişim günlükleri, PostgreSQL sunucu günlükleri → Log Analytics ----------
// WAF Detection kipindeki kural ayarı (Excel/fotoğraf yüklemesi yanlış pozitifleri) ve veri ihlali incelemesi bu kayıtlara dayanır.
// Front Door erişim günlüğü istemci IP'si ve yolu içerir (sorgu dizesinde kişisel veri yoktur; uygulama kuralı). Saklama:
// çalışma alanı süresi (30 / prod 90 gün; docs/KVKK.md §7).
resource edgeDiag 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: edge
  name: 'to-log-analytics'
  properties: {
    workspaceId: logs.id
    logs: [
      { category: 'FrontDoorAccessLog', enabled: true }
      { category: 'FrontDoorHealthProbeLog', enabled: true }
      { category: 'FrontDoorWebApplicationFirewallLog', enabled: true }
    ]
  }
}
// PostgreSQL sunucu günlükleri (bağlantı, hata; hata satırında ifade metni olabilir: ücretler şifreli, parolalar migrate işinde).
resource pgDiag 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: pg
  name: 'to-log-analytics'
  properties: {
    workspaceId: logs.id
    logs: [{ category: 'PostgreSQLLogs', enabled: true }]
  }
}

output publicUrl string = publicUrl
output entraRedirectUri string = '${publicUrl}/api/auth/entra/callback'
output apiFqdn string = api.properties.configuration.ingress.fqdn
output appIdentityClientId string = appIdentity.properties.clientId
output keyVaultName string = kv.name
output migrateJobName string = migrateJob.name
output psqlJobName string = psqlJob.name
output frontDoorId string = edge.properties.frontDoorId
output apiAppName string = api.name
output applicationInsightsName string = insights.name
