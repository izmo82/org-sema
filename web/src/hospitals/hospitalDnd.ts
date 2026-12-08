/**
 * Hastane kadro ekranında sürükle-bırak kuralları (saf). Bir kişi satırı ya da bir birim grubu (o hastanedeki üyeleri)
 * başka bir hastane sütununa bırakılınca tek `setPayrollHospital` işlemi olur. Aynı hastane, bilinmeyen/ayrılmış kişi ya
 * da üyesi olmayan grup işlem üretmez (null). Kararlar `applyOps` ile birebir tutarlıdır: işlem yalnız etkin kişileri
 * taşır; elle girilmiş efor korunur (`effortKept` uyarısını `applyOps` verir, ekran onu satırda gösterir).
 *
 * Yerleşim yardımcıları (sütun isabet testi, klavyede sonraki sütun, kopyanın yeri) ekran koordinatıyla çalışır; şema
 * tuvalindeki gibi kamera yoktur. Kopya ve etiketi görünür alanın içinde kalır (`clampCopy`, şemayla ortak) ve
 * üzerinde durulan sütunun başlığını (hastane adı ve iki toplam) örtmez.
 */
import type { Id, OpBody, OrgState } from '@os/domain';
import { clampCopy } from '../chart/dnd.ts';
import { t } from '../i18n/tr.ts';

export type HospitalDrag = { kind: 'person'; id: Id } | { kind: 'unitInHospital'; unitId: Id; hospitalId: Id };

/** Sürüklemenin taşıyacağı kişiler: kişi için kendisi (etkinse); birim grubu için o hastanedeki etkin üyeler. */
export function dragPersonIds(view: OrgState, src: HospitalDrag): Id[] {
  if (src.kind === 'person') {
    const p = view.people.find((x) => x.id === src.id);
    return p && p.active ? [p.id] : [];
  }
  return view.people
    .filter((p) => p.active && p.unitId === src.unitId && p.payrollHospitalId === src.hospitalId)
    .map((p) => p.id);
}

/** Kaynağın şu anki hastanesi (kişi bulunamazsa null). */
export function sourceHospital(view: OrgState, src: HospitalDrag): Id | null {
  if (src.kind === 'unitInHospital') return src.hospitalId;
  return view.people.find((x) => x.id === src.id)?.payrollHospitalId ?? null;
}

/** Bırakmanın işlemi; aynı hastane ya da taşınacak kimse yoksa null. */
export function hospitalDropToOp(view: OrgState, src: HospitalDrag, targetHospitalId: Id): OpBody | null {
  if (!view.hospitals.some((h) => h.id === targetHospitalId)) return null;
  if (sourceHospital(view, src) === targetHospitalId) return null;
  const personIds = dragPersonIds(view, src);
  if (personIds.length === 0) return null;
  return { kind: 'setPayrollHospital', personIds, hospitalId: targetHospitalId };
}

// ---- dnd-kit kimliği ↔ kaynak ----

export function dragId(src: HospitalDrag): string {
  return src.kind === 'person' ? `per:${src.id}` : `grp:${src.hospitalId}:${src.unitId}`;
}

export function parseDragId(id: string): HospitalDrag | null {
  if (id.startsWith('per:') && id.length > 4) return { kind: 'person', id: id.slice(4) };
  if (id.startsWith('grp:')) {
    const rest = id.slice(4);
    const i = rest.indexOf(':');
    if (i <= 0 || i === rest.length - 1) return null;
    return { kind: 'unitInHospital', hospitalId: rest.slice(0, i), unitId: rest.slice(i + 1) };
  }
  return null;
}

/** Kopyanın üstündeki iniş etiketi: geçerli hedefte hastane adı (önünde ok simgesi), aynı hastanede "Zaten burada". */
export function hospitalChipText(ok: boolean, hospitalName: string): string {
  return ok ? t('hospitals.chip.valid', { hospital: hospitalName }) : t('dnd.chip.noop');
}

// ---- Klavye: oklarla sütunlar arasında ----

/** Sağ/aşağı sonraki, sol/yukarı önceki sütun; kaynak sütun atlanır. O yönde sütun yoksa null. */
export function nextColumn(order: readonly Id[], current: Id, key: string, source: Id): Id | null {
  const dir = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0;
  if (dir === 0) return null;
  for (let i = order.indexOf(current) + dir; i >= 0 && i < order.length; i += dir) {
    if (order[i] !== source) return order[i]!;
  }
  return null;
}

// ---- İşaretçi altındaki sütun ve kopyanın yeri (ekran pikseli) ----

export interface ColumnRect { id: Id; left: number; right: number; top: number; bottom: number }
export interface ScreenRect { left: number; top: number; right: number; bottom: number }

export function columnAt(cols: readonly ColumnRect[], p: { x: number; y: number }): Id | null {
  for (const c of cols) {
    if (p.x >= c.left && p.x <= c.right && p.y >= c.top && p.y <= c.bottom) return c.id;
  }
  return null;
}

const asBox = (r: ScreenRect) => ({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top });

/**
 * İşaretçi modunda kopyanın sol üst köşesi: sol alt köşesi işaretçinin `offset` kadar sağ üstünde (parmak ve imleç
 * hedefi örtmez). Bir sütunun üstündeyken kopya ve üstündeki etiket (`chip` yüksekliği) o sütunun başlığının altında
 * kalır: hastane adı ve iki toplam görünür. Sonra görünür alana sığdırılır (etiket kesilmez).
 */
export function pointerCopySpot(
  p: { x: number; y: number },
  offset: { x: number; y: number },
  copy: { w: number; h: number },
  chip: number,
  target: { headerBottom: number } | null,
  bounds: ScreenRect,
  pad: number,
): { x: number; y: number } {
  let y = p.y - offset.y - copy.h;
  if (target) y = Math.max(y, target.headerBottom + chip + pad);
  return clampCopy({ x: p.x + offset.x, y }, { w: copy.w, h: copy.h, chipW: copy.w, chipH: chip }, asBox(bounds), pad);
}

/** Klavyede kopya hedef sütunun içinde, başlığın hemen altında (etiket payıyla); görünür alana sığdırılır. */
export function keyboardCopySpot(
  col: ScreenRect,
  headerBottom: number,
  copy: { w: number; h: number },
  chip: number,
  bounds: ScreenRect,
  pad: number,
): { x: number; y: number } {
  const at = { x: col.left + pad, y: headerBottom + chip + pad };
  return clampCopy(at, { w: copy.w, h: copy.h, chipW: copy.w, chipH: chip }, asBox(bounds), pad);
}
