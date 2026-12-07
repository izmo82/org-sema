import { describe, expect, it } from 'vitest';
import { computePosition } from './HoverCard.tsx';

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const vp = { width: 1000, height: 800 };
const card = { width: 300, height: 200 };

describe('HoverCard konumu', () => {
  it('yer varsa tercih edilen tarafta, ortalı', () => {
    expect(computePosition(rect(400, 100, 200, 40), card, vp, 'bottom')).toEqual({ top: 148, left: 350, placement: 'bottom' });
  });
  it('altta yer yoksa üste çevrilir', () => {
    expect(computePosition(rect(400, 700, 200, 40), card, vp, 'bottom')).toMatchObject({ top: 492, placement: 'top' });
  });
  it('sağda yer yoksa sola çevrilir', () => {
    expect(computePosition(rect(850, 300, 100, 40), card, vp, 'right')).toMatchObject({ left: 542, placement: 'left' });
  });
  it('çapraz eksende ekrana sıkıştırılır', () => {
    expect(computePosition(rect(0, 100, 40, 40), card, vp, 'bottom').left).toBe(8);
    expect(computePosition(rect(960, 100, 40, 40), card, vp, 'bottom').left).toBe(692);
  });
  it('iki taraf da sığmazsa tercih korunur ve sıkıştırılır', () => {
    const p = computePosition(rect(400, 300, 200, 40), { width: 300, height: 600 }, vp, 'bottom');
    expect(p.placement).toBe('bottom');
    expect(p.top).toBe(192);
  });
});
