import { describe, expect, it } from 'vitest';
import { departmentTones, nextAccent } from './tones.ts';

describe('nextAccent: yeni departmana boş ton', () => {
  it('kullanılmayan ilk tonun rengi; yeni departman ayrı tona düşer', () => {
    const deps = [
      { id: 'a', accent: '#0e6e6b' },
      { id: 'b', accent: '#1f5fa8' },
    ];
    const accent = nextAccent(deps);
    expect(accent).toBe('#4b45a6');
    const tones = departmentTones([...deps, { id: 'c', accent }]);
    expect(new Set(tones.values()).size).toBe(3);
  });
  it('hiç departman yoksa ilk ton', () => {
    expect(nextAccent([])).toBe('#0e6e6b');
  });
  it('sekiz ton doluysa sırayla döner', () => {
    const deps = Array.from({ length: 9 }, (_, i) => ({ id: `d${i}`, accent: '' }));
    expect(nextAccent(deps)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
