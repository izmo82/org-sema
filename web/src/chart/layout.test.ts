import { describe, expect, it } from 'vitest';
import type { OrgState } from '@os/domain';
import { departmentColumnsFor, detailForScale, layoutChart, shownEdges, type LaidOutNode } from './layout.ts';
import { largeOrg, smallOrg } from './testFixtures.ts';

const none = new Set<string>();

function overlaps(a: LaidOutNode, b: LaidOutNode): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function assertNoOverlap(nodes: LaidOutNode[]) {
  const sorted = [...nodes].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j]!.x < sorted[i]!.x + sorted[i]!.w; j++) {
      if (overlaps(sorted[i]!, sorted[j]!)) throw new Error(`çakışma: ${sorted[i]!.id} ↔ ${sorted[j]!.id}`);
    }
  }
}
const byId = (nodes: LaidOutNode[]) => new Map(nodes.map((n) => [n.id, n]));
const activeCount = (s: OrgState) => s.people.filter((p) => p.active).length;

describe('layoutChart', () => {
  it('düğüm sayısı = 1 kök + departman + birim + aktif kişi', () => {
    const s = smallOrg();
    const { nodes } = layoutChart(s, { collapsed: none, detail: 'people' });
    expect(nodes).toHaveLength(1 + s.departments.length + s.units.length + activeCount(s));
    expect(nodes.filter((n) => n.kind === 'root')).toHaveLength(1);
    expect(nodes.some((n) => n.id === 'per:p10')).toBe(false); // ayrılmış kişi çizilmez
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  });

  it('kimlikler ve ebeveynler: kök → departman → (departman kişileri + birimler) → birim içi yönetici ağacı', () => {
    const m = byId(layoutChart(smallOrg(), { collapsed: none, detail: 'people' }).nodes);
    expect(m.get('root')!.parentId).toBeNull();
    expect(m.get('dep:d1')!.parentId).toBe('root');
    expect(m.get('per:p1')!.parentId).toBe('dep:d1');
    expect(m.get('unit:u1')!.parentId).toBe('dep:d1');
    expect(m.get('per:p3')!.parentId).toBe('per:p2');
    expect(m.get('per:p8')!.parentId).toBe('per:p7');
    expect(m.get('dep:d1')!.refId).toBe('d1');
    expect(m.get('root')!.refId).toBeNull();
  });

  it('küçük örnekte hiçbir iki düğüm çakışmaz', () => {
    assertNoOverlap(layoutChart(smallOrg(), { collapsed: none, detail: 'people' }).nodes);
  });

  it('200 kişilik tohum benzeri durumda, her ayrıntı düzeyinde hiçbir iki düğüm çakışmaz', () => {
    for (const seed of [1, 2, 20261207]) {
      const s = largeOrg({ seed });
      expect(activeCount(s)).toBe(206);
      for (const detail of ['departments', 'units', 'people'] as const) {
        const { nodes, bounds } = layoutChart(s, { collapsed: none, detail });
        assertNoOverlap(nodes);
        for (const n of nodes) {
          expect(n.x).toBeGreaterThanOrEqual(0);
          expect(n.y).toBeGreaterThanOrEqual(0);
          expect(n.x + n.w).toBeLessThanOrEqual(bounds.w + 1e-6);
          expect(n.y + n.h).toBeLessThanOrEqual(bounds.h + 1e-6);
        }
      }
    }
  });

  it('yöneticisiz geniş kardeş kümesi (>8 kişi) birim altında 2–4 sütunlu ızgara olur, çakışmaz ve yatayda patlamaz', () => {
    const s = largeOrg({ flatUnit: 1 });
    const flat = s.people.filter((p) => p.unitId === 'u6_0');
    expect(flat.length).toBeGreaterThan(8);
    const { nodes, edges } = layoutChart(s, { collapsed: none, detail: 'people' });
    assertNoOverlap(nodes);
    const members = nodes.filter((n) => n.parentId === 'unit:u6_0' && n.kind === 'person');
    const leaves = members.filter((n) => !nodes.some((c) => c.parentId === n.id));
    const columns = new Set(leaves.map((n) => n.x)).size;
    expect(columns).toBeGreaterThanOrEqual(2);
    expect(columns).toBeLessThanOrEqual(4);
    expect(new Set(leaves.map((n) => n.y)).size).toBeGreaterThan(1);
    // ızgara üyelerine giden kenar tarak (comb) yolunu kullanır
    expect(edges.filter((e) => e.from === 'unit:u6_0' && e.route === 'comb').length).toBe(leaves.length);
  });

  it("detail:'departments' yalnız kök ve departmanları üretir", () => {
    const s = smallOrg();
    const { nodes, edges } = layoutChart(s, { collapsed: none, detail: 'departments' });
    expect(nodes.map((n) => n.kind).sort()).toEqual(['department', 'department', 'department', 'root']);
    expect(edges).toHaveLength(3);
    expect(nodes.find((n) => n.id === 'dep:d1')!.hiddenChildCount).toBe(2 + 6); // 2 birim + 6 kişi
  });

  it('+N rozeti yalnız gizli doğrudan çocukların alt ağaçlarını sayar (görünen çocukların altındakileri değil)', () => {
    const s = smallOrg();
    // departman görünümü: tüm departmanlar görünür → kökte rozet yok; departmanın tüm çocukları gizli → alt ağacın tamamı
    const dep = byId(layoutChart(s, { collapsed: none, detail: 'departments' }).nodes);
    expect(dep.get('root')!.hiddenChildCount).toBe(0);
    expect(dep.get('dep:d1')!.hiddenChildCount).toBe(2 + 6);
    // birim görünümü: departmanın birimleri görünür, yalnız birimsiz kişileri (ve onların altı) gizli
    const units = byId(layoutChart(s, { collapsed: none, detail: 'units' }).nodes);
    expect(units.get('root')!.hiddenChildCount).toBe(0);
    const unitless = s.people.filter((p) => p.active && p.departmentId === 'd1' && p.unitId === null).length;
    expect(units.get('dep:d1')!.hiddenChildCount).toBe(unitless);
    expect(units.get('dep:d3')!.hiddenChildCount).toBe(0);
    // kişi görünümünde daraltma yoksa hiçbir düğümde rozet yok
    expect(layoutChart(s, { collapsed: none, detail: 'people' }).nodes.every((n) => n.hiddenChildCount === 0)).toBe(true);
    // daraltılan düğüm: tüm alt ağacı; ataları yalnız gizli doğrudan çocukları sayar (burada hiçbiri)
    const col = byId(layoutChart(s, { collapsed: new Set(['unit:u1']), detail: 'people' }).nodes);
    expect(col.get('unit:u1')!.hiddenChildCount).toBe(2); // p2, p3
    expect(col.get('dep:d1')!.hiddenChildCount).toBe(0);
    expect(col.get('root')!.hiddenChildCount).toBe(0);
  });

  it("detail:'departments' + departmentColumns: departmanlar dengeli ızgarada, çakışmaz, tarak kenarlı", () => {
    const s = largeOrg({ seed: 1 });
    const { nodes, edges, bounds } = layoutChart(s, { collapsed: none, detail: 'departments', departmentColumns: 4 });
    assertNoOverlap(nodes);
    const deps = nodes.filter((n) => n.kind === 'department');
    expect(deps).toHaveLength(8);
    expect(new Set(deps.map((n) => n.x)).size).toBe(4);
    expect(new Set(deps.map((n) => n.y)).size).toBe(2);
    expect(edges.filter((e) => e.from === 'root' && e.route === 'comb')).toHaveLength(8);
    // tek satır düzenine göre daha dar
    expect(bounds.w).toBeLessThan(layoutChart(s, { collapsed: none, detail: 'departments' }).bounds.w / 1.5);
    // ızgara yalnız departman görünümünde: birim/kişi görünümünde ağaç (tarak yok kökte)
    const units = layoutChart(s, { collapsed: none, detail: 'units', departmentColumns: 4 });
    expect(units.edges.filter((e) => e.from === 'root' && e.route === 'comb')).toHaveLength(0);
  });

  it('departmentColumnsFor: ekrana en okunur sığan dengeli sütun sayısı (masaüstü geniş, telefon dar)', () => {
    const s = largeOrg({ seed: 1 });
    const desk = departmentColumnsFor(s, { w: 1192, h: 650 });
    const phone = departmentColumnsFor(s, { w: 343, h: 460 });
    expect(desk).toBeGreaterThan(phone);
    expect(phone).toBeGreaterThanOrEqual(1);
    expect([1, 2, 3, 4, 8]).toContain(desk);
    expect([1, 2, 3, 4, 8]).toContain(phone);
    expect(departmentColumnsFor(smallOrg(), { w: 1192, h: 650 })).toBe(3);
  });

  it("detail:'units' kök, departman ve birimleri üretir; birim kişileri gizli sayılır", () => {
    const { nodes } = layoutChart(smallOrg(), { collapsed: none, detail: 'units' });
    expect(nodes.filter((n) => n.kind === 'person')).toHaveLength(0);
    expect(nodes.filter((n) => n.kind === 'unit')).toHaveLength(3);
    const u2 = nodes.find((n) => n.id === 'unit:u2')!;
    expect(u2.hiddenChildCount).toBe(3);
    expect(u2.collapsed).toBe(false);
  });

  it('daraltılan birimin hiddenChildCount değeri doğru, alt düğümler çizilmez', () => {
    const { nodes } = layoutChart(smallOrg(), { collapsed: new Set(['unit:u2']), detail: 'people' });
    const u2 = nodes.find((n) => n.id === 'unit:u2')!;
    expect(u2.collapsed).toBe(true);
    expect(u2.hiddenChildCount).toBe(3); // p4, p5, p9
    expect(nodes.some((n) => n.id === 'per:p5' || n.id === 'per:p4' || n.id === 'per:p9')).toBe(false);
    const u1 = nodes.find((n) => n.id === 'unit:u1')!;
    expect(u1.collapsed).toBe(false);
    expect(u1.hiddenChildCount).toBe(0);
  });

  it('daraltılan kişinin altındakiler gizlenir', () => {
    const { nodes } = layoutChart(smallOrg(), { collapsed: new Set(['per:p4']), detail: 'people' });
    expect(nodes.find((n) => n.id === 'per:p4')!.hiddenChildCount).toBe(1);
    expect(nodes.some((n) => n.id === 'per:p5')).toBe(false);
  });

  it('birim dışı yöneticili kişi kendi biriminde çizilir ve kesikli kenar üretir', () => {
    const { nodes, edges } = layoutChart(smallOrg(), { collapsed: none, detail: 'people' });
    const m = byId(nodes);
    // p9: birimi u2, yöneticisi p7 (u3)
    expect(m.get('per:p9')!.parentId).toBe('unit:u2');
    expect(edges.find((e) => e.from === 'unit:u2' && e.to === 'per:p9')!.style).toBe('solid');
    expect(edges.find((e) => e.from === 'per:p7' && e.to === 'per:p9')!.style).toBe('dashed');
    // p2: birimi u1, yöneticisi p1 (departman düzeyi) → yine birim dışı
    expect(m.get('per:p2')!.parentId).toBe('unit:u1');
    expect(edges.find((e) => e.from === 'per:p1' && e.to === 'per:p2')!.style).toBe('dashed');
    // birim içi bağ düz
    expect(edges.find((e) => e.from === 'per:p2' && e.to === 'per:p3')!.style).toBe('solid');
    // p7 (u3) → p6 (d2 departman düzeyi) de birim dışı
    expect(edges.filter((e) => e.style === 'dashed').map((e) => e.id).sort()).toEqual(['per:p1~per:p2', 'per:p6~per:p7', 'per:p7~per:p9']);
  });

  it('shownEdges: kesikli yönetici bağı yalnız uçlarından biri etkinken (üzerinde, odakta, seçili) çizilir', () => {
    const { edges } = layoutChart(smallOrg(), { collapsed: none, detail: 'people' });
    const solid = edges.filter((e) => e.style === 'solid');
    expect(shownEdges(edges, new Set())).toEqual(solid);
    const withP9 = shownEdges(edges, new Set(['per:p9']));
    expect(withP9.filter((e) => e.style === 'dashed').map((e) => e.id)).toEqual(['per:p7~per:p9']);
    const withP7 = shownEdges(edges, new Set(['per:p7']));
    expect(withP7.filter((e) => e.style === 'dashed').map((e) => e.id).sort()).toEqual(['per:p6~per:p7', 'per:p7~per:p9']);
    expect(withP7.filter((e) => e.style === 'solid')).toEqual(solid);
  });

  it('kesikli kenarın ucu gizliyse kenar üretilmez', () => {
    const { edges } = layoutChart(smallOrg(), { collapsed: new Set(['unit:u3']), detail: 'people' });
    expect(edges.some((e) => e.from === 'per:p7')).toBe(false);
  });

  it('boş departman düğümü üretilir', () => {
    const { nodes, edges } = layoutChart(smallOrg(), { collapsed: none, detail: 'people' });
    const d3 = nodes.find((n) => n.id === 'dep:d3')!;
    expect(d3.kind).toBe('department');
    expect(d3.hiddenChildCount).toBe(0);
    expect(edges.some((e) => e.from === 'root' && e.to === 'dep:d3')).toBe(true);
  });

  it('match verilince eşleşmeyenler soluk, eşleşenlerin ataları soluk değil', () => {
    const match = (p: { id: string }) => p.id === 'p5';
    const m = byId(layoutChart(smallOrg(), { collapsed: none, detail: 'people', match }).nodes);
    expect(m.get('per:p5')!.dimmed).toBe(false);
    for (const id of ['per:p4', 'unit:u2', 'dep:d1', 'root']) expect(m.get(id)!.dimmed).toBe(false);
    for (const id of ['per:p1', 'per:p2', 'per:p3', 'per:p9', 'unit:u1', 'dep:d2', 'unit:u3', 'per:p7', 'dep:d3']) {
      expect(m.get(id)!.dimmed).toBe(true);
    }
  });

  it('match: gizli eşleşme (uzak görünümde) departmanını soluk bırakmaz', () => {
    const m = byId(layoutChart(smallOrg(), { collapsed: none, detail: 'departments', match: (p) => p.id === 'p8' }).nodes);
    expect(m.get('dep:d2')!.dimmed).toBe(false);
    expect(m.get('dep:d1')!.dimmed).toBe(true);
  });

  it('match yokken hiçbir düğüm soluk değil', () => {
    expect(layoutChart(smallOrg(), { collapsed: none, detail: 'people' }).nodes.every((n) => !n.dimmed)).toBe(true);
  });

  it('aynı girdi → aynı koordinatlar (deterministik)', () => {
    const a = layoutChart(largeOrg(), { collapsed: new Set(['unit:u0_1']), detail: 'people' });
    const b = layoutChart(largeOrg(), { collapsed: new Set(['unit:u0_1']), detail: 'people' });
    expect(b).toEqual(a);
  });

  it('kenarlar yalnız var olan düğümleri bağlar; her kök dışı düğümün tek bir ağaç kenarı vardır', () => {
    const { nodes, edges } = layoutChart(largeOrg(), { collapsed: none, detail: 'people' });
    const ids = new Set(nodes.map((n) => n.id));
    for (const e of edges) {
      expect(ids.has(e.from)).toBe(true);
      expect(ids.has(e.to)).toBe(true);
    }
    const solidIn = new Map<string, number>();
    for (const e of edges) if (e.style === 'solid') solidIn.set(e.to, (solidIn.get(e.to) ?? 0) + 1);
    for (const n of nodes) expect(solidIn.get(n.id) ?? 0).toBe(n.parentId ? 1 : 0);
  });

  it('yönetici döngüsü olsa da yerleşim sonlanır ve herkes çizilir', () => {
    const s = smallOrg();
    const people = s.people.map((p) => (p.id === 'p2' ? { ...p, managerId: 'p3' } : p));
    const { nodes } = layoutChart({ ...s, people }, { collapsed: none, detail: 'people' });
    expect(nodes.some((n) => n.id === 'per:p2')).toBe(true);
    expect(nodes.some((n) => n.id === 'per:p3')).toBe(true);
  });
});

describe('detailForScale', () => {
  it('<0.35 departmanlar, <0.7 birimler, yoksa kişiler', () => {
    expect(detailForScale(0.1)).toBe('departments');
    expect(detailForScale(0.3499)).toBe('departments');
    expect(detailForScale(0.35)).toBe('units');
    expect(detailForScale(0.6999)).toBe('units');
    expect(detailForScale(0.7)).toBe('people');
    expect(detailForScale(2)).toBe('people');
  });
});
