# SDLC

## Dallanma
- `main` korumalıdır; doğrudan push yok.
- Her değişiklik kısa ömürlü dalda, PR ile girer. CI (typecheck, test, audit, semgrep, gitleaks) yeşil olmadan birleştirilmez.
- Commit mesajı: `tür: özet` (feat, fix, chore, docs, test).

## Tanım-bitti ölçütü
- Testler geçer; eski testler değiştirilmeden. Değişiklik gerekiyorsa nedeni PR'da yazılır.
- `pnpm typecheck` hatasız.
- Semgrep ve gitleaks temiz.
- `pnpm audit --audit-level high` temiz.
- Etkilenen ekranların işlev envanteri çıkarılır ve yeni ekranda tek tek doğrulanır; eksik varsa iş bitmemiştir.
- Maaş/maliyet değeri log, URL, hata mesajı ya da istemci depolamasına sızmaz.

## Sürüm notu
- Kullanıcıya görünen her değişiklik `docs/SURUM_NOTLARI.md` altına tarih ve tek satır özetle eklenir.
- Veri modelini ya da güvenliği etkileyen değişiklik ilgili ADR'ye (`docs/DECISIONS.md`) bağlanır.
