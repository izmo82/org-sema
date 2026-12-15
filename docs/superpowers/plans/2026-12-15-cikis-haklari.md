# Çıkış hakları Implementation Plan

> Uygulama: satır içi (executing-plans), sonda tek bağımsız gözden geçirme.

**Goal:** /cikislar'da kıdem, ihbar ve izin ücreti; ayrı maliyet–fayda tablosu; kurallar yıl başına doğrulanabilir parametre.

**Spec:** docs/superpowers/specs/2026-12-15-cikis-haklari-design.md

## Global Constraints
- Para kuruş tamsayı; gösterim fmt.money. Metin yalnız web/src/i18n/tr.ts.
- Yazma ucu: oturum + admin + CSRF + Zod + denetim kaydı; `x-params-revision` ile 409.
- Tutar log/URL/hata/localStorage'a yazılmaz; çıkış tarihi URL'ye yazılmaz.
- Mevcut /cikislar öğeleri (sayı, yıllık maliyet, taslak sayısı, hastane ve senaryo dökümü, süzgeç, kartlar, bağlantılar) kalır.

## Review Focus
- Giriş tarihi yok / çıkıştan sonra → kişi "hesaplanamadı", toplamlar yanlış görünmez.
- Tam yıl sınırları (yıldönümü günü, 29 Şubat), 6/18/36 ay ve 1/6/15 yıl basamakları.
- Tavan dönemi seçimi (30 Haziran / 1 Temmuz), tavanın aylık brütten küçük olduğu durum.
- O yıl için parametre yok; parametre doğrulanmamış uyarısı.
- Eski yedek geri yüklenince exit_params silinmez.

### Task 1: Hesap motoru — packages/cost/src/exitPay.ts (+ exitParams şeması)
- `ExitParams` tipi + `exitParamsSchema` (Zod): year, severanceDaysPerYear, severanceMinYears, severanceCeilings[{from,amount}],
  noticeTiers[{minMonths,weeks}], leaveTiers[{minYears,days}], unusedLeaveYears, verified, sourceNote.
- `serviceSpan(start, end)` → { years, remDays, months } | null; `ceilingAt(params, date)`;
  `exitEntitlements({ grossMonthly, startDate, exitDate }, params)` → { severance, notice, leave, total, years, months,
  noticeWeeks, leaveDays } | { error }.
- Testler: exitPay.test.ts (sınırlar, tavan, oranlı gün, 0 yıl, şema hataları).

### Task 2: Sunucu — migration 018, repo, route, seed, yedek
- `exit_params(year pk, params jsonb, revision, updated_by, updated_at)`; 2026 satırı.
- GET /api/exit-params (requireUser), PUT /api/exit-params/:year (requireAdmin, CSRF, Zod, sürüm, denetim `exitParams.update`).
- Seed SEED_EXIT_PARAMS_2026; backup: tablo yedekte yoksa silinmez.
- Testler: tests/admin-api.test.ts benzeri uç testleri, db/backup testi.

### Task 3: Yönetim ekranı — /yonetim/cikis-haklari
- web/src/admin/exitParamsForm.ts (saf, testli) + pages/admin/ExitParamsPage.tsx; ray girişi; denetim etiketi; tr.ts.

### Task 4: Çıkışlar ekranı
- web/src/exits/entitlements.ts (saf, testli): kişi başına brüt ücret + haklar, özet satırı.
- ExitsPage: çıkış tarihi, uyarı bandı, maliyet–fayda tablosu, yasal haklar kutusu, kart satırları.

### Task 5: Doğrulama
- Birim + tip + ilgili e2e (exits, a11y, tablet-fit) + yeni e2e; sentetik veriyle tarayıcı yürüyüşü (768/375 dahil);
  docs/IMPLEMENTATION_STATUS.md, DESIGN.md.
