# Çalıştırma kılavuzu: yedek ve geri dönüş

> **Durum:** Hiç tatbik edilmedi (abonelik yok, dağıtım yapılmadı). İlk kurulumdan sonra staging'de bir geri yükleme tatbikatı
> yapılıp süreler ve komutlar bu belgeye işlenmelidir.
>
> **Erişim yolu:** Veritabanı, Key Vault ve Blob internete kapalıdır; SQL psql işiyle, sır değişikliği yönetim düzleminden,
> Blob geçici kuralla yapılır: `erisim-yolu.md`. Aşağıdaki `az postgres …` ve `az containerapp …` komutları yönetim düzlemidir.

## Neler yedeklenir

| Veri | Yedek | Süre | Not |
|---|---|---|---|
| PostgreSQL (`org_sema`: kişiler, şifreli ücretler, senaryolar, kullanıcılar, denetim, parametreler) | Flexible Server otomatik yedek + PITR | **35 gün** (`backupRetentionDays: 35`) | Coğrafi yedek varsayılan kapalı (`geoRedundantBackup`) |
| Fotoğraflar (Blob `photos`) | Blob yumuşak silme | 7 gün | Sürümleme kapalı (KVKK: silinen fotoğrafın eski sürümü kalmasın) |
| Key Vault sırları (`PAY-ENC-KEY`, `ENTRA-CLIENT-SECRET`, `DATABASE-URL`, `DATABASE-URL-MIGRATE`, `DATABASE-APP-PASSWORD`) | Yumuşak silme + silme koruması | 90 gün | **`PAY-ENC-KEY`in çevrimdışı kopyası kurum sır kasasında olmalı** |
| Uygulama kodu ve imaj | git + ACR etiketleri | — | Her sürüm etiketli imaj |

**Anahtar ve yedek birlikte gider:** Geri yüklenen veritabanındaki ücretler, o anda geçerli olan `PAY-ENC-KEY` ile şifrelidir.
Anahtar değiştiyse (bkz. `anahtar-rotasyonu.md`) geri yükleme noktasının anahtarı gerekir. Anahtar yoksa ücretler kurtarılamaz
(diğer alanlar okunur ama uygulama ücret çözemeyince `/api/org` hata verir).

## Veritabanını bir ana geri döndürme (PITR)

PITR yeni bir sunucu açar; var olanın üzerine yazmaz.

```sh
az postgres flexible-server restore -g <rg> \
  --name <yeni-sunucu> --source-server <orgsema-ortam-pg> \
  --restore-time "2026-12-08T09:30:00Z" \
  --subnet <vnet-id>/subnets/db --private-dns-zone <orgsema-ortam>.private.postgres.database.azure.com
```

1. Olay anını denetim kaydından ya da günlükten belirleyin (UTC).
2. Uygulamayı salt okunur tutmak için kullanıcılara duyurun; gerekirse API kopya sayısını 0 yapın
   (`az containerapp update -g <rg> -n <api> --min-replicas 0 --max-replicas 0`).
3. Yukarıdaki komutla yeni sunucuyu açın; `require_secure_transport` ve `ssl_min_protocol_version` ayarlarının geldiğini
   doğrulayın (gelmediyse `az postgres flexible-server parameter set`). Roller (`org_sema_rw`, `org_sema_app`) ve parolaları
   sunucuyla birlikte geri gelir (o anki parola). Tanılama ayarı (`PostgreSQLLogs`) yeni sunucuya ayrıca eklenmelidir.
4. Key Vault'ta **iki** adresi yeni sunucu adıyla güncelleyin: `DATABASE-URL` (org_sema_app) ve `DATABASE-URL-MIGRATE`
   (yönetici); yol: `erisim-yolu.md` §1b (Bicep'teki sunucu adı sabit olduğundan yeniden dağıtım burada kullanılmaz). Geri
   dönülen andaki uygulama parolası Key Vault'taki `DATABASE-APP-PASSWORD`'den farklıysa migrate işini çalıştırın (parolayı
   eşitler; `kurulum.md` §5). API revizyonunu yeniden başlatın.
5. Doğrulama: `/api/health`; psql işiyle `SQL=select count(*) from people where active` (olağan kip); yönetici girişi; şema
   kişi sayısı ve toplam maliyet olay öncesi bilinen değerle; Denetim ekranında son kayıtlar.
6. Eski sunucuyu inceleme bitene kadar silmeyin; sonra silin (silinen sunucunun yedekleri de gider).
7. Geri dönüşü denetim dışı bir olay kaydına yazın (kim, ne zaman, hangi ana).

**KVKK notu:** Geri dönülen anda henüz silinmemiş ayrılanlar varsa (saklama işi), API açılışta saklama işini yeniden çalıştırır
ve koşulu sağlayanları tekrar siler (`purged_at` boş olduğu için). Geri dönüş, silinmiş başka bir kaydı canlandırdıysa
(ör. elle silinen veri) yeniden silinmesi elle yapılır.

## Tek kayıt / küçük hata

Yanlış senaryo onayı ya da yanlış içe aktarma için önce **uygulama içi düzeltme** tercih edilir: yeni bir senaryo ile tersine
çevirmek ya da düzeltilmiş dosyayı yeniden içe aktarmak (denetim izi korunur). PITR yalnız veri bozulması/kaybında.

## Fotoğraf geri alma (7 gün içinde)

Blob internete kapalıdır: önce `erisim-yolu.md` §3'teki geçici kural ve rol, sonra

```sh
az storage blob undelete --account-name <hesap> --container-name photos --name <kişi-kimliği>.webp --auth-mode login
```

ve **hemen** aynı bölümdeki geri alma adımları (kural ve rol kaldırılır, genel erişim yeniden kapatılır).

Kişinin `has_photo` alanı ayrıca doğru olmalıdır (fotoğraf silme ucu bunu `false` yapar): Düzenle penceresinden fotoğrafı yeniden
yüklemek daha basittir.

## Sürüm geri alma

Uygulama imajı: önceki etiketle `az containerapp update --image …` (`kurulum.md` §11). Migration'lar yalnız ileri gider ve
bugünküler yalnız ekleme yapar (sütun/tablo/dizin); şema değiştiren bir sürümde geri dönüş PITR gerektirebilir: sürümden hemen
önce zamanı not edin.

## Tatbikat (yapılmadı)

- [ ] Staging'de PITR ile yeni sunucu, `DATABASE-URL` ve `DATABASE-URL-MIGRATE` değişimi (ARM yolu), uygulama doğrulaması;
  süre ölçümü.
- [ ] `PAY-ENC-KEY` çevrimdışı kopyasından Key Vault'a geri yazma.
- [ ] Blob yumuşak silmeden fotoğraf geri alma.
