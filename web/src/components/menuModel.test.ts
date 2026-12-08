import { describe, expect, it } from 'vitest';
import { clampShift, menuKey } from './menuModel.ts';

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
