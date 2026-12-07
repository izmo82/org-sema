import { describe, expect, it } from 'vitest';
import { ariaSort, nextSort } from './sort.ts';

describe('tablo sıralaması', () => {
  it('yeni sütun artan başlar; aynı sütun artan → azalan → artan', () => {
    expect(nextSort(null, 'ad')).toEqual({ key: 'ad', dir: 'asc' });
    expect(nextSort({ key: 'ad', dir: 'asc' }, 'ad')).toEqual({ key: 'ad', dir: 'desc' });
    expect(nextSort({ key: 'ad', dir: 'desc' }, 'ad')).toEqual({ key: 'ad', dir: 'asc' });
    expect(nextSort({ key: 'ad', dir: 'desc' }, 'maliyet')).toEqual({ key: 'maliyet', dir: 'asc' });
  });
  it('sayısal sütun azalan başlayabilir (en pahalı üstte)', () => {
    expect(nextSort(null, 'maliyet', 'desc')).toEqual({ key: 'maliyet', dir: 'desc' });
    expect(nextSort({ key: 'maliyet', dir: 'desc' }, 'maliyet', 'desc')).toEqual({ key: 'maliyet', dir: 'asc' });
  });
  it('aria-sort yalnız sıralı sütunda; diğerlerinde "none"', () => {
    expect(ariaSort({ key: 'ad', dir: 'asc' }, 'ad')).toBe('ascending');
    expect(ariaSort({ key: 'ad', dir: 'desc' }, 'ad')).toBe('descending');
    expect(ariaSort({ key: 'ad', dir: 'desc' }, 'maliyet')).toBe('none');
    expect(ariaSort(null, 'ad')).toBe('none');
  });
});
