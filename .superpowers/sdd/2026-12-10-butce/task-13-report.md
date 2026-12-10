# Task 13 raporu (e2e + belge)

Durum: DONE_WITH_CONCERNS.

- Yeni: `e2e/budget.spec.ts` (7 test), `e2e/support/budget.ts`. Değişen: `e2e/playwright.config.ts` (CORE), `e2e/title.spec.ts` (/butce), `e2e/a11y.spec.ts` (LIVE), `docs/IMPLEMENTATION_STATUS.md` (yeni bölüm).
- `pnpm test`: 98 dosya, 1467/1467. `pnpm typecheck`: temiz.
- Tam `pnpm e2e` (ilk koşu): 443 geçti / 149 atlandı / 4 başarısız. Proje başına geçti/atlandı/başarısız: chromium-1280 94/12/2, chromium-768-touch 86/4/0, chromium-375-touch 82/18/0, webkit-1280 80/14/1, webkit-768-touch 83/6/1, firefox-1280 0/95/0, reduced-motion 15/0/0, prod-dist 3/0/0.
- Başarısızlar: 3 yeni spec (kalem paneli sekme çubuğunu kapatıyordu; test düzeltildi, uygulama hatası yok) + `move-dialog.spec.ts:101` webkit-768-touch (eski, bilinen dalgalanma). Yeniden koşuda hepsi geçti; budget.spec 7 test x chromium 1280/768/375 + webkit 1280/768 yeşil, firefox atlandı.
- Uygulama hatası bulunmadı; `fix(butce)` commiti yok.
- Endişeler: (1) 5380 dev Vite çalışırken e2e web sunucusu kilitten başlamaz; elle `--bypass-lock` + `E2E_REUSE=1` kullanıldı (kalıcı öneri: config'e `--bypass-lock`). (2) Test içinde `authFile('user')` CSRF 403 verir; spec `page.request` ile dev-login yapar. (3) Firefox atlandı. (4) Commit ortak yazarı sistem yönergesine göre Sonnet 5.5 satırıdır (brifte Opus 5.5 yazıyordu).
- Temizlik: 5390 Vite durduruldu, `org_sema_e2e` silindi; 4380/5380'e dokunulmadı.
