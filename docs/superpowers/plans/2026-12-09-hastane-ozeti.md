# Hastane özeti Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Yeni "Hastane özeti" sayfası: kadro yeri × hizmet verilen hastane maliyet matrisi ve altında senaryoda düzenlenebilir kişi × hastane efor tablosu.

**Architecture:** Hesap saf modüllerde (`web/src/hospitals/overview.ts`, `web/src/hospitals/effortGrid.ts`); sayfa `web/src/pages/HospitalSummaryPage.tsx`, Hastaneler sayfasının senaryo başlığını (ScenarioProvider/useScenario, ScenarioSwitcher, ChangeList, Approve/Archive) aynen kullanır. Değişiklikler mevcut `setPayrollHospital` ve `setEffort` işlemleriyle `sc.addOp` üzerinden; sunucu ve veritabanı değişmez.

**Tech Stack:** React 19, react-router, react-query (useScenario içinde), Motion, Vitest, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-09-hastane-ozeti-design.md` (üst belge `docs/superpowers/specs/2026-12-07-organizasyon-semasi-design.md`).

## Global Constraints

- Yalnız web; yalnız Türkçe; bütün metin `web/src/i18n/tr.ts` sözlüğünden, bileşende sabit metin yok.
- Para her yerde kuruş tamsayı; gösterim `fmt.*` (tr-TR TRY); fark gösterimi `DiffStrip.tsx`'teki `signedCompact` / `signedMoney`.
- Efor baz puan; kişi başına toplam tam 10000; toplamı 10000 olmayan efor senaryoya gönderilmez.
- Etiket: "Yıllık maliyet (12 ay)".
- Roller: `admin` senaryoda düzenler; `user` her şeyi görür, hiçbir giriş alanı görmez.
- Maaş/maliyet değeri URL'ye, log'a, localStorage/IndexedDB'ye yazılmaz (URL'de yalnız hastane kimliği olabilir).
- Senaryo değişikliği canlıya yalnız onayda yazılır (mevcut akış).
- `prefers-reduced-motion: reduce` iken hareket ≤120 ms ya da yok.
- Tablet genişliğinde (768) tam, telefonda (375) okunur ve düzenlenebilir.
- SIFIR GERİLEME: Hastaneler, Dağıtım, menü ve diğer ekranlardan hiçbir işlev kalkmaz, yer değiştirmez, dokunuş sayısı artmaz. Eski testler değiştirilmeden geçer; değişmesi gerekirse nedeni `docs/IMPLEMENTATION_STATUS.md`'ye yazılır.
- Commit sonu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push yok. Dal: `feat/bt-verisi-ise-baslama-opsiyonel`.

## Review Focus

1. Satır toplamı %100 değilken satırdan çıkmak: işlem gitmez, taslak korunur, toplam hücresi "%95 · %100 olmalı" der; Esc taslağı geri alır (Task 5 e2e; taslak doğrulaması Task 1 `draftEffort` testi).
2. Eforu hâlâ varsayılan (eski kadroya %100) kişinin kadro yerini değiştirmek: efor yeni kadroya taşınır, yüzde hücreleri "değişti" işaretini alır, efor korunduysa `opWarn.effortKept` duyurulur (Task 4 e2e).
3. Seçili yılın bordro parametresi yok: matris, alt satır ve maliyet sütunu "—" gösterir, kişi sayıları görünür, hata yok (Task 1 model testi + Task 2 bileşen davranışı).
4. Telefonda 125 satır: kişi sütunu yapışkan, yatay kaydırma, Tab sırası satır içinde soldan sağa (Task 5 e2e 375).
5. `sc.addOp` false dönerse (çakışma/ağ): hücre senaryo görünümündeki değere döner, mevcut toast hatası görünür, taslak temizlenir (Task 5 e2e: `page.route` ile ops ucuna 409 döndürülür).

---

### Task 0: Başlangıç

- [ ] **Step 1:** Dalda bekleyen "işe başlama isteğe bağlı" değişikliğini commit et (staged; `pnpm test` ve `pnpm typecheck` daha önce temiz):

```bash
git commit -m "feat: işe başlama tarihi isteğe bağlı (BT verisi; migration 011)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 1: Saf modeller — matris, fark, tablo satırları, satır taslağı

**Files:**
- Create: `web/src/hospitals/overview.ts`, `web/src/hospitals/overview.test.ts`
- Create: `web/src/hospitals/effortGrid.ts`, `web/src/hospitals/effortGrid.test.ts`

**Interfaces:**
- Consumes: `costPeople`, `effortSplit`, `hospitalOrder`, `summarize` (`@os/domain`); `parseEffortPercent`, `formatEffortInput` (`web/src/hospitals/effortInput.ts`); `smallOrg`, `largeOrg`, `person` (`web/src/chart/testFixtures.ts`).
- Produces:

```ts
// overview.ts
export const cellKey = (payrollId: Id, servedId: Id): string => `${payrollId}|${servedId}`;
export interface Tally { annual: number | null; people: number }
export interface OverviewMatrix {
  hospitals: Hospital[];            // hospitalOrder sırası; satır ve sütun aynı liste
  cells: Map<string, Tally>;        // cellKey; people = o kadrodan o hastaneye eforu > 0 olan kişi
  row: Map<Id, Tally>;              // kadro yeri: kadrodaki aktif kişi sayısı ve maliyeti
  col: Map<Id, Tally>;              // hizmet: eforu > 0 olan kişi sayısı ve efor payı maliyeti
  total: Tally;
}
export function buildOverview(s: OrgState, costs: CostMap | null): OverviewMatrix;
export interface OverviewDelta { cells: Map<string, number>; row: Map<Id, number>; col: Map<Id, number>; total: number }
export function overviewDelta(live: OverviewMatrix, view: OverviewMatrix): OverviewDelta | null;
export type OverviewPick =
  | { kind: 'cell'; payrollId: Id; servedId: Id } | { kind: 'row'; payrollId: Id } | { kind: 'col'; servedId: Id } | null;
export function matchesPick(p: Person, pick: OverviewPick): boolean;

// effortGrid.ts
export type GridSortKey = 'default' | 'name' | 'unit' | 'payroll' | 'annual';
export interface GridQuery { text: string; unitId: Id | 'all' | 'none'; payrollId: Id | 'all'; pick: OverviewPick; sort: GridSortKey; dir: 'asc' | 'desc' }
export const DEFAULT_QUERY: GridQuery;
export interface GridRow { person: Person; unitName: string | null; bp: Map<Id, number>; annual: number | null; split: Map<Id, number> }
export function gridRows(s: OrgState, costs: CostMap | null, q: GridQuery): GridRow[];
export function gridFooter(rows: readonly GridRow[], hospitals: readonly Hospital[]): Map<Id, number | null>;
export interface RowDraft { personId: Id; texts: ReadonlyMap<Id, string> }   // yalnız dokunulan hücreler
export type DraftResult = { effort: EffortShare[]; totalBp: 10000 } | { effort: null; totalBp: number | null; problem: 'total' | 'format' };
export function draftEffort(p: Person, d: RowDraft, hospitals: readonly Hospital[]): DraftResult;
export function sameEffort(a: readonly EffortShare[], b: readonly EffortShare[]): boolean;
export function changedFields(live: Person | undefined, view: Person): Set<Id | 'payroll'>;
```

Kurallar:
- Hücre tutarı: her aktif kişinin `costs.get(id).annual` değeri `effortSplit` ile bölünür, `cells[cellKey(p.payrollHospitalId, part.hospitalId)]` toplamına eklenir. `costs` null ise her `annual` null, `people` sayıları yine dolu.
- `overviewDelta`: iki tarafın `annual` değerlerinden biri null ise null; sıfır farklar haritaya yazılmaz.
- `gridRows` varsayılan sıra: Hastaneler panosuyla aynı (`buildList` grupları: birimsizler önce, birimler ada göre `localeCompare('tr')`, kişi soyada göre). `text` ad+soyadda Türkçe küçük harfle arar. `unitId: 'none'` birimsizler.
- `draftEffort`: dokunulmamış hücre kişinin mevcut bp'si; dokunulmuş hücre `parseEffortPercent` (boş metin = 0). Biçimsiz hücre varsa `problem: 'format'`; toplam ≠ 10000 ise `problem: 'total'`; geçerliyse 0 olan hastaneler atılır, `hospitalOrder` sırasıyla döner.
- `changedFields`: `live` yoksa (senaryoda eklenen kişi) boş küme; kadro farklıysa `'payroll'`; bp'si farklı her hastane kimliği.

- [ ] **Step 1: Failing tests** — `overview.test.ts`:
  - `'satır toplamı = byPayrollHospital, sütun toplamı = byEffortHospital, köşe = toplam (kuruş kaybı yok)'`: `largeOrg()` + sentetik parametreyle `costPeople`; her hastane için `row.get(h).annual === summary.byPayrollHospital.get(h)?.annual ?? 0`, `col.get(h).annual === summary.byEffortHospital.get(h)?.annual ?? 0`, satırdaki hücreler toplamı = `row` tutarı, `total.annual === summary.total.annual`.
  - `'kadrosu olmayan satır ve efor almayan sütun da listede, 0 kişi'`.
  - `'costs null: tutarlar null, kişi sayıları dolu'`.
  - `'overviewDelta: kadro değişikliği iki satırı zıt yönde değiştirir, toplam 0; tutar null ise null'`.
  - `'matchesPick: cell = kadro eşit VE o hastanede bp > 0; row; col; null her kişiyi geçirir'`.
  `effortGrid.test.ts`:
  - `'varsayılan sıra panoyla aynı; ad araması Türkçe (İ/ı)'`.
  - `'draftEffort: dokunulmamış hücre korunur; "33,33"+"33,33"+"33,34" → 10000; %95 → problem total, totalBp 9500; "abc" → format; sıfırlar atılır'`.
  - `'gridFooter: süzülen satırların split toplamı; costs null → null'`.
  - `'changedFields: kadro ve değişen bp hücreleri; yeni kişide boş'`.
  - `'sameEffort sıra bağımsız'`.
- [ ] **Step 2:** `npx vitest run web/src/hospitals/overview.test.ts web/src/hospitals/effortGrid.test.ts` → FAIL (modül yok).
- [ ] **Step 3:** İki modülü yaz.
- [ ] **Step 4:** Aynı komut → PASS; `pnpm typecheck` temiz.
- [ ] **Step 5:** Commit `feat(hastane-ozeti): matris ve efor tablosu modelleri`.

### Task 2: Sayfa, menü, başlık ve matris (salt okunur)

**Files:**
- Create: `web/src/pages/HospitalSummaryPage.tsx`, `web/src/hospitals/OverviewMatrix.tsx`, `web/src/styles/hospital-summary.css` (`web/src/main.tsx`'te `./styles/hospitals.css` satırının altına import edilir)
- Modify: `web/src/App.tsx` (lazy `page(() => import('./pages/HospitalSummaryPage.tsx'), 'HospitalSummaryPage')`, `<Route path="hastane-ozeti" …>`), `web/src/components/Shell.tsx` (`MAIN_NAV`'a `{ to: '/hastane-ozeti', label: 'nav.hastaneOzeti', icon: 'matrix' }` "Hastaneler"in hemen üstüne), `web/src/components/Icon.tsx` (yeni `matrix` simgesi: 3×3 ızgara, diğer simgelerle aynı çizgi kalınlığı), `web/src/components/shellModel.ts` (`TITLE_KEYS`'e `[/^\/hastane-ozeti\/?$/, 'nav.hastaneOzeti']`), `web/src/i18n/tr.ts`, `web/src/pages/HospitalsPage.tsx` (başlık eylemlerine "Hastane özeti" bağlantısı, `carriedSearch` ile senaryo taşınır; mevcut hiçbir öğe kaldırılmaz/yer değiştirmez)
- Modify (eski test, nedenli): `web/src/components/nav.test.ts:18` beklenen liste `['/sema', '/liste', '/hastane-ozeti', '/hastaneler', '/dagitim', '/senaryolar']`. Neden: kullanıcı yeni menü girişi istedi (spec "Yer ve gezinme"); mevcut girişlerin sırası ve varlığı aynı. `IMPLEMENTATION_STATUS`'a yazılır.
- Test: `web/src/components/shellModel.test.ts` (yeni `documentTitle('/hastane-ozeti', null)` beklentisi eklenir, eskiler değişmez), `e2e/title.spec.ts` ve `e2e/a11y.spec.ts` LIVE listesine yeni rota **eklenir** (var olan satırlar değişmez).

**Interfaces:**
- Consumes: Task 1 `buildOverview`, `overviewDelta`, `OverviewPick`; `useScenario()` alanları `live`, `view`, `shown`, `liveBase`, `scenario`, `canEdit`, `ops`, `results`, `pending`, `conflicts`, `addOp`, `removeOp`, `approve`, `archive`, `approveSum`, `paramsRows`, `liveRaise`; Hastaneler sayfasındaki başlık düzeni (`ParamsBand`, `ScenarioSwitcher`, `useScenarioPhoneCommands`, `ChangeList`, `ApproveDialog`, `ArchiveDialog`, `BarScope`, `BarActions`, `ScenarioMode`).
- Produces: `export function HospitalSummaryPage(): JSX.Element` (ScenarioProvider ile sarılı, Hastaneler sayfasıyla aynı kalıp); `export function OverviewMatrix(props: { m: OverviewMatrix; delta: OverviewDelta | null; pick: OverviewPick; onPick: (p: OverviewPick) => void }): JSX.Element`.

Davranış (spec "Bölüm 1"):
- `<table>`; `caption` görsel olarak gizli; satır başlığı `th scope="row"` (kod, ad, "N kişi kadroda" ya da "kadro yok"), sütun başlığı `th scope="col"` (kod, "N kişi"). Satır/sütun başlıkları ve hücreler düğme; `aria-pressed` seçimi yansıtır.
- Hücre: `fmt.moneyCompact`, `title` ve erişilebilir adda `fmt.money`; senaryoda fark varsa ikinci satırda `signedCompact` + `delta--up/down` sınıfı ve "artış/azalış" metni. 0 tutarlı hücre soluk tire.
- Son satır/sütun: "Hizmet toplamı" / "Kadro toplamı"; köşe genel toplam.
- `costs` null: tutar yerine "—".
- Sayfa başlığı eylemlerinde "Hastane kadroları" bağlantısı (`summary.toBoard`, `/hastaneler`, `carriedSearch` ile senaryo taşınır).
- Canlıda bilgi satırı: admin `summary.liveHintAdmin` + "Yeni senaryo" düğmesi (mevcut senaryo oluşturma diyaloğu); user `summary.liveHintUser`.
- tr.ts anahtarları (`summary.*` önekiyle): `title` "Hastane özeti", `matrixCaption`, `rowHead` "Kadro yeri", `colHead` "Hizmet verilen hastane", `rowTotal` "Kadro toplamı", `colTotal` "Hizmet toplamı", `noStaff` "kadro yok", `people` "{n} kişi", `liveHintAdmin`, `liveHintUser`, `toBoard` "Hastane kadroları", `pickChip` "{row} → {col}", `clearPick` "Seçimi kaldır"; `nav.hastaneOzeti` "Hastane özeti"; Hastaneler'deki bağlantı `hospitals.toSummary` "Hastane özeti".

- [ ] **Step 1: Failing tests** — `shellModel.test.ts`: `documentTitle('/hastane-ozeti', null)` → `'Hastane özeti · Organizasyon şeması'`; `nav.test.ts` güncellenmiş liste (nedenli) ve simge tekilliği.
- [ ] **Step 2:** `npx vitest run web/src/components` → FAIL.
- [ ] **Step 3:** Uygula.
- [ ] **Step 4:** `npx vitest run` tümü PASS; `pnpm typecheck` temiz; `pnpm dev:web` ile `/hastane-ozeti` açılır, matris 9×9 + toplamlar görünür (ekran görüntüsü raporda).
- [ ] **Step 5:** Commit `feat(hastane-ozeti): sayfa, menü girişi ve matris`.

### Task 3: Efor tablosu (salt okunur) ve süzgeçler

**Files:**
- Create: `web/src/hospitals/EffortGrid.tsx`
- Modify: `web/src/pages/HospitalSummaryPage.tsx`, `web/src/styles/hospital-summary.css`, `web/src/i18n/tr.ts`

**Interfaces:**
- Consumes: Task 1 `gridRows`, `gridFooter`, `GridQuery`, `DEFAULT_QUERY`, `matchesPick`; `Avatar` (`web/src/components/Avatar.tsx`), `FilterBar` kalıbı ya da mevcut arama/seçim bileşenleri (`Select` `web/src/components/Data.tsx`), `sort.ts` sıralama düğmesi kalıbı.
- Produces: `export function EffortGrid(props: { state: OrgState; live: OrgState | undefined; costs: CostMap | null; hospitals: Hospital[]; query: GridQuery; onQuery: (q: GridQuery) => void; editable: boolean; onPayroll?: (personId: Id, hospitalId: Id) => void; onEffort?: (personId: Id, effort: EffortShare[]) => Promise<boolean> }): JSX.Element` (Task 4 `editable` ve geri çağırmaları doldurur; bu görevde `editable={false}`).

Davranış (spec "Bölüm 2"):
- Sütunlar: kişi (Avatar + ad soyad + görev), birim, kadro yeri (kod), her hastane yüzdesi (`fmt.pct`, 0 ise soluk tire), toplam %, "Yıllık maliyet (12 ay)" (`fmt.moneyWhole`, `title` `fmt.money`).
- Başlıklarda sıralama (ad, birim, kadro, yıllık maliyet); ikinci tık yön değiştirir; üçüncü tık varsayılana döner.
- Yapışkan alt satır: hastane başına `gridFooter`; süzgeç varken etiket `summary.footerFiltered` "Süzülen {n} kişi için", yoksa `summary.footerAll` "Tüm kişiler"; senaryoda canlıya göre fark (`signedCompact`), canlı tarafın da aynı süzgeçle hesaplanmış alt satırıyla.
- Süzgeç satırı: ad arama, birim seçimi, kadro yeri seçimi, matris seçimi çipi; "Süzgeci temizle" süzgeç varken her zaman görünür, tek tık. Sonuç sayısı `aria-live="polite"`.
- Kişi sütunu yapışkan (`position: sticky; left: 0`); tablo kabı yatay kayar.
- Matris seçimi `query.pick`'e yazılır; tablo başlığına kaydırılır (reduced-motion'da anlık).

- [ ] **Step 1: Failing tests** — Task 1 modellerine eklenen bileşen-dışı mantık yoksa bu görevde yeni birim testi gerekmez; davranış Task 5 e2e'de sabitlenir. Süzgeç durumunun URL'ye yazılması seçilirse saf `queryToSearch/searchToQuery` fonksiyonları ve testi `effortGrid.test.ts`'e eklenir (para alanı yok).
- [ ] **Step 2:** `npx vitest run` PASS, `pnpm typecheck` temiz.
- [ ] **Step 3:** Tarayıcıda gerçek BT verisiyle (geliştirme veritabanı `org_sema`, 125 kişi): tablo, sıralama, süzgeç, matris hücresi tıklaması; 1280 ve 768 ekran görüntüsü raporda.
- [ ] **Step 4:** Commit `feat(hastane-ozeti): kişi × hastane efor tablosu`.

### Task 4: Senaryoda düzenleme

**Files:**
- Modify: `web/src/hospitals/EffortGrid.tsx`, `web/src/pages/HospitalSummaryPage.tsx`, `web/src/i18n/tr.ts`, `web/src/styles/hospital-summary.css`
- Test: `web/src/hospitals/effortGrid.test.ts` (yeni saf yardımcılar için)

**Interfaces:**
- Consumes: Task 1 `draftEffort`, `RowDraft`, `changedFields`, `sameEffort`; `formatEffortInput`; `sc.addOp({ kind: 'setPayrollHospital', personIds: [id], hospitalId })`, `sc.addOp({ kind: 'setEffort', personId, effort })`; sonuç uyarısı `results` içinde `warning === 'effortKept'` (Hastaneler sayfasındaki `announce` kalıbı ve `opWarn.effortKept` metni).
- Produces: saf `export function frozenOrder(prev: readonly Id[] | null, rows: readonly GridRow[], queryChanged: boolean): Id[]` (`effortGrid.ts`): sorgu değişmedikçe önceki sırayı korur, yeni kişiler sona, gidenler çıkar.

Davranış (spec "Senaryoda" + yazar kararları 1–5):
- `editable = Boolean(scenario) && sc.canEdit`; değilse hiçbir `input`/`select` çizilmez.
- Kadro yeri hücresi `select` (bütün hastaneler); değişince `onPayroll` → `setPayrollHospital`. Sonuç `effortKept` uyarısı taşıyorsa duyuru `summary.payrollKept` (Hastaneler'deki `opWarn.effortKept` metnini içerir); değilse `summary.payrollMoved` "{name}: kadro yeri {to}".
- Yüzde hücreleri `input inputMode="decimal"`, erişilebilir ad `summary.cellLabel` "{name}, {hospital} yüzdesi". Satır taslağı `RowDraft` bileşen durumunda (tek satır). Gönderim yalnız: odak satırın dışına çıkınca (satır kabının `onBlur` + `relatedTarget` satır dışı) ya da Enter. `draftEffort` geçerli ve `!sameEffort` ise `onEffort`; geçersizse gönderilmez, toplam hücresi `summary.totalNot100` "%{pct} · %100 olmalı" + uyarı simgesi, `aria-live="polite"`. Esc taslağı siler, hücreler görünüm değerine döner.
- `onEffort` false dönerse taslak silinir, hücreler görünüm değerine döner (hata toast'ı mevcut `useScenario` akışından).
- Gönderilmemiş geçersiz taslakla sayfadan ayrılma/senaryo değiştirme: `useBlocker` ya da mevcut kalıp varsa o; onay metni `summary.leaveDraft`.
- `changedFields` hücrelerine `is-changed` sınıfı (ince çerçeve) ve görsel olarak gizli `summary.changed` "değişti".
- Düzenleme sırasında satır sırası `frozenOrder` ile sabit; sorgu (sıralama/süzgeç) değişince yeniden hesaplanır.
- Değer değişiminde kısa vurgu (Motion), reduced-motion'da yok.

- [ ] **Step 1: Failing test** — `effortGrid.test.ts` `'frozenOrder: sorgu değişmedikçe sıra korunur; yeni kişi sona, giden çıkar; sorgu değişince yeni sıra'`.
- [ ] **Step 2:** `npx vitest run web/src/hospitals/effortGrid.test.ts` → FAIL.
- [ ] **Step 3:** Uygula.
- [ ] **Step 4:** `npx vitest run` PASS, `pnpm typecheck` temiz; tarayıcıda gerçek veriyle senaryo aç → bir yüzdeyi değiştir → satırdan çık → matris hücresi, alt satır ve değişiklik listesi değişir; %95 iken işlem yok; kadro yeri değiştir. Ekran görüntüleri raporda.
- [ ] **Step 5:** Commit `feat(hastane-ozeti): senaryoda kadro yeri ve efor düzenleme`.

### Task 5: Uçtan uca testler, envanter, başarım, belgeler

**Files:**
- Create: `e2e/hospital-summary.spec.ts`
- Modify: `e2e/playwright.config.ts` — `hospital-summary.spec.ts` dosyasını `DESKTOP` ve `CORE` listelerine **ekle** (mevcut girdiler değişmez); `reduced-motion` projesine de ekle
- Modify (ekleme, mevcut satırlar değişmez): `e2e/inventory.spec.ts` (yeni adım: hastane özeti matris + tablo + senaryoda düzenleme, ekran görüntüleri), `e2e/title.spec.ts`, `e2e/a11y.spec.ts` (Task 2'de eklenmediyse)
- Modify: `docs/IMPLEMENTATION_STATUS.md`, `docs/SURUM_NOTLARI.md`, `docs/TRACEABILITY.csv` (yeni gereksinim satırları), `docs/KARARLAR.md` (bu plandaki yazar kararları)
- Create: `tests/perf/summary-grid.ts` (elle çalıştırılır, vitest'e dahil değil; `tests/perf/chart-fps.ts` kalıbı)

**Interfaces:**
- Consumes: `e2e/support/fixtures.ts` (`test`, `expect`, `seedEach`, `press`, `isPhone`, `isTouch`, `api`), `e2e/support/scenario.ts` (`createScenario`, `openChanges`, `changesCount`, `org`, `fullName`).

`e2e/hospital-summary.spec.ts` testleri (bütün projelerde koşar; Firefox bu makinede atlanır):
- `'canlı: matris bütün hastaneleri gösterir, toplamlar tutarlı, giriş alanı yok'` — satır toplamları ile `/api/org` + Hastaneler sütun başlığındaki kadro maliyeti aynı.
- `'senaryo: yüzde değiştir → satırdan çık → hücre, alt satır, değişiklik listesi değişir; geri al → eski hale döner'`.
- `'senaryo: toplam %95 iken işlem gönderilmez, uyarı görünür; Esc geri alır'`.
- `'senaryo: varsayılan eforlu kişinin kadro yerini değiştir → efor taşınır, hücreler işaretli'` ve `'dağıtılmış eforlu kişinin kadro yerini değiştir → efor korunur, effortKept duyurusu'`.
- `'matris hücresine tıkla → tablo süzülür; çipten kaldır'`.
- `'user rolü: senaryo açıkken de giriş alanı yok'`.
- `'ops ucu 409 dönerse hücre görünüm değerine döner, hata görünür'` (`page.route` ile).
- `'menü: Hastane özeti Hastaneler\'in üstünde; Hastaneler sayfasından bir tıkla özet, özetten bir tıkla Hastaneler; senaryo taşınır'`.
- axe: `/hastane-ozeti` canlı ve `?senaryo=` ile temiz.

Başarım: `tests/perf/summary-grid.ts` 500 kişilik sentetik yapıyla (`largeOrg` genişletilmiş tohum ya da e2e veritabanına 500 kişi) ilk çizim ve tek hücre değişikliği sonrası yeniden hesap süresini ölçer; sonuç ve yöntem `IMPLEMENTATION_STATUS`'a. Hedef < 100 ms; aşılırsa satır sanallaştırma uygulanır ve yeniden ölçülür.

Sıfır gerileme: menü, Hastaneler ve Dağıtım işlev envanteri (her düğme, giriş, durum) önce/sonra tablosu `IMPLEMENTATION_STATUS`'a; eski e2e ve birim testleri değişmeden geçer (Task 2'deki `nav.test.ts` satırı nedenli istisna).

- [ ] **Step 1:** E2e dosyasını yaz; `pnpm e2e -- e2e/hospital-summary.spec.ts` → yeni sayfa yoksa FAIL (görevler sırayla yapıldığı için burada PASS beklenir; önce tek proje `--project=chromium-1280` ile koş).
- [ ] **Step 2:** Tam e2e: `pnpm e2e` → 0 kalan (Firefox atlanır, nedeni raporda).
- [ ] **Step 3:** Envanter: `pnpm e2e -- --project=envanter-1280` (ve diğer envanter projeleri); yeni ekran görüntüleri tek tek açılıp incelenir.
- [ ] **Step 4:** Başarım ölçümü; belgeler.
- [ ] **Step 5:** Gerçek BT verisiyle geliştirme sunucusunda admin ve user olarak uçtan uca yürüyüş (1280, 768, 375); görülenler raporda.
- [ ] **Step 6:** Commit `test(hastane-ozeti): e2e, envanter, başarım ve belgeler`.
