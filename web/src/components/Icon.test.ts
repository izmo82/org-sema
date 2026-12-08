import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CHANGES_ICON, Icon, type IconName } from './Icon.tsx';
import { MAIN_NAV, MANAGE_NAV } from './Shell.tsx';

const svg = (name: IconName) => renderToStaticMarkup(createElement(Icon, { name }));

describe('Değişiklikler denetiminin simgesi (tur 3, F1)', () => {
  it('hiçbir ray girişinin simgesiyle aynı değil (telefonda simge + sayı tek görünür ipucu)', () => {
    expect(CHANGES_ICON).toBe('history');
    expect(svg(CHANGES_ICON)).toMatch(/<(path|circle|rect)/);
    const navIcons = [...MAIN_NAV, ...MANAGE_NAV].map((i) => i.icon);
    expect(navIcons).not.toContain(CHANGES_ICON);
    for (const n of navIcons) expect(svg(CHANGES_ICON)).not.toBe(svg(n));
  });
  it('ikon takımının çizgi dilinde: dolgu yok, currentColor çizgi, 20 px ızgara', () => {
    const s = svg(CHANGES_ICON);
    expect(s).toContain('viewBox="0 0 20 20"');
    expect(s).toContain('fill="none"');
    expect(s).toContain('stroke="currentColor"');
    expect(s).toMatch(/<(path|circle|rect)/);
    expect(s).not.toMatch(/<(image|use|foreignObject)/);
  });
});
