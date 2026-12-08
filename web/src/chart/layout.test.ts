import { describe, expect, it } from 'vitest';
import type { OrgState } from '@os/domain';
import {
  departmentColumnsFor, detailForScale, DETAIL_THRESHOLDS, GRID_COL_GAP, layoutChart, leafRowsFor, peopleArrangementFor, shownEdges, type LaidOutNode,
} from './layout.ts';
import { largeOrg, person, smallOrg } from './testFixtures.ts';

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

describe('gizli öğe türleri (+N rozeti türleri toplamaz)', () => {
  const zero = { departments: 0, units: 0, people: 0 };
  it('departman görünümünde departman: gizli birimler ve birimsiz kişiler ayrı; birden çok birimli departman', () => {
    const s = smallOrg();
    const dep = byId(layoutChart(s, { collapsed: none, detail: 'departments' }).nodes);
    expect(dep.get('root')!.hidden).toEqual(zero);
    // d1: 2 birim (u1, u2; içlerindeki kişiler bir alt düzey, sayılmaz) + birimsiz p1
    expect(dep.get('dep:d1')!.hidden).toEqual({ departments: 0, units: 2, people: 1 });
    expect(dep.get('dep:d2')!.hidden).toEqual({ departments: 0, units: 1, people: 1 });
    expect(dep.get('dep:d3')!.hidden).toEqual(zero);
    const L = largeOrg({ seed: 1 });
    const ld = byId(layoutChart(L, { collapsed: none, detail: 'departments' }).nodes);
    for (const d of L.departments) {
      const h = ld.get(`dep:${d.id}`)!.hidden;
      expect(h.units).toBe(L.units.filter((u) => u.departmentId === d.id).length);
      expect(h.departments).toBe(0);
    }
    expect(L.units.filter((u) => u.departmentId === L.departments[0]!.id).length).toBeGreaterThan(1);
  });
  it('birim görünümünde: açık departmanda yalnız birimsiz kişi(ler), birimde kişileri', () => {
    const units = byId(layoutChart(smallOrg(), { collapsed: none, detail: 'units' }).nodes);
    expect(units.get('dep:d1')!.hidden).toEqual({ departments: 0, units: 0, people: 1 });
    expect(units.get('unit:u2')!.hidden).toEqual({ departments: 0, units: 0, people: 3 });
    expect(units.get('root')!.hidden).toEqual(zero);
  });
  it('daraltılmış düğüm: bir alt düzeyin türleri (birimin kişileri, departmanın birimleri + birimsiz kişileri, kökün departmanları)', () => {
    const col = byId(layoutChart(smallOrg(), { collapsed: new Set(['unit:u1', 'dep:d2']), detail: 'people' }).nodes);
    expect(col.get('unit:u1')!.hidden).toEqual({ departments: 0, units: 0, people: 2 });
    expect(col.get('dep:d2')!.hidden).toEqual({ departments: 0, units: 1, people: 1 });
    const root = byId(layoutChart(smallOrg(), { collapsed: new Set(['root']), detail: 'people' }).nodes);
    expect(root.get('root')!.hidden).toEqual({ departments: 3, units: 0, people: 0 });
  });
  it('rozet ancak gizli öğe varken: türlerden biri > 0 ⇔ hiddenChildCount > 0', () => {
    for (const detail of ['departments', 'units', 'people'] as const) {
      for (const collapsed of [none, new Set(['unit:u1']), new Set(['dep:d1', 'per:p4']), new Set(['root'])]) {
        for (const n of layoutChart(smallOrg(), { collapsed, detail }).nodes) {
          const any = n.hidden.departments + n.hidden.units + n.hidden.people > 0;
          expect(any).toBe(n.hiddenChildCount > 0);
        }
      }
    }
  });
});

/** Tek departman, tek birim: sorumlu + `leaves` yaprak kişi (küçük ekip). */
function teamOrg(leaves: number): OrgState {
  const s = smallOrg();
  return {
    ...s,
    departments: [{ id: 't1', name: 'Ekip', description: '', accent: '', headPersonId: null }],
    units: [{ id: 'tu', departmentId: 't1', name: 'Ekip birimi', description: '', headPersonId: 'h' }],
    people: [
      person({ id: 'h', departmentId: 't1', unitId: 'tu' }),
      ...Array.from({ length: leaves }, (_, i) => person({ id: `l${i}`, departmentId: 't1', unitId: 'tu', managerId: 'h' })),
    ],
  };
}

describe('küçük ekip: yapraklar sığarsa yan yana (leafRows)', () => {
  it('leafRows: yaprak kardeşler tek satırda, çakışmasız; varsayılan tek sütun (tarak)', () => {
    const s = teamOrg(4);
    const row = layoutChart(s, { collapsed: none, detail: 'people', leafRows: true });
    const col = layoutChart(s, { collapsed: none, detail: 'people' });
    const leaves = (L: typeof row) => L.nodes.filter((n) => n.id.startsWith('per:l'));
    expect(new Set(leaves(row).map((n) => n.y)).size).toBe(1);
    expect(new Set(leaves(row).map((n) => n.x)).size).toBe(4);
    expect(new Set(leaves(col).map((n) => n.x)).size).toBe(1);
    assertNoOverlap(row.nodes);
    expect(row.bounds.h).toBeLessThan(col.bounds.h);
    expect(row.edges.filter((e) => e.route === 'comb')).toHaveLength(0);
    // 9 ve üstü yaprak yine ızgara (yatayda patlamaz)
    const big = layoutChart(teamOrg(12), { collapsed: none, detail: 'people', leafRows: true });
    expect(new Set(big.nodes.filter((n) => n.id.startsWith('per:l')).map((n) => n.y)).size).toBeGreaterThan(1);
  });
  it('leafRowsFor: tam boyda (ölçek 1) sığan düzen seçilir; geniş ekranda satır, dar ekranda sütun; büyük örgütte sütun', () => {
    expect(leafRowsFor(teamOrg(4), { w: 1112, h: 620 })).toBe(true);
    expect(leafRowsFor(teamOrg(4), { w: 343, h: 1400 })).toBe(false);
    expect(leafRowsFor(largeOrg({ seed: 1 }), { w: 1112, h: 600 })).toBe(false);
  });
  it('leafRows ile de 200 kişilik durumda çakışma yok ve sonuç deterministik', () => {
    const s = largeOrg({ seed: 2 });
    const a = layoutChart(s, { collapsed: none, detail: 'people', leafRows: true });
    assertNoOverlap(a.nodes);
    expect(layoutChart(s, { collapsed: none, detail: 'people', leafRows: true })).toEqual(a);
  });
});

describe('shownEdges: "Tüm bağları göster" açıkken', () => {
  it('kapalıyken yalnız etkin uçlu kesikli bağlar; açıkken görünümdeki tüm kesikli bağlar', () => {
    const { edges } = layoutChart(smallOrg(), { collapsed: none, detail: 'people' });
    const dashed = edges.filter((e) => e.style === 'dashed');
    expect(dashed.length).toBeGreaterThan(1);
    expect(shownEdges(edges, new Set(), false).filter((e) => e.style === 'dashed')).toHaveLength(0);
    expect(shownEdges(edges, new Set(), true)).toEqual(edges);
    expect(shownEdges(edges, new Set(['per:p9']), true)).toEqual(edges);
  });
});

/**
 * Küçük tohumun biçimi (pnpm db:seed --small): iki departman; her birinde departmana bağlı sorumlu + bir birim
 * (birim sorumlusu ve ona bağlı iki kişi). Birim sorumlusunun yöneticisi departman sorumlusu (kap dışı, kesikli).
 */
function seedSmallLike(): OrgState {
  const s = smallOrg();
  const dept = (d: string) => [
    person({ id: `${d}h`, departmentId: d }),
    person({ id: `${d}m`, departmentId: d, unitId: `${d}u`, managerId: `${d}h` }),
    person({ id: `${d}a`, departmentId: d, unitId: `${d}u`, managerId: `${d}m` }),
    person({ id: `${d}b`, departmentId: d, unitId: `${d}u`, managerId: `${d}m` }),
  ];
  return {
    ...s,
    departments: ['x', 'y'].map((d) => ({ id: d, name: d, description: '', accent: '', headPersonId: `${d}h` })),
    units: ['x', 'y'].map((d) => ({ id: `${d}u`, departmentId: d, name: `${d}u`, description: '', headPersonId: `${d}m` })),
    people: [...dept('x'), ...dept('y')],
  };
}
const fitOf = (b: { w: number; h: number }, avail: { w: number; h: number }) => Math.min(1, avail.w / b.w, avail.h / b.h);
/** 768×1024 dokunmatik: şema alanı 680×917, sığdırma dolgusu düşülünce (chartPad, düğmeler açık) 648×825. */
const TABLET = { w: 648, h: 825 };

describe('departmanları dikey dizme (stackDepartments, kişi düzeyi)', () => {
  it('her departmanın içi girintili dikey liste: kartlar alt alta, çocuk ebeveynden sağa içerlek; tarak bağı', () => {
    const L = layoutChart(seedSmallLike(), { collapsed: none, detail: 'people', stackDepartments: true });
    const m = byId(L.nodes);
    const x = ['dep:x', 'per:xh', 'unit:xu', 'per:xm', 'per:xa', 'per:xb'].map((id) => m.get(id)!);
    for (let i = 1; i < x.length; i++) expect(x[i]!.y).toBeGreaterThan(x[i - 1]!.y + x[i - 1]!.h - 1e-9);
    expect(m.get('per:xm')!.x).toBeGreaterThan(m.get('unit:xu')!.x);
    expect(m.get('per:xa')!.x).toBeGreaterThan(m.get('per:xm')!.x);
    expect(m.get('per:xa')!.x).toBe(m.get('per:xb')!.x);
    // departmanlar kökün altında yan yana kalır (aynı satır)
    expect(m.get('dep:x')!.y).toBe(m.get('dep:y')!.y);
    for (const e of L.edges.filter((e) => e.style === 'solid')) {
      expect(e.route).toBe(e.from === 'root' ? 'elbow' : 'comb');
      if (e.route !== 'comb') continue;
      const a = m.get(e.from)!;
      const b = m.get(e.to)!;
      // tarak omurgası ebeveyn kartının yatay aralığında, çocuğun solunda; çocuk ebeveynin altında
      expect(b.x - GRID_COL_GAP / 2).toBeGreaterThan(a.x);
      expect(b.x - GRID_COL_GAP / 2).toBeLessThan(a.x + a.w / 2);
      expect(b.y).toBeGreaterThan(a.y + a.h);
    }
    assertNoOverlap(L.nodes);
  });
  it('küçük tohum 768 genişliğinde: seçilen dizilişle tam şema ölçek ≥ 0,95 ile sığar', () => {
    const s = seedSmallLike();
    const a = peopleArrangementFor(s, TABLET);
    expect(a.stackDepartments).toBe(true);
    const b = layoutChart(s, { collapsed: none, detail: 'people', ...a }).bounds;
    expect(fitOf(b, TABLET)).toBeGreaterThanOrEqual(0.95);
    // önceki en iyi (yan yana ağaç) bu genişlikte ≈0,66 idi
    const old = layoutChart(s, { collapsed: none, detail: 'people', leafRows: leafRowsFor(s, TABLET) }).bounds;
    expect(fitOf(old, TABLET)).toBeLessThan(0.7);
  });
  it('geniş ekranda (1280, 1366) küçük tohumda eski diziliş kalır (daha büyük ölçek)', () => {
    const s = seedSmallLike();
    for (const avail of [{ w: 1112, h: 605 }, { w: 1198, h: 561 }]) {
      const a = peopleArrangementFor(s, avail);
      expect(a.stackDepartments).toBe(false);
      expect(a.leafRows).toBe(leafRowsFor(s, avail));
    }
  });
  it('200 kişilik örgüt: hiçbir genişlik/yükseklikte diziliş değişmez', () => {
    for (const seed of [1, 2]) {
      const s = largeOrg({ seed });
      for (let w = 280; w <= 3840; w += 160) {
        for (const h of [400, 600, 900, 1400, 2200]) {
          const avail = { w, h };
          expect(peopleArrangementFor(s, avail)).toEqual({ leafRows: leafRowsFor(s, avail), stackDepartments: false });
        }
      }
    }
  });
  it('dikey dizilişte çakışma yok (daraltma ve büyük örgüt dahil) ve sonuç deterministik', () => {
    for (const s of [seedSmallLike(), smallOrg(), largeOrg({ seed: 2 })]) {
      for (const collapsed of [none, new Set(['unit:xu', 'dep:d1'])]) {
        const a = layoutChart(s, { collapsed, detail: 'people', stackDepartments: true });
        assertNoOverlap(a.nodes);
        expect(layoutChart(s, { collapsed, detail: 'people', stackDepartments: true })).toEqual(a);
      }
    }
    expect(peopleArrangementFor(seedSmallLike(), TABLET)).toEqual(peopleArrangementFor(seedSmallLike(), TABLET));
  });
  it('yalnız kişi düzeyinde etkili; departman ve birim görünümleri değişmez', () => {
    const s = seedSmallLike();
    for (const detail of ['departments', 'units'] as const) {
      expect(layoutChart(s, { collapsed: none, detail, stackDepartments: true })).toEqual(layoutChart(s, { collapsed: none, detail }));
    }
    expect(DETAIL_THRESHOLDS.people).toBeLessThan(0.95);
  });
});
