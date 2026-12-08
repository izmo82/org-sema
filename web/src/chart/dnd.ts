/**
 * Sürükle-bırak kuralları (saf): bir düğümü başka bir düğüme bırakmak hangi senaryo işlemine dönüşür?
 *
 * - Kişi → kişi: o kişiye bağlanır; onun departmanına ve (departmanıyla tutarlıysa) birimine geçer.
 * - Kişi → birim: birimin köküne geçer; yöneticisi birim sorumlusu (sorumlu kendisiyse ya da ayrılmışsa yöneticisiz).
 * - Kişi → departman: birimsiz, yöneticisi departman sorumlusu (yoksa yöneticisiz).
 * - Birim → departman: birim taşınır (üyeleri onunla gider).
 * Geçersiz bırakmalar bir neden taşır; arayüz bu nedeni duyurur. Kararlar `applyOps` ile birebir tutarlıdır.
 */
import type { Id, OpBody, OrgState, Person } from '@os/domain';
import { wouldCycle } from '@os/domain';
import { t } from '../i18n/tr.ts';
import { nodeIds } from './layout.ts';

export type DragSource = { kind: 'person'; id: Id } | { kind: 'unit'; id: Id };
export type DropTarget = { kind: 'person'; id: Id } | { kind: 'unit'; id: Id } | { kind: 'department'; id: Id };
export type DropReason = 'cycle' | 'self' | 'invalidTarget' | 'noop';
export type DropVerdict = { ok: true; body: OpBody } | { ok: false; reason: DropReason };

const no = (reason: DropReason): DropVerdict => ({ ok: false, reason });

interface Lookup {
  person(id: Id): Person | undefined;
  unitDept(id: Id): Id | undefined;
  unitHead(id: Id): Id | null | undefined;
  deptHead(id: Id): Id | null | undefined;
}

function lookup(s: OrgState): Lookup {
  const people = new Map(s.people.map((p) => [p.id, p]));
  const units = new Map(s.units.map((u) => [u.id, u]));
  const depts = new Map(s.departments.map((d) => [d.id, d]));
  return {
    person: (id) => people.get(id),
    unitDept: (id) => units.get(id)?.departmentId,
    unitHead: (id) => (units.has(id) ? units.get(id)!.headPersonId : undefined),
    deptHead: (id) => (depts.has(id) ? depts.get(id)!.headPersonId : undefined),
  };
}

/** Sorumlu kişi yönetici olabilir mi: kendisi değil, var ve etkin. Değilse yöneticisiz. */
function headAsManager(L: Lookup, src: Id, head: Id | null | undefined): Id | null {
  if (!head || head === src) return null;
  const h = L.person(head);
  return h && h.active ? head : null;
}

function judgePerson(
  L: Lookup,
  p: Person,
  dst: DropTarget,
  cycles: (managerId: Id) => boolean,
): DropVerdict {
  let toDepartmentId: Id;
  let toUnitId: Id | null;
  let toManagerId: Id | null;
  switch (dst.kind) {
    case 'person': {
      const t = L.person(dst.id);
      if (!t || !t.active) return no('invalidTarget');
      if (t.id === p.id) return no('self');
      toDepartmentId = t.departmentId;
      toUnitId = t.unitId !== null && L.unitDept(t.unitId) === t.departmentId ? t.unitId : null;
      toManagerId = t.id;
      break;
    }
    case 'unit': {
      const dep = L.unitDept(dst.id);
      if (dep === undefined) return no('invalidTarget');
      toDepartmentId = dep;
      toUnitId = dst.id;
      toManagerId = headAsManager(L, p.id, L.unitHead(dst.id));
      break;
    }
    case 'department': {
      const head = L.deptHead(dst.id);
      if (head === undefined) return no('invalidTarget');
      toDepartmentId = dst.id;
      toUnitId = null;
      toManagerId = headAsManager(L, p.id, head);
      break;
    }
  }
  if (toManagerId !== null && cycles(toManagerId)) return no('cycle');
  if (p.departmentId === toDepartmentId && p.unitId === toUnitId && p.managerId === toManagerId) return no('noop');
  return { ok: true, body: { kind: 'movePerson', personId: p.id, toDepartmentId, toUnitId, toManagerId } };
}

function judgeUnit(L: Lookup, unitDept: Id | undefined, unitId: Id, dst: DropTarget): DropVerdict {
  if (unitDept === undefined || dst.kind !== 'department') return no('invalidTarget');
  if (L.deptHead(dst.id) === undefined) return no('invalidTarget');
  if (dst.id === unitDept) return no('noop');
  return { ok: true, body: { kind: 'moveUnit', unitId, toDepartmentId: dst.id } };
}

/** Tek bırakmanın kararı. Sürükleme sırasında her kare için değil; bkz. `createDropJudge`. */
export function dropToOp(s: OrgState, src: DragSource, dst: DropTarget): DropVerdict {
  const L = lookup(s);
  if (src.kind === 'unit') return judgeUnit(L, L.unitDept(src.id), src.id, dst);
  const p = L.person(src.id);
  if (!p || !p.active) return no('invalidTarget');
  return judgePerson(L, p, dst, (m) => wouldCycle(s, p.id, m));
}

/**
 * Sürükleme başına bir kez: kaynağın tüm astları (yönetici zincirinin tersi) önceden çıkarılır; sonra her hedef O(1).
 * `dropToOp` ile aynı kararı verir (test: büyük örgütte her hedef için).
 */
export function createDropJudge(s: OrgState, src: DragSource): (dst: DropTarget) => DropVerdict {
  const L = lookup(s);
  if (src.kind === 'unit') {
    const dep = L.unitDept(src.id);
    return (dst) => judgeUnit(L, dep, src.id, dst);
  }
  const p = L.person(src.id);
  if (!p || !p.active) return () => no('invalidTarget');
  const reports = new Map<Id, Id[]>();
  for (const q of s.people) {
    if (q.managerId === null) continue;
    const list = reports.get(q.managerId);
    if (list) list.push(q.id);
    else reports.set(q.managerId, [q.id]);
  }
  // p ve tüm astları: yönetici bunlardan biri olursa zincir p'ye geri döner.
  const below = new Set<Id>([p.id]);
  const queue: Id[] = [p.id];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const r of reports.get(cur) ?? []) {
      if (!below.has(r)) {
        below.add(r);
        queue.push(r);
      }
    }
  }
  return (dst) => judgePerson(L, p, dst, (m) => below.has(m));
}

/**
 * Kopyanın üstündeki etiket. Geçerli hedefte iniş yeri ("<ad> altına"); geçersiz hedefte reddeden kartın adı ve kısa
 * neden ("<ad>: <neden>"; kopya kartın yanında durduğu için hangi kartın reddettiği etiketten okunur). "Zaten burada"
 * ret değildir, ad eklenmez.
 */
export function dragChipText(v: DropVerdict, target: string): string {
  if (v.ok) return t('dnd.chip.valid', { target });
  const reason = t(`dnd.chip.${v.reason}`);
  return v.reason === 'noop' || !target ? reason : t('dnd.chip.refused', { target, reason });
}

// ---- Düğüm kimliği ↔ kaynak/hedef ----

const GHOST = '~was';

export function sourceOfNode(nodeId: string): DragSource | null {
  if (nodeId.endsWith(GHOST)) return null;
  if (nodeId.startsWith('per:')) return { kind: 'person', id: nodeId.slice(4) };
  if (nodeId.startsWith('unit:')) return { kind: 'unit', id: nodeId.slice(5) };
  return null;
}

export function targetOfNode(nodeId: string): DropTarget | null {
  if (nodeId.endsWith(GHOST) || nodeId === nodeIds.root) return null;
  if (nodeId.startsWith('per:')) return { kind: 'person', id: nodeId.slice(4) };
  if (nodeId.startsWith('unit:')) return { kind: 'unit', id: nodeId.slice(5) };
  if (nodeId.startsWith('dep:')) return { kind: 'department', id: nodeId.slice(4) };
  return null;
}

export function nodeOfTarget(t: DropTarget): string {
  return t.kind === 'person' ? nodeIds.person(t.id) : t.kind === 'unit' ? nodeIds.unit(t.id) : nodeIds.department(t.id);
}

// ---- Klavye: oklarla hedefler arasında ----

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';
export interface TargetPoint { id: string; cx: number; cy: number }

/**
 * Basılan yöndeki en yakın hedef. Önce yönün konisi (dik sapma ≤ 2 × ilerleme) aranır; boşsa yarı düzlem.
 * Puan: ilerleme + 2 × dik sapma. O yönde hiç hedef yoksa null.
 */
export function nextTarget(points: TargetPoint[], from: { cx: number; cy: number }, key: string, excludeId: string | null): string | null {
  const axis = key === 'ArrowLeft' || key === 'ArrowRight' ? 'x' : key === 'ArrowUp' || key === 'ArrowDown' ? 'y' : null;
  if (!axis) return null;
  const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  let best: string | null = null;
  let bestScore = Infinity;
  let bestCone = false;
  for (const p of points) {
    if (p.id === excludeId) continue;
    const dx = p.cx - from.cx;
    const dy = p.cy - from.cy;
    const ahead = (axis === 'x' ? dx : dy) * sign;
    const side = Math.abs(axis === 'x' ? dy : dx);
    if (ahead <= 0) continue;
    const cone = side <= ahead * 2;
    const score = ahead + side * 2;
    if ((cone && !bestCone) || (cone === bestCone && score < bestScore)) {
      best = p.id;
      bestScore = score;
      bestCone = cone;
    }
  }
  return best;
}

export interface CopySpot { x: number; y: number; side: 'right' | 'left' | 'below' | 'above' }
type Box = { x: number; y: number; w: number; h: number };
const boxesHit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** İki kutu arasındaki boşluk (örtüşüyor ya da değiyorsa 0). */
const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)));

/**
 * Etiketin sol kenarının kopyanın sol kenarına göre yeri. Etiket kopyanın üstünde durur ve hedefe bakan kenarla
 * hizalanır: sol yerde sağ kenarlar hizalı (etiket hedefin hemen yanında biter), öbür yerlerde sol kenarlar hizalı.
 */
export function chipOffset(side: CopySpot['side'] | null, copyW: number, chipW: number): number {
  return side === 'left' ? copyW - chipW : 0;
}

/**
 * Sürüklemede kopyanın yeri (klavye ve, bir kartın üstündeyken, işaretçi): hedefin kutusunun yanında, hedefi ve adını
 * örtmeden. Sıra masaüstünde sağ → sol → alt, telefonda alt → sağ → sol; başka bir kartla çakışmayan ilk yer seçilir
 * (hedef ve `ignore` engel değil). Yanlarda üst kenarla hizalı; altta kopyanın üstündeki etiket (`chip`) hedefe
 * binmesin diye etiket payı kadar aşağıda. Hiçbiri boş değilse ilk tercih. Ölçüler dünya biriminde.
 *
 * Kopya üzerinde durulan karta ait görünmeli: boş bir yerde başka bir kart kopyaya (etiketiyle birlikte) hedeften daha
 * yakınsa o yer atlanır. Sıradaki yerlerden sonra iki yan yer daha denenir: etiket payı kadar aşağı kaydırılmış sağ ve
 * sol (etiket hedefin üst kenarı hizasında, kopya yarım sıra aşağıda). Hiçbir boş yer bu koşulu sağlamıyorsa komşusuna
 * en uzak boş yer seçilir.
 *
 * `chipW` etiketin genişliği (verilmezse kopya kadar; yeri `chipOffset`): kopyadan geniş etiket de başka karta ve
 * tuval dışına taşmaz.
 *
 * `bounds` (görünür tuval) verilirse: tuvalden taşan yer boş sayılmaz, son seçenek olarak hedefin üstü de denenir;
 * hiçbiri boş değilse her yer tuvale sığdırılır ve hedefle en az örtüşen seçilir (dar telefon tuvali, işaretçi modu).
 */
export function keyboardCopySpot(
  target: HitRect,
  copy: { w: number; h: number },
  nodes: readonly HitRect[],
  opts: { gap: number; chip: number; chipW?: number; phone?: boolean; ignore?: string; bounds?: Box; pad?: number },
): CopySpot {
  const { gap, chip, bounds } = opts;
  const pad = opts.pad ?? 0;
  const chipW = opts.chipW ?? copy.w;
  /** Etiket şeridi: etiket kopyadan darsa da kopya genişliğinde boş tutulur. */
  const bandW = Math.max(copy.w, chipW);
  const spots: Record<CopySpot['side'], CopySpot> = {
    right: { x: target.x + target.w + gap, y: target.y, side: 'right' },
    left: { x: target.x - gap - copy.w, y: target.y, side: 'left' },
    below: { x: target.x, y: target.y + target.h + gap + chip, side: 'below' },
    above: { x: target.x, y: target.y - gap - copy.h, side: 'above' },
  };
  const order: CopySpot['side'][] = opts.phone ? ['below', 'right', 'left'] : ['right', 'left', 'below'];
  if (bounds) order.push('above');
  const others = nodes.filter((n) => n.id !== target.id && n.id !== opts.ignore);
  const body = (s: CopySpot): Box => ({ x: s.x, y: s.y, w: copy.w, h: copy.h });
  const label = (s: CopySpot, w: number): Box => ({ x: s.x + chipOffset(s.side, copy.w, w), y: s.y - chip, w, h: chip });
  const free = (s: CopySpot) => {
    // etiket kopyanın üstünde durduğu için onun payı da boş olmalı
    const parts = [label(s, bandW), body(s)];
    if (bounds && parts.some((p) => p.x < bounds.x + pad || p.x + p.w > bounds.x + bounds.w - pad || p.y < bounds.y + pad || p.y + p.h > bounds.y + bounds.h - pad)) return false;
    return !others.some((n) => parts.some((p) => boxesHit(p, n)));
  };
  const reach = (s: CopySpot, to: Box) => Math.min(boxGap(label(s, chipW), to), boxGap(body(s), to));
  /** En yakın komşu kartın uzaklığı (komşu yoksa sonsuz). */
  const away = (s: CopySpot) => others.reduce((m, n) => Math.min(m, reach(s, n)), Infinity);
  const candidates: CopySpot[] = [
    ...order.map((side) => spots[side]),
    { ...spots.right, y: target.y + chip },
    { ...spots.left, y: target.y + chip },
  ];
  let loose: CopySpot | null = null;
  let looseAway = -1;
  for (const s of candidates) {
    if (!free(s)) continue;
    const a = away(s);
    if (a >= reach(s, target) - 1e-6) return s;
    if (a > looseAway) { loose = s; looseAway = a; }
  }
  if (loose) return loose;
  if (!bounds) return spots[order[0]!];
  // hedef boşluk kadar büyütülerek ölçülür: sığdırma kopyayı hedefe yapıştırdıysa (boşluk kalmadıysa) o yer de cezalanır
  const T = { x: target.x - gap, y: target.y - gap, w: target.w + 2 * gap, h: target.h + 2 * gap };
  const overlap = (s: { x: number; y: number }) =>
    Math.max(0, Math.min(s.x + copy.w, T.x + T.w) - Math.max(s.x, T.x))
    * Math.max(0, Math.min(s.y + copy.h, T.y + T.h) - Math.max(s.y - chip, T.y));
  let best: CopySpot | null = null;
  let bestOv = Infinity;
  for (const side of order) {
    const c = clampCopy(spots[side], { w: copy.w, h: copy.h, chipW: bandW, chipH: chip, chipDx: chipOffset(side, copy.w, bandW) }, bounds, pad);
    const ov = overlap(c);
    if (ov < bestOv) { best = { ...c, side }; bestOv = ov; }
  }
  return best!;
}

/**
 * Kopyanın sol üst köşesini, kopya ve üstündeki etiket görünür tuvalin içinde kalacak biçimde kaydırır; `pad` kenar
 * payı. Etiketin sol kenarı kopyanın sol kenarından `chipDx` uzakta (verilmezse 0: sol kenarlar hizalı; bkz.
 * `chipOffset`). Tuval daha darsa sol/üst kenara yaslanır (etiket kesilmez, kopya sağdan taşar).
 */
export function clampCopy(
  pos: { x: number; y: number },
  size: { w: number; h: number; chipW: number; chipH: number; chipDx?: number },
  bounds: { x: number; y: number; w: number; h: number },
  pad: number,
): { x: number; y: number } {
  const dx = size.chipDx ?? 0;
  const minX = bounds.x + pad - Math.min(0, dx);
  const maxX = bounds.x + bounds.w - pad - Math.max(size.w, dx + size.chipW);
  const minY = bounds.y + pad + size.chipH;
  const maxY = bounds.y + bounds.h - pad - size.h;
  return { x: Math.max(minX, Math.min(pos.x, maxX)), y: Math.max(minY, Math.min(pos.y, maxY)) };
}

// ---- İşaretçi altındaki düğüm ----

export interface HitRect { id: string; x: number; y: number; w: number; h: number }

/** Dünya koordinatındaki nokta hangi düğümün dikdörtgeninde? Üstte çizilen (sonraki) önce. */
export function hitTest(nodes: readonly HitRect[], point: { x: number; y: number }, accept?: (id: string) => boolean): string | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!;
    if (point.x < n.x || point.y < n.y || point.x > n.x + n.w || point.y > n.y + n.h) continue;
    if (accept && !accept(n.id)) continue;
    return n.id;
  }
  return null;
}
