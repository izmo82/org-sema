# Elle Dağıtım Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dağıtıcı hastanenin dağıtılan (ARGE dışı) payını hedef hastanelere elle girilen baz puanlarla bölen, senaryoda düzenlenip onayla canlıya geçen ve bütün ekranlarda geçerli olan bir kural eklemek.

**Architecture:** Kural `Hospital.manualSplit` olarak `OrgState`'in içinde taşınır; tek hesap noktası `effortSplit` kural etkinken dağıtıcı dışına giden ARGE dışı tutarı kurala göre böler, bu yüzden `summarize`, `allocate`, overview, efor tablosu, bütçe ve Excel kendiliğinden uyar. Yazma yalnız yeni `setManualSplit` senaryo işlemiyle; onay mevcut `persistStateDiff` transaction'ında yeni tabloya yazar. Arayüz: özet şeridinde dağıtım hücresi + düzenleme penceresi, "Manuel dağıtım uygulandı" etiketi.

**Tech Stack:** pnpm monorepo; `@os/domain` (TS, Zod), Fastify 5 + PostgreSQL, React 19 + TanStack Query, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-elle-dagitim-design.md`

## Global Constraints

- Para kuruş tamsayı (`Number.isSafeInteger`); efor/pay baz puan tamsayı, %100 = 10000.
- Arayüz metni yalnız `web/src/i18n/tr.ts`; bileşende sabit metin yok.
- Her yazma ucu: oturum + `admin` + CSRF + Zod + denetim kaydı (mevcut senaryo op ucu bunları sağlar).
- Maaş/maliyet değeri log'a, URL'ye, hata mesajına, localStorage/IndexedDB'ye yazılmaz.
- Senaryo değişikliği canlı tablolara yalnız `approve` içinde, tek transaction.
- Sıfır gerileme: kural yokken her sayı bit bit bugünküyle aynı; eski testler değiştirilmeden geçer (değişirse nedeni yazılır).
- `prefers-reduced-motion: reduce` iken animasyon ≤120 ms ya da anlık.
- Bu klasörü başka oturumlar da kullanıyor: yalnız bu worktree'de çalış; dal değiştirme; `org_sema_test` paylaşılan veritabanıdır, sunucu testlerini tek seferde koş.

## Review Focus

1. Kural yokken (ya da dağıtıcı işareti kapalıyken) hiçbir ekran/Excel sayısı değişmemeli. Task 1 "kural yokken eski sonuç" testi ve bütün eski testler.
2. Kişi başı kuruş: Σ parça = yıllık tutar, ARGE parçası kurala girmez (ARGE hastanesi varken ve yokken). Task 1.
3. Dağıtılamayan kişi (eforu yalnız dağıtıcıda ya da boş) kuraldan sonra da dağıtılamayan; toplam dağıtılan kuralla değişmez. Task 1.
4. Yedek geri yükleme/Excel içe aktarma/hastane düzeltmesi canlı kuralı sessizce silmemeli; bilinmeyen hastaneye başvuran kalıntı kural sayıları bozmamalı. Task 3.
5. Yüzde girişi: "33,33" gibi iki ondalıklı Türkçe giriş tam bp'ye çevrilir; toplam tam 10000 değilse kaydetme kapalı. Task 4.

---

### Task 1: Alan hesabı: kural, `effortSplit`, `distributionOf`

**Files:**
- Modify: `packages/domain/src/types.ts` (Hospital), `packages/domain/src/rollup.ts`, `packages/domain/src/allocation.ts`, `packages/domain/src/index.ts`
- Modify: `web/src/hospitals/overview.ts:100-101` (ARGE tutarı bölen çağrı)
- Test: `packages/domain/src/manualSplit.test.ts` (yeni)

**Interfaces:**
- Produces:
  - `Hospital.manualSplit?: EffortShare[]` (yalnız doluyken; bp ≥ 1, Σ = 10000, hedef ≠ hastanenin kendisi).
  - `activeManualSplit(s: OrgState, hospitalId: Id): EffortShare[] | null` (rollup.ts): hastane var, `isDistributor`, `manualSplit` dolu → hastane sırasına dizilmiş kopya; aksi halde null.
  - `effortSplit(s, person, annual)` imzası aynı; kural etkinse yeni davranış.
  - `effortOnlySplit(s, person, annual): { hospitalId: Id; annual: number }[]`: yalnız efor paylarıyla (ARGE ayırmadan, kural yok); bugünkü `effortSplit`'in ARGE hastanesi yok dalıyla aynı. ARGE tutarını bölen çağrılar bunu kullanır.
  - `distributionOf(s: OrgState, costs: CostMap, distributorId: Id, filter?: AllocationFilter): { distributed: number; rd: number; byTarget: { hospitalId: Id; annual: number }[]; manual: boolean }` (allocation.ts): `distributed` = Σ `allocate(...).rows.annual`; `rd` = bunun ARGE parçası; `byTarget` = ARGE dışı dağıtılan, hedef başına, hastane sırası, sıfırlar yok; `manual` = `activeManualSplit !== null`.

- [ ] **Step 1: Write the failing tests** (`manualSplit.test.ts`, `fixtures.ts`'teki yardımcılarla küçük bir durum: dağıtıcı D, hedefler A, B, C, ARGE hastanesi R)

```ts
describe('elle dağıtım kuralı', () => {
  it('kural yokken effortSplit eski sonucu verir', () => { /* aynı kişi, kural yok/işaret kapalı/manualSplit boş: üçü de kuralsız sonuçla toEqual */ });
  it('dağıtıcı işareti kapalıysa kural etkin değil', () => { expect(activeManualSplit(s, D)).toBeNull(); });
  it('dağıtıcı dışına giden ARGE dışı tutarı kurala göre böler, kaynakta kalanı korur', () => {
    // kişi: kadro D, efor D %40 / A %60, rdBp 0, annual 100000; kural B 7500 / C 2500
    expect(effortSplit(s, p, 100000)).toEqual([{ hospitalId: D, annual: 40000 }, { hospitalId: B, annual: 45000 }, { hospitalId: C, annual: 15000 }]);
  });
  it('ARGE parçası kurala girmez (ARGE hastanesi varken)', () => { /* rdBp 2000: R'ye 20000, kalan 80000 eforla D/dışarı, dışarı kurala */ });
  it('ARGE parçası kurala girmez (ARGE hastanesi yokken: eforla bölünür)', () => { /* isRd kaldırılmış durum */ });
  it('Σ parça = annual (kuruş kaybı yok)', () => { /* 1..200 kişilik rastgele tohumlu döngü, annual tek sayılar */ });
  it('dağıtılamayan kişi dağıtılamayan kalır, toplam dağıtılan değişmez', () => {
    // allocate(s0) ve allocate(sKural): total, retained, undistributable eşit; Σ rows eşit; hedef dağılımı farklı
  });
  it('distributionOf.distributed = Σ allocate rows; byTarget payları kurala eşit (±1 kuruş/kişi)', () => {});
  it('effortOnlySplit ARGE ayırmadan eforla böler ve kuraldan etkilenmez', () => {});
  it('summarize byEffortHospital.rdAnnual kuraldan etkilenmez', () => {});
});
```

- [ ] **Step 2: Run** `pnpm vitest run packages/domain/src/manualSplit.test.ts`. Expected: FAIL (`activeManualSplit` / `distributionOf` tanımsız).

- [ ] **Step 3: Implement.** `effortSplit` kural etkin değilse mevcut gövdeye **dokunmadan** döner (erken dal). Etkinse:
  `rd = person.rdBp > 0 ? rdAnnualOf(annual, person.rdBp) : 0`; `rest = annual − rd`; `restParts = splitByBp(rest, shares.bp)`; `own` = D'nin parçası; `out = rest − own`; `outParts = splitByBp(out, rule.bp)` (rule hastane sırasında); rd parçası: ARGE hastanesi varsa ona, yoksa `splitByBp(rd, shares.bp)`; hepsi hastane başına toplanır, sıfırlar atılır, hastane sırası. `shares` bugünküyle aynı (efor boş ve rdBp > 0 ise kadro hastanesi 10000). Kural araması `s.hospitals.find` ile (kişi başı tek arama yeterli; gerekirse `WeakMap<OrgState, Map>` önbellek). `summarize` (rollup.ts ~133) ve `web/src/hospitals/overview.ts:101`'deki ARGE tutarı çağrıları `effortOnlySplit`'e geçer. `index.ts` yeni üç işlevi dışa aktarır.

- [ ] **Step 4: Run** `pnpm vitest run packages/domain web/src/hospitals`. Expected: PASS, eski testler değişmeden.

- [ ] **Step 5: Commit** `feat(domain): elle dağıtım kuralı effortSplit'te`.

### Task 2: Senaryo işlemi `setManualSplit`

**Files:**
- Modify: `packages/domain/src/types.ts` (OpBody, `opBodyOf`), `packages/domain/src/ops.ts` (`apply`)
- Test: `packages/domain/src/ops.test.ts` (yeni `describe` bloğu)

**Interfaces:**
- Consumes: `Hospital.manualSplit`, `validateEffort` (ops.ts).
- Produces: `{ kind: 'setManualSplit'; hospitalId: Id; split: EffortShare[] | null }`; Zod: `split: z.array(effortShareSchema).nullable()`.

- [ ] **Step 1: Failing tests**

```ts
describe('setManualSplit', () => {
  it('geçerli kuralı yazar, hastane sırasına dizer', () => { /* split [C 2500, B 7500] → manualSplit [B 7500, C 2500] */ });
  it('null kuralı kaldırır (manualSplit alanı silinir)', () => {});
  it('bilinmeyen hastane → notFound', () => {});
  it('dağıtıcı olmayan hastane → invalidTarget', () => {});
  it('hedef dağıtıcının kendisi ya da bilinmeyen/yinelenen → invalidTarget', () => {});
  it('Σ ≠ 10000 ya da boş liste → effortSum', () => {});
  it('başka bir dağıtıcı hedef olabilir', () => {});
  it('opBodySchema geçerli gövdeyi kabul eder, bp 0 ya da ondalığı reddeder', () => {});
});
```

- [ ] **Step 2: Run** `pnpm vitest run packages/domain/src/ops.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `apply` dalı: hastane yok → `notFound`; `!isDistributor` → `invalidTarget`; `split === null` → `delete h.manualSplit`; aksi halde hedef kümesi = hastaneler − {hospitalId}, `validateEffort(split, targets, 0)`; geçerse hastane sırasında kopya yaz.
- [ ] **Step 4: Run** `pnpm vitest run packages/domain`. Expected: PASS. `pnpm typecheck` (yeni op türü `switch`'lerde eksik dal hatası verir: `server/src/scope.ts refs`, `web/src/scenario/model.ts` op açıklaması; bu taskta yalnız derlensin diye en kısa dalı ekle, davranışı Task 3/4 sabitler).
- [ ] **Step 5: Commit** `feat(domain): setManualSplit senaryo işlemi`.

### Task 3: Sunucu: tablo, yükleme, onay, yedek, kapsam, Excel

**Files:**
- Create: `server/migrations/020_manual_split.sql`
- Modify: `server/src/repo/org.ts` (`loadLive`, `persistStateDiff`), `server/src/backup/backup.ts:29`, `server/src/scope.ts`, `server/src/excel/export.ts` (`allocationWorkbook` başlığı)
- Test: `tests/scenarios-api.test.ts`, `tests/backup-api.test.ts`, `tests/excel-api.test.ts`, `tests/department-scope-api.test.ts`, `tests/org-api.test.ts` (yeni `it`'ler)

**Interfaces:**
- Consumes: Task 1–2.
- Produces: `GET /api/org` ve senaryo yanıtlarındaki hastanede `manualSplit` (yalnız doluyken).

- [ ] **Step 1: Failing tests**
  - scenarios-api: admin senaryoya `setManualSplit` ekler → senaryo durumu kuralı taşır, canlı taşımaz; onay → `GET /api/org` dağıtıcıda `manualSplit`; ikinci senaryoda `split: null` + onay → alan yok. Denetim kaydında işlem var. `user` rolü 403; CSRF'siz 403.
  - org-api: kural canlıdayken `PATCH /api/hospitals/:id` (ad değişikliği) kuralı korur.
  - excel-api: kural canlıdayken içe aktarma onayı kuralı korur; dağıtım dışa aktarımında kural etkinse başlık satırları arasında `Manuel dağıtım` = `Uygulandı` satırı var, kural yokken satır yok.
  - backup-api: kural canlıdayken `hospital_manual_split` tablosunu içermeyen yedek geri yüklenince tablo korunur; geri yüklenen hastanelerde hedef yoksa `GET /api/org` kuralı taşımaz ve hata yok.
  - department-scope-api: kapsamlı kullanıcının senaryo işlemlerinde `setManualSplit` görünür.
- [ ] **Step 2: Run** `pnpm vitest run tests/scenarios-api.test.ts tests/org-api.test.ts tests/excel-api.test.ts tests/backup-api.test.ts tests/department-scope-api.test.ts`. Expected: yeni testler FAIL.
- [ ] **Step 3: Implement.**
  - Migration (yabancı anahtarsız, gerekçesi `019` gibi yorumda): `create table hospital_manual_split(distributor_id uuid not null, target_hospital_id uuid not null, bp int not null check (bp between 1 and 10000), primary key (distributor_id, target_hospital_id), check (distributor_id <> target_hospital_id)); grant select, insert, update, delete on hospital_manual_split to org_sema_rw;`
  - `loadLive`: satırları dağıtıcıya göre toplar; hedefler bilinen hastane, dağıtıcı bilinen hastane ve Σ = 10000 ise `manualSplit` (hastane sırası), değilse yok sayılır.
  - `persistStateDiff`: hastane döngüsünden sonra, `manualSplit` önce/sonra farklı olan her hastane için `delete ... where distributor_id = $1` + satır başına `insert` (sayaçlara eklenir).
  - `KEEP_IF_ABSENT`'e `'hospital_manual_split'`.
  - `scope.ts`: `setManualSplit` işlemi her kapsamlı kullanıcıya gönderilir (`refs`'te ayrı işaret ya da `scopeScenario`'da doğrudan `kept.push`).
  - `allocationWorkbook`: kaynaklardan biri için `activeManualSplit` doluysa başlık bloğuna `['Manuel dağıtım', 'Uygulandı']`.
- [ ] **Step 4: Run** aynı komut + `pnpm vitest run tests`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): elle dağıtım tablosu, onay ve yedek`.

### Task 4: Web modeli: dağıtım hücresi ve form

**Files:**
- Create: `web/src/allocation/manualSplit.ts`, `web/src/allocation/manualSplit.test.ts`
- Modify: `web/src/scenario/model.ts` (op açıklaması), `web/src/i18n/tr.ts`

**Interfaces:**
- Consumes: `distributionOf`, `activeManualSplit`, `parsePercentTR`/`formatPercentTR` ya da `parseEffortPercent`/`formatEffortInput` (`web/src/hospitals/effortInput.ts`, iki ondalık → bp).
- Produces:
  - `distributionCells(s: OrgState, costs: CostMap): DistributionCell[]` — her dağıtıcı için `{ hospital: Hospital; distributed: number; rd: number; top: { hospital: Hospital; bp: number }[] /* en çok 3, büyükten küçüğe */; more: number; manual: boolean }`; `bp`'ler `byTarget`'ın ARGE dışı dağıtılan içindeki payı (`splitByBp(10000, …)`). Dağıtıcı yoksa `[]`.
  - `hasActiveManualSplit(s: OrgState): boolean`.
  - `interface SplitRow { hospital: Hospital; annual: number; text: string; bp: number | null }`
  - `splitForm(s: OrgState, costs: CostMap, distributorId: Id): SplitRow[]` — hedefler (dağıtıcı dışı bütün hastaneler, hastane sırası); başlangıç `bp`'si kural varsa kuraldan, yoksa otomatik paydan.
  - `setSplitText(rows: readonly SplitRow[], hospitalId: Id, text: string): SplitRow[]`
  - `splitStatus(rows): { sumBp: number; diffBp: number; valid: boolean }` (`valid` = hepsi ayrıştı ve Σ = 10000)
  - `toSplit(rows): EffortShare[]` (bp > 0 olanlar)
  - tr.ts anahtarları: `split.cellLabel` "Dağıtılan · {name}", `split.rdIncluded` "ARGE payı {amount} dahil, kurala girmez", `split.more` "+{n} hastane", `split.edit` "Düzenle", `split.details` "Ayrıntı", `split.dialogTitle` "{name}: dağıtım payları", `split.colHospital` "Hastane", `split.colAmount` "Tutar (12 ay)", `split.colShare` "Pay", `split.total` "Toplam %{pct}", `split.missing` "%{pct} eksik", `split.over` "%{pct} fazla", `split.save` "Kaydet", `split.auto` "Otomatiğe dön", `split.cancel` "Vazgeç", `split.manualBadge` "Manuel dağıtım uygulandı", `split.manualBadgeHint` "Ayrıntıyı göster", `split.effortNote` "Manuel dağıtım uygulandı: {name} kadrosundaki tutarlar elle girilen paylara göre bölünür; efor yüzdeleri değişmedi.", `split.scoped` "kapsamınızdaki", `change.manualSplit` "Manuel dağıtım: {name}", `change.manualSplitOff` "Otomatik dağıtıma dönüldü: {name}", `hospitals.billableHintManual` (billableHint'in "eforlarına göre" yerine "elle girilen paylara göre" olan hali).
- [ ] **Step 1: Failing tests** — `distributionCells` ilk üç sıralaması ve `more`; `manual` bayrağı; dağıtıcı yokken `[]`; `splitForm` başlangıcı kuralsız = otomatik paylar (Σ 10000), kurallı = kural; `setSplitText('33,33')` → 3333; geçersiz metin `bp: null`, `valid` false; `splitStatus` eksik/fazla; `toSplit` sıfırları atar; değişiklik listesi metinleri (`describeOp`) iki durum için.
- [ ] **Step 2: Run** `pnpm vitest run web/src/allocation/manualSplit.test.ts web/src/scenario`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** aynı komut. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): elle dağıtım modeli ve metinler`.

### Task 5: Web arayüzü: şerit hücresi, pencere, etiket, notlar

**Files:**
- Create: `web/src/allocation/DistributionCell.tsx`, `web/src/allocation/ManualSplitDialog.tsx`, `web/src/allocation/ManualSplitBadge.tsx`
- Modify: `web/src/scenario/DiffStrip.tsx` (isteğe bağlı `extra?: ReactNode` hücre yuvası, not ile Ayrıntı düğmesi arasında), `web/src/pages/HospitalsPage.tsx`, `ChartPage.tsx`, `HospitalSummaryPage.tsx` (yuvaya `<DistributionCell />`), `web/src/scenario/ScenarioBar.tsx` (`ScenarioSwitcher` içine `<ManualSplitBadge state={shown?.state ?? live} />`), `web/src/pages/BudgetPage.tsx` (başlığa etiket, canlı durum), efor tablosu bileşeni (`web/src/hospitals/EffortGrid.tsx`: kural etkinse tablo üstünde `split.effortNote`), billable açıklamasını gösteren yer (`hospitals.billableHint` kullanılan bileşen: kural etkinse `billableHintManual`), ilgili CSS.

**Interfaces:**
- Consumes: Task 4 modelleri; `useScenario()` (`shown`, `live`, `scenario`, `canEdit`, `addOp`); `useSession().isAdmin`.
- Produces: `DistributionCell()` (bağlamdan okur); `ManualSplitDialog({ distributorId, readOnly, onClose })`; `ManualSplitBadge({ state })`.

- [ ] **Step 1: Failing e2e** `e2e/manual-split.spec.ts` (mevcut `scenario.spec.ts` yardımcılarıyla):
  - admin, senaryo açık: şeritte "Dağıtılan · {dağıtıcı}" ve ilk üç pay; "Düzenle" → pencere; bir payı değiştirince "eksik" uyarısı ve Kaydet kapalı; toplam %100 → Kaydet → "Manuel dağıtım uygulandı" etiketi başlıkta; değişiklik listesinde "Manuel dağıtım: …"; Maliyet dağıtımı ekranında hedef tutarları yeni paylara uyar ve etiket görünür.
  - "Otomatiğe dön" → etiket kalkar, sayılar eski haline döner.
  - Onay → canlıda (senaryo kapalı) etiket görünür; etikete tıklayınca salt okunur ayrıntı açılır; Bütçe başlığında etiket.
  - `user` rolü: hücrede "Düzenle" yok, "Ayrıntı" salt okunur.
  - 1100 px ve tablet genişliğinde şerit sayfayı yatay taşırmaz; axe ihlali yok; `prefers-reduced-motion` ile pencere anlık.
- [ ] **Step 2: Run** `pnpm e2e e2e/manual-split.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pencere mevcut `Dialog` bileşeniyle; yüzde girişleri `aria-label` "{hastane} payı"; Kaydet `addOp({ kind: 'setManualSplit', hospitalId, split: toSplit(rows) })`; Otomatiğe dön `split: null` (yalnız kural varken). Pencere açıkken senaryo değişimi mevcut `useGuarded` korumasıyla sorar (hastane özeti taslağındaki gibi). Departman kapsamlı kullanıcıda hücre etiketine `split.scoped` eklenir.
- [ ] **Step 4: Run** `pnpm e2e e2e/manual-split.spec.ts` ve `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): özet şeridinde elle dağıtım`.

### Task 6: Tam doğrulama ve belgeler

**Files:**
- Modify: `docs/IMPLEMENTATION_STATUS.md`

- [ ] **Step 1:** Önce/sonra işlev envanteri: şerit, senaryo çubuğu, Hastane kadroları, Şema, Hastane özeti, Maliyet dağıtımı, Bütçe, Liste başlıkları; her düğme/giriş eski yerinde mi (kural yokken ekran görüntüsü karşılaştırması `main` ile).
- [ ] **Step 2: Run** `pnpm typecheck && pnpm test` ve `pnpm e2e` (tamamı). Expected: hepsi PASS; geçmeyen eski test varsa nedeni yazılır, test değiştirilmez.
- [ ] **Step 3:** Gerçek tarayıcıda yürüyüş (admin ve user): senaryo → elle pay → etiket → Maliyet dağıtımı/Excel → onay → canlı. Görülmeyen geçti sayılmaz.
- [ ] **Step 4:** `IMPLEMENTATION_STATUS.md`'ye özellik, kararlar (tasarımdaki "benim kararım" satırları) ve doğrulanmamış kalanlar.
- [ ] **Step 5: Commit** `docs: elle dağıtım durumu`.
