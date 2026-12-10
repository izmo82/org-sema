import { describe, expect, it } from 'vitest';
import { candidateYears, offeredYears } from './years.ts';

describe('yıl seçici yılları', () => {
  it('her zaman 2027 ve bu yıl + 1; artan, tekrarsız', () => {
    expect(offeredYears(2026, [])).toEqual([2027]);
    expect(offeredYears(2029, [])).toEqual([2027, 2030]);
  });
  it('sürümü olan yıllar eklenir; seçili yıl düşmez', () => {
    expect(offeredYears(2026, [2025, 2027])).toEqual([2025, 2027]);
    expect(offeredYears(2026, [2028], 2031)).toEqual([2027, 2028, 2031]);
  });
  it('taranan pencere 2027\'yi içerir', () => {
    expect(candidateYears(2026)).toEqual([2025, 2026, 2027, 2028]);
    expect(candidateYears(2031)).toContain(2027);
  });
});
