// Yazma denetimleri listesi (roles.spec.ts ve inventory.spec.ts ortak; Task 17 fix round 1 Z1): kullanıcı rolünde bu
// adlardan hiçbiri ekranda görünmemeli. Yeni bir yazma girişi eklenince buraya da eklenir; varsayılan `pnpm e2e`
// (roles.spec.ts) kullanıcıya sızan girişi yakalar.
import type { Page } from '@playwright/test';

export const WRITE = /^(Yeni senaryo|Kişi ekle|Birim ekle|Taşı…|Onayla|Arşivle|Düzenle|Hastane ekle|İşe giriş|Kaydet|Kullanıcı ekle|Dosya seç|Geri al.*|Başka hastaneye taşı…|Eforu düzenle…|Fotoğraf.*|Ayrılış.*|Yeni kişi \(işe giriş\))$/;

/** Ekranda görünen (boyutu olan, gizli olmayan) düğmelerden yazma denetimi olanların adları. */
export async function visibleWriteControls(page: Page): Promise<string[]> {
  const names = await page.getByRole('button').evaluateAll((els) => els
    .filter((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; })
    .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()));
  return names.filter((n) => WRITE.test(n));
}
