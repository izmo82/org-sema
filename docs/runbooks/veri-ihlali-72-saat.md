# Çalıştırma kılavuzu: kişisel veri ihlali (72 saat)

> **Hukuki not:** Bildirim yükümlülüğü, süre ve metinler kurumun hukuk birimi / avukatı tarafından yürütülür ve onaylanır.
> Bu belge teknik adımları ve uygulamanın sağladığı kanıtı anlatır. Hiç tatbik edilmedi.

KVKK m.12/5: işlenen veriler kanuni olmayan yollarla başkalarınca elde edilirse veri sorumlusu durumu ilgiliye ve Kurul'a en
kısa sürede bildirir. Kurul kararıyla "en kısa süre" Kurul'a bildirim için **72 saat** olarak yorumlanır (hukuk birimi teyit
eder). Saat, ihlalin **öğrenildiği** andan başlar: ilk adımda bu anı yazın.

**Erişim yolu:** Veritabanı, Key Vault ve Blob internete kapalıdır. Aşağıdaki SQL'ler **psql işiyle** çalışır, sır
değişiklikleri yönetim düzleminden yapılır: `erisim-yolu.md` (§1 sır, §2 SQL). Komutları olaydan önce bir kez staging'de deneyin.

## 0. Saat 0 — kayıt aç

- Olay kaydı (uygulama dışında; kurumun olay sistemi): öğrenilme anı (UTC ve İstanbul), kim bildirdi, ilk belirti.
- Olay sorumlusu, hukuk birimi ve bilgi güvenliği haberdar edilir. Uygulamanın teknik sahibi atanır.

## 1. Sınırlama (ilk saatler)

| Belirti | Hemen yapılacak |
|---|---|
| Bir kullanıcı hesabı kötüye kullanılıyor | Yönetim → Kullanıcılar → **Pasifleştir** (açık oturumu bir sonraki istekte düşer); Entra'da hesabı kilitleyin |
| Oturumların toptan çalındığı şüphesi | Tüm oturumları düşürün (herkes yeniden giriş yapar): psql işi, olağan kip, `SQL=delete from sessions` (`erisim-yolu.md` §2) |
| Entra istemci sırrı sızdı | Entra'da sırrı iptal edip yenisini oluşturun → Key Vault `ENTRA-CLIENT-SECRET` yeni sürüm (`erisim-yolu.md` §1) → API revizyonunu yeniden başlatın (`anahtar-rotasyonu.md` §1) |
| Veritabanı ya da yedek dışarı çıktı | Ücretler AES-256-GCM ile şifreli; anahtar (`PAY-ENC-KEY`) Key Vault'ta. Anahtarın da sızıp sızmadığını belirleyin; sızdıysa rotasyon gerekir — **araç yok** (`anahtar-rotasyonu.md`); ad, unvan, yapı, efor şifresizdir. Veritabanı parolaları: `anahtar-rotasyonu.md` §2 |
| Kaynağa Front Door dışından erişim şüphesi | Front Door günlüğü ile uygulama günlüğünü karşılaştırın; `FRONT_DOOR_ID` ve giriş IP kısıtının (`az containerapp ingress access-restriction list -g <rg> -n <apiAppName>`) yerinde olduğunu doğrulayın |
| Excel dosyası (personel/dağıtım) kurum dışına gitti | Dosya uygulama dışındadır; denetimden kimin, ne zaman, kaç satır indirdiğini çıkarın (aşağıda) |
| Saldırı trafiği | Front Door WAF'ı Prevention kipine alın / IP engel kuralı ekleyin; gerekirse API kopya sayısını 0 yapın |

Kanıtı bozmayın: veritabanı ve günlükler üzerinde silme yapmadan önce PITR zamanını not edin (35 gün geriye dönülebilir).

## 2. Değerlendirme — hangi veri, kaç kişi, kim

Uygulamanın denetim kaydı (Yönetim → Denetim; süzgeç: kişi, işlem, tarih) ve veritabanı sorguları. Denetim kaydı uygulama
girişiyle değiştirilemez ve silinemez (`org_sema_rw`: yalnız ekle/oku): uygulama ele geçirilmiş olsa da kayıt kanıt olarak
kalır (yönetici girişi ayrıca sızmadıysa). Sorgular psql işiyle, olağan kipte çalışır; her biri `SQL=…` değeri olarak verilir
(`erisim-yolu.md` §2). Sonuçlar Log Analytics'e yazılır: geniş kişi listesi yerine sayım ve kimlik yeğleyin.

```sql
-- Maaş içeren dışa aktarmalar (tür + satır sayısı) ve tek kişi KVKK dışa aktarmaları
select at, actor_id, action, detail from audit_log
 where action in ('excel.export', 'privacy.subject_export') and at >= '2026-12-01' order by at;

-- Girişler ve reddedilen girişler
select at, actor_id, action, detail from audit_log
 where action in ('auth.login', 'auth.denied') and at >= '2026-12-01' order by at;

-- Şüpheli hesabın tüm işlemleri
select at, action, resource_type, resource_id, detail from audit_log where actor_id = '<kullanıcı-kimliği>' order by at;

-- Etkilenebilecek kişi sayısı (aktif kadro)
select count(*) from people where active;
```

Örnek (ilk sorgu; diğerleri aynı biçimde, `SQL=` değeri değişir):

```sh
az containerapp job start -g <rg> -n <psqlJobName> \
  --container-name psql --image <acr>.azurecr.io/tools/postgres:17-alpine \
  --env-vars "DATABASE_URL=secretref:database-url" \
  "SQL=select at, actor_id, action, detail from audit_log where action in ('excel.export', 'privacy.subject_export') and at >= '2026-12-01' order by at"
```

Çıktı: `erisim-yolu.md` §2'deki Log Analytics sorgusu.

İstek düzeyi iz (IP, yol, durum kodu; sorgu dizesi ve gövde yok) Log Analytics'te (`ContainerAppConsoleLogs_CL`) 30 gün
(prod 90). Front Door erişim, sağlık yoklaması ve WAF günlükleri (`FrontDoorAccessLog`, `FrontDoorWebApplicationFirewallLog`)
ve PostgreSQL sunucu günlükleri (`PostgreSQLLogs`) aynı çalışma alanına tanılama ayarıyla gider (`AzureDiagnostics` tablosu;
Bicep `edgeDiag`, `pgDiag`; dağıtımda doğrulanmadı).

Yazılacaklar: ihlalin türü, veri kategorileri (ad, unvan, yapı, **ücret/maliyet**, fotoğraf, kullanıcı e-postası), etkilenen kişi
sayısı (çalışan ve kullanıcı ayrı), olası sonuçlar, alınan önlemler.

## 3. Bildirim (hukuk birimi yürütür)

- **Kurul'a:** Kurul'un "Veri İhlali Bildirim Formu" ile, öğrenilmeden itibaren 72 saat içinde. Bilgiler aynı anda
  toplanamıyorsa kademeli bildirim (hukuk birimi teyit eder). Gecikme varsa gerekçesi.
- **İlgili kişilere:** etkilenen çalışanlar belirlendikten sonra makul en kısa sürede, anlaşılır dille (ne oldu, hangi veri,
  ne yapıldı, kime başvurabilir). Kişi listesi: `people` tablosundan sicil ve ad; iletişim bilgisi uygulamada **yoktur**
  (İK sisteminden alınır).
- **Microsoft:** Azure tarafında bir ihlal şüphesi varsa Azure destek kaydı.

## 4. Kapanış

- Kök neden, alınan teknik önlemler, tekrarını önleyecek değişiklik (tehdit modeline işlenir: `docs/THREAT_MODEL.md`).
- Olay kaydı ve bildirim yazışmaları kurumun saklama kuralına göre tutulur (ihlal kayıtları Kurul denetiminde istenebilir).
- Tatbikat önerisi: yılda bir, staging'de "personel Excel'i dışarı sızdı" senaryosu.
