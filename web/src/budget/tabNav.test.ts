import { describe, expect, it } from 'vitest';
import { nextTab } from './tabNav.ts';

describe('sekme ok tuşu gezinmesi', () => {
  it('sağ/sol komşuya, uçlarda sararak geçer', () => {
    expect(nextTab('pano', 'ArrowRight')).toBe('opex');
    expect(nextTab('opex', 'ArrowLeft')).toBe('pano');
    expect(nextTab('yukleme', 'ArrowRight')).toBe('pano');
    expect(nextTab('pano', 'ArrowLeft')).toBe('yukleme');
  });
  it('Home ve End uçlara gider; diğer tuşlar yok sayılır', () => {
    expect(nextTab('capex', 'Home')).toBe('pano');
    expect(nextTab('capex', 'End')).toBe('yukleme');
    expect(nextTab('capex', 'Enter')).toBeNull();
    expect(nextTab('capex', 'ArrowDown')).toBeNull();
  });
});
