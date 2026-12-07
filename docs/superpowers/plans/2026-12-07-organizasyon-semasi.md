# Organizasyon Şeması ve Kadro Maliyeti — Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hastane grubunun departman → birim → personel yapısını, kime bağlılığı ve işveren maliyetini gösteren; değişiklikleri senaryoda deneyip onaylatan, Excel'den beslenen, Azure'a hazır bir web uygulaması.

**Architecture:** pnpm monorepo. Saf TypeScript paketleri (`packages/cost` maliyet motoru, `packages/domain` senaryo/rollup/dağıtım) hem sunucuda hem tarayıcıda aynı kodla çalışır. Fastify API + PostgreSQL canlı veriyi ve senaryo işlem günlüklerini tutar; senaryo görünümü = canlı durum + işlemler, saf fonksiyonla hesaplanır. React SPA kendi şema bileşenini (d3-hierarchy yerleşim + Motion hareket + dnd-kit sürükle-bırak) çizer.

**Tech Stack:** Node ≥22.18 (TS doğrudan çalışır), TypeScript 7.0.2, pnpm, Fastify 5.12.8, pg, Zod 4, Vitest 5, React 19.3, Vite 8, react-router 8, @tanstack/react-query 5, motion (`motion/react`), @dnd-kit/react, d3-hierarchy, exceljs, sharp, openid-client 6, @fastify/helmet, @fastify/rate-limit, @fastify/multipart, @fastify/cookie, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-organizasyon-semasi-design.md`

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

## Review Focus

1. **Efor yüzdesi yuvarlama** (ör. 3 hastaneye eşit pay, %33,33): kullanıcı toplamın tam %100 olmasını bekler. Kalan baz puan ilk satıra eklenir; doğrulama 10000'den farkı reddeder. → Task 3 `validate.test.ts` "eşit bölmede kalan ilk satıra".
2. **Senaryoda yöneticisi çıkarılan kişiler:** kimse sahipsiz kalmamalı. Ekibi, çıkarılan kişinin yöneticisine (yoksa birim/departman köküne) bağlanır. → Task 3 `ops.test.ts` "çıkarılan yöneticinin ekibi üst yöneticiye geçer".
3. **Kişiyi kendi astının üstüne bırakmak (döngü):** sürükleme reddedilmeli, kart geri yaylanmalı, neden duyurulmalı. → Task 3 `ops.test.ts` "astına taşıma döngü hatası", Task 11 e2e.
4. **Türkçe biçimli Excel hücreleri** ("01.03.2019", "12.500,00", "Şükrü Çağlar", metin olarak saklı sayılar): doğru okunmalı. → Task 8 `excel-parse.test.ts`.
5. **Eşzamanlı iki admin aynı senaryoda:** eski revizyonla gelen işlem 409 almalı, arayüz yenileyip yeniden denemeli; işlem kaybolmamalı. → Task 7 `scenarios-api.test.ts` "eski revizyon 409".

---

## Dosya yapısı

```
package.json  pnpm-workspace.yaml  tsconfig.json  vitest.config.ts  .gitignore  .env.example  CLAUDE.md
packages/cost/src/      money.ts params.ts payroll.ts annual.ts index.ts      (+ *.test.ts yanında)
packages/domain/src/    types.ts validate.ts ops.ts costs.ts rollup.ts allocation.ts diff.ts index.ts
server/migrations/      001_core.sql 002_scenarios.sql 003_import.sql
server/src/             config.ts db.ts migrate.ts seed.ts crypto.ts audit.ts errors.ts security.ts app.ts main.ts
server/src/auth/        session.ts dev.ts entra.ts
server/src/repo/        org.ts scenarios.ts users.ts params.ts
server/src/routes/      context.ts auth.ts org.ts people.ts scenarios.ts params.ts users.ts audit.ts excel.ts
server/src/excel/       template.ts parse.ts validate.ts export.ts
server/src/storage/     blob.ts local.ts azure.ts photo.ts
tests/                  helpers/{env.ts,globalSetup.ts,app.ts,fakeoidc.ts}  *.test.ts (API entegrasyon)
web/                    vite.config.ts index.html package.json
web/src/                main.tsx App.tsx api.ts session.tsx format.ts i18n/tr.ts styles/{tokens.css,base.css}
web/src/components/     Avatar.tsx CountUp.tsx HoverCard.tsx Dialog.tsx Toast.tsx Shell.tsx
web/src/chart/          layout.ts OrgChart.tsx ChartNode.tsx Edges.tsx Minimap.tsx useViewport.ts ChartSearch.tsx dnd.ts
web/src/scenario/       ScenarioContext.tsx ScenarioBar.tsx DiffStrip.tsx ChangeList.tsx AddPersonDialog.tsx AddUnitDialog.tsx
web/src/pages/          ChartPage ListPage HospitalsPage AllocationPage ScenariosPage ComparePage LoginPage
web/src/pages/admin/    UsersPage ParamsPage ImportPage AuditPage PersonEditDialog
e2e/                    playwright.config.ts *.spec.ts
deploy/Dockerfile  infra/azure/main.bicep  .github/workflows/ci.yml  .semgrep.yml  .gitleaks.toml
docs/                   DESIGN.md KVKK.md THREAT_MODEL.md DECISIONS.md SDLC.md TRACEABILITY.csv runbooks/
```

---

### Task 1: Monorepo iskeleti, araçlar, CI

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml` (`packages/*`, `server`, `web`), `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `allowImportingTsExtensions`, `erasableSyntaxOnly`), `vitest.config.ts`, `.gitignore`, `.env.example`, `CLAUDE.md`, `.github/workflows/ci.yml`, `.semgrep.yml`, `.gitleaks.toml`, `docs/DECISIONS.md`, `docs/SDLC.md`
- Test: `packages/cost/src/smoke.test.ts` (geçici; Task 2'de silinir)

**Interfaces:**
- Produces: kök script'ler `pnpm test`, `pnpm typecheck`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev:api`, `pnpm dev:web`, `pnpm e2e`, `pnpm audit:deps`.

- [ ] **Step 1:** `git init`; `.gitignore` (`node_modules`, `.env`, `data/`, `web/dist`, `playwright-report`, `test-results`).
- [ ] **Step 2:** Kök `package.json` (`"type": "module"`, `packageManager` olarak `/Users/server/video-portal/package.json` içindeki pnpm sürümü, `engines.node >=22.18`) ve devDependencies: `typescript@7.0.2`, `vitest@^5`, `@types/node@^22`. `pnpm install`.
- [ ] **Step 3:** `vitest.config.ts`: `include: ['packages/**/src/**/*.test.ts','server/**/*.test.ts','tests/**/*.test.ts','web/src/**/*.test.ts']`, `globalSetup: ['tests/helpers/globalSetup.ts']`, `fileParallelism: false` (paylaşılan test DB'si). globalSetup bu adımda boş bir fonksiyon döndürür.
- [ ] **Step 4:** Geçici `smoke.test.ts` (`expect(1+1).toBe(2)`). Run: `pnpm test` → Expected: 1 passed. Run: `pnpm typecheck` → hata yok.
- [ ] **Step 5:** `ci.yml`: Node 22, pnpm, Postgres 17 servis konteyneri, adımlar: install --frozen-lockfile → typecheck → test → `pnpm audit --audit-level high` → semgrep (`p/owasp-top-ten`, `p/typescript`, `.semgrep.yml`) → gitleaks. `.semgrep.yml`'e iki kural: `console.log(` içinde `payAmount|salary|maas` geçmesi; `localStorage.setItem`.
- [ ] **Step 6:** `docs/SDLC.md`: dallanma (main korumalı, PR + CI zorunlu), tanım-bitti ölçütü (testler, typecheck, semgrep, gitleaks, envanter doğrulaması), sürüm notu kuralı. `docs/DECISIONS.md`: ADR-001 yığın (önceki projeler), ADR-002 kendi şema bileşeni (spec §11), ADR-003 senaryo = işlem günlüğü (spec §5), ADR-004 para kuruş/efor bp. `CLAUDE.md`: bu planın Global Constraints bölümü + "önce IMPLEMENTATION_STATUS'u oku".
- [ ] **Step 7: Commit** — `git add -A && git commit -m "chore: monorepo iskeleti, CI ve SDLC belgeleri"`

---

### Task 2: Maliyet motoru (`packages/cost`)

**Files:**
- Create: `packages/cost/package.json` (`@os/cost`, `exports: ./src/index.ts`), `src/money.ts`, `src/params.ts`, `src/payroll.ts`, `src/annual.ts`, `src/index.ts`
- Test: `packages/cost/src/payroll.test.ts`, `packages/cost/src/annual.test.ts`, `packages/cost/src/fixtures.ts`
- Delete: `packages/cost/src/smoke.test.ts`

**Interfaces:**
- Produces:
```ts
// params.ts
export interface TaxBracket { upTo: number | null; rate: number }   // upTo: kümülatif matrah üst sınırı (kuruş), null = sonsuz
export interface PayrollParams {
  year: number;
  minWageGross: number;                 // aylık brüt asgari ücret (kuruş)
  sgkCeilingMultiplier: number;         // prime esas kazanç tavanı = minWageGross × çarpan
  employee: { sgk: number; unemployment: number };          // ör. 0.14, 0.01
  employer: { sgk: number; incentivePoints: number; unemployment: number }; // ör. 0.2075, 0.05, 0.02
  sgdp: { employee: number; employer: number };
  stampTaxRate: number;                 // ör. 0.00759
  incomeTaxBrackets: TaxBracket[];
  minWageExemption: boolean;            // asgari ücret GV + DV istisnası
  verified: boolean; sourceNote: string;
}
export const payrollParamsSchema: z.ZodType<PayrollParams>;
// payroll.ts
export type PayType = 'net' | 'sgdp' | 'gross' | 'direct';
export interface MonthLine { month: number; gross: number; employeeSgk: number; employeeUnemployment: number;
  incomeTax: number; stampTax: number; net: number; employerSgk: number; employerUnemployment: number; employerCost: number }
export function monthFromGross(gross: number, month: number, cumTaxBase: number, cumMinWageBase: number,
  p: PayrollParams, o: { payType: 'net'|'sgdp'|'gross'; incentive: boolean }): MonthLine & { taxBase: number; minWageBase: number };
export function grossForNet(targetNet: number, month: number, cumTaxBase: number, cumMinWageBase: number,
  p: PayrollParams, o: { payType: 'net'|'sgdp'; incentive: boolean }): number;
// annual.ts
export interface PayInput { payType: PayType; amount: number; incentive: boolean }  // amount: net | brüt | doğrudan aylık maliyet
export interface AnnualCost { months: MonthLine[] | null; annual: number; monthlyAvg: number }
export function annualCost(input: PayInput, p: PayrollParams, raisePct?: number): AnnualCost;
export function applyRaise(amount: number, raisePct: number): number;   // Math.round(amount * (1 + raisePct/100))
// money.ts
export const roundKurus: (x: number) => number;   // Math.round, yarım yukarı
```

- [ ] **Step 1: Failing tests.** `fixtures.ts` sentetik parametre: `minWageGross: 1_000_000` (10.000 ₺), `sgkCeilingMultiplier: 9`, `employee {sgk:.14, unemployment:.01}`, `employer {sgk:.2075, incentivePoints:.05, unemployment:.02}`, `sgdp {employee:.075, employer:.2475}`, `stampTaxRate: 0`, `incomeTaxBrackets: [{upTo: 10_000_000, rate:.15},{upTo:null, rate:.20}]`, `minWageExemption: false`.
```ts
test('net 7.225 ₺, teşviksiz: ilk 11 ay brüt 10.000, işveren 12.275', () => {
  const r = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P);
  for (const m of r.months!.slice(0, 11)) { expect(m.gross).toBe(1_000_000); expect(m.employerCost).toBe(1_227_500); expect(m.net).toBe(722_500); }
});
test('12. ayda %20 dilime geçiş brütü yükseltir (≈10.147,06)', () => {
  const m12 = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P).months![11]!;
  expect(Math.abs(m12.gross - 1_014_706)).toBeLessThanOrEqual(1);
  expect(m12.net).toBeGreaterThanOrEqual(722_500); expect(m12.net - 722_500).toBeLessThanOrEqual(1);
});
test('yıllık = 12 ay toplamı ≈ 147.480,52; aylık ort = yıllık/12', () => {
  const r = annualCost({ payType: 'net', amount: 722_500, incentive: false }, P);
  expect(Math.abs(r.annual - 14_748_052)).toBeLessThanOrEqual(3);
  expect(r.monthlyAvg).toBe(Math.round(r.annual / 12));
});
test('teşvik 5 puan işveren SGK payını düşürür', ...)            // ay1 işveren = 1.000.000 + 157.500 + 20.000
test('SGK tavanı: brüt 200.000 ₺ iken SGK matrahı 90.000 ₺', ...) // employeeSgk = 1_260_000
test('asgari ücret istisnası açıkken gelir vergisi azalır, negatif olmaz', ...)
test('sgdp: işsizlik kalemleri 0, işçi/işveren oranı sgdp', ...)
test('gross tipi: brüt arama yapılmaz, ay1 gross = girilen', ...)
test('direct tipi: months null, annual = amount×12', ...)
test('artış %10 yeni net ile yeniden hesaplanır; dilim etkisiyle annual ≠ eski×1.1', ...)
test('grossForNet monoton: net arttıkça brüt azalmaz (rastgele 200 örnek)', ...)
```
- [ ] **Step 2:** Run: `pnpm vitest run packages/cost` → Expected: FAIL (modüller yok).
- [ ] **Step 3: Implement.** `monthFromGross` sırası:
```
sgkBase = min(gross, minWageGross × ceilingMultiplier)
employeeSgk = round(sgkBase × (sgdp ? sgdp.employee : employee.sgk)); employeeUnemp = sgdp ? 0 : round(sgkBase × employee.unemployment)
taxBase = gross − employeeSgk − employeeUnemp
incomeTax = tax(cumTaxBase + taxBase) − tax(cumTaxBase)            // tax(x): dilimlere göre kümülatif
if minWageExemption: mwBase = minWageGross − round(minWageGross×(employee.sgk+employee.unemployment));
                     incomeTax = max(0, incomeTax − (tax(cumMinWageBase+mwBase) − tax(cumMinWageBase)))
stampTax = round(gross × stamp) − (minWageExemption ? round(minWageGross × stamp) : 0), alt sınır 0
net = gross − employeeSgk − employeeUnemp − incomeTax − stampTax
employerSgk = round(sgkBase × (sgdp ? sgdp.employer : employer.sgk − (incentive ? incentivePoints : 0)))
employerUnemp = sgdp ? 0 : round(sgkBase × employer.unemployment)
employerCost = gross + employerSgk + employerUnemp
```
`grossForNet`: [targetNet, targetNet×2] aralığında kuruş tamsayı ikili arama, `net ≥ targetNet` olan en küçük brüt. `annualCost` 12 ayı kümülatif matrahları taşıyarak dolaşır; `raisePct` verilirse önce `applyRaise`.
- [ ] **Step 4:** Run: `pnpm vitest run packages/cost` → Expected: tüm testler PASS.
- [ ] **Step 5: Commit** — `feat(cost): netten işveren maliyeti, 4 ücret tipi, yıllık artış`

---

### Task 3: Alan modeli, doğrulama ve senaryo işlemleri (`packages/domain`)

**Files:**
- Create: `packages/domain/package.json` (`@os/domain`), `src/types.ts`, `src/validate.ts`, `src/ops.ts`, `src/index.ts`
- Test: `src/validate.test.ts`, `src/ops.test.ts`, `src/fixtures.ts` (küçük örgüt: 2 hastane, 2 departman, 3 birim, 8 kişi)

**Interfaces:**
- Consumes: `PayType` (Task 2).
- Produces:
```ts
export type Id = string;
export interface Hospital { id: Id; code: string; name: string; isDistributor: boolean; sortOrder: number }
export interface Department { id: Id; name: string; description: string; accent: string; headPersonId: Id | null }
export interface Unit { id: Id; departmentId: Id; name: string; description: string; headPersonId: Id | null }
export interface EffortShare { hospitalId: Id; bp: number }
export interface Person { id: Id; employeeNo: string; firstName: string; lastName: string; title: string;
  payType: PayType; payAmount: number; sgkIncentive: boolean; specialCase: string | null;
  departmentId: Id; unitId: Id | null; managerId: Id | null; payrollHospitalId: Id;
  startDate: string /* YYYY-MM-DD */; hasPhoto: boolean; active: boolean; effort: EffortShare[] }
export interface OrgState { version: number; rootName: string; hospitals: Hospital[]; departments: Department[]; units: Unit[]; people: Person[] }
export type OpBody =
  | { kind: 'movePerson'; personId: Id; toDepartmentId: Id; toUnitId: Id | null; toManagerId: Id | null }
  | { kind: 'addPerson'; person: Person }                 // id 'tmp_' önekli
  | { kind: 'removePerson'; personId: Id }
  | { kind: 'moveUnit'; unitId: Id; toDepartmentId: Id }
  | { kind: 'addUnit'; unit: Unit }
  | { kind: 'removeUnit'; unitId: Id; moveMembersToUnitId: Id | null }
  | { kind: 'addDepartment'; department: Department }
  | { kind: 'setPayrollHospital'; personIds: Id[]; hospitalId: Id }
  | { kind: 'setEffort'; personId: Id; effort: EffortShare[] }
  | { kind: 'setPay'; personId: Id; payType: PayType; payAmount: number };
export interface ScenarioOp { id: Id; createdAt: string; createdBy: Id; body: OpBody }
export interface OpResult { opId: Id; ok: boolean; error?: OpError; warning?: 'effortKept' }
export type OpError = 'notFound' | 'cycle' | 'invalidTarget' | 'effortSum' | 'inactive' | 'duplicate';
export const opBodySchema: z.ZodType<OpBody>;
export function applyOps(live: OrgState, ops: ScenarioOp[]): { state: OrgState; results: OpResult[] };
export function validateEffort(e: EffortShare[], hospitalIds: Set<Id>): OpError | null;
export function splitEvenly(hospitalIds: Id[]): EffortShare[];      // kalan bp ilk satıra
export function wouldCycle(state: OrgState, personId: Id, newManagerId: Id): boolean;
export function validateState(s: OrgState): { path: string; error: string }[];   // içe aktarma ve onay öncesi
```

- [ ] **Step 1: Failing tests** (`ops.test.ts`, `validate.test.ts`):
  - `movePerson` kişiyi yeni birime ve yöneticiye taşır; canlı nesne değişmez (`Object.freeze` ile derin dondurulmuş fixture).
  - "astına taşıma döngü hatası": A→B→C zincirinde A'yı C'ye bağlamak `{ok:false, error:'cycle'}`, durum değişmez.
  - "çıkarılan yöneticinin ekibi üst yöneticiye geçer": B çıkarılınca C'nin `managerId` = A; A yoksa `null` (birim köküne).
  - `removeUnit` üyeleri `moveMembersToUnitId`'e taşır; `null` ise üyeler departmana doğrudan bağlanır (`unitId: null`).
  - `moveUnit` birim ve tüm üyelerin `departmentId`'sini değiştirir.
  - `setPayrollHospital`: efor varsayılansa (eski hastane 10000) yeni hastane 10000; elle dağılımda efor korunur ve `warning: 'effortKept'`.
  - `setEffort` toplam 9999 → `'effortSum'`; bilinmeyen hastane → `'invalidTarget'`.
  - "eşit bölmede kalan ilk satıra": `splitEvenly(['a','b','c'])` → `[3334, 3333, 3333]`.
  - Uygulanamayan işlem sonrakileri engellemez; `results` sırası `ops` sırasıdır.
  - `validateState`: yinelenen sicil, döngü, efor toplamı, var olmayan birim/hastane referansı yakalanır.
- [ ] **Step 2:** Run: `pnpm vitest run packages/domain` → FAIL.
- [ ] **Step 3: Implement.** `applyOps` canlıyı `structuredClone` ile kopyalar, işlemleri sırayla uygular, her işlemden önce ilgili varlıkların varlığını ve aktifliğini denetler; `version` canlıdan aynen taşınır.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(domain): alan modeli, senaryo işlemleri ve doğrulama`

---

### Task 4: Maliyet toplamları, hizmet verilen hastaneler, dağıtıcı, fark (`packages/domain`)

**Files:**
- Create: `packages/domain/src/costs.ts`, `rollup.ts`, `allocation.ts`, `diff.ts`
- Test: `costs.test.ts`, `rollup.test.ts`, `allocation.test.ts`, `diff.test.ts`

**Interfaces:**
- Consumes: `annualCost`, `PayrollParams` (Task 2); `OrgState` (Task 3).
- Produces:
```ts
export type CostMap = Map<Id, AnnualCost>;
export function costPeople(s: OrgState, p: PayrollParams, raisePct?: number): CostMap;   // yalnız active kişiler
export interface Rollup { headcount: number; annual: number; monthlyAvg: number;
  servedHospitals: { hospitalId: Id; share: number /* bp, maliyet ağırlıklı */; annual: number }[] }
export interface Summary { total: Rollup; byDepartment: Map<Id, Rollup>; byUnit: Map<Id, Rollup>;
  byPayrollHospital: Map<Id, Rollup>; byEffortHospital: Map<Id, { annual: number }> }
export function summarize(s: OrgState, costs: CostMap): Summary;
export interface AllocationRow { departmentId: Id; unitId: Id | null; targetHospitalId: Id; annual: number }
export interface Allocation { sourceHospitalId: Id; total: number; retained: number; undistributable: number; rows: AllocationRow[] }
export function allocate(s: OrgState, costs: CostMap, sourceHospitalId: Id, filter?: { departmentId?: Id; unitId?: Id }): Allocation;
export interface Delta { before: number; after: number; diff: number }
export interface SummaryDiff { total: Delta; headcount: Delta; byDepartment: Map<Id, Delta>; byPayrollHospital: Map<Id, Delta> }
export function diffSummaries(a: Summary, b: Summary): SummaryDiff;
```

- [ ] **Step 1: Failing tests:**
  - `summarize`: departman toplamı = birim toplamları + doğrudan departmana bağlı kişiler; `total.annual` = tüm kişilerin toplamı (yuvarlama kaybı 0).
  - `servedHospitals`: BT'de A(%100) 100₺ ve B(%50/C%50) 300₺ → A 100, B 150, C 150; share bp'leri toplamı 10000.
  - 0 kişilik departman: `headcount 0, annual 0, servedHospitals []`.
  - `allocate`: dağıtıcı A, kişi maliyeti 1000 ₺, efor A 5000 / B 3000 / C 2000 → retained 500, rows B 300, C 200; `total = retained + undistributable + Σrows`.
  - Eforu varsayılan (A 10000) kişinin tümü `undistributable`'a gider, `retained`'a değil.
  - `filter.departmentId` yalnız o departmanın kadrosunu dağıtır.
  - Yuvarlama: kalan kuruş en büyük paya eklenir, `Σ = total` tam eşit.
  - `diffSummaries`: senaryoda bir kişi eklenince `headcount.diff = 1`, `total.diff` = kişinin yıllık maliyeti.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(domain): toplamlar, hizmet verilen hastaneler, maliyet dağıtıcı, senaryo farkı`

---

### Task 5: Veritabanı, migration, şifreleme ve sentetik veri

**Files:**
- Create: `server/package.json` (`@os/server`), `server/src/config.ts`, `db.ts`, `migrate.ts`, `crypto.ts`, `seed.ts`, `server/migrations/001_core.sql`, `002_scenarios.sql`, `003_import.sql`, `tests/helpers/env.ts`, `tests/helpers/globalSetup.ts` (gerçek)
- Test: `tests/db.test.ts`, `server/src/crypto.test.ts`

**Interfaces:**
- Consumes: `OrgState`, `validateState` (Task 3), `payrollParamsSchema` (Task 2).
- Produces:
```ts
export interface Config { env: 'development'|'test'|'production'; databaseUrl: string; payEncKey: Buffer /* 32 bayt */;
  publicUrl: string; cookieSecure: boolean; entra: { tenantId: string; clientId: string; clientSecret: string } | null;
  photoStore: 'local' | 'azure'; dataDir: string; trustProxyHops: number }
export function loadConfig(env?: NodeJS.ProcessEnv): Config;     // production'da PAY_ENC_KEY/ENTRA yoksa fırlatır
export function encryptPay(key: Buffer, kurus: number): Buffer;  // AES-256-GCM, iv(12)|tag(16)|ct
export function decryptPay(key: Buffer, blob: Buffer): number;
export function migrate(url: string): Promise<string[]>;         // video-portal/server/src/migrate.ts kalıbı
export function assertOrgDb(url: string, o?: { test?: boolean }): void;  // yalnız org_sema / org_sema_test
export function seed(db: Db, o: { size: 'large' | 'small' }): Promise<void>;
```
- Tablolar (001): `hospitals`, `departments`, `units`, `people` (`pay_amount_enc bytea not null`, `pay_type text check in (...)`, `employee_no unique`, `manager_id` FK self, `has_photo`, `active`, `left_at`), `efforts (person_id, hospital_id, bp int check 1..10000, pk(person_id,hospital_id))`, `org_meta (version int, root_name text)` tek satır, `users (id, entra_tid, entra_oid, email, display_name, role check in ('admin','user'), active, unique(entra_tid,entra_oid))`, `sessions (token_hash pk, user_id, csrf, expires_at, last_seen_at)`, `audit_log (id, at, actor_id, action, resource_type, resource_id, detail jsonb)`, `payroll_params (year pk, params jsonb, updated_by, updated_at)`, `settings (key pk, value jsonb)`.
- (002): `scenarios (id, name, status check in ('draft','approved','archived'), base_version int, raise_pct numeric(5,2) default 0, params_year int, revision int default 0, created_by, created_at, approved_by, approved_at)`, `scenario_ops (id, scenario_id, seq int, body jsonb, created_by, created_at, unique(scenario_id, seq))`.
- (003): `import_batches (id, created_by, created_at, status check in ('preview','committed','discarded'), summary jsonb, payload jsonb)` — payload maaş içerir; commit/discard sonrası `payload = null`; 24 saatten eski önizlemeler seed/worker'sız, her preview çağrısında silinir.

- [ ] **Step 1: Failing tests:** `crypto.test.ts` şifrele/çöz gidiş-dönüş, farklı iv, bozulmuş tag fırlatır; `db.test.ts`: migrate iki kez çalışınca ikincisi `[]`; `seed({size:'large'})` sonrası 4 hastane, 8 departman, 180–220 aktif kişi, `validateState` boş; `seed({size:'small'})` 1 hastane, 2 departman, 8 kişi; `people.pay_amount_enc` düz metin değil (`pg` ile ham okuma `722500` içermez).
- [ ] **Step 2:** `createdb org_sema && createdb org_sema_test`. Run: `pnpm vitest run tests/db.test.ts server/src/crypto.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Seed sentetiktir (Türkçe ad listesi gömülü, karışık cinsiyet; fotoğraf yok), deterministik (sabit tohumlu PRNG). Departmanlar: Bilgi Teknolojileri, İnsan Kaynakları, Finans, Satın Alma, Kalite, Biyomedikal, Hasta Hizmetleri, Kurumsal İletişim; her birinin "ne iş yapar" açıklaması gerçekçi 1–2 cümle. Kişilerin ~%40'ı birden fazla hastaneye efor verir; 1 hastane `isDistributor = true` ("Genel Müdürlük"). Ücret tipleri: ~%80 net, %8 sgdp, %7 gross, %5 direct. `payroll_params` 2026 kaydı: `verified: false`, `sourceNote: "GİB/SGK duyurularından doldurulmalı"`; değerler Task 15'te resmî kaynaktan doldurulur.
- [ ] **Step 4:** Run → PASS. `pnpm db:migrate && pnpm db:seed` → "uygulandı" / seed özeti.
- [ ] **Step 5: Commit** — `feat(db): şema, maaş şifreleme, sentetik veri`

---

### Task 6: API çekirdeği — kimlik, oturum, güvenlik başlıkları, yetki, denetim

**Files:**
- Create: `server/src/app.ts`, `main.ts`, `errors.ts`, `audit.ts`, `security.ts`, `auth/session.ts`, `auth/dev.ts`, `auth/entra.ts`, `routes/context.ts`, `routes/auth.ts`, `tests/helpers/app.ts`, `tests/helpers/fakeoidc.ts` (video-portal'dan uyarlanır)
- Test: `tests/auth.test.ts`, `tests/security.test.ts`

**Interfaces:**
- Produces:
```ts
export function buildApp(db: Db, config: Config, o?: { logger?: boolean; oidcFetch?: typeof fetch }): Promise<FastifyInstance>;
export interface AuthUser { id: Id; email: string; displayName: string; role: 'admin' | 'user' }
declare module 'fastify' { interface FastifyRequest { auth: { user: AuthUser; csrf: string; tokenHash: string } | null } }
export function requireUser(req): AuthUser;     // 401
export function requireAdmin(req): AuthUser;    // 403
export function audit(q: Queryable, e: { actorId: Id|null; action: string; resourceType?: string; resourceId?: string; detail?: object }): Promise<void>;
// Uçlar: GET /api/auth/me → { user, csrf } ; POST /api/auth/logout ;
//        GET /api/auth/entra/start ; GET /api/auth/entra/callback ;
//        POST /api/auth/dev-login { email }  (yalnız env==='development'|'test')
```
- Oturum: çerez `os_session`, `HttpOnly; SameSite=Lax; Secure(cookieSecure)`, 12 saat mutlak, **30 dk boşta** (`last_seen_at`), her istekte kullanıcı `active` yeniden okunur. CSRF: durum değiştiren her istekte `x-csrf-token` = oturum csrf (zamanlama-güvenli karşılaştırma) + `Origin` = `publicUrl`.
- Entra: openid-client 6, authorization code + PKCE, `https://login.microsoftonline.com/{tenantId}/v2.0`, `tid` eşleşmesi, kullanıcı `(tid, oid)` ile `users` tablosunda **önceden kayıtlı ve aktif** olmalı (otomatik hesap açma yok). İlk admin: `pnpm admin:add <email>` CLI'ı e-postayla bekleyen kayıt açar; ilk Entra girişinde e-posta + tid eşleşirse oid bağlanır.
- `security.ts`: @fastify/helmet CSP `default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, HSTS (production), `Referrer-Policy: no-referrer`; tüm `/api` yanıtlarına `Cache-Control: no-store`; @fastify/rate-limit genel 300/dk/IP, `/api/auth/*` 20/dk; `bodyLimit` 1 MB (içe aktarma ucu 5 MB); hata işleyici ZodError → 400 `{error:'validation', issues:[{path, code}]}` (değer içermez), AppError → kendi kodu, diğerleri → 500 `{error:'internal', correlationId}`; Fastify logger `redact: ['req.headers.cookie','req.headers["x-csrf-token"]','*.payAmount','*.pay_amount']`.

- [ ] **Step 1: Failing tests:** oturumsuz `/api/auth/me` 401; dev-login production config'te 404; dev-login sonrası me döner; CSRF başlığı yoksa POST 403; yanlış Origin 403; 31 dk boşta kalan oturum 401; pasifleştirilen kullanıcının açık oturumu bir sonraki istekte 401; Entra: fake OIDC ile kayıtlı kullanıcı girer, kayıtsız `oid` 403 + `auth.denied` denetimi, farklı `tid` reddedilir, `state` uyuşmazlığı reddedilir; her `/api` yanıtında `cache-control: no-store` ve CSP başlığı; 500 yanıtı yığın izi içermez; `auth.login` denetim kaydı yazılır.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): Entra girişi, oturum, CSRF, güvenlik başlıkları, denetim`

---

### Task 7: Org ve senaryo API'si

**Files:**
- Create: `server/src/repo/org.ts`, `repo/scenarios.ts`, `repo/params.ts`, `repo/users.ts`, `routes/org.ts`, `routes/people.ts`, `routes/scenarios.ts`, `routes/params.ts`, `routes/users.ts`, `routes/audit.ts`, `storage/blob.ts`, `storage/local.ts`, `storage/azure.ts`, `storage/photo.ts`
- Test: `tests/org-api.test.ts`, `tests/scenarios-api.test.ts`, `tests/admin-api.test.ts`, `tests/authz.test.ts`

**Interfaces:**
- Consumes: Task 3–6.
- Produces (tüm gövdeler Zod ile):
```
GET    /api/org                         → OrgState (canlı, payAmount çözülmüş)            user
PATCH  /api/people/:id                  { firstName?, lastName?, title?, startDate?, specialCase? }   admin, version++
POST   /api/people                      Person (yeni işe giriş, canlı)                       admin, version++
POST   /api/people/:id/leave            { leftAt }                                          admin, version++
PUT    /api/people/:id/photo            multipart image/jpeg|png|webp ≤ 3 MB                admin
GET    /api/people/:id/photo            image/webp, Cache-Control: private, no-store        user
DELETE /api/people/:id/photo                                                                admin
GET    /api/people/:id/export           → JSON (kişinin tüm kaydı + denetimdeki işlem sayısı; KVKK m.11)  admin, `privacy.subject_export` denetimi
POST   /api/hospitals  PATCH /api/hospitals/:id      { code, name, isDistributor, sortOrder }   admin, version++
PATCH  /api/departments/:id             { name?, description?, accent?, headPersonId? }       admin, version++
PATCH  /api/units/:id                   { name?, description?, headPersonId? }                admin, version++
GET/PUT /api/settings/retention         { leaverPurgeDays: number | null /* null = kapalı, 30–3650 */ }   admin
GET    /api/payroll-params              → { year, params }[]                                user
PUT    /api/payroll-params/:year        PayrollParams                                        admin
GET    /api/scenarios                   → ScenarioMeta[]                                     user
POST   /api/scenarios                   { name, raisePct, paramsYear }                       admin
GET    /api/scenarios/:id               → ScenarioMeta & { ops: ScenarioOp[] }               user
PATCH  /api/scenarios/:id               { name?, raisePct?, paramsYear?, revision }          admin
POST   /api/scenarios/:id/ops           { body: OpBody, revision } → { op, revision }        admin
DELETE /api/scenarios/:id/ops/:opId     { revision }                                         admin
POST   /api/scenarios/:id/approve       { revision } → { applied: number } | 409 { conflicts: OpResult[] }   admin
POST   /api/scenarios/:id/archive                                                            admin
GET/POST/PATCH /api/users               { email, displayName, role, active }                 admin
GET    /api/audit?cursor=&action=       → { items, nextCursor }                              admin
```
- `ScenarioMeta = { id, name, status, baseVersion, liveVersion, raisePct, paramsYear, revision, createdBy, createdAt, approvedBy, approvedAt }`.
- `BlobStore { put(key, bytes, contentType); get(key): Promise<Buffer|null>; delete(key) }`; `local.ts` `dataDir/photos` altında (production'da başlatılamaz); `azure.ts` `@azure/storage-blob` + `DefaultAzureCredential`, özel kapsayıcı — test edilmedi diye `docs/IMPLEMENTATION_STATUS.md`'de işaretlenir (Task 16 oluşturur; o zamana kadar not `CLAUDE.md`'de tutulur). `photo.ts`: sharp ile 512×512 kare kırp, webp, `withMetadata` kullanılmaz (EXIF silinir), sihirli bayt denetimi.

- [ ] **Step 1: Failing tests:**
  - `authz.test.ts`: tablo güdümlü — yukarıdaki her `admin` ucu `user` oturumuyla 403, oturumsuz 401, CSRF'siz 403. Yeni uç eklenip bu tabloya eklenmezse test başarısız olsun: `app.printRoutes()` çıktısındaki her durum değiştiren `/api` rotası tabloda olmalı.
  - `org-api`: `/api/org` 200 ve `version`; `PATCH` ad düzeltme `version` artırır + `person.update` denetimi (önce/sonra adı içerir, maaş içermez); `leave` kişiyi `active:false` yapar, ekibi Task 3 kuralıyla üst yöneticiye geçer; fotoğraf: EXIF'li JPEG yüklenip geri okunduğunda EXIF yok, `.exe` adı değiştirilmiş PNG değilse 400.
  - `scenarios-api`: oluştur → işlem ekle → `GET` işlemleri sırayla döner; **"eski revizyon 409"**: revizyon 3 iken `revision: 2` ile işlem ekleme 409 `{error:'staleRevision', revision:3}`; işlem silme revizyonu artırır; onay: canlı değişmemişse tüm işlemler tek transaction'da uygulanır, `org_meta.version` artar, senaryo `approved`, `scenario.approve` denetimi; **çakışma**: senaryo açıldıktan sonra taşınan kişi canlıda `leave` edilirse onay 409 `conflicts:[{opId, error:'inactive'}]` ve canlı değişmez; onaylanmış senaryoya işlem eklenemez (409).
  - `org-api` (ek): departman açıklaması düzeltme `version` artırır ve denetime yazar; `GET /api/people/:id/export` maaş dahil tam kayıt döner ve `privacy.subject_export` yazar; **saklama**: `leaverPurgeDays: 30` iken 31 gün önce ayrılmış kişinin `purgeLeavers(db, now)` sonrası ad/soyad/görev/fotoğraf/ücret alanları silinir (`firstName: 'Silinmiş'`, `pay_amount_enc` sıfır değer), sicil ve yapı bağları kalır, `privacy.retention` denetimi sayıyla yazılır; `null` iken hiçbir şey silinmez.
  - `admin-api`: `PUT payroll-params` geçersiz oran (>1) 400; kendini pasifleştiren son admin 409; `GET /api/audit` sayfalı.
- `purgeLeavers(db: Db, now: Date): Promise<number>` `server/src/retention.ts` içinde; API açılışında ve 24 saatte bir (`setInterval`, `unref`) çalışır.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Onay akışı: `select ... for update` ile `org_meta` kilidi → canlıyı oku → `applyOps` → `results` içinde `ok:false` varsa 409 → yoksa durum farkını tablolara yaz (değişen satırlar), `version+1`, senaryo durumu, denetim; hepsi tek transaction. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(api): canlı yapı, düzeltmeler, fotoğraf, senaryolar, onay ve çakışma`

---

### Task 8: Excel şablonu, içe aktarma, dışa aktarma

**Files:**
- Create: `server/src/excel/template.ts`, `parse.ts`, `validate.ts`, `export.ts`, `routes/excel.ts`
- Test: `server/src/excel/excel-parse.test.ts`, `tests/excel-api.test.ts`, `tests/fixtures/import-ok.xlsx` ve `import-errors.xlsx` (testin içinde exceljs ile üretilir, dosya commit edilmez)

**Interfaces:**
- Consumes: `validateState` (Task 3), `costPeople`, `allocate` (Task 4).
- Produces:
```
GET  /api/excel/template                → .xlsx (Hastaneler, Departmanlar, Birimler, Personel, Efor + "Açıklama" sayfası)   admin
POST /api/excel/import/preview          multipart .xlsx ≤ 5 MB → { batchId, summary: { add, update, unchanged, missingFromFile: string[] }, errors: ImportError[] }   admin
POST /api/excel/import/:batchId/commit  → { applied }   (errors boşsa)   admin
POST /api/excel/import/:batchId/discard                                    admin
GET  /api/excel/staff?scenarioId=       → .xlsx (kişi, birim, hastane, ücret tipi, yıllık maliyet)   user
GET  /api/excel/allocation?hospitalId=&departmentId=&scenarioId=  → .xlsx   user
ImportError = { sheet: string; row: number; column: string; code: 'required'|'format'|'unknownRef'|'duplicate'|'effortSum'|'cycle'; message: string }
export function parseWorkbook(buf: Buffer): { org: ImportedOrg; errors: ImportError[] };
export function safeCell(v: string): string;    // = + - @ \t \r ile başlıyorsa başına '
```
- Personel sütunları (sıra sabit): Sicil No, Ad, Soyad, Görev, Departman, Birim, Yönetici Sicil No, Kadro Hastanesi Kodu, İşe Başlama (GG.AA.YYYY), Ücret Tipi (Net / Emekli SGDP / Brüt / Doğrudan Maliyet), Tutar (₺, aylık), SGK Teşviki (Evet/Hayır), Özel Durum.
- Efor sayfası: Sicil No, Hastane Kodu, Yüzde. Dosyada eforu olmayan kişi → kadro hastanesine %100.

- [ ] **Step 1: Failing tests:** **"Türkçe biçimli hücreler"**: `"01.03.2019"` metin, gerçek Excel tarih hücresi ve `2019-03-01` aynı sonucu verir; `"12.500,00"`, `"12500"`, sayı hücresi 12500 → `1_250_000` kuruş; `"Şükrü Çağlar"` olduğu gibi; `" Evet "` → true. Hatalar: zorunlu boş, efor toplamı %99,5, bilinmeyen birim, yinelenen sicil, yönetici döngüsü — her biri doğru sayfa/satır/sütunla. Formül hücresi değerlendirilmez (yalnız önbellekli sonuç ya da hata). `safeCell('=HYPERLINK(...)')` → `"'=HYPERLINK(...)"`. API: önizleme `user` ile 403; 6 MB dosya 413; `.xls` uzantılı ya da zip olmayan dosya 400; commit sonrası `payload` null ve `/api/org` yeni kişileri içerir; ikinci içe aktarma sicille günceller, dosyada olmayanı silmez ama `missingFromFile`'da listeler; dışa aktarılan personel dosyasında `=` ile başlayan ad kaçışlı; `excel.export` denetimi (tür ve satır sayısı; maaş değeri değil).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (exceljs; `workbook.xlsx.load`, makro/dış bağlantı okunmaz). **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(excel): şablon, doğrulamalı içe aktarma, güvenli dışa aktarma`

---

### Task 9: Web temeli — tasarım sistemi, kabuk, oturum, biçimleme

**Files:**
- Create: `web/package.json` (`@os/web`), `vite.config.ts` (port 5380, `/api` → 4380 proxy), `index.html`, `src/main.tsx`, `App.tsx`, `api.ts`, `session.tsx`, `format.ts`, `i18n/tr.ts`, `styles/tokens.css`, `styles/base.css`, `components/{Avatar,CountUp,HoverCard,Dialog,Toast,Shell}.tsx`, `pages/LoginPage.tsx`, `docs/DESIGN.md`
- Test: `web/src/format.test.ts`, `web/src/components/Avatar.test.ts`

**Interfaces:**
- Consumes: `/api/auth/*` (Task 6).
- Produces:
```ts
export const api: { get<T>(path: string): Promise<T>; send<T>(method: 'POST'|'PATCH'|'PUT'|'DELETE', path: string, body?: unknown): Promise<T> };  // csrf başlığı, credentials 'same-origin', 401 → /giris
export function useSession(): { user: AuthUser | null; isAdmin: boolean; csrf: string };
export const fmt: { money(kurus: number): string; moneyCompact(kurus: number): string /* "1,2 Mn ₺" */; pct(bp: number): string; date(iso: string): string; tenure(iso: string, now?: Date): string /* "6 yıl 2 ay" */ };
export function t(key: keyof typeof tr, vars?: Record<string, string|number>): string;
export function initials(first: string, last: string): string;   // "Şükrü Çağlar" → "ŞÇ" (tr-TR büyük harf)
<Avatar person size /> <CountUp value={kurus} format={fmt.money} />   // yay ile sayarak değişir
<HoverCard anchor open placement>…</HoverCard>   // 120 ms açılış gecikmesi, odakla da açılır, Esc kapatır, kenarda çevrilir
// Rotalar: /sema (ilk ekran), /liste, /hastaneler, /dagitim, /senaryolar, /senaryolar/karsilastir, /yonetim/{kullanicilar,parametreler,ice-aktar,denetim}, /giris
```
- [ ] **Step 1: Design direction.** `impeccable` ve `frontend-design` becerilerini çağır. Girdi: spec §10, Athelys referansı (açık zemin, koyu mürekkep, bordo vurgu, büyük kalın başlıklar), anti-hedefler §4. Çıktı `docs/DESIGN.md`: renk tokenları (bordo vurgu + nötr skala + 8 departman aksanı, hepsi metinle AA kontrastı), yazı ailesi (fontsource ile kendi barındırılan; Inter/Roboto/Arial değil), tip ölçeği, boşluk ölçeği, köşe/gölge, hareket tokenları (`--spring-snappy`, `--spring-gentle` Motion karşılıklarıyla), odak halkası. `tokens.css` bu belgeden.
- [ ] **Step 2: Failing tests:** `fmt.money(1_227_500)` → `"₺12.275,00"`; `fmt.moneyCompact(147_480_52)` (≈1,47 Mn ₺) biçimi; `fmt.pct(3334)` → `"%33,34"`; `fmt.tenure('2019-03-01', new Date('2026-12-07'))` → `"7 yıl 9 ay"`; `initials('şükrü','çağlar')` → `"ŞÇ"`; `initials('İsmail','ıraz')` → `"İI"`.
- [ ] **Step 3:** Run: `pnpm vitest run web/src` → FAIL. **Step 4:** Implement; kabuk: sol dar ray (ikon + etiket), üstte senaryo çubuğu yuvası, içerik alanı; giriş sayfası "Microsoft ile giriş" (geliştirmede ayrıca e-posta ile dev giriş). **Step 5:** Run → PASS; `pnpm --filter @os/web build` hatasız.
- [ ] **Step 6: Commit** — `feat(web): tasarım sistemi, kabuk, oturum, biçimleme`

---

### Task 10: Organizasyon şeması — yerleşim, çizim, yakınlaştırma, hover kartları

**Files:**
- Create: `web/src/chart/layout.ts`, `OrgChart.tsx`, `ChartNode.tsx`, `Edges.tsx`, `Minimap.tsx`, `useViewport.ts`, `ChartSearch.tsx`, `pages/ChartPage.tsx`
- Test: `web/src/chart/layout.test.ts`

**Interfaces:**
- Consumes: `OrgState`, `summarize` (Task 3–4), `/api/org`, `/api/payroll-params` (Task 7), Task 9 bileşenleri.
- Produces:
```ts
export type ChartNodeKind = 'root' | 'department' | 'unit' | 'person';
export interface LaidOutNode { id: string /* 'dep:ID' | 'unit:ID' | 'per:ID' | 'root' */; kind: ChartNodeKind; refId: Id | null;
  x: number; y: number; w: number; h: number; parentId: string | null; collapsed: boolean; hiddenChildCount: number; dimmed: boolean }
export interface LaidOutEdge { id: string; from: string; to: string; style: 'solid' | 'dashed' /* birim dışı yönetici */ }
export type Detail = 'departments' | 'units' | 'people';
export function layoutChart(s: OrgState, o: { collapsed: Set<string>; detail: Detail; match?: (p: Person) => boolean }): { nodes: LaidOutNode[]; edges: LaidOutEdge[]; bounds: { w: number; h: number } };
export function detailForScale(scale: number): Detail;    // <0.35 departments, <0.7 units, else people
export function useViewport(): { scale: MotionValue<number>; x: MotionValue<number>; y: MotionValue<number>; fit(bounds): void; focus(node): void };
```
- Ağaç: root → departmanlar → (departmana doğrudan bağlı kişiler + birimler) → birim içinde yönetici ağacı. d3-hierarchy `tree().nodeSize()` ile, yatay; çok geniş kardeş kümelerinde (>8 kişi, yöneticisiz) kişiler birim altında 2–4 sütunlu ızgara bloğu olarak dizilir (şema yatayda patlamasın).
- Çizim: DOM düğümleri tek bir `transform` katmanı içinde mutlak konumlu; her düğümün x/y'si Motion yayı (`animate={{x,y}}`, `--spring-gentle`) ile hedefe akar; kenarlar SVG `path`, uçları düğümlerin aynı yay değerlerinden `useTransform` ile türetilir (çizgiler kartlarla birlikte akar). Görünmeyen düğümler (bounds dışı) çizilmez.
- Etkileşim: tekerlek/kıstırma yakınlaştırma (imleç merkezli), sürükleyerek kaydırma, `0` ekrana sığdır, `/` arama, düğüm çift tıkla aç/kapa, mini harita (görünür alan çerçevesi sürüklenebilir).
- Hover kartları (HoverCard): **Departman/Birim** — açıklama, kişi sayısı, `CountUp` aylık ort. ve yıllık maliyet, hizmet verilen hastaneler (yatay yığılı çubuk + liste, %), sorumlu. **Kişi** — fotoğraf/rozet, ad soyad, görev, yıllık ve aylık ort. işveren maliyeti, işe başlama + kıdem, kadro hastanesi, efor dağılımı, özel durum etiketi ("maliyet yaklaşık"). Klavye odağıyla da açılır.
- 0 kişilik departman/birim kartı "Henüz personel yok" gösterir ve maliyet 0.

- [ ] **Step 1: Failing tests** (`layout.test.ts`): küçük fixture'da düğüm sayısı = 1 + departman + birim + kişi; hiçbir iki düğüm çakışmaz (dikdörtgen kesişim yok, 200 kişilik seed benzeri üretilmiş durumda da); `detail:'departments'` yalnız root + departmanlar; daraltılan birimin `hiddenChildCount` doğru; birim dışı yöneticili kişi kendi biriminde ve `dashed` kenar üretir; boş departman düğümü üretilir; `match` verilince eşleşmeyenler `dimmed: true`, eşleşenlerin ataları `dimmed: false`; aynı girdi → aynı koordinatlar (deterministik).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `layout.ts` → Run → PASS.
- [ ] **Step 4:** Bileşenleri yaz. Run: `pnpm dev:api` + `pnpm dev:web`, büyük seed ile `/sema`. Kontrol (Browser pane): ilk açılış ekrana sığar; yakınlaştırınca departman → birim → kişi geçişi yumuşak; hover kartları doğru rakamlar (Task 4 `summarize` ile aynı); `small` seed'de 8 kişi kaydırmasız ekrana sığar. Chrome performance kaydı: 200 kişide kaydırma/yakınlaştırma ortalama ≥55 fps (sonuç `docs/IMPLEMENTATION_STATUS.md`'ye).
- [ ] **Step 5: Commit** — `feat(web): organizasyon şeması, anlamsal yakınlaştırma, hover kartları`

---

### Task 11: Senaryo deneyimi — sürükle-bırak, fark şeridi, değişiklik listesi, onay

**Files:**
- Create: `web/src/chart/dnd.ts`, `scenario/{ScenarioContext,ScenarioBar,DiffStrip,ChangeList,AddPersonDialog,AddUnitDialog}.tsx`, `pages/ScenariosPage.tsx`, `pages/ComparePage.tsx`
- Modify: `web/src/chart/OrgChart.tsx`, `ChartNode.tsx` (sürüklenebilir/bırakılabilir)
- Test: `web/src/chart/dnd.test.ts`

**Interfaces:**
- Consumes: `applyOps`, `costPeople`, `summarize`, `diffSummaries`, `wouldCycle` (Task 3–4); senaryo uçları (Task 7).
- Produces:
```ts
export interface ScenarioCtx { scenario: ScenarioMeta | null; ops: ScenarioOp[]; live: OrgState; view: OrgState /* live + ops */;
  results: OpResult[]; liveSummary: Summary; viewSummary: Summary; diff: SummaryDiff | null; canEdit: boolean;
  open(id: Id | null): void; addOp(body: OpBody): Promise<void>; removeOp(opId: Id): Promise<void>; setRaise(pct: number): Promise<void> }
export type DropTarget = { kind: 'person'; id: Id } | { kind: 'unit'; id: Id } | { kind: 'department'; id: Id };
export type DragSource = { kind: 'person'; id: Id } | { kind: 'unit'; id: Id };
export function dropToOp(view: OrgState, src: DragSource, dst: DropTarget): { ok: true; body: OpBody } | { ok: false; reason: 'cycle' | 'self' | 'invalidTarget' | 'noop' };
```
- `dropToOp` kuralları (spec §12a): kişi → kişi: o kişiye bağlanır, onun birimi/departmanı; kişi → birim: birim kökü (`toManagerId` = birim sorumlusu ya da null); kişi → departman: departmana doğrudan (`toUnitId: null`); birim → departman: `moveUnit`; birim → kişi/birim: `invalidTarget`.
- `addOp` iyimser uygular (anında yeniden hesap ve yeniden yerleşim), sunucu 409 `staleRevision` dönerse senaryoyu yeniden çeker, işlemi yeni revizyonla bir kez yeniden dener, yine olmazsa geri alır ve Toast gösterir.
- Hareket: dnd-kit `DragDropProvider` (Pointer + Keyboard sensörleri), `DragOverlay` içinde kart kopyası: kaldırınca `scale 1.04`, gölge büyür, işaretçi hızına göre `rotate` ±4° (yay ile sönümlenir); geçerli hedefler aksan halkasıyla belirginleşir, geçersizler (döngü, kendisi) %40 soluk; bırakınca kopya hedef konuma yaylanır, ağaç yeniden yerleşimini Task 10 yaylarıyla yapar; geçersiz bırakmada kopya kaynağa yaylanarak döner ve `aria-live` neden duyurur. Klavye: odaklı kartta Boşluk kaldırır, oklar hedefler arasında gezer, Boşluk/Enter bırakır, Esc iptal.
- ScenarioBar (üst): senaryo seçici (Canlı / senaryolar), yeni senaryo (admin), ad, artış % alanı (admin; user için salt okunur), onayla (admin), arşivle. Canlıdayken "artışlı görünüm" anahtarı ve % alanı (yalnız görünüm, kaydedilmez).
- DiffStrip: toplam yıllık canlı → senaryo, fark (`CountUp`, artışta bordo, azalmada yeşil-nötr, ↑↓ simgesiyle; yalnız renge dayanmaz), kişi sayısı farkı, açılır: departman ve kadro hastanesi bazında farklar.
- ChangeList (sağ çekmece): her işlem bir satır insan dilinde ("Ayşe K. · Ağ Birimi → Sistem Birimi", "BT · Kadro: Merkez → Ataşehir"), `results` uyarı/hata rozetleri, satır başına geri al (admin). Onayda 409 çakışma listesi burada kırmızı satırlar olarak işaretlenir.
- AddPersonDialog / AddUnitDialog: senaryoya `addPerson`/`addUnit`/`addDepartment` ekler; ücret tipine göre "Net/Brüt/Aylık maliyet" etiketi; yazarken tahmini yıllık maliyet önizlemesi (`annualCost`).
- ComparePage: iki senaryo (ya da canlı + senaryo) seç → özet tablo: toplam, kişi sayısı, departman ve hastane satırları, iki sütun + fark.

- [ ] **Step 1: Failing tests** (`dnd.test.ts`): kişi→kişi `movePerson` gövdesi doğru; kişiyi kendi astına bırakma `{ok:false, reason:'cycle'}`; kişiyi kendi üstüne `self`; kişiyi zaten bağlı olduğu yöneticiye `noop`; birim→departman `moveUnit`; birim→kişi `invalidTarget`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `dnd.ts` → PASS. **Step 4:** Bileşenler.
- [ ] **Step 5:** Elle doğrulama (Browser pane, admin): senaryo aç → kişiyi başka birime sürükle → kart akar, fark şeridi sayarak değişir, ChangeList'te satır; geri al → eski haline akar; `user` ile giriş → sürükleme tutamağı yok, senaryo salt okunur; onay → canlı güncellenir.
- [ ] **Step 6: Commit** — `feat(web): senaryo sürükle-bırak, fark şeridi, değişiklik listesi, karşılaştırma, onay`

---

### Task 12: Filtre ve liste görünümü

**Files:**
- Create: `web/src/components/FilterBar.tsx`, `web/src/filter.ts`, `pages/ListPage.tsx`
- Modify: `pages/ChartPage.tsx` (FilterBar + `match`)
- Test: `web/src/filter.test.ts`

**Interfaces:**
- Produces:
```ts
export interface OrgFilter { departmentIds: Id[]; unitIds: Id[]; hospitalIds: Id[] /* kadro */; servesHospitalIds: Id[] /* efor > 0 */; payTypes: PayType[]; q: string }
export function matchPerson(f: OrgFilter, p: Person): boolean;   // q: ad/soyad/görev/sicil, Türkçe büyük-küçük ve aksan duyarsız
export function filterToSearch(f: OrgFilter): string; export function searchToFilter(s: string): OrgFilter;  // URL'de yalnız id'ler; maaş yok
```
- ListPage: birim gruplu tablo (gruplar daraltılabilir), sütunlar: kişi (rozet + ad), görev, birim, kadro hastanesi, hizmet verdiği hastaneler, ücret tipi, aylık ort., yıllık; grup ve genel toplam satırları; sıralama; "Excel'e aktar" (`/api/excel/staff`, senaryo açıksa senaryo). Senaryo açıkken liste senaryo görünümünü gösterir.
- [ ] **Step 1: Failing tests:** `q:'sukru'` "Şükrü"yü bulur; `q:'IŞIK'` "ışık"ı bulur; birim + hastane filtresi kesişimdir; `servesHospitalIds` efor > 0 olanları alır; `searchToFilter(filterToSearch(f))` = f.
- [ ] **Step 2:** FAIL → **Step 3:** Implement → **Step 4:** PASS; elle: şemada filtre uygulanınca eşleşmeyenler soluklaşır ve görünüm eşleşenlere odaklanır.
- [ ] **Step 5: Commit** — `feat(web): birim/hastane filtresi ve liste görünümü`

---

### Task 13: Hastane kadro ekranı ve efor düzenleyici

**Files:**
- Create: `web/src/pages/HospitalsPage.tsx`, `web/src/hospitals/{HospitalColumn,RosterGroup,EffortEditor}.tsx`, `web/src/hospitals/hospitalDnd.ts`
- Test: `web/src/hospitals/hospitalDnd.test.ts`

**Interfaces:**
- Consumes: `ScenarioCtx` (Task 11), `summarize` (Task 4), `splitEvenly`, `validateEffort` (Task 3).
- Produces:
```ts
export type HospitalDrag = { kind: 'person'; id: Id } | { kind: 'unitInHospital'; unitId: Id; hospitalId: Id };
export function hospitalDropToOp(view: OrgState, src: HospitalDrag, targetHospitalId: Id): OpBody | null;   // aynı hastane → null
```
- Yerleşim: hastane başına yatay kaydırılabilir sütun; başlıkta hastane adı, kadro sayısı, `CountUp` kadro yıllık maliyeti ve efor-ağırlıklı maliyet (iki rakam, açık etiketli); gövdede departman → birim grupları (daraltılabilir), kişi satırları. Dağıtıcı hastane başlığında rozet.
- Sürükle-bırak (yalnız senaryo + admin): kişi satırı ya da birim grubu başlığı başka sütuna → `setPayrollHospital` (birim için o hastanedeki o birim üyeleri). Satır sütunlar arası akarak taşınır, iki sütunun toplamları sayarak değişir; efor korunduysa satırda uyarı rozeti.
- EffortEditor (kişi satırında, senaryoda admin): hastane başına kaydırıcı + sayı alanı, toplam göstergesi (%100 değilse kaydet kapalı), "eşit böl" düğmesi → `setEffort`.
- [ ] **Step 1: Failing tests:** kişi başka hastaneye → `setPayrollHospital {personIds:[id]}`; birim grubu → yalnız o hastanedeki o birim üyeleri; aynı hastane → null.
- [ ] **Step 2–4:** FAIL → Implement → PASS; elle: taşıma sonrası iki sütun toplamı ve fark şeridi tutarlı.
- [ ] **Step 5: Commit** — `feat(web): hastane kadro ekranı, hastaneler arası taşıma, efor düzenleyici`

---

### Task 14: Maliyet dağıtıcı ekranı

**Files:**
- Create: `web/src/pages/AllocationPage.tsx`, `web/src/allocation/{AllocationMatrix,AllocationFlow}.tsx`
- Consumes ayrıca: `PATCH /api/hospitals/:id { isDistributor }` (Task 7).

**Interfaces:**
- Consumes: `allocate` (Task 4), `/api/excel/allocation` (Task 8).
- Ekran: kaynak hastane seçici (dağıtıcılar önce, rozetli), departman/birim filtresi, **"Dağıt"** düğmesi (tek tık; sonuç animasyonla açılır). Üstte üç rakam: kaynak toplam, dağıtılan, kaynakta kalan + "dağıtılamayan (efor girilmemiş)" ayrı ve açıklamalı. Altta: hedef hastaneler için yatay akış çubukları (kaynaktan hedeflere orantılı şeritler) ve matris tablo (satır: departman/birim, sütun: hedef hastane, son sütun toplam). "Excel'e aktar". Senaryo açıksa senaryo verisiyle hesaplar.
- [ ] **Step 1:** Ekranı yaz; dağıtıcı işaretleme anahtarı (admin) bu ekranda ve hastane başlığında.
- [ ] **Step 2:** Elle: büyük seed'de Genel Müdürlük + BT filtresi → matris toplamları `allocate` sonucu ve Excel dosyasıyla aynı.
- [ ] **Step 3: Commit** — `feat(web): tek tıkla efora göre maliyet dağıtıcı`

---

### Task 15: Yönetim ekranları — kullanıcılar, bordro parametreleri, içe aktarma, denetim, kişi düzeltme

**Files:**
- Create: `web/src/pages/admin/{UsersPage,ParamsPage,ImportPage,AuditPage,SettingsPage,PersonEditDialog,OrgEntityDialog}.tsx`, `server/src/cli/addAdmin.ts` (`pnpm admin:add`)
- Modify: `web/src/chart/ChartNode.tsx` (admin için kişi kartında "Düzenle"), `server/src/seed.ts` (2026 parametreleri)

- UsersPage: liste, ekle (e-posta, ad, rol), rol değiştir, pasifleştir; son admin korunur (API 409 mesajı Türkçe).
- ParamsPage: yıl seçici; oranlar % olarak, tutarlar ₺ olarak düzenlenir; dilim tablosu satır ekle/sil; "doğrulandı" anahtarı + kaynak notu; doğrulanmamış yılın parametresi kullanıldığında şema ve listede üstte sarı uyarı bandı.
- **2026 değerleri:** GİB gelir vergisi tarifesi, SGK prim oranları ve tavanı, 2026 asgari ücret, damga vergisi oranı resmî sitelerden (gib.gov.tr, sgk.gov.tr, Resmî Gazete) okunur; seed'e kaynak bağlantılarıyla yazılır; `verified` yine `false` kalır, kullanıcı ParamsPage'de onaylar. Bulunamayan değer uydurulmaz; `IMPLEMENTATION_STATUS.md`'de "eksik" yazılır.
- ImportPage: şablon indir → dosya bırak (sürükle-bırak alanı) → önizleme kartları (eklenecek/güncellenecek/değişmeyecek/dosyada yok) + hata tablosu (sayfa, satır, sütun, mesaj; hatalar varsa "İçe al" kapalı) → içe al → sonuç.
- AuditPage: zaman, kişi, işlem (Türkçe ad), kaynak; filtre; sayfalama.
- Departman/birim/hastane düzenleme (canlıda, admin; hover kartında "Düzenle"): ad, açıklama ("ne iş yapar"), aksan rengi, sorumlu kişi; hastane ekle/düzenle. Ayarlar sayfasında saklama süresi (ayrılanların kişisel verisi, varsayılan kapalı).
- PersonEditDialog (canlıda, admin): ad, soyad, görev, işe başlama, özel durum, fotoğraf yükle/kaldır (yükleme alanında "Kişinin fotoğraf için aydınlatılmış olması gerekir" notu), "İşten ayrıldı" (onay penceresiyle), "Kişinin verisini indir" (KVKK m.11). Ücret/efor/birim alanları burada **yok**; yerine "Bu değişiklik için senaryo açın" bağlantısı.
- [ ] **Step 1:** `addAdmin` CLI testi (`tests/admin-api.test.ts`'e: komut bekleyen kayıt açar, ikinci çağrı yinelenmez) → FAIL → implement → PASS.
- [ ] **Step 2:** Ekranlar; elle: içe aktarma `import-errors.xlsx` ile hata tablosu, `import-ok.xlsx` ile başarı; parametre değişikliği sonrası şemadaki maliyetler güncellenir.
- [ ] **Step 3: Commit** — `feat(web): yönetim ekranları, bordro parametreleri, içe aktarma sihirbazı`

---

### Task 16: Cloud dağıtım tanımları ve uyum belgeleri

**Files:**
- Create: `deploy/Dockerfile` (çok aşamalı; API + derlenmiş web statik dosyaları; root olmayan kullanıcı; `node:22-alpine` sabit sürüm), `infra/azure/main.bicep`, `infra/azure/main.parameters.example.json`, `docs/KVKK.md`, `docs/THREAT_MODEL.md`, `docs/TRACEABILITY.csv`, `docs/IMPLEMENTATION_STATUS.md`, `docs/runbooks/{kurulum,yedek-geri-donus,veri-ihlali-72-saat,anahtar-rotasyonu}.md`

- Bicep (AB bölgesi parametre): Container Apps ortamı + API uygulaması (yönetilen kimlik, min 1 replika), PostgreSQL Flexible Server (özel erişim, TLS zorunlu, 35 gün PITR), Storage Account (fotoğraf kapsayıcısı özel, paylaşılan anahtar erişimi kapalı, yalnız yönetilen kimlik), Key Vault (`PAY-ENC-KEY`, `ENTRA-CLIENT-SECRET`, RBAC), Log Analytics + Application Insights, Front Door + WAF (OWASP kural seti). `az bicep build` ile derlenir; dağıtılmaz ("dağıtıldı" denmez).
- `KVKK.md`: spec §9 maddeleri; işlenen veri envanteri tablosu (alan, amaç, hukuki dayanak "avukat onayı bekler", saklama); alt işleyenler (Microsoft Azure AB, Entra ID); Türkiye dışı aktarım notu (m.9); erişimin dar tutulması uyarısı; başvuru (m.11) için admin'in kişinin verisini dışa aktarma adımı (`GET /api/excel/staff` + denetim); silme: ayrılan kişinin kişisel alanlarının süre sonunda silinmesi açık karar olarak.
- `THREAT_MODEL.md`: STRIDE tablosu (varlıklar: maaş verisi, fotoğraf, oturum, içe aktarma dosyası, senaryo onayı) → kontrol → test dosyası.
- `TRACEABILITY.csv`: spec §2 her hedef → task → test dosyası/e2e senaryosu.
- [ ] **Step 1:** `docker build -f deploy/Dockerfile .` başarılı (Docker yoksa durum belgesine "derlenmedi" yazılır); `az bicep build --file infra/azure/main.bicep` uyarısız (az yoksa aynı şekilde not).
- [ ] **Step 2: Commit** — `docs/infra: Azure Bicep, Dockerfile, KVKK, tehdit modeli, izlenebilirlik`

---

### Task 17: Uçtan uca testler, erişilebilirlik, performans ve envanter doğrulaması

**Files:**
- Create: `e2e/playwright.config.ts` (API + web'i `small` ve `large` seed ile başlatır), `e2e/chart.spec.ts`, `e2e/scenario.spec.ts`, `e2e/hospitals.spec.ts`, `e2e/allocation.spec.ts`, `e2e/import.spec.ts`, `e2e/roles.spec.ts`, `e2e/a11y.spec.ts` (`@axe-core/playwright`)

- [ ] **Step 1: Senaryolar:**
  - chart: ilk ekran şemadır; departman hover kartı açıklama + hastaneler + maliyet gösterir; birim kartı aynı; kişi kartı görev, maliyet, kıdem; arama ile kişiye gidilir; `small` seed'de tüm kartlar görünür alanda.
  - scenario: admin senaryo açar → kişiyi sürükler (fare) → fark şeridi değişir → klavyeyle bir kişiyi taşır → kişiyi kendi astına sürükler, reddedilir → bir işlemi geri alır → artış %25 girer, toplam artar → onaylar → canlı şema yeni yapıyı gösterir. İki sekmede aynı senaryo: ikinci sekmede işlem ekleme yenilenip başarılı olur (409 yolu).
  - hospitals: kişiyi başka hastaneye taşır; iki sütun toplamı değişir; efor düzenleyicide eşit böl → %100.
  - allocation: Genel Müdürlük + BT → Dağıt → matris toplamı = kaynak toplamı; Excel indirilir.
  - import: hatalı dosya → hata tablosu; doğru dosya → içe alınır, şema yeni kişileri gösterir.
  - roles: `user` hiçbir yazma denetimini görmez; doğrudan API'ye yazma denemesi 403.
  - a11y: her sayfada axe "serious/critical" ihlal 0.
- [ ] **Step 2:** Run: `pnpm e2e` → tümü PASS; `pnpm test`, `pnpm typecheck`, semgrep, gitleaks, `pnpm audit` temiz. Çıktılar `docs/IMPLEMENTATION_STATUS.md`'ye.
- [ ] **Step 3: İşlev envanteri doğrulaması:** kullanıcının orijinal istek maddeleri (ilk ekran + departman popup; birimler aynı; kişi kartları + hover; 5–10 ve 200 kişi; sürükle-bırak transfer/ekleme + özet revizyonu; birim filtresi; hastane listesi + taşıma; efor + hastane maliyeti + dağıtıcı; net → işveren maliyeti ×12; yıllık artış) tek tek gerçek tarayıcıda yürünür, her biri ekran görüntüsüyle `docs/IMPLEMENTATION_STATUS.md`'de işaretlenir. Eksik madde varsa iş bitmemiştir.
- [ ] **Step 4:** Son bütün-dal incelemesi (`superpowers:requesting-code-review`), bulgular düzeltilir.
- [ ] **Step 5: Commit** — `test: uçtan uca, erişilebilirlik, envanter doğrulaması`
