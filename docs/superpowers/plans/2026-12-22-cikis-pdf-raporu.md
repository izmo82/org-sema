# Çıkışlar PDF karar raporu: uygulama planı

> **Ajanlar için:** GEREKLİ ALT BECERİ: Bu planı görev görev uygulamak için superpowers:subagent-driven-development (önerilen) ya da superpowers:executing-plans kullan. Adımlar onay kutusu (`- [ ]`) ile izlenir.

**Amaç:** Çıkışlar ekranına bir "PDF indir" düğmesi eklemek. Düğme, ekranın o anki görünümünden tarayıcıda yönetim için bir karar raporu üretip indirir. İndirme denetim kaydına yazılır.

**Mimari:**
- Saf bir rapor modeli (`buildExitReport`) ekranın kullandığı görünüm modellerinden (`ExitView`, `ExitPayView`) metin ve sayıları hazırlar.
- Ayrı bir üretici, bu modeli pdfmake belge tanımına çevirir.
- pdfmake ve yazı tipleri yalnız tıklanınca dinamik `import()` ile yüklenir.
- Fotoğraflar küçültülüp belleğe gömülür.
- İndirme, iki role açık bir uçla (`POST /api/audit/export`) denetime yazılır.

**Teknolojiler:** React 19, TypeScript, Vite, pdfmake 0.3.x (MIT), @expo-google-fonts/archivo (Archivo statik TTF, OFL), Fastify 5, Zod 4, Vitest, Playwright.

**Tasarım belgesi:** `docs/superpowers/specs/2026-12-22-cikis-pdf-raporu-design.md`

## Genel kısıtlar

- Bütün metin `web/src/i18n/tr.ts` sözlüğünden gelir, PDF metinleri de. Bileşende ve üreticide sabit metin olmaz.
- Para kuruş tamsayı. Gösterim ekrandakiyle aynı: `fmt.money` / `fmt.count` / `fmt.date`. Etiket "Yıllık maliyet (12 ay)".
- Maaş, maliyet ya da hak tutarı URL'ye, `console`'a, localStorage/IndexedDB'ye, sunucuya ya da dosya adına yazılmaz. Hata metinlerinde tutar olmaz.
- Sıfır gerileme: Çıkışlar ekranındaki bütün öğeler yerinde kalır. Eski testler değiştirilmeden geçer; değişmesi gerekirse nedeni yazılır.
- PDF kütüphanesi ana pakete girmez (yalnız dinamik `import()`). CSP değişmez (`script-src 'self'`).
- Denetim ucu iki role açıktır. Bu, "her yazma ucu admin" kuralına kullanıcının onayladığı istisnadır (2026-12-22). Uç yalnız kendi denetim satırını yazar; gerekçe kodda, CLAUDE.md'de ve IMPLEMENTATION_STATUS'ta yazılır.
- Mila dışında yapay zekâyla üretilmiş görsel yok. Raporda yalnız kişilerin kendi fotoğrafları, fotoğrafı olmayanda baş harf rozeti.
- Commit iletileri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` ile biter.

## İnceleme odağı

Hiçbir görevin testinin yakalamadığı ama kullanıcıyı en çok etkileyebilecek durumlar. Her birinin testi, ait olduğu göreve eklendi:

1. **Hiç hesaplanamayan rapor.** Parametre yok ya da herkes hesaplanamıyor. Üç kart "—" gösterir, sonuç cümlesi uyarıya döner, rapor yine üretilir. (Görev 2)
2. **Tasarruf bilinmiyor** (`annual === null`, doğrudan maliyetli kişi). Kart "—", cümle "Tasarruf hesaplanamadı". Hiçbir yerde "₺0,00" görünmez. (Görev 2)
3. **Fotoğraf yüklenemiyor ya da 404.** O kişi rozetle çıkar, rapor durmaz, üretim sonunda hata gösterilmez. (Görev 3)
4. **Türkçe senaryo adı dosya adında.** "Şubat İşten Çıkış / Öneri" → `cikis-plani-subat-isten-cikis-oneri-2026-12-22.pdf`. (Görev 2)
5. **Üretim CSP'si altında pdfmake ve yazı tipi yüklemesi.** İhlal 0, indirme gelir. (Görev 5, prod-dist)

---

### Görev 1: Denetim ucu ve denetim ekranında yeni eylem

**Dosyalar:**
- Oluştur: `server/src/routes/reportExport.ts`
- Değiştir: `server/src/app.ts` (rota kaydı, `auditRoutes` yanına)
- Değiştir: `web/src/admin/auditModel.ts` (eylem → etiket haritası ve ayrıntı)
- Değiştir: `web/src/i18n/tr.ts` (`audit.action.report.export`, `audit.detail.report.exitsPdf`)
- Değiştir: `CLAUDE.md` (Roller satırına istisna cümlesi)
- Test: `tests/report-export-api.test.ts`, `web/src/admin/auditModel.test.ts`

**Arayüzler:**
- Üretir: `POST /api/audit/export`. Gövde `{ kind: 'exitsPdf', rows: number }`: `z.strictObject`, `rows` tamsayı 0–100000. Yanıt `204`. Denetim satırı: action `report.export`, resourceType `report`, detail `{ kind, rows }`. Görev 4 bu ucu çağırır.

- [ ] **Adım 1: Sunucu testlerini yaz** (`tests/report-export-api.test.ts`, kalıp `tests/leave-api.test.ts`)

```ts
it('kullanıcı rolü indirmeyi kaydeder: 204, tek denetim satırı, tutar yok', async () => {
  const r = await post({ kind: 'exitsPdf', rows: 7 }, user);
  expect(r.statusCode).toBe(204);
  const rows = await auditRows(db, 'report.export');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ actor_id: user.id, detail: { kind: 'exitsPdf', rows: 7 } }); // resource_type ayrıca sorgulanır: 'report'
});
it('yönetici de kaydeder: 204', ...);
it('oturumsuz 401', ...);
it('CSRF başlığı yoksa 403 ve satır yazılmaz', ...);
it('bilinmeyen kind, ek alan, negatif ya da kesirli rows → 400 ve satır yok', ...); // { kind:'x' }, { kind:'exitsPdf', rows:1, extra:1 }, rows:-1, rows:1.5
it('canlı veriye dokunmaz: org sürümü değişmez', ...);
```

- [ ] **Adım 2: Koş, başarısız olduğunu gör.** `pnpm vitest run tests/report-export-api.test.ts` → FAIL (404).
- [ ] **Adım 3: Ucu yaz.** `reportExportRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void>` `reportExport.ts`'te. `requireSession` (iki rol) + Zod + `audit(ctx.db, …)`. Dosya başında istisnanın gerekçesi ve onay tarihi yazılır. CSRF genel `preValidation`'dan gelir. `app.ts`'e kayıt.
- [ ] **Adım 4: Koş, geçtiğini gör.** Aynı komut → PASS.
- [ ] **Adım 5: Denetim ekranı testi** (`auditModel.test.ts`). `report.export` etiketi "Rapor indirildi". Ayrıntı `{kind:'exitsPdf', rows:7}` → `['Çıkış planı PDF raporu · 7 kişi']`. Bilinmeyen `kind` → `[]`. Koş → FAIL.
- [ ] **Adım 6: Denetim ekranını güncelle.** Haritaya `'report.export'` ekle. Ayrıntıda `case 'report.export'`. Sözlüğe `'audit.action.report.export': 'Rapor indirildi'` ve `'audit.detail.report.exitsPdf': 'Çıkış planı PDF raporu · {n} kişi'`. Eylem süzgecinin seçenekleri haritadan geliyorsa başka iş yok; ayrı listeyse oraya da ekle. Koş → PASS.
- [ ] **Adım 7: CLAUDE.md'ye istisna satırı ekle.** Roller satırının sonuna şu cümleyi ekle: "İstisna (kullanıcı onayı 2026-12-22): `POST /api/audit/export` iki role açık; yalnız kendi denetim satırını yazar."
- [ ] **Adım 8: Commit:** `feat: rapor indirme denetim ucu (iki rol) ve denetim ekranında etiketi`

### Görev 2: Saf rapor modeli ve dosya adı

**Dosyalar:**
- Oluştur: `web/src/exits/report/model.ts`
- Değiştir: `web/src/exits/entitlements.ts`. `ruleLines(pay: ExitPayView): string[]` buraya taşınır; ekrandaki dört kural maddesinin metni aynen. `ExitsPage.tsx` bunu kullanır (davranış değişmez).
- Değiştir: `web/src/i18n/tr.ts` (`exits.report.*` anahtarları)
- Test: `web/src/exits/report/model.test.ts`, `web/src/exits/entitlements.test.ts` (ruleLines)

**Arayüzler:**
- Tüketir: `ExitView`, `ExitCard`, `ExitGroup` (`web/src/exits/model.ts`); `ExitPayView`, `PersonPay`, `PayRow` (`web/src/exits/entitlements.ts`).
- Üretir:

```ts
export interface ReportKpi { label: string; value: string; note: string | null }
export interface ReportTable { title: string; columns: { label: string; numeric: boolean }[]; rows: string[][]; total: string[] | null }
export interface ReportPerson {
  id: string; name: string; initials: string; title: string | null; unit: string; hospital: string | null; hasPhoto: boolean;
  annual: string; service: string | null; rights: { label: string; value: string; total: boolean }[]; missingReason: string | null;
  scenarios: string[];
}
export interface ExitReport {
  title: string; scope: string; meta: { label: string; value: string }[]; confidential: string;
  kpis: ReportKpi[];                 // tam 5, sırasıyla: kişi, yıllık tasarruf, ödenecek toplam, ilk yıl net fayda, geri dönüş
  sentence: string; warnings: string[];
  tables: ReportTable[];             // hastane (her zaman), senaryo (yalnız selected === null iken), departman
  groups: { department: string; summary: string; people: ReportPerson[] }[];
  rules: string[]; note: string; missing: string[];
  rowCount: number;                  // = view.count (denetim için)
}
export function buildExitReport(o: { view: ExitView; pay: ExitPayView | null; preparedBy: string; now: Date }): ExitReport;
export function reportFileName(view: ExitView, now: Date): string;
```

Sayılar ekrandaki biçimleyicilerle metne çevrilir. Üretici (Görev 3) yalnız düzen kurar, biçimlendirme yapmaz. Saat ve tarih `Europe/Istanbul`. `pay === null` (haklar yüklenemedi) iken üç hak kartı "—" ve uyarı `exits.pay.loadError` olur.

- [ ] **Adım 1: Testleri yaz** (`model.test.ts`). Fikstür: mevcut `entitlements.test.ts` / `model.test.ts` fikstürlerinden iki hastane, iki departman, üç kişi (biri hesaplanamayan).

```ts
it('hastane tablosu ekrandaki satırlarla ve toplamla aynı tutarları verir', ...); // rows[i][3] === fmt.money(pay.rows[i].annual!), total[7] === fmt.money(pay.total.total)
it('kartlar: kişi sayısı, yıllık tasarruf = total.annual; ödeme/net/geri dönüş hesaplananlar üzerinden ve "Hakları hesaplanan 2 / 3 kişi üzerinden" notu', ...);
it('sonuç cümlesi hesaplanan sayıyla: "Hakları hesaplanan 2 kişinin çıkışı için …"', ...);
it('tasarruf bilinmiyorsa kart "—" ve cümle "Tasarruf hesaplanamadı"; hiçbir hücrede "₺0,00" yok', ...);       // İnceleme odağı 2
it('hiç hesaplanamıyorsa (pay.params null) üç kart "—", uyarıda parametre yok metni, rapor üretilir', ...); // İnceleme odağı 1
it('pay null iken uyarı exits.pay.loadError, kişiler ve hastane tasarrufu yine var', ...);
it('senaryo tablosu yalnız bütün taslaklarda; tek senaryoda yok ve kişilerde senaryo listesi boş', ...);
it('departman tablosu: kişi, yıllık maliyet, ödenecek toplam (yalnız hesaplananlar); toplam satırı kartla aynı', ...);
it('kişi sırası ve grupları ekrandaki groups ile aynı; hesaplanamayanda missingReason dolu, rights boş', ...);
it('meta: çıkış tarihi pay.exitDate, hazırlanma saati İstanbul, hazırlayan preparedBy', ...);
it('rowCount === view.count', ...);
it('reportFileName: bütün taslaklar → cikis-plani-2026-12-22.pdf', ...);
it('reportFileName: "Şubat İşten Çıkış / Öneri" → cikis-plani-subat-isten-cikis-oneri-2026-12-22.pdf', ...); // İnceleme odağı 4
it('reportFileName: yalnız simgeden oluşan ad → cikis-plani-2026-12-22.pdf', ...);
```

`entitlements.test.ts` için: `ruleLines` ekrandaki dört maddeyi aynı sırayla verir; tavan yoksa "tanımsız"; `pay.params === null` → `[]`.

- [ ] **Adım 2: Koş → FAIL.** `pnpm vitest run web/src/exits` (modül yok).
- [ ] **Adım 3: `ruleLines`'ı taşı, `ExitsPage` onu kullansın; `buildExitReport` ve `reportFileName`'i yaz; sözlük anahtarlarını ekle.** Dosya adı sadeleştirmesi: `toLocaleLowerCase('tr')`, ardından ç→c ğ→g ı→i İ→i ö→o ş→s ü→u. `[^a-z0-9]+` → `-`, baştaki ve sondaki tire kırpılır, en fazla 60 karakter.
- [ ] **Adım 4: Koş → PASS.** Bütün web testleri: `pnpm vitest run web` → hepsi PASS (ekranın kural metni değişmedi).
- [ ] **Adım 5: Commit:** `feat: çıkış raporu modeli ve dosya adı; kural metinleri ortak`

### Görev 3: pdfmake belge tanımı, yazı tipleri ve fotoğraflar

**Dosyalar:**
- Oluştur: `web/src/exits/report/doc.ts`: `buildReportDoc(report: ExitReport, photos: ReadonlyMap<string, string>): TDocumentDefinitions` (saf).
- Oluştur: `web/src/exits/report/photos.ts`: `loadPhotos(people: { id: string; hasPhoto: boolean }[], o: { fetch: typeof fetch; resize: (b: Blob) => Promise<string>; onProgress: (done: number, total: number) => void; concurrency?: number }): Promise<Map<string, string>>`. Ayrıca tarayıcıda canvas ile çalışan `resizeToJpeg(blob, 192): Promise<string>`.
- Oluştur: `web/src/exits/report/render.ts`: `renderReportPdf(report, photos): Promise<Blob>`. pdfmake'i ve yazı tiplerini dinamik `import()` ile yükler, `addFonts` ile kaydeder, `createPdf(doc).getBlob()` çağırır. Saf değil, birim testi yok; e2e ile sınanır.
- Değiştir: `web/package.json`: `pdfmake@^0.3.16`, `@expo-google-fonts/archivo@^0.4.2` bağımlılık, `@types/pdfmake` geliştirme bağımlılığı.
- Test: `web/src/exits/report/doc.test.ts`, `web/src/exits/report/photos.test.ts`

**Arayüzler:**
- Tüketir: Görev 2'nin `ExitReport`'u.
- Üretir: `renderReportPdf(report: ExitReport, photos: ReadonlyMap<string, string>): Promise<Blob>`, `loadPhotos(...)`, `resizeToJpeg(...)`. Görev 4 bunları kullanır.

Düzen değerleri:
- A4 dikey, kenar 18 mm (51 pt).
- Yazı tipi ailesi `Archivo`: normal 400, bold 700. Yarı kalın için 600 ayrı aile `ArchivoSemi` olarak kaydedilir.
- Vurgu rengi uygulamanın bordo tonu. `web/src/styles` içindeki `--accent` değeri kopyalanır.
- Tablolar `headerRows: 1`, yatay ince çizgi düzeni, sayılar sağa yaslı.
- Kişi kartları 2 sütun, `unbreakable: true`.
- Üst bilgi (1. sayfa hariç): `title · scope` ve sağda `confidential`.
- Alt bilgi: solda hazırlanma tarihi ve saati, sağda `exits.report.page` ("Sayfa {n} / {total}").
- Bölümler `pageBreak: 'before'` ile: kapak sayfası, tablolar, kişiler, kurallar.

- [ ] **Adım 1: Testleri yaz.**

```ts
// doc.test.ts
it('A4 dikey, kenar 51 pt, varsayılan yazı tipi Archivo', ...);
it('her tablo headerRows 1 ve sütun sayısı başlıkla aynı; toplam satırı kalın', ...);
it('footer(2, 5) metni "Sayfa 2 / 5" içerir; header(1) boş, header(2) başlık ve "Gizli" içerir', ...);
it('fotoğrafı olan kişide image data URL, olmayanda ya da haritada yoksa baş harf rozeti (metin, görsel yok)', ...);
it('kişi kartları unbreakable', ...);
it('belge tanımında report dışında metin yok: bütün düğüm metinleri report alanlarından ya da tr.ts\'ten', ...); // JSON'da sabit Türkçe sözcük taraması
// photos.test.ts
it('yalnız hasPhoto olanlar istenir; en fazla 6 eşzamanlı istek', ...);
it('404 ya da ağ hatası: o kişi haritada yok, diğerleri var, hata fırlatılmaz', ...);            // İnceleme odağı 3
it('onProgress her tamamlanışta (done, total) ile çağrılır; son çağrı (n, n)', ...);
it('istek /api/people/{id}/photo adresine, credentials same-origin ile', ...);
```

- [ ] **Adım 2: Koş → FAIL.** `pnpm vitest run web/src/exits/report`
- [ ] **Adım 3: Bağımlılıkları kur** (`pnpm --filter @os/web add pdfmake@^0.3.16 @expo-google-fonts/archivo@^0.4.2 && pnpm --filter @os/web add -D @types/pdfmake`). `doc.ts` ve `photos.ts`'i yaz. `render.ts`'te yazı tipi URL'leri `@expo-google-fonts/archivo/<ağırlık>/Archivo_<ağırlık>.ttf?url` ile alınır; tam yollar paketin içinden okunup doğrulanır.
- [ ] **Adım 4: Koş → PASS.** Ardından `pnpm --filter @os/web build`: ana giriş paketinin boyutu öncekine göre en fazla %2 artar; pdfmake ayrı bir parçada çıkar. Önce ve sonra `ls -la web/dist/assets/index-*.js` ile karşılaştır.
- [ ] **Adım 5: Commit:** `feat: çıkış raporu PDF belge tanımı, yazı tipi ve fotoğraf yükleme`

### Görev 4: "PDF indir" düğmesi ve indirme akışı

**Dosyalar:**
- Oluştur: `web/src/exits/report/ExitReportButton.tsx`
- Değiştir: `web/src/pages/ExitsPage.tsx`. Düğme `page-head` içinde başlığın yanında, yalnız `view && view.scenarios.length > 0` iken. `pay` ve `view` geçirilir.
- Değiştir: `web/src/i18n/tr.ts` (`exits.report.button`, `exits.report.photos` "Fotoğraflar hazırlanıyor {done}/{total}", `exits.report.building` "PDF hazırlanıyor…", `exits.report.error`, `exits.report.auditError`)
- Değiştir: ilgili CSS (`exits.css`): başlık satırında düğme hizası, 375 px'te alt satıra iner.
- Test: e2e (Görev 5). Bileşenin akışı küçük bir saf durum makinesiyle (`reportFlow.ts`, birim testli) yazılır.

**Arayüzler:**
- Tüketir: `buildExitReport`, `reportFileName` (Görev 2); `loadPhotos`, `resizeToJpeg`, `renderReportPdf` (Görev 3); `POST /api/audit/export` (Görev 1); oturum `useMe()` → `user.displayName`.

Akış sırası:
1. Rapor modelini kur.
2. Fotoğrafları yükle (ilerleme metni).
3. `renderReportPdf` çağır.
4. `URL.createObjectURL` + geçici `<a download>` ile indir, `revokeObjectURL`.
5. Denetim ucunu çağır (`rows: report.rowCount`).

Ayrıntılar:
- Üretim sürerken düğme `disabled` ve `aria-busy="true"`, metni ilerlemeyi söyler (`aria-live="polite"` alanında).
- Üretim hatası: `exits.report.error`, düğme yeniden etkin olur. Denetim hatası: PDF inmiştir, düğmenin yanında küçük not `exits.report.auditError`.
- Hata ayrıntısı `console`'a yazılmaz, tutar içerebilir.

- [ ] **Adım 1: `reportFlow` testlerini yaz.** Durum geçişleri:
  - boşta → fotoğraf(i/n) → pdf → bitti;
  - üretim hatası → hata (yeniden denenebilir);
  - indirme tamam + denetim hatası → bitti ve uyarı;
  - üretim sürerken ikinci tıklama yok sayılır.
- [ ] **Adım 2: Koş → FAIL. Yaz. Koş → PASS.**
- [ ] **Adım 3: Düğmeyi ekrana bağla.** `pnpm typecheck && pnpm vitest run web` → PASS.
- [ ] **Adım 4: Commit:** `feat: Çıkışlar ekranına PDF indir düğmesi`

### Görev 5: Uçtan uca testler ve CSP

**Dosyalar:**
- Oluştur: `e2e/exits-pdf.spec.ts` (kalıp ve yardımcılar `e2e/exits.spec.ts`'ten)
- Değiştir: `e2e/csp.spec.ts`. Mevcut kalıpla `/cikislar`'da PDF indirilir; ihlal 0. Mevcut sayfa listesi değişmez, yalnız test eklenir.

- [ ] **Adım 1: Testleri yaz.**

```ts
test('yönetici: iki taslakla PDF iner; ad cikis-plani-<bugün>.pdf, %PDF ile başlar, > 20 kB; denetimde "Rapor indirildi"', ...);
test('tek senaryoya daraltınca dosya adında senaryonun sade adı', ...);
test('kullanıcı rolü de indirir; denetim satırının aktörü kullanıcı', ...);
test('kimse yokken düğme yok', ...);
test('üretim sürerken düğme meşgul ve ilerleme metni okunur; bitince yeniden etkin', ...);
test('indirilen PDF en az 3 sayfa (/Type /Page sayımı) ve 1 MB\'tan küçük (8 kişilik small tohum)', ...);
// csp.spec.ts (prod-dist)
test('üretim paketinde /cikislar PDF indirme: CSP ihlali 0, yakalanmamış hata 0, indirme gelir', ...); // İnceleme odağı 5
```

- [ ] **Adım 2: Koş.** `pnpm e2e e2e/exits-pdf.spec.ts e2e/csp.spec.ts` → PASS beklenir (düğme Görev 4'te geldi; bu görev sınar). Kırmızı görülürse en olası yer CSP testidir: neden `Ruling` olarak deftere yazılır, CSP gevşetilmeden düzeltilir; düzeltilemiyorsa kullanıcıya dönülür (güvenlik ayarı onun kararı).
- [ ] **Adım 3: Bütün e2e.** `pnpm e2e` → bütün projeler PASS. Webkit-768 hareket kipi bilinen dalgalanmasında tekrar koşu; yine de kayda geçir.
- [ ] **Adım 4: Commit:** `test: Çıkışlar PDF uçtan uca ve CSP`

### Görev 6: Gerçek veriyle görsel denetim, envanter, belgeler

**Dosyalar:**
- Değiştir: `docs/IMPLEMENTATION_STATUS.md`: özellik, istisna gerekçesi, doğrulama kanıtı, bilinen sınırlar.

- [ ] **Adım 1: Önce/sonra envanteri.** Çıkışlar ekranındaki öğeleri say: başlık, kapsam, özet rakamlar, iki kırılım, haklar bölümü (tarih, uyarılar, tablo, not, kurallar, eksikler), süzgeç, departman grupları, kartlar (rozet/fotoğraf, ad, unvan, birim, kadro, tutar, haklar, senaryo bağlantıları). `main` dalında ve bu dalda 1280 ve 375 genişlikte karşılaştır; yalnız düğme eklenmiş olmalı.
- [ ] **Adım 2: Gerçek tarayıcıda yürüyüş.** Geliştirme ortamında (5380, kullanıcının verisi; veriye yazılmaz):
  - yönetici ve kullanıcı rolüyle PDF indir;
  - PDF'in sayfalarını görüntüye çevir (`sips` ya da `qlmanage`), gözle denetle:
    - Türkçe harfler (ş ğ ı İ ç ö ü),
    - fotoğraflar ve rozetler,
    - tablo bölünmesi ve başlık tekrarı,
    - kapak rakamlarının ekranla aynı olması,
    - "Sayfa n / N".
  - Bulunan sorun önce testle yakalanır, sonra düzeltilir.
- [ ] **Adım 3: IMPLEMENTATION_STATUS'u güncelle, commit:** `docs: Çıkışlar PDF raporu durum notu`
