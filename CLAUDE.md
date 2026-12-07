# CLAUDE.md

İşe başlamadan önce `IMPLEMENTATION_STATUS`'u oku.

## Global Constraints

- Yalnız web uygulaması; iOS/mobil uygulama yok (kullanıcı, 2026-12-07). Arayüz tablet genişliğinde tam, telefonda okunur.
- Arayüz yalnız Türkçe; tüm metin `web/src/i18n/tr.ts` sözlüğünden gelir, bileşenlerde sabit metin yok.
- Para her yerde **kuruş cinsinden tamsayı** (`number`, `Number.isSafeInteger`). Gösterim `Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' })`.
- Efor **baz puan** (bp) tamsayı: %100 = 10000. Kişi başına toplam tam 10000.
- Yıllık maliyet her zaman 12 ay (koşu hızı). Etiket: "Yıllık maliyet (12 ay)".
- Bordro parametreleri koda gömülmez; `payroll_params` tablosunda yıl başına; testler sentetik parametre kullanır.
- Roller: `admin`, `user`. `user` her şeyi görür, hiçbir şey yazamaz. Her yazma ucu: oturum + `admin` + CSRF + Zod + denetim kaydı.
- Maaş/maliyet değeri log'a, URL'ye, hata mesajına, localStorage/IndexedDB'ye yazılmaz. API yanıtları `Cache-Control: no-store`.
- Mila dışında yapay zekâ ile üretilmiş kadın görseli yok. Örnek veride fotoğraf yok; baş harf rozeti.
- Portlar: API 4380, web 5380. Veritabanı: `org_sema` (geliştirme), `org_sema_test` (test). 3010/4010/4100/4180/5180/5280 kullanılmaz.
- Önceki projenin kalıpları izlenir: `/Users/server/video-portal/server/src/{migrate.ts,audit.ts,auth/session.ts,app.ts}` ve `tests/helpers/{globalSetup.ts,fakeoidc.ts}`.
- Senaryo değişikliği canlı tablolara yalnız `approve` işleminde, tek transaction içinde yazılır.
- `prefers-reduced-motion: reduce` iken yay animasyonları ≤120 ms ya da anlık.

## Doğrulanmamış (Task 16 `docs/IMPLEMENTATION_STATUS.md`'ye taşır)

- `server/src/storage/azure.ts` (Azure Blob fotoğraf deposu, `@azure/storage-blob` + `DefaultAzureCredential`): gerçek Azure hesabında ya da Azurite'ta **denenmedi**; testler yalnız yerel depoyu kullanır. Kapsayıcı özel olmalı; API fotoğrafı kendi üzerinden sunar.
- Saklama işi (`purgeLeavers`, `server/src/main.ts`'te açılışta + 24 saatte bir): testte doğrudan çağrılarak sınandı; zamanlayıcı yalnız elle gözlemlenmeli. Ayrılış tarihi (`left_at`) olmayan pasif kişiler silinmez. Denetim kaydı ve senaryo işlemlerindeki ad/unvan geçmişi bu işin kapsamı dışında.
