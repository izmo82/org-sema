# Departman bazlı kullanıcı yetkisi — tasarım (2026-12-11)

## Amaç

Yönetici, her `user` rolündeki kullanıcıya hangi departmanları görebileceğini verir: **tek departman**, **birden çok
departman** ya da **tüm departmanlar**. Sınırlı kullanıcı yalnız kendi departmanlarındaki kişileri, ücretleri ve
maliyetleri görür; diğer departmanların ücret ve kişi bilgisi tarayıcısına hiç gelmez (süzme sunucuda).

## Kullanıcı kararları (2026-12-11)

1. Kapsam yalnız **Kullanıcı** rolüne uygulanır. Yönetici her zaman tüm departmanları görür ve yönetir.
2. Ortak ekranlarda **kendi payı**: Şema, Liste, Hastaneler, Hastane özeti, Dağıtım ve Senaryolar yalnız kapsamdaki
   departmanların kişi ve maliyetlerini gösterir; toplamlar bunlar üzerinden. **Bütçe** ve **Excel dışa aktarmaları**
   yalnız tüm departmanları gören kullanıcılara açıktır (Denetim zaten yalnız yöneticiye açık).
3. Varsayılan **Tüm departmanlar**: mevcut kullanıcılar bugünkü gibi her şeyi görür (gerileme yok). Yeni kullanıcı
   eklerken başlangıç seçimi "Tüm departmanlar"dır.

"Admin ilk departmanı ekledikten sonra": departman yokken seçim yalnız "Tüm departmanlar" olabilir; "Seçili departmanlar"
seçeneği kapalıdır ve "Önce bir departman ekleyin" ipucu görünür.

## Yaklaşımlar

- **A. Sunucuda süzme (seçilen).** `/api/org` ve senaryo ayrıntısı kapsamlı kullanıcıya süzülmüş veri döner. Bütün
  ekranlar zaten bu tek pakette hesaplandığı için ekran kodu büyük ölçüde değişmez; veri sızmaz.
- B. Tarayıcıda gizleme. Basit ama ücretler tarayıcıya gelir: departman ayrımının amacını boşa çıkarır. Elendi.
- C. Her ekran için ayrı uç. Çok iş, mevcut hesapları çoğaltır. Elendi.

## Tasarım

**Veri.** Migration `017_user_departments.sql`: `users.all_departments boolean not null default true`; yeni tablo
`user_departments(user_id → users on delete cascade, department_id → departments on delete cascade, pk ikisi)`.
`org_sema_rw` yetkisi açıkça verilir.

**Kapsam.** `AuthUser.scope`: `{ all: true }` ya da `{ all: false, departmentIds: string[] }`. Yönetici için her zaman
`all`. `/api/auth/me` kapsamı döner (yalnız kimlikler).

**Süzme (`server/src/scope.ts`).** `scopeOrg(state, scope)`: kapsamdaki departmanlar, onların birimleri ve kişileri;
hastaneler, `version`, `rootName` aynen. Kapsam dışındaki kişiye işaret eden `managerId` ve `headPersonId` null olur.
Departman listesi boş ya da hiçbiri artık yoksa boş yapı.

**Senaryolar.** Kapsamlı kullanıcı için `GET /api/scenarios/:id`: sunucu işlemleri tam canlıya uygular, sonucu süzer
ve `scoped: { state, results }` ekler. `ops` yalnız kapsamdaki bir kişi, birim ya da
departmana dokunan işlemlerdir (işlemden önce ya da sonra kapsamda olan). Kapsam dışındaki kişilerin ücret işlemleri
hiç gönderilmez. Tarayıcı `scoped` varsa işlemleri yeniden uygulamaz; değişiklik listesini `/api/org`'un döndüğü süzülmüş canlı
üzerinden anlatır (ayrı `base` alanı gerekmedi: aynı veri). Kapsamlı kullanıcı onaylayamaz; onay özeti hesaplanmaz.

**Kapalı uçlar (kapsamlı kullanıcıya 403).** `GET /api/budget/*`, `GET /api/excel/staff`, `GET /api/excel/allocation`.
Kapsam dışındaki kişinin fotoğrafı 404.

**Yönetim.** `POST /api/users` ve `PATCH /api/users/:id` isteğe bağlı `departments: 'all' | string[]` (1..n, var olan
departmanlar; aksi 400 `unknownDepartment`). Denetim kaydına departman kimlikleri ve sayısı yazılır.

**Arayüz.** Kullanıcılar ekranında yeni "Departmanlar" sütunu: yönetici satırında "Tüm departmanlar (yönetici)",
kullanıcı satırında "Tüm departmanlar" ya da departman adları; "Düzenle" iletişim kutusu: iki seçenek ("Tüm
departmanlar", "Seçili departmanlar") ve departman onay kutuları. Yeni kullanıcı formunda aynı seçim. Kapsamlı
kullanıcıda Bütçe menü girişi ve Excel dışa aktarma düğmeleri görünmez; doğrudan adreste açıklayıcı boş durum.
Üst çubuktaki kapsam göstergesi kapsamlı kullanıcıda departman adlarını gösterir.

**Yedekleme.** Yeni tablo ve sütun yedeğe kendiliğinden girer. Eski yedek (sütunsuz) geri yüklenince kullanıcılar
mevcut kapsamlarını korur (sütun yedekte yok: üzerine yazılmaz), departman listeleri yedekteki gibi (boş) olur.

## Kapsam dışı

Yöneticiyi departmana sınırlamak; departman bazlı yazma yetkisi; birim bazlı ayrım.
