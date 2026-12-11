# Çalıştırma kılavuzu: tek sunucu kurulumu (Azure dışı) ve ilk açılış

Bu kılavuz uygulamayı Docker kurulu tek bir Linux sunucuda çalıştırır: PostgreSQL ve uygulama aynı makinede, iki kalıcı Docker
birimiyle (`org-sema-db` veritabanı, `org-sema-veri` fotoğraflar). Azure kurulumu ayrıdır: `kurulum.md`.

> **Denendi (2026-12-11, geliştirme Mac'inde):** `docker compose … up -d --build` → migration'lar + `org_sema_app` girişi, ilk
> yönetici kaydı, `/api/health` 200, giriş ekranı CSP/HSTS başlıklarıyla 200, fotoğraf klasörü yazılabilir. Gerçek Entra ve
> gerçek sunucuda denenmedi: ilk kurulumda aşağıdaki her adımın sonucu bu belgeye işlenmeli.

## 0. Gerekenler

- Linux sunucu (amd64 ya da arm64), en az 2 GB bellek, Docker Engine 24+ ve Docker Compose v2.
- Sunucuya yönlenen bir alan adı ve HTTPS ters vekil (Caddy, nginx, IIS ARR…). Uygulama yalnız `127.0.0.1:4380` dinler.
- Microsoft Entra ID'de uygulama kaydı açabilen yetki (kurumun kiracısı).
- Bu deponun kopyası (`git clone`).

## 1. Sırlar

```sh
cp deploy/canli.env.example deploy/canli.env && chmod 600 deploy/canli.env
openssl rand -base64 32   # PAY_ENC_KEY
openssl rand -hex 24      # DB_ADMIN_PASSWORD
openssl rand -hex 24      # DB_APP_PASSWORD
```

Değerleri `deploy/canli.env` içine yazın. **`PAY_ENC_KEY`in çevrimdışı kopyasını kurum sır kasasına koyun.** Bu anahtar
kaybolursa ücretler ve uygulamadan alınan yedekler açılmaz; anahtarı sonradan değiştirmeyin.

## 2. Entra uygulama kaydı

Entra → Uygulama kayıtları → Yeni kayıt: tek kiracı, platform **Web**, yönlendirme adresi `<PUBLIC_URL>/api/auth/entra/callback`.
Sertifikalar ve gizli diziler → yeni gizli dizi. Kiracı kimliği, uygulama (istemci) kimliği ve gizli değeri `deploy/canli.env`
içindeki `ENTRA_*` alanlarına, kullanıcıların açacağı HTTPS adresini `PUBLIC_URL` alanına yazın.

## 3. Başlatma

```sh
docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env ps     # app ve db: running / healthy
curl -s http://127.0.0.1:4380/api/health                                       # {"ok":true}
```

`migrate` hizmeti bir kez çalışıp çıkar (`Exited (0)`): migration'ları uygular ve uygulamanın en az yetkili veritabanı girişini
(`org_sema_app`) açar. Uygulama bu girişle bağlanır; denetim kaydını silemez ya da değiştiremez.

## 4. HTTPS ters vekil

Örnek (Caddy, sertifikayı kendisi alır):

```
orgsema.kurum.com.tr {
    reverse_proxy 127.0.0.1:4380
}
```

nginx'te `proxy_pass http://127.0.0.1:4380;` ve `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` +
`X-Forwarded-Proto $scheme`. Yedek yükleme için gövde sınırını yükseltin: `client_max_body_size 512m;`. Ters vekil sayısı
`TRUST_PROXY_HOPS` (varsayılan 1) ile eşleşmeli.

## 5. İlk yönetici

```sh
docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env run --rm --no-deps app \
  node server/src/cli/addAdmin.ts ad.soyad@kurum.com.tr "Ad Soyad"
```

Kişi ilk Microsoft girişinde bu kayda bağlanır. Diğer kullanıcılar uygulamada **Yönetim › Kullanıcılar** ekranından eklenir.

## 6. Verinin yüklenmesi (geliştirmede alınan yedekten)

1. Yönetici olarak giriş yapın → **Yönetim › Yedekleme** → "Yedek dosyası seç" → `.osyedek` dosyası.
2. Önizleme "Şu an / Yedekte" sayılarını gösterir. Yedek geliştirme ortamında alındıysa ekranda "ücretler bu sunucunun
   şifreleme anahtarıyla yeniden şifrelenir" notu çıkar; değerler değişmez.
3. "Geri yükle" → onay. Kişiler, ücretler, fotoğraflar, senaryolar, bütçe, parametreler ve denetim kaydı gelir. Yedekte
   olmayan kullanıcı hesapları (ilk yönetici dahil) silinmez.

Geliştirme yedeği yalnız bir kez taşınmak içindir: canlıda alınan yedekler canlı anahtarla şifrelidir.

## 7. Yedekleme

- **Uygulama yedeği (önerilen, fotoğraflar dahil):** Yönetim › Yedekleme › "Yedeği indir". Dosya şifrelidir, yalnız bu sunucunun
  anahtarıyla açılır. Haftada en az bir kez alıp sunucu dışında saklayın.
- **Veritabanı dökümü (ek güvence):**
  `docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env exec -T db pg_dump -U org_sema_admin -Fc org_sema > org_sema-$(date +%Y%m%d).dump`
  Fotoğraflar bu dökümde yoktur (`org-sema-veri` birimi).
- `docker compose down -v` **birimleri ve tüm veriyi siler**; yalnız `down` kullanın.

## 8. Sürüm güncelleme

```sh
git pull
docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env up -d --build
```

Önce Yönetim › Yedekleme'den yedek alın. `migrate` yeni migration'ları uygular, sonra uygulama yeni imajla başlar.
Migration'lar yalnız ileri gider; geri dönüş için önceki sürümü derleyip güncellemeden önce alınan yedeği geri yükleyin.

## 9. Sorun giderme

| Belirti | Neden / çözüm |
|---|---|
| `app` başlamıyor, günlükte `PAY_ENC_KEY …` | Anahtar boş ya da base64 32 bayt değil |
| `ENTRA_* değişkenleri üretimde zorunlu` | `deploy/canli.env` içinde üç Entra alanı dolu olmalı |
| Girişte Microsoft "redirect URI" hatası | Entra'daki yönlendirme adresi `PUBLIC_URL` ile birebir aynı olmalı |
| Giriş sonrası tekrar giriş ekranı | Ters vekil HTTPS değil ya da `X-Forwarded-Proto` iletilmiyor (`COOKIE_SECURE=1`) |
| Yedek yüklerken 413 | Ters vekil gövde sınırı (`client_max_body_size 512m`) |
| Yedek "başka bir şifreleme anahtarıyla alınmış" | Dosya başka bir canlı kurulumdan; o kurulumun `PAY_ENC_KEY`i gerekir |

Günlükler: `docker compose -f deploy/docker-compose.yml --env-file deploy/canli.env logs -f app` (maaş değeri günlüğe yazılmaz).
