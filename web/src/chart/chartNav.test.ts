import { describe, expect, it } from 'vitest';
import { layoutChart } from './layout.ts';
import { badgeAction, branchButtonLabel, hiddenBadge, hiddenText, navTarget, toggleAction, treeInfo, visibleFallback } from './chartNav.ts';
import type { Detail } from './layout.ts';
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

describe('badgeAction / toggleAction (+N rozeti yalnız gösterir; daraltma çift tık ve Enter/boşlukta)', () => {
  const details: Detail[] = ['departments', 'units', 'people'];
  const collapsedSets = [new Set<string>(), new Set(['unit:u1']), new Set(['dep:d1', 'per:p4']), new Set(['root'])];

  it('rozet tıklaması hiçbir düğümde, hiçbir ayrıntı düzeyinde daraltmaz', () => {
    for (const detail of details) {
      for (const collapsed of collapsedSets) {
        const nodes = layoutChart(smallOrg(), { collapsed, detail }).nodes;
        for (const n of nodes) {
          const a = badgeAction(n, detail);
          expect(a === null || a === 'expand' || a === 'drill').toBe(true);
          if (n.hiddenChildCount === 0) expect(a).toBeNull();
          else expect(a).not.toBeNull();
          if (n.collapsed) expect(a).toBe('expand');
        }
      }
    }
  });

  it('birim görünümünde birimleri açık departman: rozet bir alt düzeye iner, çift tık daraltır', () => {
    const nodes = layoutChart(smallOrg(), { collapsed: new Set(), detail: 'units' }).nodes;
    const d1 = nodes.find((n) => n.id === 'dep:d1')!;
    const info = treeInfo(nodes).get('dep:d1')!;
    expect(d1.hiddenChildCount).toBeGreaterThan(0);
    expect(badgeAction(d1, 'units')).toBe('drill');
    expect(toggleAction(d1, info.expanded, 'units')).toBe('collapse');
  });

  it('toggleAction: daraltılmış → aç; açık → daralt; kapalı ve gizli çocuklu → alt düzey; yaprak → yok', () => {
    const col = layoutChart(smallOrg(), { collapsed: new Set(['unit:u1']), detail: 'people' }).nodes;
    const u1 = col.find((n) => n.id === 'unit:u1')!;
    expect(toggleAction(u1, treeInfo(col).get('unit:u1')!.expanded, 'people')).toBe('expand');
    const ppl = layoutChart(smallOrg(), { collapsed: new Set(), detail: 'people' }).nodes;
    const info = treeInfo(ppl);
    expect(toggleAction(ppl.find((n) => n.id === 'unit:u1')!, info.get('unit:u1')!.expanded, 'people')).toBe('collapse');
    expect(toggleAction(ppl.find((n) => n.id === 'per:p3')!, info.get('per:p3')!.expanded, 'people')).toBeNull();
    const dep = layoutChart(smallOrg(), { collapsed: new Set(), detail: 'departments' }).nodes;
    const d1 = dep.find((n) => n.id === 'dep:d1')!;
    expect(toggleAction(d1, treeInfo(dep).get('dep:d1')!.expanded, 'departments')).toBe('drill');
  });
});

describe('hiddenBadge / hiddenText (+N rozeti adla: türler toplanmaz, çıplak sayı yok)', () => {
  it('tek tür: "+4 birim", "+9 kişi", "+3 departman"', () => {
    expect(hiddenBadge({ departments: 0, units: 4, people: 0 })).toBe('+4 birim');
    expect(hiddenBadge({ departments: 0, units: 0, people: 9 })).toBe('+9 kişi');
    expect(hiddenBadge({ departments: 3, units: 0, people: 0 })).toBe('+3 departman');
    expect(hiddenBadge({ departments: 0, units: 0, people: 1 })).toBe('+1 kişi');
  });
  it('iki tür birden: büyükten küçüğe düzey sırasıyla, nokta ile ayrılır; toplam yazılmaz', () => {
    expect(hiddenBadge({ departments: 0, units: 4, people: 1 })).toBe('+4 birim · 1 kişi');
    expect(hiddenText({ departments: 0, units: 4, people: 1 })).toBe('4 birim · 1 kişi');
    expect(hiddenBadge({ departments: 0, units: 4, people: 1 })).not.toContain('5');
  });
  it('gizli yoksa boş', () => {
    expect(hiddenBadge({ departments: 0, units: 0, people: 0 })).toBe('');
  });
  it('şemadaki her rozet adlı (çıplak sayı yok)', () => {
    for (const detail of ['departments', 'units', 'people'] as Detail[]) {
      for (const n of layoutChart(smallOrg(), { collapsed: new Set(['unit:u1', 'dep:d2']), detail }).nodes) {
        const b = hiddenBadge(n.hidden);
        if (n.hiddenChildCount > 0) expect(b).toMatch(/^\+\d+ (departman|birim|kişi)( · \d+ (birim|kişi))?$/);
        else expect(b).toBe('');
      }
    }
  });
});

describe('branchButtonLabel (dokunmatik kartta "Dalı aç / kapat" düğmesi; toggle ile aynı eylem)', () => {
  it('aç ve alt düzeye in → "Dalı aç"; daralt → "Dalı kapat"; eylem yoksa düğme yok', () => {
    expect(branchButtonLabel('expand')).toBe('Dalı aç');
    expect(branchButtonLabel('drill')).toBe('Dalı aç');
    expect(branchButtonLabel('collapse')).toBe('Dalı kapat');
    expect(branchButtonLabel(null)).toBeNull();
  });
  it('şemada: açık birim "Dalı kapat", daraltılmış birim "Dalı aç", yaprak kişide düğme yok', () => {
    const ppl = layoutChart(smallOrg(), { collapsed: new Set(['unit:u2']), detail: 'people' }).nodes;
    const info = treeInfo(ppl);
    const lab = (id: string) => branchButtonLabel(toggleAction(ppl.find((n) => n.id === id)!, info.get(id)!.expanded, 'people'));
    expect(lab('unit:u1')).toBe('Dalı kapat');
    expect(lab('unit:u2')).toBe('Dalı aç');
    expect(lab('per:p3')).toBeNull();
  });
});
