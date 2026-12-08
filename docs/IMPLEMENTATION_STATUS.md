# Uygulama Durumu

Neyin yapıldığı, nasıl doğrulandığı ve neyin doğrulanmadığı. Her görev kendi bölümünü ekler.

## Organizasyon şeması: kare hızı (Task 10, 2026-12-08)

Hedef: 200 kişilik yapıda kaydırma ve yakınlaştırma sırasında ortalama ≥55 fps.

Yöntem: `tests/perf/chart-fps.ts` (vitest'e dahil değil, elle çalıştırılır). Playwright 1.65.2 ile Chromium'da (başsız) `/sema`
1280×800 açılır. `requestAnimationFrame` ile kare aralıkları örneklenir. Bu sırada betikli sürükleme ve tekerlek yakınlaştırması yapılır.
Ortalama fps = 1000 / ortalama kare aralığı. Ölçüm sırasında aynı anda çizilen en çok düğüm ve çizgi sayısı da kaydedilir.
Görünüm dışı düğümler çizilmez (culling). Maaş/maliyet değeri yazdırılmaz.

```
NODE_ENV=development pnpm db:seed --force      # büyük tohum: 8 departman, 23 birim, 200 aktif kişi
NODE_ENV=development pnpm dev:api & pnpm dev:web
node tests/perf/chart-fps.ts http://localhost:5380
CHART_FPS_CPU=4 node tests/perf/chart-fps.ts    # Chrome CPU yavaşlatma ×4 (orta sınıf dizüstü yaklaşımı)
```

Sonuçlar (Apple M5 Max, Vite geliştirme sunucusu, 1280×800, 2026-12-08; düzeltme turu 3 sonrası yeniden ölçüldü: yönlü ayrıntı geçişi ve histerezis, yakınlaşırken birime 0,45, kişiye 0,85 ölçekte geçilir):

| Senaryo | ort. fps | p95 kare | >33 ms kare | ort. fps (CPU ×4) | >33 ms kare (CPU ×4) | en çok düğüm / çizgi |
|---|---|---|---|---|---|---|
| Kaydırma, genel bakış (departmanlar) | 59,8 | 16,7 ms | 1 | 60 | 0 | 9 / 8 |
| Tekerlek yakınlaştırma, departman → birim → kişi → geri | 59,6 | 16,8 ms | 1 | 57,6 | 4 | 58 / 64 |
| Kaydırma, kişi ayrıntısı (ölçek ≈0,79) | 60 | 16,8 ms | 0 | 60 | 0 | 39 / 44 |
| Tekerlek yakınlaştırma, kişi ayrıntısından (birim eşiğini geçer) | 60 | 16,7 ms | 0 | 59,5 | 1 | 25 / 13 |

Tüm senaryolar hedefin (≥55 fps) üstünde. Şemadaki toplam düğüm sayısı 232; aynı anda en çok 58 düğüm çizildi. Kesikli (matris) bağlar artık yalnız uçlarından biri üzerine gelinmiş, odaklanmış ya da seçiliyken çizildiği için çizgi sayıları ilk ölçümden biraz düşük.

Sınırlar:
- Ölçüm geliştirme derlemesinde ve başsız Chromium'da yapıldı. Üretim derlemesi daha hızlı olmalı. Gerçek GPU/ekran yenileme hızı ve Safari/Firefox ölçülmedi.
- Dokunmatik (iki parmakla yakınlaştırma) kare hızı ölçülmedi. Yalnız fare tekerleği ve sürükleme ölçüldü.
