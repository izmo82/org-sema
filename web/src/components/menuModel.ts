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
