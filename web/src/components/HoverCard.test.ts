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
  it('yan tarafların ikisi de sığmazsa (dar ekran) bağlı öğeyi örtmemek için alta, o da olmazsa üste geçer', () => {
    const phone = { width: 375, height: 800 };
    const c = { width: 359, height: 300 };
    const below = computePosition(rect(80, 100, 216, 64), c, phone, 'right');
    expect(below.placement).toBe('bottom');
    expect(below.top).toBe(172);
    const above = computePosition(rect(80, 600, 216, 64), c, phone, 'right');
    expect(above.placement).toBe('top');
    expect(above.top + c.height).toBeLessThanOrEqual(600);
    // hiçbiri tam sığmazsa daha geniş dikey taraf seçilir (yan taraf seçilip kartın üstüne binmez)
    const tall = computePosition(rect(80, 500, 216, 64), { width: 359, height: 560 }, phone, 'right');
    expect(tall.placement).toBe('top');
  });
  it('dar ekranda kart hiçbir tarafa tam sığmazsa yüksekliği o tarafın alanına kısılır, bağlı öğeyi örtmez (içerik kayar)', () => {
    const phone = { width: 375, height: 576 };
    const c = { width: 359, height: 450 };
    const a = rect(40, 60, 295, 104);
    const p = computePosition(a, c, phone, 'right');
    expect(p.placement).toBe('bottom');
    expect(p.top).toBe(a.bottom + 8);
    expect(p.maxHeight).toBe(phone.height - 8 - (a.bottom + 8));
    const up = computePosition(rect(40, 400, 295, 104), c, phone, 'right');
    expect(up.placement).toBe('top');
    expect(up.top + up.maxHeight!).toBeLessThanOrEqual(400 - 8);
    expect(up.top).toBeGreaterThanOrEqual(8);
    // sığıyorsa kısılmaz
    expect(computePosition(a, { width: 359, height: 200 }, phone, 'right').maxHeight).toBeUndefined();
  });
});
