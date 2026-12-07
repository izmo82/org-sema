// Hareket tokenlarının Motion karşılıkları. CSS'teki --spring-snappy / --spring-gentle ile aynı sabitler
// (tokens.css'teki linear() eğrileri bu yayların örneklenmesidir; bkz. docs/DESIGN.md).
import { useReducedMotion, type Transition } from 'motion/react';

export const springs = {
  /** Açılır pencere, seçim, küçük durum değişimi: 420 ms, %0,25 aşma. */
  snappy: { type: 'spring', stiffness: 520, damping: 40, mass: 1 },
  /** Yeniden düzen (FLIP), bırakınca oturma: 660 ms, %2,9 aşma. */
  gentle: { type: 'spring', stiffness: 180, damping: 20, mass: 1 },
  /**
   * Sayaç (CountUp): gentle ile aynı sertlik, kritik sönüm (c = 2·√k ≈ 26,8 → 27): aşma yok. Bir tutar hedefini
   * geçip geri dönmemeli (ekranda bir an olmayan bir maliyet görünmesin). ~700 ms.
   */
  count: { type: 'spring', stiffness: 180, damping: 27, mass: 1 },
} as const satisfies Record<string, Transition>;

/** Azaltılmış harekette yaylar yerine ≤120 ms düz geçiş (anlık değil: konum değişimi yine okunur). */
export const reducedTransition = { type: 'tween', duration: 0.12, ease: 'easeOut' } as const satisfies Transition;

export type SpringName = keyof typeof springs;

/** Kullanıcının hareket tercihine göre geçiş. */
export function useSpring(name: SpringName): Transition {
  const reduce = useReducedMotion();
  return reduce ? reducedTransition : springs[name];
}

/** React dışı kullanım (ör. olay işleyicisinde): anlık tercih. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
