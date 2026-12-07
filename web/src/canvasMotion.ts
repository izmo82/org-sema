// Tuval etkileşimi sabitleri ve saf eşlemeler (Task 10/11 kullanır). CSS karşılıkları tokens.css'te
// (--lift-scale, --tilt-max); sözleşme docs/DESIGN.md "Tuval etkileşim durumları".

/** Sürüklenen düğüm ölçeği (CSS --lift-scale). */
export const LIFT_SCALE = 1.03;
/** En büyük eğim, derece (CSS --tilt-max). */
export const TILT_MAX_DEG = 3;
/** Bu yatay hızda (px/s) eğim en büyük değere ulaşır. */
export const TILT_FULL_SPEED = 1200;

/** İşaretçinin yatay hızından düğüm eğimi (derece), ±TILT_MAX_DEG ile sınırlı; azaltılmış harekette 0. */
export function tiltFromVelocity(vxPxPerSec: number, reducedMotion: boolean): number {
  if (reducedMotion || !Number.isFinite(vxPxPerSec) || vxPxPerSec === 0) return 0;
  const deg = (vxPxPerSec / TILT_FULL_SPEED) * TILT_MAX_DEG;
  return Math.max(-TILT_MAX_DEG, Math.min(TILT_MAX_DEG, deg));
}

/** Kaldırma ölçeği; azaltılmış harekette büyüme yok. */
export function liftScale(reducedMotion: boolean): number {
  return reducedMotion ? 1 : LIFT_SCALE;
}
