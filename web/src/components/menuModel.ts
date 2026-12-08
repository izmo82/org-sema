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
