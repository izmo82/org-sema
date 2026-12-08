# Çalıştırma kılavuzu: kişisel veri ihlali (72 saat)

> **Hukuki not:** Bildirim yükümlülüğü, süre ve metinler kurumun hukuk birimi / avukatı tarafından yürütülür ve onaylanır.
> Bu belge teknik adımları ve uygulamanın sağladığı kanıtı anlatır. Hiç tatbik edilmedi.

KVKK m.12/5: işlenen veriler kanuni olmayan yollarla başkalarınca elde edilirse veri sorumlusu durumu ilgiliye ve Kurul'a en
kısa sürede bildirir. Kurul kararıyla "en kısa süre" Kurul'a bildirim için **72 saat** olarak yorumlanır (hukuk birimi teyit
eder). Saat, ihlalin **öğrenildiği** andan başlar: ilk adımda bu anı yazın.

## 0. Saat 0 — kayıt aç

- Olay kaydı (uygulama dışında; kurumun olay sistemi): öğrenilme anı (UTC ve İstanbul), kim bildirdi, ilk belirti.
- Olay sorumlusu, hukuk birimi ve bilgi güvenliği haberdar edilir. Uygulamanın teknik sahibi atanır.

## 1. Sınırlama (ilk saatler)

| Belirti | Hemen yapılacak |
|---|---|
| Bir kullanıcı hesabı kötüye kullanılıyor | Yönetim → Kullanıcılar → **Pasifleştir** (açık oturumu bir sonraki istekte düşer); Entra'da hesabı kilitleyin |
| Oturumların toptan çalındığı şüphesi | Tüm oturumları düşürün: veritabanında `delete from sessions;` (herkes yeniden giriş yapar) |
| Entra istemci sırrı sızdı | Entra'da sırrı iptal edip yenisini oluşturun → Key Vault `ENTRA-CLIENT-SECRET` yeni sürüm → API revizyonunu yeniden başlatın (`anahtar-rotasyonu.md`) |
| Veritabanı ya da yedek dışarı çıktı | Ücretler AES-256-GCM ile şifreli; anahtar (`PAY-ENC-KEY`) Key Vault'ta. Anahtarın da sızıp sızmadığını belirleyin; sızdıysa rotasyon gerekir — **araç yok** (`anahtar-rotasyonu.md`); ad, unvan, yapı, efor şifresizdir |
| Excel dosyası (personel/dağıtım) kurum dışına gitti | Dosya uygulama dışındadır; denetimden kimin, ne zaman, kaç satır indirdiğini çıkarın (aşağıda) |
| Saldırı trafiği | Front Door WAF'ı Prevention kipine alın / IP engel kuralı ekleyin; gerekirse API kopya sayısını 0 yapın |

Kanıtı bozmayın: veritabanı ve günlükler üzerinde silme yapmadan önce PITR zamanını not edin (35 gün geriye dönülebilir).

## 2. Değerlendirme — hangi veri, kaç kişi, kim

Uygulamanın denetim kaydı (Yönetim → Denetim; süzgeç: kişi, işlem, tarih) ve veritabanı sorguları:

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

İstek düzeyi iz (IP, yol, durum kodu; sorgu dizesi ve gövde yok) Log Analytics'te (`ContainerAppConsoleLogs_CL`) 30 gün
(prod 90). WAF kayıtları Front Door tanılama ayarı açıldıysa oradadır (Bicep'te tanılama ayarı yok: açık iş).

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
