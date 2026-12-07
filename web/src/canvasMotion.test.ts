import { describe, expect, it } from 'vitest';
import { LIFT_SCALE, TILT_FULL_SPEED, TILT_MAX_DEG, liftScale, tiltFromVelocity } from './canvasMotion.ts';

describe('sürüklenen düğümün eğimi (işaretçi hızından)', () => {
  it('hızla orantılı, işaret korunur', () => {
    expect(tiltFromVelocity(TILT_FULL_SPEED / 2, false)).toBeCloseTo(TILT_MAX_DEG / 2);
    expect(tiltFromVelocity(-TILT_FULL_SPEED / 2, false)).toBeCloseTo(-TILT_MAX_DEG / 2);
    expect(tiltFromVelocity(0, false)).toBe(0);
  });
  it('±3° ile sınırlı', () => {
    expect(tiltFromVelocity(50_000, false)).toBe(TILT_MAX_DEG);
    expect(tiltFromVelocity(-50_000, false)).toBe(-TILT_MAX_DEG);
    expect(TILT_MAX_DEG).toBe(3);
  });
  it('azaltılmış harekette ve geçersiz hızda eğim yok', () => {
    expect(tiltFromVelocity(900, true)).toBe(0);
    expect(tiltFromVelocity(Number.NaN, false)).toBe(0);
    expect(tiltFromVelocity(Number.POSITIVE_INFINITY, false)).toBe(0);
  });
});

describe('kaldırma ölçeği', () => {
  it('1,03; azaltılmış harekette 1', () => {
    expect(LIFT_SCALE).toBe(1.03);
    expect(liftScale(false)).toBe(1.03);
    expect(liftScale(true)).toBe(1);
  });
});
