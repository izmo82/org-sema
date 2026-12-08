// Şema yerleşimi (saf): durum → düğüm dikdörtgenleri + kenarlar. Çizim ve hareket OrgChart'ta; bu dosya DOM bilmez.
//
// Ağaç: kök → departmanlar → (departmana doğrudan bağlı kişiler + birimler) → birim içinde yönetici ağacı.
// Yönetici bağı yalnız aynı kapta (aynı birim ya da aynı departmanın birimsiz kişileri) ağaç kenarıdır; kap dışı
// yönetici (matris) bağı kişi kendi kabında çizilir, yöneticiden ince kesikli çizgi gelir (spec §5).
// d3-hierarchy tree().nodeSize([1, 1]) + genişliğe göre ayrım (separation) ile yukarıdan aşağı; her derinlik bir satır.
// Bir düğümün yaprak kişileri (altında kimse olmayan) 2 ve üstündeyse yan yana değil tek sütunda, 9 ve üstündeyse
// (ör. yöneticisiz düz birim) 2–4 sütunlu ızgarada dizilir; çocuk kartlara giden çizgi sütunun solundaki omurgadan
// (tarak) iner. Böylece şema yatayda patlamaz. Blok her satırı için ağaçta bir sanal düğüm zinciridir ki komşu alt
// ağaçlar bloğun altına sokulmasın (çakışma yok).
// `leafRows` (küçük ekip, leafRowsFor seçer): 2–8 yaprak tek sütun yerine yan yana; ekip tam boyda okunur.
// `stackDepartments` (küçük ekip, dar/dikey ekran; peopleArrangementFor seçer): her departmanın içi girintili dikey
// liste olur (kartlar alt alta, çocuk ebeveyninden içerlek, tarak bağı); departmanlar kökün altında yan yana kalır.
//
// Anlamsal yakınlaştırma: `detail` hangi düğümlerin çizileceğini, DETAIL_K da düğüm boyutunu (dünya biriminde) verir.
// Uzak görünümde kartlar büyük çizilir ki ekrana sığdırılmış şemada okunabilsin (bkz. useViewport: geçişte kamera
// ölçeği aynı oranda değişir, kart ekranda zıplamaz).
import { hierarchy, tree } from 'd3-hierarchy';
import type { Id, OrgState, Person } from '@os/domain';

export type ChartNodeKind = 'root' | 'department' | 'unit' | 'person';
export interface LaidOutNode {
  /** 'root' | 'dep:ID' | 'unit:ID' | 'per:ID' */
  id: string;
  kind: ChartNodeKind;
  refId: Id | null;
  /** Sol üst köşe ve boyut, dünya biriminde (DETAIL_K ile ölçekli). */
  x: number; y: number; w: number; h: number;
  parentId: string | null;
  /** Kullanıcı daralttı. */
  collapsed: boolean;
  /**
   * "+N" rozeti: çizilmeyen doğrudan çocukların alt ağaçlarındaki düğüm (birim + kişi) sayısı; daraltılmışsa tüm alt
   * ağaç. Görünen çocukların altındaki gizliler o çocuğun rozetinde sayılır (iki kez sayılmaz).
   */
  hiddenChildCount: number;
  /**
   * Rozet metni için gizli öğeler türüne göre (türler toplanmaz): bir alt düzeyin öğeleri. Gizli doğrudan çocuk
   * departmansa departman, birimse birim (içindeki kişiler bir düzey aşağıda, sayılmaz), kişiyse kendisi ve altındaki
   * kişiler. Daraltılmış düğümde tüm çocuklar gizlidir.
   */
  hidden: HiddenCounts;
  /** Arama eşleşmesi yok (ne kendisi ne altı). */
  dimmed: boolean;
}
export interface HiddenCounts { departments: number; units: number; people: number }
export interface LaidOutEdge {
  id: string;
  from: string;
  to: string;
  /** dashed: kap (birim/departman) dışı yönetici bağı */
  style: 'solid' | 'dashed';
  /** elbow: dik açılı ağaç bağı · comb: ızgara bloğunda sütun omurgası · curve: kesikli yönetici bağı */
  route: 'elbow' | 'comb' | 'curve';
}
export type Detail = 'departments' | 'units' | 'people';
export interface ChartLayout { nodes: LaidOutNode[]; edges: LaidOutEdge[]; bounds: { w: number; h: number } }
export interface LayoutOptions {
  collapsed: ReadonlySet<string>;
  detail: Detail;
  match?: (p: Person) => boolean;
  /**
   * Yalnız departman görünümünde: departmanlar bu kadar sütunlu ızgarada (dar ekranda genel bakış okunsun).
   * Verilmezse ya da departman sayısından büyük/eşitse tek satır.
   */
  departmentColumns?: number;
  /**
   * Kişi düzeyinde 2–8 yaprak kardeş tek sütun (tarak) yerine yan yana dizilir (küçük ekip tam boyda okunsun;
   * seçim leafRowsFor ile). 9 ve üstü her durumda ızgara.
   */
  leafRows?: boolean;
  /**
   * Yalnız kişi düzeyinde: her departmanın alt ağacı girintili dikey liste (bkz. LIST_INDENT, LIST_GAP). Dar ve uzun
   * alanda küçük ekip tam boyda sığsın; seçim peopleArrangementFor ile.
   */
  stackDepartments?: boolean;
}

/** Kart boyutları (ölçek 1, kişi ayrıntısı). */
export const BASE: Readonly<Record<ChartNodeKind, { w: number; h: number }>> = {
  root: { w: 248, h: 92 },
  department: { w: 232, h: 104 },
  unit: { w: 224, h: 104 },
  person: { w: 216, h: 64 },
};
/** Ayrıntı düzeyine göre dünya ölçeği: uzak görünümde kartlar büyür (ekrana sığınca okunsun). */
export const DETAIL_K: Readonly<Record<Detail, number>> = { departments: 2.4, units: 1.6, people: 1 };
/** Ölçek eşikleri (kamera ölçeği). */
export const DETAIL_THRESHOLDS = { units: 0.35, people: 0.7 } as const;

const GAP_SIBLING = 24;
const GAP_COUSIN = 40;
export const GAP_LEVEL = 44;
/** Bu sayıda ve üstünde yaprak kardeş (altında kimse olmayan kişi) yan yana değil, tarak omurgalı sütunda dizilir. */
export const LEAF_COLUMN_MIN = 2;
/** Bu sayıda ve üstünde yaprak kardeş 2–4 sütunlu ızgaraya dizilir (şema yatayda da dikeyde de patlamasın). */
export const GRID_MIN = 9;
/** Izgara bloğunda sütunlar arası boşluk; ortasından sütun omurgası geçer. */
export const GRID_COL_GAP = 28;
/** Bloğun solunda ilk sütunun omurgası için pay. */
export const GRID_GUTTER = 16;

/** Dikey listede çocuğun ebeveynine göre içerleği (tarak omurgası ebeveyn kartının sol kenarı içinde kalır). */
export const LIST_INDENT = 24;
/** Dikey listede kardeşler arası boşluk (ilk çocuk ebeveynin GAP_LEVEL altında; ortadan ortak hat geçer). */
export const LIST_GAP = 16;

/** Yaprak kardeş kümesinin sütun sayısı: < GRID_MIN tek sütun, sonra 2–4. */
export function gridColumns(n: number): number {
  return n < GRID_MIN ? 1 : Math.min(4, Math.max(2, Math.ceil(Math.sqrt(n))));
}

export function detailForScale(scale: number): Detail {
  if (scale < DETAIL_THRESHOLDS.units) return 'departments';
  if (scale < DETAIL_THRESHOLDS.people) return 'units';
  return 'people';
}

export const nodeIds = {
  root: 'root',
  department: (id: Id) => `dep:${id}`,
  unit: (id: Id) => `unit:${id}`,
  person: (id: Id) => `per:${id}`,
} as const;

// ---- Mantıksal ağaç (görünürlükten bağımsız) ----

interface TNode {
  id: string;
  kind: ChartNodeKind;
  refId: Id | null;
  person: Person | null;
  children: TNode[];
  /** Tüm alt düğüm sayısı. */
  desc: number;
  /** Kişiyse kap dışı yöneticisinin düğüm kimliği (kesikli kenar). */
  dashedFrom: string | null;
}

const collator = new Intl.Collator('tr', { sensitivity: 'base', numeric: true });
function byName(a: Person, b: Person): number {
  return collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export interface ChartStructure {
  root: TNode;
  byId: Map<string, TNode>;
  parentOf: Map<string, string | null>;
}

/** Durumun tam ağacı (yalnız aktif kişiler). Daraltma/ayrıntı uygulanmaz. */
export function buildStructure(s: OrgState): ChartStructure {
  const depts = new Map(s.departments.map((d) => [d.id, d]));
  const units = new Map(s.units.map((u) => [u.id, u]));
  const people = s.people.filter((p) => p.active);
  const personById = new Map(people.map((p) => [p.id, p]));

  const containerOf = (p: Person): string | null => {
    const u = p.unitId ? units.get(p.unitId) : undefined;
    if (u && u.departmentId === p.departmentId && depts.has(u.departmentId)) return nodeIds.unit(u.id);
    return depts.has(p.departmentId) ? nodeIds.department(p.departmentId) : null;
  };
  const cont = new Map<Id, string>();
  for (const p of people) {
    const c = containerOf(p);
    if (c) cont.set(p.id, c);
  }

  // Ağaç ebeveyni: aynı kaptaki etkin yönetici, yoksa kap.
  const parent = new Map<Id, string>();
  const dashed = new Map<Id, string>();
  for (const p of people) {
    const c = cont.get(p.id);
    if (!c) continue;
    const m = p.managerId ? personById.get(p.managerId) : undefined;
    const mc = m ? cont.get(m.id) : undefined;
    if (m && mc === c && m.id !== p.id) parent.set(p.id, nodeIds.person(m.id));
    else {
      parent.set(p.id, c);
      if (m && mc && m.id !== p.id) dashed.set(p.id, nodeIds.person(m.id));
    }
  }
  // Döngü (doğrulama dışı veri): döngüdeki kişi kabına bağlanır.
  for (const p of people) {
    const seen = new Set<string>([p.id]);
    let cur = parent.get(p.id);
    while (cur?.startsWith('per:')) {
      const id = cur.slice(4);
      if (seen.has(id)) {
        if (id === p.id) parent.set(p.id, cont.get(p.id)!);
        break;
      }
      seen.add(id);
      cur = parent.get(id);
    }
  }

  const byId = new Map<string, TNode>();
  const mk = (id: string, kind: ChartNodeKind, refId: Id | null, person: Person | null = null): TNode => {
    const n: TNode = { id, kind, refId, person, children: [], desc: 0, dashedFrom: null };
    byId.set(id, n);
    return n;
  };
  const root = mk(nodeIds.root, 'root', null);
  for (const d of s.departments) root.children.push(mk(nodeIds.department(d.id), 'department', d.id));
  const unitNodes: TNode[] = [];
  for (const u of s.units) {
    if (!depts.has(u.departmentId)) continue;
    unitNodes.push(mk(nodeIds.unit(u.id), 'unit', u.id));
  }
  for (const p of people) {
    if (!cont.has(p.id)) continue;
    mk(nodeIds.person(p.id), 'person', p.id, p).dashedFrom = dashed.get(p.id) ?? null;
  }

  // Kişi çocukları: kap sorumlusu önce, sonra soyadı/adı (tr).
  const heads = new Set<string>();
  for (const d of s.departments) if (d.headPersonId) heads.add(`${nodeIds.department(d.id)}|${d.headPersonId}`);
  for (const u of s.units) if (u.headPersonId) heads.add(`${nodeIds.unit(u.id)}|${u.headPersonId}`);
  const kids = new Map<string, Person[]>();
  for (const p of people) {
    const par = parent.get(p.id);
    if (!par) continue;
    const list = kids.get(par) ?? [];
    list.push(p);
    kids.set(par, list);
  }
  for (const [par, list] of kids) {
    list.sort((a, b) => {
      const ha = heads.has(`${par}|${a.id}`) ? 0 : 1;
      const hb = heads.has(`${par}|${b.id}`) ? 0 : 1;
      return ha - hb || byName(a, b);
    });
    const node = byId.get(par);
    if (node) node.children.push(...list.map((p) => byId.get(nodeIds.person(p.id))!));
  }
  for (const u of unitNodes) {
    const unit = units.get(u.refId!)!;
    byId.get(nodeIds.department(unit.departmentId))!.children.push(u);
  }

  const parentOf = new Map<string, string | null>([[root.id, null]]);
  const count = (n: TNode): number => {
    let c = 0;
    for (const k of n.children) {
      parentOf.set(k.id, n.id);
      c += 1 + count(k);
    }
    n.desc = c;
    return c;
  };
  count(root);
  return { root, byId, parentOf };
}

// ---- Yerleşim ----

interface LNode {
  node: TNode | null;
  /** Izgara satırı: bu satırdaki kişiler ve sütun sayısı. */
  row: { members: TNode[]; cols: number } | null;
  /** Dikey liste bloğu (stackDepartments): düğümler ve blok sol üstüne göre konumları. */
  block?: { node: TNode; dx: number; dy: number }[];
  w: number;
  h: number;
  children: LNode[];
}

export function layoutChart(s: OrgState, o: LayoutOptions): ChartLayout {
  const { root } = buildStructure(s);
  const { collapsed, detail, match } = o;
  const depCols = detail === 'departments' && o.departmentColumns ? Math.max(1, Math.floor(o.departmentColumns)) : 0;

  const visibleKids = (n: TNode): TNode[] => {
    if (collapsed.has(n.id)) return [];
    if (detail === 'departments' && n.kind === 'department') return [];
    if (detail === 'units') {
      if (n.kind === 'unit' || n.kind === 'person') return [];
      if (n.kind === 'department') return n.children.filter((c) => c.kind === 'unit');
    }
    return n.children;
  };

  // eşleşme: alt ağaçta (gizliler dahil) eşleşen kişi var mı
  const matched = new Map<string, boolean>();
  const markMatch = (n: TNode): boolean => {
    let m = n.person !== null && match !== undefined && match(n.person);
    for (const k of n.children) if (markMatch(k)) m = true;
    matched.set(n.id, m);
    return m;
  };
  if (match) markMatch(root);

  const inGrid = new Set<string>();
  const order: TNode[] = [];
  const parentId = new Map<string, string | null>([[root.id, null]]);

  const stack = detail === 'people' && o.stackDepartments === true;
  // Departman alt ağacını girintili dikey listeye dizer; ilk çocuk GAP_LEVEL, sonrakiler LIST_GAP aşağıda.
  const toBlock = (dep: TNode): LNode => {
    const block: { node: TNode; dx: number; dy: number }[] = [];
    let w = 0;
    const place = (t: TNode, dx: number, dy: number): number => {
      order.push(t);
      block.push({ node: t, dx, dy });
      w = Math.max(w, dx + BASE[t.kind].w);
      let bottom = dy + BASE[t.kind].h;
      let gap = GAP_LEVEL;
      for (const k of visibleKids(t)) {
        parentId.set(k.id, t.id);
        inGrid.add(k.id);
        bottom = place(k, dx + LIST_INDENT, bottom + gap);
        gap = LIST_GAP;
      }
      return bottom;
    };
    const h = place(dep, 0, 0);
    return { node: null, row: null, block, w, h, children: [] };
  };

  const toL = (n: TNode): LNode => {
    if (stack && n.kind === 'department') return toBlock(n);
    order.push(n);
    const kids = visibleKids(n);
    const depGrid = n.kind === 'root' && depCols > 0 && depCols < kids.length;
    const leaves = depGrid ? kids : kids.filter((k) => k.kind === 'person' && visibleKids(k).length === 0);
    const minLeaves = o.leafRows ? GRID_MIN : LEAF_COLUMN_MIN;
    const gridded = depGrid || leaves.length >= minLeaves ? new Set(leaves) : new Set<TNode>();
    const children: LNode[] = [];
    for (const k of kids) {
      parentId.set(k.id, n.id);
      if (gridded.has(k)) continue;
      const l = toL(k);
      children.push(l);
    }
    if (gridded.size > 0) {
      const members = kids.filter((k) => gridded.has(k));
      const cols = depGrid ? depCols : gridColumns(members.length);
      const mb = BASE[members[0]!.kind];
      const w = GRID_GUTTER + cols * mb.w + (cols - 1) * GRID_COL_GAP;
      let head: LNode | null = null;
      let tail: LNode | null = null;
      for (let i = 0; i < members.length; i += cols) {
        const row: LNode = { node: null, row: { members: members.slice(i, i + cols), cols }, w, h: mb.h, children: [] };
        for (const m of row.row!.members) {
          order.push(m);
          inGrid.add(m.id);
        }
        if (tail) tail.children.push(row);
        else head = row;
        tail = row;
      }
      children.push(head!);
    }
    return { node: n, row: null, w: BASE[n.kind].w, h: BASE[n.kind].h, children };
  };
  const lroot = toL(root);
  const hiddenKinds = (n: TNode): HiddenCounts => {
    const h: HiddenCounts = { departments: 0, units: 0, people: 0 };
    const vis = collapsed.has(n.id) ? new Set<TNode>() : new Set(visibleKids(n));
    for (const k of n.children) {
      if (vis.has(k)) continue;
      if (k.kind === 'department') h.departments += 1;
      else if (k.kind === 'unit') h.units += 1;
      else if (k.kind === 'person') h.people += 1 + k.desc;
    }
    return h;
  };
  const hiddenCount = (n: TNode): number => {
    if (collapsed.has(n.id)) return n.desc;
    const vis = new Set(visibleKids(n));
    let c = 0;
    for (const k of n.children) if (!vis.has(k)) c += 1 + k.desc;
    return c;
  };

  const h = hierarchy<LNode>(lroot, (d) => d.children);
  tree<LNode>()
    .nodeSize([1, 1])
    .separation((a, b) => (a.data.w + b.data.w) / 2 + (a.parent === b.parent ? GAP_SIBLING : GAP_COUSIN))(h);

  // her derinlik bir satır: satır yüksekliği o derinlikteki en yüksek kart
  const maxH: number[] = [];
  h.each((d) => { maxH[d.depth] = Math.max(maxH[d.depth] ?? 0, d.data.h); });
  const top: number[] = [0];
  for (let d = 1; d < maxH.length; d++) top[d] = top[d - 1]! + maxH[d - 1]! + GAP_LEVEL;

  const pos = new Map<string, { x: number; y: number }>();
  h.each((d) => {
    const cx = d.x ?? 0;
    const y = top[d.depth]!;
    if (d.data.node) pos.set(d.data.node.id, { x: cx - d.data.w / 2, y });
    else if (d.data.block) for (const b of d.data.block) pos.set(b.node.id, { x: cx - d.data.w / 2 + b.dx, y: y + b.dy });
    else if (d.data.row) {
      const left = cx - d.data.w / 2 + GRID_GUTTER;
      d.data.row.members.forEach((m, c) => pos.set(m.id, { x: left + c * (BASE[m.kind].w + GRID_COL_GAP), y }));
    }
  });

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  for (const n of order) {
    const p = pos.get(n.id)!;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + BASE[n.kind].w);
    maxY = Math.max(maxY, p.y + BASE[n.kind].h);
  }
  const k = DETAIL_K[detail];

  const shown = new Set(order.map((n) => n.id));
  const nodes: LaidOutNode[] = order.map((n) => {
    const p = pos.get(n.id)!;
    return {
      id: n.id,
      kind: n.kind,
      refId: n.refId,
      x: (p.x - minX) * k,
      y: p.y * k,
      w: BASE[n.kind].w * k,
      h: BASE[n.kind].h * k,
      parentId: parentId.get(n.id) ?? null,
      collapsed: collapsed.has(n.id),
      hiddenChildCount: hiddenCount(n),
      hidden: hiddenKinds(n),
      dimmed: match ? !matched.get(n.id) : false,
    };
  });

  const edges: LaidOutEdge[] = [];
  for (const n of order) {
    const par = parentId.get(n.id);
    if (par) edges.push({ id: `${par}>${n.id}`, from: par, to: n.id, style: 'solid', route: inGrid.has(n.id) ? 'comb' : 'elbow' });
  }
  for (const n of order) {
    if (n.dashedFrom && shown.has(n.dashedFrom)) {
      edges.push({ id: `${n.dashedFrom}~${n.id}`, from: n.dashedFrom, to: n.id, style: 'dashed', route: 'curve' });
    }
  }

  return { nodes, edges, bounds: { w: (maxX - minX) * k, h: maxY * k } };
}

/**
 * Departman görünümü için ızgara sütun sayısı: dengeli seçenekler (her satır dolu ya da bir eksik) arasında, verilen
 * alana sığınca kartı en büyük gösteren; kart boyu departman bandının üst sınırında (eşik) kesilir, eşitlikte
 * daha çok sütun (daha yatay, ağaç görünümüne yakın) seçilir.
 */
export function departmentColumnsFor(s: OrgState, avail: { w: number; h: number }): number {
  const n = s.departments.length;
  if (n <= 1) return 1;
  const cap = DETAIL_THRESHOLDS.units * DETAIL_K.departments;
  const options = [...new Set(Array.from({ length: n }, (_, r) => Math.ceil(n / (r + 1))))].sort((a, b) => b - a);
  let best = options[0]!;
  let bestEff = -1;
  for (const cols of options) {
    const b = layoutChart(s, { collapsed: new Set(), detail: 'departments', departmentColumns: cols }).bounds;
    const eff = Math.min(cap, Math.min(avail.w / Math.max(1, b.w), avail.h / Math.max(1, b.h)) * DETAIL_K.departments);
    if (eff > bestEff + 1e-6) {
      best = cols;
      bestEff = eff;
    }
  }
  return best;
}

/**
 * Çizilecek kenarlar: ağaç kenarları her zaman; kesikli (kap dışı yönetici) bağı yalnız uçlarından biri etkinken
 * (üzerine gelinen, odaktaki, seçili ya da kartı açık düğüm). Kişi görünümünde kalabalık eğriler şemayı örtmesin.
 */
export function shownEdges(edges: readonly LaidOutEdge[], active: ReadonlySet<string>, showAll = false): LaidOutEdge[] {
  if (showAll) return [...edges];
  return edges.filter((e) => e.style === 'solid' || active.has(e.from) || active.has(e.to));
}

/**
 * Kişi düzeyinde yaprakların dizilişi: yan yana (leafRows) ya da sütun. Tam (daraltmasız) şemayı verilen alana
 * (dolgu düşülmüş, ekran pikseli) sığdıran ölçeği büyük olan seçilir (en çok 1; eşitse yan yana: küçük ekip tek satırda
 * okunur). Büyük örgütte sütun kazanır (yan yana çok geniş).
 */
export function leafRowsFor(s: OrgState, avail: { w: number; h: number }): boolean {
  const scale = (b: { w: number; h: number }) => Math.min(1, avail.w / Math.max(1, b.w), avail.h / Math.max(1, b.h));
  const none = new Set<string>();
  const row = scale(layoutChart(s, { collapsed: none, detail: 'people', leafRows: true }).bounds);
  const col = scale(layoutChart(s, { collapsed: none, detail: 'people' }).bounds);
  return row >= col - 1e-9;
}

export interface PeopleArrangement { leafRows: boolean; stackDepartments: boolean }

/**
 * Kişi düzeyi dizilişi: önce yaprak düzeni (leafRowsFor); sonra departmanları dikey liste yapmak, tam şemayı verilen
 * alana daha büyük ölçekle sığdırıyorsa ve bu ölçek kişi eşiğine (DETAIL_THRESHOLDS.people) ulaşıyorsa (şemanın
 * tamamı kişi ayrıntısında okunur: küçük ekip) seçilir. Eşitlikte ve büyük örgütte (hiçbir diziliş eşiğe ulaşmaz)
 * mevcut ağaç kalır; büyük şemanın yerleşimi hiçbir genişlikte değişmez. Deterministik.
 */
export function peopleArrangementFor(s: OrgState, avail: { w: number; h: number }): PeopleArrangement {
  const scale = (b: { w: number; h: number }) => Math.min(1, avail.w / Math.max(1, b.w), avail.h / Math.max(1, b.h));
  const none = new Set<string>();
  const leafRows = leafRowsFor(s, avail);
  const base = scale(layoutChart(s, { collapsed: none, detail: 'people', leafRows }).bounds);
  const stacked = scale(layoutChart(s, { collapsed: none, detail: 'people', stackDepartments: true }).bounds);
  return { leafRows, stackDepartments: stacked >= DETAIL_THRESHOLDS.people && stacked > base + 1e-9 };
}
