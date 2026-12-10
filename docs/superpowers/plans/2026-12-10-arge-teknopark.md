# ARGE payı Teknopark'ta, ARGE/efor girişi, hastane sırası: uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ARGE maliyetini ARGE hastanesine (Teknopark) yazmak; ARGE ve efor girişini kolaylaştırmak; hastane sırasını sürükle-bırakla değiştirmek.

**Architecture:** Kural tek yerde, `@os/domain` `effortSplit` içinde; bütün ekranlar oradan okur. Sunucuya hastane `isRd` işareti, sıra ucu, kişi eforunun canlı yazımı ve `setRd` senaryo işlemi eklenir. Web: Hastaneler ekranında sütun sürükleme ve satır menüsünde ARGE; Liste'de efor düzenleyici; Hastane özeti efor tablosunda ARGE sütunu.

**Tech Stack:** pnpm monorepo, TypeScript, Fastify 5, Zod 4, PostgreSQL, React 19 + Vite, TanStack Query, dnd-kit, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-arge-teknopark-design.md`

## Global Constraints

- Arayüz yalnız Türkçe; tüm metin `web/src/i18n/tr.ts`'ten; bileşende sabit metin yok.
- Para kuruş tamsayı (`Number.isSafeInteger`); efor ve ARGE baz puan (10000 = %100); kişi efor toplamı tam 10000.
- Her yazma ucu: oturum + `admin` + CSRF + Zod (`strictObject`) + denetim kaydı (`audit`). `user` rolü hiçbir şey yazamaz (403).
- Maaş/maliyet değeri log'a, URL'ye, hata mesajına, localStorage/IndexedDB'ye yazılmaz; API yanıtları `Cache-Control: no-store`.
- Senaryo değişikliği canlı tablolara yalnız `approve` işleminde, tek transaction içinde yazılır.
- `prefers-reduced-motion: reduce` iken yay animasyonları ≤120 ms ya da anlık.
- Sıfır gerileme: mevcut işlevlerin hepsi kalır; eski testler değiştirilmez, değiştirmek gerekirse nedeni rapora ve `docs/IMPLEMENTATION_STATUS.md`'ye yazılır.
- Testler sentetik veri kullanır; gerçek bütçe/kadro verisi repoya, fixture'a, seed'e girmez. Repo dışındaki dosyalar açılmaz.
- Veritabanı testleri paylaşılan test DB kilidiyle: `lockf -k -t 3600 /private/tmp/claude-501/s/824175550745/scratchpad/testdb.lock pnpm -s vitest run <dosyalar>`.
- Portlar: API 4380, web 5380; e2e 4390/4391/4392/5390. 3010/4010/4100/4180/5180/5280 kullanılmaz.
- Commit mesajları `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` ile biter. Push yok.

## Review Focus

1. ARGE hastanesi işaretli değilken bütün sayılar bugünküyle birebir aynı kalmalı (eski testler değişmeden geçer).
2. Yuvarlama: ARGE parçası + efor parçaları toplamı her kişi için tam yıllık tutar; 1 kuruşluk kayıp yok (ör. yıllık 100.001 kuruş, ARGE %33,3).
3. `rdBp = 10000` (tam ARGE) ve eforu boş kişi: tüm maliyet ARGE hastanesinde; Dağıtım'da "dağıtılamayan" 0.
4. ARGE hastanesi işareti kapatılınca/başka hastaneye taşınınca ekranlar hemen yeni kurala döner (önbellek bayat kalmaz).
5. Sıra ucu eksik/fazla/tekrarlı id ile çağrılırsa 400; sıra kaydedildikten sonra senaryo görünümü de yeni sırayı kullanır.

---

### Task 1: Alan ve sunucu (domain kuralı, işaret, sıra ucu, canlı efor, setRd)

**Files:**
- Modify: `packages/domain/src/types.ts` (Hospital `isRd`, OpBody `setRd`, Zod), `packages/domain/src/rollup.ts` (`effortSplit`, `summarize` rdAnnual), `packages/domain/src/allocation.ts`, `packages/domain/src/ops.ts` (`setRd`), `packages/domain/src/fixtures.ts`, `packages/domain/src/index.ts`
- Create: `server/migrations/015_hospital_rd.sql`
- Modify: `server/src/repo/org.ts`, `server/src/routes/org.ts`, `server/src/routes/people.ts`, `server/src/seed.ts` (gerekirse `isRd: false`), onay/diff yolları `setRd`'yi tanımalı
- Test: `packages/domain/src/rd.test.ts` (ya da yeni `rdSplit.test.ts`), `packages/domain/src/allocation.test.ts`, `packages/domain/src/ops.test.ts`, `tests/org-api.test.ts` (ya da mevcut hastane API testi), `tests/people-api.test.ts`, `tests/scenarios-api.test.ts`

**Interfaces:**
- Produces: `Hospital.isRd: boolean`; `rdHospitalId(s: OrgState): Id | null`; `effortSplit(s, person, annual)` aynı imza, yeni kural; OpBody `{ kind: 'setRd'; personId: Id; rdBp: number }`; `PUT /api/hospitals/order` gövde `{ ids: string[] }` → `{ version }` (ya da mevcut hastane uçlarının döndürdüğü biçim); `PATCH /api/hospitals/:id` ve `POST /api/hospitals` `isRd` kabul eder; `PATCH /api/people/:id` `effort: {hospitalId, bp}[]` kabul eder.

- [ ] **Step 1: Kırmızı birim testleri yaz** (domain)
  - `effortSplit`: hastaneler AH, KUH, TP(isRd); kişi yıllık 100_000_000 kuruş, rdBp 4000, efor AH 5000/KUH 5000 → `[{TP, 40_000_000}, {AH, 30_000_000}, {KUH, 30_000_000}]` (sıra: hastane sırası; toplam tam).
  - Efor TP'yi içeriyor (TP 5000, AH 5000), rdBp 4000, yıllık 100_000_000 → TP 70_000_000, AH 30_000_000 (tek TP parçası).
  - ARGE hastanesi yok → çıktı bugünküyle aynı (mevcut testler değişmeden geçer).
  - Yuvarlama: yıllık 100_001, rdBp 3330, efor üç hastaneye 3334/3333/3333 → parçalar toplamı 100_001.
  - rdBp 10000, efor boş → `[{TP, yıllık}]`.
  - `summarize`: `byEffortHospital.get(TP).rdAnnual` = toplam ARGE; diğer hastanelerde 0; `annual` sütun toplamı = kadro toplamı.
  - `allocate` kaynak KUH: KUH kadrolu kişi (efor %100 KUH, rdBp 4000, yıllık 100_000_000) → `undistributable` 60_000_000, satır hedef TP 40_000_000. Kaynak TP: TP kadrolu kişinin ARGE parçası `retained`.
  - `applyOps` `setRd`: değer yazılır; olmayan kişi `notFound`; ayrılmış kişi `inactive`; 10001 Zod'da reddedilir.
- [ ] **Step 2: Çalıştır, kırmızı gör.** `pnpm -s vitest run packages/domain` → yeni testler FAIL.
- [ ] **Step 3: Uygula** (domain). `rdHospitalId` = `isRd` olan ilk hastane ya da null. `effortSplit`: ARGE hastanesi ve rdBp>0 iken `rd = rdAnnualOf(annual, rdBp)`, kalan `annual - rd` efor paylarıyla `splitByBp`; TP parçası birleştirilir; sıfır parçalar atılır; sonuç hastane sırasında. `summarize` rdAnnual: ARGE hastanesi varsa tamamı ona, yoksa bugünkü gibi. `allocate`: dağıtılamayan kişide yalnız ARGE dışı tutar `undistributable`, ARGE parçası TP satırına (kaynak TP ise `retained`).
- [ ] **Step 4: Yeşil.** `pnpm -s vitest run packages/domain` → PASS (eski testler değişmeden).
- [ ] **Step 5: Kırmızı sunucu testleri yaz.**
  - `PUT /api/hospitals/order` yönetici: tam permütasyon → 200, `GET /api/org` hastaneleri yeni sırada; eksik/fazla/tekrarlı id → 400; `user` → 403; CSRF yok → 403; denetim kaydı `hospital.reorder`.
  - `PATCH /api/hospitals/:id { isRd: true }` → o hastane açık, önceki açık olan kapanır; denetim kaydı.
  - `PATCH /api/people/:id { effort }` → toplam 10000 değilse 400; bilinmeyen hastane 400; tekrarlı hastane 400; geçerliyse yazılır ve `GET` aynı eforu döner; `user` 403; hata mesajında tutar yok.
  - Senaryo: `setRd` işlemi eklenir, önizleme `rdBp` gösterir, onayda canlı `rd_bp` yazılır; arşivde yazılmaz.
- [ ] **Step 6: Kırmızı gör** (`lockf ... pnpm -s vitest run tests/<dosyalar>`).
- [ ] **Step 7: Uygula** (migration `alter table hospitals add column is_rd boolean not null default false; create unique index hospitals_one_rd on hospitals ((true)) where is_rd;`, repo yükle/yaz, uçlar, onay yolu). Sıra ucu tek transaction, org sürümünü artırır (mevcut hastane uçlarındaki `mutate` kalıbı).
- [ ] **Step 8: Yeşil + tam paket.** `lockf ... pnpm -s test` ve `pnpm -s typecheck` → hepsi geçer.
- [ ] **Step 9: Commit** `feat(arge): ARGE payı ARGE hastanesine; hastane sırası ucu; canlı efor ve setRd`

### Task 2: Hastaneler ekranı (sütun sırası, ARGE hastanesi işareti, satır menüsünde ARGE)

**Files:**
- Modify: `web/src/hospitals/HospitalColumn.tsx`, `web/src/pages/HospitalsPage.tsx`, `web/src/hospitals/RosterGroup.tsx`, `web/src/admin/orgEntityForm.ts`, `web/src/pages/admin/OrgEntityDialog.tsx`, `web/src/scenario/model.ts` (`describeOps` setRd), `web/src/i18n/tr.ts`, ilgili CSS
- Create: `web/src/hospitals/RdDialog.tsx` (ARGE süresi penceresi), gerekirse `web/src/hospitals/hospitalOrder.ts` (saf sıra mantığı)
- Test: birim testleri (`*.test.ts`) saf mantık için; `e2e/arge.spec.ts` ya da yeni `e2e/arge-teknopark.spec.ts`

**Interfaces:**
- Consumes: Task 1 uçları (`PUT /api/hospitals/order`, `PATCH /api/hospitals/:id {isRd}`, `PATCH /api/people/:id {rdBp}`, op `setRd`).

- [ ] **Step 1: Kırmızı testler.** Saf: `moveHospital(ids, id, dir: -1|1)` uçta değişmez; `reorder(ids, fromId, toId)`. e2e (yönetici, 1280 ve dokunmatik): sütun menüsünde "Sağa taşı" → sıra değişir, sayfa yenilenince kalır, Hastane özeti matrisi de aynı sırada; fareyle başlık tutamacından sürükle-bırak; kullanıcı rolünde tutamaç ve taşıma girişleri yok. Canlıda satır menüsü "ARGE süresi…" → %40 kaydet → sütun başlığında "ARGE payı" ARGE hastanesinde; senaryo taslağında aynı giriş değişiklik listesine "ARGE süresi" işlemi ekler, canlı değişmez; kullanıcı rolünde giriş yok. Hastane düzeltme penceresinde "ARGE hastanesi" anahtarı.
- [ ] **Step 2: Kırmızı gör.**
- [ ] **Step 3: Uygula.** Sütun sürükleme kişi sürüklemesiyle çakışmaz: yalnız başlıktaki tutamaç (≥40 px dokunma alanı) sütunu sürükler. Bırakınca iyimser sıra + `PUT`; hata olursa geri alır ve hata metni gösterir. Satır menüsü canlıda yalnız yöneticiye ve yalnız "ARGE süresi…" girişiyle görünür; senaryo taslağında mevcut girişlerin yanına eklenir. ARGE penceresi kişi düzenleme penceresindeki doğrulamayı (`rd.invalid`) kullanır.
- [ ] **Step 4: Yeşil** (birim + ilgili e2e iki projede).
- [ ] **Step 5: Commit** `feat(hastaneler): sütun sırası sürükle-bırak, ARGE hastanesi işareti, satır menüsünde ARGE süresi`

### Task 2b: Toplam kuralı (hastaneler + ARGE = %100) ve birleşik düzenleyici

Spec: "Değişiklik (kullanıcı, 2026-12-10)" bölümü (Kural A, Kural B, tek düzenleyici, girişler, mevcut veri).

**Files:**
- Modify: `packages/domain/src/validate.ts`, `rollup.ts` (`effortSplit` Kural B), `allocation.ts` (`isUndistributable`: efor boş ve rdBp 10000 dağılamayan değil), `ops.ts` (`setEffort` `rdBp?`; `effortSum` kuralı A), `types.ts`; `packages/domain/src/fixtures.ts` ve sunucu seed'i (ARGE'li örnek kişiler kurala uyar)
- Create: `server/migrations/016_effort_plus_rd.sql` (mevcut veriyi ölçekler)
- Modify: `server/src/routes/people.ts` (PATCH ve POST Kural A; kayıtlı değerle birlikte denetim), `server/src/excel/parse.ts`/`validate.ts` (Kural A; ARGE sütunu yoksa kayıtlı ARGE), onay yolu, efor metni üreten yerler ("ARGE %x" eki)
- Modify (web): `web/src/hospitals/EffortEditor.tsx` + `effortInput.ts` (ARGE satırı, toplam, Eşit böl), `RosterGroup.tsx`/`HospitalsPage.tsx` ("ARGE süresi…" yerine "Efor ve ARGE…"; Task 2'nin ayrı ARGE penceresi birleşik düzenleyiciye döner), `PersonEditDialog.tsx` (alan kalır + "Efor ve ARGE'yi birlikte düzenle"), işe giriş penceresi (Kural A), `i18n/tr.ts`
- Test: domain (Kural A/B, ölçekleme mantığı saf fonksiyon olarak), API (PATCH/POST/Excel/senaryo onayında `effortSum`), web birim (`effortInput`), e2e `arge-teknopark.spec.ts` güncellenir

- [ ] Kırmızı testler: AH 3000 + KUH 3000 + rd 4000, yıllık 100_000_000, ARGE hastanesi TP → TP 40_000_000, AH 30_000_000, KUH 30_000_000; ARGE hastanesi yokken aynı kişi → AH 50_000_000, KUH 50_000_000; rd 10000 efor boş → TP tam tutar; PATCH {rdBp:4000} tek başına (efor 10000) → 400 `effortSum`; PATCH {effort:[AH 6000], rdBp:4000} → 200; işe giriş efor 10000 + rd 4000 → 400; Excel 14 sütunlu dosyada efor 60 + ARGE 40 geçerli, 100 + 40 satır hatası; 13 sütunlu eski dosya (ARGE yok, kayıtlı rd 0) bugünkü gibi; senaryo `setEffort {effort, rdBp}` toplamı denetler; migration ölçekleme: efor AH 5000/KUH 5000, rd 4000 → AH 3000/KUH 3000; efor tek hastane 10000, rd 10000 → efor boş; düzenleyici: ARGE 40 + AH 60 → Kaydet açık, ARGE 40 + AH 100 → kapalı "Toplam %140".
- [ ] Kırmızı gör → uygula → yeşil (`lockf ... pnpm -s test`, typecheck, ilgili e2e iki projede).
- [ ] Commit `feat(arge): hastane eforu + ARGE = %100; birleşik efor ve ARGE düzenleyici`

### Task 3: Liste'de efor, Hastane özeti'nde ARGE sütunu, belgeler

**Files:**
- Modify: `web/src/pages/ListPage.tsx` (ve liste satır bileşeni), `web/src/hospitals/EffortGrid.tsx`, `web/src/hospitals/effortGrid.ts`, `web/src/pages/admin/PersonEditDialog.tsx` (bilgi metni), `web/src/i18n/tr.ts`, `e2e/arge.spec.ts` (3. test kural gereği değişir; nedeni yazılır), `docs/IMPLEMENTATION_STATUS.md` (yeni bölüm: önce/sonra işlev envanteri)
- Test: `web/src/hospitals/effortGrid.test.ts`, e2e

**Interfaces:**
- Consumes: Task 2b birleşik düzenleyici (`EffortEditor` ARGE satırıyla), `PATCH /api/people/:id {effort, rdBp}`, `setEffort {effort, rdBp}`. Ayrıca `web/src/hospitals/overview.ts` ARGE parçasını çift uyguluyor/düşürüyor (Task 1 bulgusu): düzelt, testle.

- [ ] **Step 1: Kırmızı testler.** Liste (yönetici, canlı): kişi satırında "{ad}: eforu düzenle" düğmesi → düzenleyici → %60/%40 → Kaydet → Liste ve Hastane özeti yeni eforu gösterir; toplam %100 değilken Kaydet kapalı. Senaryo taslağında aynı düğme `setEffort` işlemi ekler. Kullanıcı rolünde düğme yok. Efor tablosu: ARGE'li kişinin satırında "ARGE" sütununda "%40", ARGE hastanesi sütununda o kişinin ARGE tutarı; ARGE'siz kişide boş. `arge.spec.ts` 3. test yeni kurala göre: ARGE girince ARGE hastanesi sütunu artar, diğerleri o kadar azalır, genel toplam aynı.
- [ ] **Step 2: Kırmızı gör.**
- [ ] **Step 3: Uygula.**
- [ ] **Step 4: Yeşil:** `lockf ... pnpm -s test`, `pnpm -s typecheck`, `pnpm -s build`, değişen e2e dosyaları chromium-1280 ve chromium-375-touch.
- [ ] **Step 5: `docs/IMPLEMENTATION_STATUS.md`**: "ARGE payı Teknopark'ta (2026-12-10)" bölümü; etkilenen ekranların önce/sonra işlev envanteri; değişen eski testler ve nedenleri.
- [ ] **Step 6: Commit** `feat(liste): efor düzenleme; Hastane özeti'nde ARGE sütunu; envanter`
