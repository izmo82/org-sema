import { calcGeneratorDuration, spring } from 'motion';
import { describe, expect, it } from 'vitest';
import { springs } from '../motion.ts';
import { COUNT_TRANSITION, countFrame } from './CountUp.tsx';

/** Yay üreticisinin durduğu an (ms) ve son değeri. */
const settle = (keyframes: [number, number], opts: object) => {
  const gen = spring({ keyframes, ...opts });
  const ms = calcGeneratorDuration(gen);
  return { ms, end: gen.next(ms).value as number };
};

describe('CountUp (Task 13 fix round 1, D2: kuyruk)', () => {
  it('ilerleme 0 → başlangıç, 1 → hedef; ara kareler tamsayı kuruş', () => {
    expect(countFrame(5_017_415_037, 4_200_000_011, 0)).toBe(5_017_415_037);
    expect(countFrame(5_017_415_037, 4_200_000_011, 1)).toBe(4_200_000_011);
    const mid = countFrame(5_017_415_037, 4_200_000_011, 0.37);
    expect(Number.isSafeInteger(mid)).toBe(true);
    expect(mid).toBeLessThan(5_017_415_037);
    expect(mid).toBeGreaterThan(4_200_000_011);
  });

  it('ilerleme aşma yapmaz: ara değer hiçbir karede hedefi geçmez', () => {
    const gen = spring({ keyframes: [0, 1], ...COUNT_TRANSITION });
    for (let ms = 0; ms <= 1200; ms += 8) expect(gen.next(ms).value as number).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('süre tutarın büyüklüğünden bağımsız ve ~700 ms (DESIGN): ilerleme yayı 0 → 1', () => {
    const { ms, end } = settle([0, 1], COUNT_TRANSITION);
    expect(ms).toBeGreaterThanOrEqual(550);
    expect(ms).toBeLessThanOrEqual(800);
    expect(Math.abs(end - 1)).toBeLessThanOrEqual(0.001);
  });

  it('eski yöntem (ham kuruşu yaylamak) milyonlarca liralık farkta 1,5 sn’yi aşıyordu', () => {
    const { ms } = settle([0, 120_000_000_00], { ...springs.count, restDelta: 0.5 });
    expect(ms).toBeGreaterThan(1500);
  });
});
