// "Taşı…" iletişim kutusunun modeli (saf; Task 17 fix round 1, R5b). Sürüklemeye tek işaretçili seçenek (WCAG 2.2 SC
// 2.5.7): kişi için hedef departman / birim / yönetici, birim için hedef departman seçilir. Seçim bir bırakma hedefine
// çevrilir (yönetici seçiliyse o kişi, yoksa birim, o da yoksa departman) ve karar sürükle-bırakla birebir aynı yerden
// gelir (dnd.ts `dropToOp`): aynı işlem, aynı doğrulama, aynı Türkçe ret nedeni.
import { wouldCycle, type Department, type Id, type OpBody, type OrgState, type Person, type Unit } from '@os/domain';
import { dropToOp, sourceOfNode, type DragSource, type DropTarget, type DropVerdict } from '../chart/dnd.ts';

/** Seçim. Boş birim: birimsiz (departman kökü); boş yönetici: birim ya da departman sorumlusu (bırakmadaki gibi). */
export interface MoveForm { departmentId: Id; unitId: Id | ''; managerId: Id | '' }

const collator = new Intl.Collator('tr');
const byName = (a: Person, b: Person) => collator.compare(`${a.firstName} ${a.lastName}`, `${b.firstName} ${b.lastName}`);
const fullName = (p: Person) => `${p.firstName} ${p.lastName}`;

/** Şema düğümünden kaynak: etkin kişi ya da var olan birim (hayalet, departman, kök değil). */
export function moveSourceFor(s: OrgState, nodeId: string | null): DragSource | null {
  if (!nodeId) return null;
  const src = sourceOfNode(nodeId);
  if (!src) return null;
  if (src.kind === 'person') return s.people.some((p) => p.id === src.id && p.active) ? src : null;
  return s.units.some((u) => u.id === src.id) ? src : null;
}

/** Seçim kişinin bugünkü departmanı ve birimi mi? */
const atCurrentPlace = (p: Person, f: MoveForm) => f.departmentId === p.departmentId && f.unitId === (p.unitId ?? '');

/**
 * Yönetici olabilecekler: seçilen departman ve birimdeki (birimsizde departman kökündeki) etkin kişiler; kaynak ve alt
 * ağacı hariç. Seçim kişinin bugünkü yeriyse bugünkü yöneticisi de (başka birimde ya da departman kökünde olabilir:
 * birim sorumlusunun müdürü, matris yönetici; Task 17 fix round 2, Z8) seçeneklerdedir.
 */
function managersFor(s: OrgState, personId: Id, f: MoveForm): Person[] {
  const me = s.people.find((p) => p.id === personId);
  const current = me && atCurrentPlace(me, f) ? me.managerId : null;
  return s.people
    .filter((p) => p.active && p.id !== personId && (p.id === current || (p.departmentId === f.departmentId && (f.unitId ? p.unitId === f.unitId : p.unitId === null))))
    .filter((p) => !wouldCycle(s, personId, p.id))
    .sort(byName);
}

/** Açılış: kaynağın bugünkü yeri ve bugünkü yöneticisi (karar "Zaten burada"; gönderim kapalı). */
export function moveDefaults(s: OrgState, src: DragSource): MoveForm {
  if (src.kind === 'unit') {
    const u = s.units.find((x) => x.id === src.id);
    return { departmentId: u?.departmentId ?? s.departments[0]?.id ?? '', unitId: '', managerId: '' };
  }
  const p = s.people.find((x) => x.id === src.id);
  if (!p) return { departmentId: s.departments[0]?.id ?? '', unitId: '', managerId: '' };
  const f: MoveForm = { departmentId: p.departmentId, unitId: p.unitId ?? '', managerId: '' };
  const m = p.managerId;
  return m && managersFor(s, p.id, f).some((x) => x.id === m) ? { ...f, managerId: m } : f;
}

export function moveOptions(s: OrgState, src: DragSource, f: MoveForm): { departments: Department[]; units: Unit[]; managers: Person[] } {
  if (src.kind === 'unit') return { departments: s.departments, units: [], managers: [] };
  return {
    departments: s.departments,
    units: s.units.filter((u) => u.departmentId === f.departmentId),
    managers: managersFor(s, src.id, f),
  };
}

/** Alan değişimi: departman değişince birim ve yönetici, birim değişince yönetici sıfırlanır (seçenekler değişir). */
export function moveFormChange(f: MoveForm, field: keyof MoveForm, value: string): MoveForm {
  if (field === 'departmentId') return { departmentId: value, unitId: '', managerId: '' };
  if (field === 'unitId') return { ...f, unitId: value, managerId: '' };
  return { ...f, managerId: value };
}

/** Seçimin bırakma hedefi: yönetici > birim > departman. */
export function moveTarget(src: DragSource, f: MoveForm): DropTarget {
  if (src.kind === 'person' && f.managerId) return { kind: 'person', id: f.managerId };
  if (src.kind === 'person' && f.unitId) return { kind: 'unit', id: f.unitId };
  return { kind: 'department', id: f.departmentId };
}

/**
 * Karar: sürükle-bırakla aynı (dropToOp). Seçim kişinin bugünkü yeri ve bugünkü yöneticisiyse "Zaten burada": bırakma
 * hedefi yöneticinin birimine taşırdı (matris yönetici), oysa kullanıcı hiçbir şeyi değiştirmedi (Z8).
 */
export function moveVerdict(s: OrgState, src: DragSource, f: MoveForm): DropVerdict {
  if (src.kind === 'person') {
    const p = s.people.find((x) => x.id === src.id);
    if (p && p.active && atCurrentPlace(p, f) && f.managerId === (p.managerId ?? '')) return { ok: false, reason: 'noop' };
  }
  return dropToOp(s, src, moveTarget(src, f));
}

/** Sonuç satırı için adlar (işlemden): yeni departman, birim (yoksa null), yönetici (yoksa null). */
export function movePlace(s: OrgState, body: OpBody): { department: string; unit: string | null; manager: string | null } {
  const dept = (id: Id) => s.departments.find((d) => d.id === id)?.name ?? '';
  if (body.kind === 'moveUnit') return { department: dept(body.toDepartmentId), unit: s.units.find((u) => u.id === body.unitId)?.name ?? null, manager: null };
  if (body.kind !== 'movePerson') return { department: '', unit: null, manager: null };
  const m = body.toManagerId ? s.people.find((p) => p.id === body.toManagerId) : undefined;
  return {
    department: dept(body.toDepartmentId),
    unit: body.toUnitId ? s.units.find((u) => u.id === body.toUnitId)?.name ?? null : null,
    manager: m ? fullName(m) : null,
  };
}
