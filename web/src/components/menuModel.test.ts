import { describe, expect, it } from 'vitest';
import { clampShift, floatPlacement, menuKey } from './menuModel.ts';

describe('menü düğmesi klavye modeli (WAI-ARIA menu button)', () => {
  it('düğmede Enter, Boşluk ve Aşağı ilk öğeyi; Yukarı son öğeyi açar', () => {
    expect(menuKey({ open: false, index: -1, count: 5 }, 'Enter')).toEqual({ type: 'open', index: 0 });
    expect(menuKey({ open: false, index: -1, count: 5 }, ' ')).toEqual({ type: 'open', index: 0 });
    expect(menuKey({ open: false, index: -1, count: 5 }, 'ArrowDown')).toEqual({ type: 'open', index: 0 });
    expect(menuKey({ open: false, index: -1, count: 5 }, 'ArrowUp')).toEqual({ type: 'open', index: 4 });
    expect(menuKey({ open: false, index: -1, count: 5 }, 'a')).toEqual({ type: 'none' });
  });
  it('açıkken oklar sarmalı gezer, Home/End uçlara gider', () => {
    expect(menuKey({ open: true, index: 0, count: 3 }, 'ArrowDown')).toEqual({ type: 'focus', index: 1 });
    expect(menuKey({ open: true, index: 2, count: 3 }, 'ArrowDown')).toEqual({ type: 'focus', index: 0 });
    expect(menuKey({ open: true, index: 0, count: 3 }, 'ArrowUp')).toEqual({ type: 'focus', index: 2 });
    expect(menuKey({ open: true, index: 1, count: 3 }, 'Home')).toEqual({ type: 'focus', index: 0 });
    expect(menuKey({ open: true, index: 1, count: 3 }, 'End')).toEqual({ type: 'focus', index: 2 });
  });
  it('Esc kapatır ve odağı düğmeye döndürür; Tab kapatır, odak doğal sırada ilerler', () => {
    expect(menuKey({ open: true, index: 1, count: 3 }, 'Escape')).toEqual({ type: 'close', restore: true });
    expect(menuKey({ open: true, index: 1, count: 3 }, 'Tab')).toEqual({ type: 'close', restore: false });
  });
  it('boş menü açılmaz', () => {
    expect(menuKey({ open: false, index: -1, count: 0 }, 'Enter')).toEqual({ type: 'none' });
  });
});

describe('clampShift (açılır kutu görüntü alanında kalır)', () => {
  it('alan içindeyse kaymaz', () => {
    expect(clampShift(20, 220, 375)).toBe(0);
  });
  it('soldan taşan kutu sağa itilir (telefonda sağa hizalı menü)', () => {
    expect(clampShift(-120, 80, 375)).toBe(128);
  });
  it('sağdan taşan kutu sola itilir', () => {
    expect(clampShift(300, 500, 375)).toBe(-133);
  });
  it('alandan geniş kutu sol kenara hizalanır', () => {
    expect(clampShift(-50, 450, 375)).toBe(58);
    expect(clampShift(40, 540, 375)).toBe(-32);
  });
});

describe('floatPlacement (Task 13: kayan sütun içindeki menü, sabit konum)', () => {
  const vp = { w: 1280, h: 800 };
  it('düğmenin altında; sona hizalı menü sağ kenarı düğmeyle hizalar', () => {
    const b = { left: 900, top: 300, right: 928, bottom: 328 };
    expect(floatPlacement(b, { w: 200, h: 100 }, vp, 'end')).toEqual({ x: 728, y: 332, up: false });
    expect(floatPlacement(b, { w: 200, h: 100 }, vp, 'start')).toEqual({ x: 900, y: 332, up: false });
  });
  it('altta yer yoksa üste açılır; üstte de yoksa ekranın içinde kalır', () => {
    const b = { left: 900, top: 740, right: 928, bottom: 768 };
    expect(floatPlacement(b, { w: 200, h: 100 }, vp, 'end')).toEqual({ x: 728, y: 636, up: true });
    expect(floatPlacement({ left: 10, top: 60, right: 38, bottom: 88 }, { w: 200, h: 760 }, vp, 'start').y).toBe(32);
  });
  it('yatayda görüntü alanında kalır (8 px pay)', () => {
    expect(floatPlacement({ left: 4, top: 100, right: 32, bottom: 128 }, { w: 200, h: 100 }, vp, 'end').x).toBe(8);
    expect(floatPlacement({ left: 1250, top: 100, right: 1278, bottom: 128 }, { w: 200, h: 100 }, vp, 'start').x).toBe(1072);
  });
});

describe('scrollMovesTrigger (Task 15b: ilgisiz kutunun kayması menüyü kapatmaz)', () => {
  const button = { id: 'düğme' };
  const ancestor = { contains: (n: unknown) => n === button };
  const sibling = { contains: () => false };
  it('belge ya da düğmeyi içeren kutu kayarsa düğme yer değiştirir', async () => {
    const { scrollMovesTrigger } = await import('./menuModel.ts');
    expect(scrollMovesTrigger({ nodeType: 9 }, button)).toBe(true);
    expect(scrollMovesTrigger(null, button)).toBe(true);
    expect(scrollMovesTrigger(ancestor, button)).toBe(true);
  });
  it('düğmeyi içermeyen kutu (ör. telefonda rayın kendiliğinden kayması) menüyü etkilemez', async () => {
    const { scrollMovesTrigger } = await import('./menuModel.ts');
    expect(scrollMovesTrigger(sibling, button)).toBe(false);
  });
});
