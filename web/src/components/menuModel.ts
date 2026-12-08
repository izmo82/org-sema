// Menü düğmesi klavye modeli (WAI-ARIA "menu button"): saf işlev, Menu.tsx kullanır.
export type MenuAction =
  | { type: 'none' }
  | { type: 'open'; index: number }
  | { type: 'focus'; index: number }
  | { type: 'close'; restore: boolean };

export function menuKey(s: { open: boolean; index: number; count: number }, key: string): MenuAction {
  if (s.count === 0) return { type: 'none' };
  if (!s.open) {
    if (key === 'Enter' || key === ' ' || key === 'ArrowDown') return { type: 'open', index: 0 };
    if (key === 'ArrowUp') return { type: 'open', index: s.count - 1 };
    return { type: 'none' };
  }
  switch (key) {
    case 'ArrowDown': return { type: 'focus', index: (s.index + 1) % s.count };
    case 'ArrowUp': return { type: 'focus', index: (s.index - 1 + s.count) % s.count };
    case 'Home': return { type: 'focus', index: 0 };
    case 'End': return { type: 'focus', index: s.count - 1 };
    case 'Escape': return { type: 'close', restore: true };
    case 'Tab': return { type: 'close', restore: false };
    default: return { type: 'none' };
  }
}

/**
 * Açılır kutuyu görüntü alanında tutan yatay kayma (px): sol kenar `margin`'in solundaysa sağa, sağ kenar
 * `viewport - margin`'in sağındaysa sola itilir. Kutu alandan genişse sol kenar hizalanır (başlangıç okunur kalır).
 */
export function clampShift(left: number, right: number, viewport: number, margin = 8): number {
  const width = right - left;
  if (width > viewport - 2 * margin || left < margin) return margin - left;
  if (right > viewport - margin) return viewport - margin - right;
  return 0;
}

/**
 * Sabit konumlu (kayan bir kutunun içinde kırpılmayan) açılır menünün sol üst köşesi (görüntü alanı pikseli): düğmenin
 * 4 px altında, `align` kenarı düğmeyle hizalı; altta yer yoksa üstte (`up`); ikisi de yetmezse ekranın altına yaslanır
 * (üst kenar `margin`'den yukarı çıkmaz). Yatayda `margin` payıyla görüntü alanında kalır.
 */
export function floatPlacement(
  button: { left: number; top: number; right: number; bottom: number },
  list: { w: number; h: number },
  viewport: { w: number; h: number },
  align: 'start' | 'end',
  margin = 8,
): { x: number; y: number; up: boolean } {
  const gap = 4;
  const rawX = align === 'end' ? button.right - list.w : button.left;
  const x = Math.max(margin, Math.min(rawX, viewport.w - margin - list.w));
  const below = button.bottom + gap;
  if (below + list.h <= viewport.h - margin) return { x, y: below, up: false };
  const above = button.top - gap - list.h;
  if (above >= margin) return { x, y: above, up: true };
  return { x, y: Math.max(margin, viewport.h - margin - list.h), up: false };
}

/**
 * Kaydırma olayı açık menünün düğmesini yerinden oynatır mı: belge (ya da hedefsiz olay) ve düğmeyi içeren kayan kutu
 * evet; düğmeyi içermeyen kutu (ör. telefonda gezinme rayının kendiliğinden kayması) hayır. `float` menü yalnız ilkinde
 * kapanır, diğerleri yalnız ilkinde yeniden konumlanır (Task 15b adım 0: ray kayarken açılan satır menüsü kapanıyordu).
 */
export function scrollMovesTrigger(target: unknown, button: unknown): boolean {
  if (target === null || typeof target !== 'object') return true;
  if ((target as { nodeType?: unknown }).nodeType === 9) return true;
  const c = (target as { contains?: (n: unknown) => boolean }).contains;
  return typeof c === 'function' ? c.call(target, button) : true;
}
