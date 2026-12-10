# Senaryoda "Maliyeti sıfırla" Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Açık senaryoda kişiye "Maliyeti sıfırla" (çıkış) işareti; toplamlar onu 0 sayar, Hastane özeti "Sıfırlanan maliyet" satırı gösterir, onayda kişi canlıda çıkar.

**Architecture:** Yeni işlem `setCostZero` domain'de `Person.costZeroed` bayrağını değiştirir; maliyet hesabı (`costPeople`) bayraklı kişiye sıfır maliyet verir ve düşen tutarı ayrı bir haritada verir; `summarize` hastane başına sıfırlananı `effortSplit` ile toplar. Onayda sunucu son durumdaki bayraklı kişilere `removePerson` uygular.

**Tech Stack:** TypeScript, Zod 4, Fastify 5, React 19, Vitest, Playwright, PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-12-10-maliyet-sifirla-design.md`

## Global Constraints
- Sıfır gerileme: mevcut her işlev, ekran, menü girişi erişilebilir kalır; eski testler değişmez (değişirse nedeni IMPLEMENTATION_STATUS'a).
- Arayüz yalnız Türkçe; metin `web/src/i18n/tr.ts`'ten.
- Para kuruş tamsayı; maaş/maliyet log/URL/hata/storage'a yazılmaz.
- `user` her şeyi görür, hiçbir şey yazamaz; yazma uçları oturum + admin + CSRF + Zod + denetim.
- Senaryo değişikliği canlıya yalnız onayda, tek transaction'da.
- Ölçü: kutunun etiketi "Maliyeti sıfırla", rozet "Çıkış (senaryo)", özet satırı "Sıfırlanan maliyet".

## Review Focus
1. Bayraklı kişi sonra `removePerson` ile çıkarılırsa ya da bayrak kaldırılırsa sıfırlanan tutar çift sayılmaz / kalmaz.
2. Bayraklı kişi başka hastaneye taşınır ya da eforu değişirse sıfırlanan satırı yeni bölüşümü izler.
3. Eski senaryo işlem kayıtları (bayrak yok) aynen yüklenir; `costZeroed` olmayan kişiler eskisi gibi.
4. Onay: bayraklı kişi yönetici/birim başıysa bağlar `removePerson` kuralıyla düzelir; denetim kaydı var.
5. Kullanıcı rolü kutuyu değiştiremez (arayüz + sunucu 403).

---

### Task 1: Domain + sunucu
**Files:** `packages/domain/src/{types.ts,ops.ts,costs.ts,rollup.ts,diff.ts,validate.ts}` (+ testleri), `server/src/repo/scenarios.ts` ve onay yolu, `server/src/excel/validate.ts` (işlem türü listesi varsa), `web/src/scenario/model.ts` (işlem türü switch'i derlensin diye en az geçiş).
**Interfaces (produces):**
- `Op` birliğine `{ kind: 'setCostZero'; personId: Id; on: boolean }`; Zod şeması `types.ts:154` yanında.
- `Person.costZeroed?: boolean` (yoksa false).
- `applyOps`: kişi yok → `notFound`; aktif değil → `inactive`; bayrağı ayarlar.
- `costPeople(s, p, raise)` bayraklı kişi için bütün alanları 0 `AnnualCost` döndürür; yeni `zeroedCosts(s, p, raise): CostMap` bayraklı kişilerin özgün maliyeti.
- `summarize(s, costs, zeroed?)` → `Summary`'e `zeroedByHospital: Map<Id, number>` ve `zeroedTotal: number` (yoksa 0) — mevcut alanlar değişmez.
- `diff` ya da değişiklik listesi modeli: `costZeroOn` / `costZeroOff` girdisi.
- `finalizeForApproval(state): OrgState` — bayraklı kişilere `removePerson` uygular, bayrakları temizler; sunucu onayı canlıya yazmadan önce bunu kullanır.
- [ ] Testler önce: işlem uygulama, maliyet 0 + zeroed haritası, summarize hastane bölüşümü (efor %60/%40 → 60/40), bayrak kaldırma, taşınan kişide bölüşüm, eski op kayıtları, finalizeForApproval (yönetici bağı), sunucu: admin işlem ekler 200, user 403, onay sonrası canlıda kişi aktif değil + denetim.
- [ ] Uygula, `pnpm test` + `pnpm typecheck`, commit `feat(senaryo): maliyeti sıfırla işlemi`.

### Task 2: Arayüz
**Files:** `web/src/pages/HospitalSummaryPage.tsx` (+ ilgili `web/src/summary/*`), `web/src/pages/HospitalsPage.tsx` / `web/src/hospitals/*` kartları, değişiklik listesi bileşeni, `web/src/i18n/tr.ts`.
- Hastane özeti tablosunda kişi satırında "Maliyeti sıfırla" onay kutusu (yalnız yönetici + açık senaryo), işaretliyken "Çıkış (senaryo)" rozeti, kişi maliyet hücresi 0 ve özgün tutar "sıfırlandı" notuyla (yalnız ekran okuyucu + görünür kısa not).
- Matrisin altında "Sıfırlanan maliyet" satırı (hastane başına + toplam); sıfırlanan yoksa satır gösterilmez.
- Hastane kadroları kartında aynı kutu ve rozet; kart maliyeti 0.
- Değişiklik listesinde "{ad}: maliyet sıfırlandı (çıkış)".
- Kullanıcı rolü: rozet var, kutu yok. Canlı: kutu yok.
- [ ] Model testleri önce (satır/özet modeli), sonra bileşenler; `pnpm vitest run web`, typecheck, build; commit `feat(senaryo): maliyeti sıfırla kutusu ve sıfırlanan maliyet satırı`.

### Task 3: Uçtan uca, envanter, belge
- `e2e/cost-zero.spec.ts` CORE'a: yönetici senaryoda kutuyu işaretler → özet satırı ve toplam değişir → kartta rozet → onay → canlıda kişi yok; kullanıcı kutuyu görmez.
- Önce/sonra işlev envanteri (Hastane özeti, Hastane kadroları, Senaryolar, Şema, Liste) IMPLEMENTATION_STATUS'a; e2e sayıları.
- Commit `test(senaryo): maliyeti sıfırla uçtan uca ve envanter`.
