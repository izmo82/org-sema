import { describe, expect, it } from 'vitest';
import { initials } from './Avatar.tsx';

describe('initials', () => {
  it('tr-TR büyük harf: ş → Ş, ç → Ç', () => {
    expect(initials('şükrü', 'çağlar')).toBe('ŞÇ');
    expect(initials('Şükrü', 'Çağlar')).toBe('ŞÇ');
  });
  it('noktalı/noktasız i: İ kalır, ı → I, i → İ', () => {
    expect(initials('İsmail', 'ıraz')).toBe('İI');
    expect(initials('ilker', 'ışık')).toBe('İI');
  });
  it('boşlukları yok sayar; ikinci adı almaz', () => {
    expect(initials('  ayşe gül ', ' öztürk')).toBe('AÖ');
  });
  it('eksik parça', () => {
    expect(initials('ümit', '')).toBe('Ü');
    expect(initials('', '')).toBe('');
  });
});
