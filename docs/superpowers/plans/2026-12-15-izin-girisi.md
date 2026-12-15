# İzin ve işe giriş tarihi girişi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yönetim > İzinler ekranında kişileri seçip işe giriş tarihi ve kalan izin günü girmek; Çıkışlar ekranında girilen
günle izin ücreti hesaplamak.

**Architecture:** Yeni `leave_balances` tablosu (göç 019) ve iki uç (`GET /api/leave-balances`, `PUT /api/people-leave`);
işe giriş tarihi mevcut `people.start_date` alanına canlı yazma kuralıyla yazılır. Ekran mantığı saf bir modelde
(`web/src/admin/leaveForm.ts`), sayfa ince. Hesap motoruna isteğe bağlı `unusedLeaveDays` girdisi eklenir.

**Tech Stack:** Fastify 5, PostgreSQL, Zod, React 19 + TanStack Query, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-15-izin-girisi-design.md

## Global Constraints
- Metin yalnız `web/src/i18n/tr.ts`; Türkçe. Para kuruş tamsayı, yarım yukarı.
- Yazma ucu: oturum + `admin` + CSRF + Zod + denetim kaydı. API yanıtı `Cache-Control: no-store` (mevcut kanca).
- Maaş/maliyet değeri log'a, URL'ye, hata iletisine, localStorage'a yazılmaz.
- Sıfır gerileme: kişi düzenleme penceresindeki işe giriş tarihi, içe aktarma, yedek/geri yükleme, ray girişleri ve
  sırası, Çıkışlar ekranının bütün öğeleri, çıkış hakları parametre ekranı aynen kalır. Eski testler değiştirilmez;
  değişirse nedeni commit iletisine yazılır.
- Kalan gün: 0–365, 0,5'in katı; "itibarıyla" tarihi zorunlu (`dateSchema`). Tablet tam, telefonda okunur.
- Test komutları: birim/sunucu `lockf -k -t 3600 /private/tmp/claude-501/s/824175550745/scratchpad/testdb.lock pnpm -s vitest run <dosya>`;
  tip `pnpm -s typecheck`; uçtan uca `pnpm -s exec playwright test -c e2e/playwright.config.ts <spec>`.

## Review Focus
1. İki yönetici aynı kişiyi aynı anda değiştirir → ikinci kayıt 409 `stale`, hiçbir satır yazılmaz, ekrandaki taslak kalır
   (Task 2 ve Task 4 testleri).
2. Kalan gün hücresi boşaltılır → kayıt silinir, kişi varsayıma döner; kaydı olmayan kişide boş hücre değişiklik sayılmaz
   (Task 3 testi).
3. Türkçe ondalık girişi: "12,5" → 12.5 kabul; "12,3" ve "-1" ve "366" → satır hatası, Kaydet yazmaz (Task 3 testi).
4. İstekte ayrılmış ya da bilinmeyen bir kişi var → bütün istek 404, diğer satırlar da yazılmaz (Task 2 testi).
5. Kalan gün girilmiş ama işe giriş tarihi yok → Çıkışlar'da kişi yine "hesaplanamadı" (`noStartDate`) (Task 5 testi).

## Rulings
- **Eşzamanlılık satır bazında (spec'ten sapma).** Spec'teki gövde düzeyi `version` yerine satır başına beklenen değer:
  `expectedStartDate` ve `leave.expectedUpdatedAt`. Neden: org sürümü ilgisiz her canlı yazmada artar (ör. başka bir
  kişinin eforu); gövde düzeyinde kontrol, kullanıcıyı sebepsiz 409'a düşürürdü. Spec'in amacı (araya girenin ezilmemesi)
  satır kontrolüyle tam karşılanır. Hata kodu ikisinde de `stale`.
- Toplu "Uygula" seçili bütün satırlara uygular (süzgeçle gizlenenler dahil); araç çubuğu seçili sayıyı gösterir.
  Süzgeç değişince seçim korunur.

---

### Task 1: Hesap motoru — girilen kalan gün

**Files:** Modify `packages/cost/src/exitPay.ts`; Test `packages/cost/src/exitPay.test.ts`

**Interfaces:**
- Produces: `exitEntitlements(input: { grossMonthly; startDate; exitDate; unusedLeaveDays?: number | null }, p)`;
  başarılı sonuca `leaveSource: 'entered' | 'assumed'`. Yeni saf işlev
  `anniversaryBetween(startDate: string, from: string, to: string): boolean` — `from` (hariç) ile `to` (dahil) arasında
  işe giriş yıldönümü var mı (29 Şubat girişlerinde yıldönümü 28 Şubat; `serviceSpan`'in ay sonu kuralıyla aynı).

- [ ] **Step 1: Failing tests** — `exitPay.test.ts`'e:
  - `'girilen kalan gün varsayımın yerini alır'`: brüt 3_000_000, giriş 2020-01-01, çıkış 2026-06-30, `unusedLeaveDays: 5`
    → `leave === 500_000`, `leaveDays === 5`, `leaveSource === 'entered'`; aynı girdi `unusedLeaveDays` olmadan →
    `leaveSource === 'assumed'`, `leave === 2_000_000` (6 tam yıl → 20 gün × çarpan 1; eski hesap).
  - `'yarım gün ve sıfır gün'`: `unusedLeaveDays: 2.5` → `leave === 250_000`; `0` → `leave === 0`, `leaveSource === 'entered'`.
  - `'anniversaryBetween'`: (`2020-02-10`, `2026-12-15`, `2027-02-09`) → false; (…, `2027-02-10`) → true;
    (`2020-02-29`, `2026-12-15`, `2027-02-28`) → true; `from === to` → false.
- [ ] **Step 2:** Run `…vitest run packages/cost/src/exitPay.test.ts` → yeni testler FAIL (`anniversaryBetween` yok /
  `leaveSource` undefined).
- [ ] **Step 3:** Uygula: `unusedLeaveDays` sayıysa `leave = mulDiv(gross, BigInt(round(days*2)), 60n)` (yarım gün tam
  aritmetik), `leaveDays = days`; yoksa mevcut yol. Diğer hesaplar değişmez.
- [ ] **Step 4:** Aynı komut → PASS; dosyanın eski testleri değişmeden geçer.
- [ ] **Step 5:** Commit `feat: çıkış hesabında girilen kalan izin günü`.

### Task 2: Sunucu — tablo, uçlar, yedek, denetim

**Files:** Create `server/migrations/019_leave_balances.sql`, `server/src/repo/leaveBalances.ts`,
`server/src/routes/leave.ts`, `tests/leave-api.test.ts`; Modify `server/src/app.ts` (route kaydı),
`server/src/backup/backup.ts:28` (`KEEP_IF_ABSENT`'a `leave_balances`), `tests/authz.test.ts` (iki satır).

**Interfaces:**
- Produces (HTTP):
  - `GET /api/leave-balances` (requireUser) → `{ personId, days: number, asOf: string, updatedAt: string }[]`;
    kapsamlı kullanıcıya yalnız `personInScope` olan kişiler.
  - `PUT /api/people-leave` (requireAdmin) gövde
    `{ rows: { personId: uuid, startDate?: { value: string|null, expected: string|null }, leave?: { value: { days, asOf } | null, expectedUpdatedAt: string|null } }[] }`
    (1–1000 satır, kişi tekil, her satırda en az biri) → `{ version: number, leave: LeaveBalance[] }` (yanıttaki
    `leave`, isteğin dokunduğu kişilerin güncel kayıtları).
  - Hatalar: 404 `notFound` (kişi yok ya da ayrılmış), 409 `stale`, 400 Zod. Yönetici her zaman bütün departmanları
    görür (`auth/session.ts`: admin → `ALL`); spec'teki yazma kapsamı kuralı bu yüzden boşa düşer, yalnız GET süzülür.
- Repo: `listLeaveBalances(q)`, `lockLeaveBalances(q, ids)` (`for update`), `upsertLeaveBalance(q, personId, v, actorId)`,
  `deleteLeaveBalance(q, personId)`; `days` pg `numeric` metnini `Number`'a çevirir.

- [ ] **Step 1: Failing tests** — `tests/leave-api.test.ts` (kalıp: `tests/exit-params-api.test.ts`; `resetOrg`, iki rol):
  - `'GET iki rol; oturumsuz 401; PUT user 403; CSRF yoksa 403'`.
  - `'giriş tarihi ve kalan gün tek istekte yazılır, org sürümü artar, iki denetim türü'`: bir kişiye startDate +
    leave {12.5, '2026-12-15'} → 200; `/api/org`'da startDate yeni değer; GET'te `days === 12.5`; `audit_log`'da bir
    `person.update` (detail.before/after yalnız `startDate`) ve bir `leave_balance.update`
    (detail `{ before: null, after: { days: 12.5, asOf } }`).
  - `'yalnız kalan gün değişirse org sürümü artmaz'`.
  - `'leave null kaydı siler'`.
  - `'beklenen değer tutmazsa 409 stale ve hiçbir şey yazılmaz'`: iki satırlık istekte ikinci satırın `expectedUpdatedAt`'i
    eski → 409; birinci satırın değişikliği de yok. Aynısı `startDate.expected` için.
  - `'expectedUpdatedAt null iken kayıt varsa 409'`.
  - `'0,5 katı olmayan, 365 üstü, negatif gün 400'`.
  - `'ayrılmış ya da bilinmeyen kişi içeren istek 404, diğer satır da yazılmaz'`.
  - `'departmana sınırlı kullanıcının GET'i yalnız kendi departmanının kişileri'` (kapsam yönetici ucuyla atanır,
    `tests/department-scope-api.test.ts`'teki `setDeps` kalıbı).
  - `'eski yedek (tabloyu içermeyen) geri yüklenince leave_balances silinmez'` (exit-params testindeki yedek kalıbı).
- [ ] **Step 2:** Run `…vitest run tests/leave-api.test.ts` → FAIL (404 uç yok).
- [ ] **Step 3:** Göç: tablo spec'teki gibi (`person_id` pk → `people(id) on delete cascade`, `days numeric(5,1)` check
  `0..365` ve `days*2 = trunc(days*2)`, `as_of date`, `updated_by`, `updated_at`), `grant … to org_sema_rw`.
  Uç: tek `withTx` içinde `liveWrite`'ın sırası — `lockOrg` → `loadLive` → kapsam/varlık/`expected` denetimi →
  `lockLeaveBalances` + `expectedUpdatedAt` denetimi → kişilerde `startDate` → `persistStateDiff`; fark varsa
  `bumpVersion` → bakiye yazımları → kişi başına denetim kayıtları. Bu yardımcılar `common.ts`'de kullanılanlarla aynı
  modüllerden alınır; `liveWrite`'ın kendisi değişmez.
- [ ] **Step 4:** Aynı komut → PASS; ayrıca `…vitest run tests/authz.test.ts tests/backup-api.test.ts tests/db.test.ts` PASS.
- [ ] **Step 5:** Commit `feat: kalan izin günü tablosu ve toplu giriş ucu`.

### Task 3: Ekran modeli (saf)

**Files:** Create `web/src/admin/leaveForm.ts`, `web/src/admin/leaveForm.test.ts`

**Interfaces:**
- Consumes: Task 2 HTTP tipleri.
- Produces:
  - `type LeaveRowView = { person: Person; startDate: string|null; leave: LeaveBalance|null }`
  - `type Draft = Map<Id, { startText?: string; daysText?: string; asOfText?: string }>` (gg.aa.yyyy ve "12,5" metinleri)
  - `buildRows(org: OrgState, balances: LeaveBalance[]): LeaveRowView[]` (yalnız etkin kişiler, ad sırası `tr` collator)
  - `filterRows(rows, { q, departmentId, onlyMissing }): LeaveRowView[]` (ad, soyad, sicil; Türkçe büyük/küçük harf)
  - `counts(rows): { total, missingStart, missingLeave }`
  - `applyBulk(draft, ids, patch: { startText?: string; daysText?: string; asOfText?: string }): Draft`
  - `validate(rows, draft): Map<Id, { start?: string; days?: string; asOf?: string }>` (tr.ts anahtarları döner)
  - `toRequest(rows, draft, today: string): PeopleLeaveRow[]` — yalnız değişen satırlar; gün yazılıp tarih boşsa `today`.
- [ ] **Step 1: Failing tests** — Review Focus 2 ve 3 burada: `'"12,5" kabul, "12,3" / "-1" / "366" hata'`;
  `'boşaltılan gün kaydı siler (value null), kaydı olmayan kişide boş hücre istek üretmez'`;
  `'gün yazılıp tarih boşsa bugünle dolar'`; `'applyBulk mevcut değerin üzerine yazar'`;
  `'toRequest expected değerleri okunan değerden alır'`; `'yalnız eksikler: giriş tarihi ya da kalan gün eksik'`;
  `'arama Türkçe harfleri eşler (İ/i, Ş/ş)'`; `'counts iki eksik sayısını ayrı verir'`.
- [ ] **Step 2:** Run `…vitest run web/src/admin/leaveForm.test.ts` → FAIL.
- [ ] **Step 3:** Uygula (gg.aa.yyyy ayrıştırma `web/src/format.ts` `parseDayTR` ile).
- [ ] **Step 4:** Aynı komut → PASS.
- [ ] **Step 5:** Commit `feat: izin giriş ekranı modeli`.

### Task 4: İzinler ekranı

**Files:** Create `web/src/pages/admin/LeavePage.tsx`, `e2e/leave.spec.ts`; Modify `web/src/App.tsx` (rota `izinler`),
`web/src/components/Shell.tsx` (`MANAGE_NAV`'da Çıkış hakları'nın hemen altına `{ to: '/yonetim/izinler', label:
'nav.izinler', icon: <mevcut ikonlardan biri> }`, iki rol), `web/src/components/shellModel.ts` (`TITLE_KEYS`),
`web/src/components/nav.test.ts` (yeni giriş), `web/src/scenario/data.ts` (`keys.leaveBalances`, `useLeaveBalances`),
`web/src/admin/auditModel.ts` + test (`leave_balance.update`), `web/src/i18n/tr.ts`, `e2e/title.spec.ts`,
`e2e/a11y.spec.ts`, `e2e/playwright.config.ts` (`CORE`'a `leave.spec.ts`), ilgili css.

**Interfaces:** Consumes Task 2 uçları ve Task 3 modeli. Kayıttan sonra `keys.org` ve `keys.leaveBalances` geçersiz
kılınır.

- [ ] **Step 1: Failing tests** — `nav.test.ts`'te iki rol listesinde `/yonetim/izinler` Çıkış hakları'ndan sonra;
  `auditModel.test.ts`'te etiket; `e2e/leave.spec.ts`:
  - yönetici: ara → iki satır seç → toplu kalan gün 10 Uygula → bir satıra ayrı giriş tarihi yaz → "Kaydet (3 değişiklik)"
    → kaydet → sayfayı yenile, değerler kalıcı; denetim ekranında iki kayıt türü görünür.
  - Review Focus 1: kayıt öncesi aynı kişiyi API'den değiştir → Kaydet 409 uyarısı, taslak ekranda kalır, "Güncel
    değerleri yükle" sonrası değerler sunucudan.
  - kaydedilmemiş değişiklikle Şema'ya geçiş onay penceresi açar.
  - kullanıcı rolü: tablo görünür, alan ve Kaydet yok.
  - 375 genişlikte tablo yatay kayar, araç çubuğu sarılır (taşma yok).
  - Testin değiştirdiği değerler `finally` içinde geri alınır.
- [ ] **Step 2:** Run birim testleri + `…playwright test … leave.spec.ts --project=chromium-1280` → FAIL.
- [ ] **Step 3:** Sayfa: spec'teki çizim; `TableWrap`, `DayInput`, `useLeaveGuard(dirty, …)`, Parametreler'deki çakışma
  uyarısı ve onay penceresi bileşenleri. Hücre hataları alanın altında, `aria-describedby` ile.
- [ ] **Step 4:** Birim testleri + `leave.spec.ts` bütün projelerde + `title.spec.ts` + `a11y.spec.ts` → PASS.
- [ ] **Step 5:** Commit `feat: Yönetim > İzinler ekranı`.

### Task 5: Çıkışlar ekranına bağlama

**Files:** Modify `web/src/exits/entitlements.ts` + test, `web/src/pages/ExitsPage.tsx`, `web/src/i18n/tr.ts`,
`e2e/exit-pay.spec.ts` (yalnız yeni test eklenir).

**Interfaces:**
- Consumes: Task 1 `unusedLeaveDays`, `leaveSource`, `anniversaryBetween`; Task 4 `useLeaveBalances`.
- Produces: `buildExitPay({ …mevcut, leaveRows: readonly LeaveBalance[] | undefined })`; başarılı `PersonPay`'e
  `leaveStale: boolean` (girilen gün var ve `anniversaryBetween(startDate, asOf, exitDate)`); `ExitPayView`'a
  `staleLeaveCount: number`.
- [ ] **Step 1: Failing tests** — `entitlements.test.ts`: `'kalan günü girilen kişide girilen gün kullanılır'`;
  `'girilmeyen kişide varsayım sürer'`; `'girildiği tarihten sonra yıldönümü varsa leaveStale ve sayaç'`;
  `'kalan gün var ama giriş tarihi yok → noStartDate'` (Review Focus 5); `'çıkış günü asOf'tan önce: girilen gün kullanılır, leaveStale false'`.
  `exit-pay.spec.ts`'e: API'den bir kişiye kalan gün yaz → kartta "İzin (… gün, girilen)" ve kurallarda yeni satır;
  `finally`'de sil.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Uygula. Kart metni: `exits.card.leaveEntered` "İzin ({d} gün, girilen)",
  `exits.card.leaveAssumed` "İzin ({d} gün, varsayım)", uyarı `exits.card.leaveStale`
  "Girildiği tarihten sonra yıldönümü var; yeni izin hakkı eklenmedi.", kurallar satırı
  `exits.rules.leaveEntered` "Kalan izin günü girilmiş kişilerde girilen gün kullanılır (Yönetim > İzinler).",
  bilgi notu `exits.pay.leaveStaleNote` "{n} kişide kalan gün girildikten sonra yıldönümü var; yeni hak eklenmedi.".
  `useLeaveBalances` hatası haklar bölümünün mevcut "yüklenemedi" yoluna bağlanır (kartlar ve listeler görünür kalır).
- [ ] **Step 4:** Birim + `exit-pay.spec.ts` + `exits.spec.ts` bütün projelerde → PASS (eski testler değişmeden).
- [ ] **Step 5:** Commit `feat: Çıkışlar'da girilen kalan izin günü`.

### Task 6: Belgeler ve son doğrulama

**Files:** `docs/IMPLEMENTATION_STATUS.md`, `docs/DESIGN.md`.
- [ ] Durum belgesine: yeni ekran, göç 019 (canlı kurulumda çalışmalı), satır bazlı eşzamanlılık kararı, işlev envanteri
  (önce/sonra). DESIGN.md'ye ekran notu.
- [ ] Tam paket: `pnpm -s typecheck`, `…vitest run` (hepsi), bütün uçtan uca paket arka planda. Geliştirme
  veritabanına göç 019 uygulanır (yalnız göç; tohum yok), ekran yönetici ve kullanıcı rolüyle, 1280 ve 375'te elle yürünür.
- [ ] Commit `docs: izin girişi durum ve tasarım notları`.
