import { describe, expect, it } from 'vitest';
import { layoutChart } from './layout.ts';
import { navTarget, treeInfo, visibleFallback } from './chartNav.ts';
import { smallOrg } from './testFixtures.ts';

const people = () => layoutChart(smallOrg(), { collapsed: new Set(), detail: 'people' }).nodes;

describe('navTarget (ok tuşları: üst, alt, kardeş)', () => {
  it('ArrowUp ebeveyne, ArrowDown ilk çocuğa gider', () => {
    const n = people();
    expect(navTarget(n, 'per:p3', 'ArrowUp')).toBe('per:p2');
    expect(navTarget(n, 'unit:u1', 'ArrowDown')).toBe('per:p2');
    expect(navTarget(n, 'root', 'ArrowDown')).toBe('dep:d1');
    expect(navTarget(n, 'root', 'ArrowUp')).toBeNull();
    expect(navTarget(n, 'per:p3', 'ArrowDown')).toBeNull();
  });
  it('ArrowLeft/ArrowRight kardeşler arasında; uçta durur', () => {
    const n = people();
    expect(navTarget(n, 'dep:d1', 'ArrowRight')).toBe('dep:d2');
    expect(navTarget(n, 'dep:d2', 'ArrowLeft')).toBe('dep:d1');
    expect(navTarget(n, 'dep:d1', 'ArrowLeft')).toBeNull();
    expect(navTarget(n, 'dep:d3', 'ArrowRight')).toBeNull();
    // d1 çocukları: önce departman kişisi p1, sonra birimler
    expect(navTarget(n, 'per:p1', 'ArrowRight')).toBe('unit:u1');
    expect(navTarget(n, 'unit:u1', 'ArrowRight')).toBe('unit:u2');
  });
  it('Home köke, End ağaç sırasındaki son görünür düğüme', () => {
    const n = people();
    expect(navTarget(n, 'per:p5', 'Home')).toBe('root');
    expect(navTarget(n, 'root', 'End')).toBe(n[n.length - 1]!.id);
    expect(n[n.length - 1]!.id).toBe('dep:d3');
  });
  it('bilinmeyen tuş ya da düğüm', () => {
    expect(navTarget(people(), 'per:p5', 'x')).toBeNull();
    expect(navTarget(people(), 'yok', 'ArrowUp')).toBeNull();
  });
});

describe('treeInfo (aria-level, setsize, posinset, expanded)', () => {
  it('düzey kökten 1 başlar; kardeş sırası ve sayısı', () => {
    const info = treeInfo(people());
    expect(info.get('root')).toMatchObject({ level: 1, setSize: 1, posInSet: 1, expanded: true });
    expect(info.get('dep:d2')).toMatchObject({ level: 2, setSize: 3, posInSet: 2 });
    expect(info.get('unit:u2')).toMatchObject({ level: 3, setSize: 3, posInSet: 3 });
    expect(info.get('per:p5')).toMatchObject({ level: 5, expanded: undefined });
    expect(info.get('dep:d3')!.expanded).toBeUndefined(); // boş departman: açılacak bir şey yok
  });
  it('daraltılmış ya da uzak görünümde gizli çocuklu düğüm aria-expanded=false', () => {
    const c = treeInfo(layoutChart(smallOrg(), { collapsed: new Set(['unit:u2']), detail: 'people' }).nodes);
    expect(c.get('unit:u2')!.expanded).toBe(false);
    const d = treeInfo(layoutChart(smallOrg(), { collapsed: new Set(), detail: 'departments' }).nodes);
    expect(d.get('dep:d1')!.expanded).toBe(false);
  });
});

describe('visibleFallback', () => {
  it('görünmeyen düğüm için en yakın görünür ata', () => {
    const parents = new Map<string, string | null>([['root', null], ['dep:d1', 'root'], ['unit:u1', 'dep:d1'], ['per:p2', 'unit:u1']]);
    const visible = new Set(['root', 'dep:d1']);
    expect(visibleFallback('per:p2', visible, parents)).toBe('dep:d1');
    expect(visibleFallback('dep:d1', visible, parents)).toBe('dep:d1');
    expect(visibleFallback('yok', visible, parents)).toBe('root');
  });
});
