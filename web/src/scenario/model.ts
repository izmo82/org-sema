// Senaryo düzenlemenin saf modeli: iyimser işlem durumu (reducer), eski sürümde tek yeniden deneme, farkın şemada
// gösterimi (eklenen / taşınan + eski yer hayaleti / kaldırılan), değişiklik listesi metni ve karşılaştırma satırları.
// Hiçbir metin tutar içermez; tutarlar yalnız `fmt` ile ekranda biçimlenir.
import { applyOps, type Id, type OpBody, type OpError, type OpResult, type OrgState, type Person, type ScenarioOp, type Summary } from '@os/domain';
import { ApiError } from '../api.ts';
import { nodeIds } from '../chart/layout.ts';
import { rdPct } from '../format.ts';
import { t } from '../i18n/tr.ts';

// ---- İyimser işlem durumu ----

export interface PendingAdd { tempId: string; body: OpBody }
export interface EditState {
  serverOps: ScenarioOp[];
  revision: number;
  pendingAdds: PendingAdd[];
  /** Sunucuda silinmesi beklenen (geri alınan) işlemler. */
  pendingRemovals: string[];
  /** Son onay denemesinde çakışan işlemler. */
  conflicts: Record<string, OpError>;
}

export type EditAction =
  | { type: 'reset' }
  | { type: 'loaded'; ops: ScenarioOp[]; revision: number }
  | { type: 'addStart'; tempId: string; body: OpBody }
  | { type: 'addDone'; tempId: string; op: ScenarioOp; revision: number }
  | { type: 'addFailed'; tempId: string }
  | { type: 'removeStart'; opId: string }
  | { type: 'removeDone'; opId: string; revision: number }
  | { type: 'removeFailed'; opId: string }
  | { type: 'conflicts'; results: OpResult[] };

export const initialEdit: EditState = { serverOps: [], revision: 0, pendingAdds: [], pendingRemovals: [], conflicts: {} };

function keepConflicts(conflicts: Record<string, OpError>, ops: ScenarioOp[]): Record<string, OpError> {
  const ids = new Set(ops.map((o) => o.id));
  return Object.fromEntries(Object.entries(conflicts).filter(([id]) => ids.has(id)));
}

export function editReducer(s: EditState, a: EditAction): EditState {
  switch (a.type) {
    case 'reset':
      return initialEdit;
    case 'loaded': {
      const ids = new Set(a.ops.map((o) => o.id));
      return {
        ...s,
        serverOps: a.ops,
        revision: a.revision,
        pendingRemovals: s.pendingRemovals.filter((id) => ids.has(id)),
        conflicts: keepConflicts(s.conflicts, a.ops),
      };
    }
    case 'addStart':
      return { ...s, pendingAdds: [...s.pendingAdds, { tempId: a.tempId, body: a.body }] };
    case 'addDone':
      return {
        ...s,
        serverOps: [...s.serverOps.filter((o) => o.id !== a.op.id), a.op],
        revision: Math.max(s.revision, a.revision),
        pendingAdds: s.pendingAdds.filter((p) => p.tempId !== a.tempId),
      };
    case 'addFailed':
      return { ...s, pendingAdds: s.pendingAdds.filter((p) => p.tempId !== a.tempId) };
    case 'removeStart':
      return s.pendingRemovals.includes(a.opId) ? s : { ...s, pendingRemovals: [...s.pendingRemovals, a.opId] };
    case 'removeDone': {
      const serverOps = s.serverOps.filter((o) => o.id !== a.opId);
      return {
        ...s,
        serverOps,
        revision: Math.max(s.revision, a.revision),
        pendingRemovals: s.pendingRemovals.filter((id) => id !== a.opId),
        conflicts: keepConflicts(s.conflicts, serverOps),
      };
    }
    case 'removeFailed':
      return { ...s, pendingRemovals: s.pendingRemovals.filter((id) => id !== a.opId) };
    case 'conflicts': {
      const conflicts: Record<string, OpError> = {};
      for (const r of a.results) if (!r.ok && r.error) conflicts[r.opId] = r.error;
      return { ...s, conflicts: keepConflicts(conflicts, s.serverOps) };
    }
  }
}

/** Ekranda uygulanan işlemler: sunucudakiler (geri alınanlar hariç) + bekleyen eklemeler. */
export function effectiveOps(s: EditState): ScenarioOp[] {
  const removing = new Set(s.pendingRemovals);
  return [
    ...s.serverOps.filter((o) => !removing.has(o.id)),
    ...s.pendingAdds.map((p) => ({ id: p.tempId, createdAt: '', createdBy: '', body: p.body })),
  ];
}

// ---- Eski sürümde bir kez yenile ve yeniden dene ----

export type Committed<T> = { ok: true; value: T } | { ok: false; error: unknown };

/**
 * İşlemi o anki sürümle gönderir. 409 `staleRevision` gelirse senaryoyu yeniler ve yeni sürümle bir kez daha dener.
 * Yine olmazsa (ya da başka hata) başarısız döner; ekrandaki iyimser değişikliği geri almak çağıranın işidir.
 */
export async function commitWithRetry<T>(io: {
  send(revision: number): Promise<T>;
  revision(): number;
  refetch(): Promise<number>;
}): Promise<Committed<T>> {
  try {
    return { ok: true, value: await io.send(io.revision()) };
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409 && e.code === 'staleRevision')) return { ok: false, error: e };
  }
  try {
    const rev = await io.refetch();
    return { ok: true, value: await io.send(rev) };
  } catch (e) {
    return { ok: false, error: e };
  }
}

export type CommittedOnce<T> = { ok: true; value: T } | { ok: false; stale: true } | { ok: false; stale: false; error: unknown };

/**
 * Onay gibi kullanıcının gördüğü listeye bağlı işlem: yalnız bir kez gönderilir. 409 `staleRevision` gelirse YENİDEN
 * DENENMEZ (yoksa kullanıcının görmediği işlemler de uygulanırdı); senaryo yenilenir ve `stale` döner, çağıran yeni
 * listeyi gösterip yeniden onay ister.
 */
export async function commitOnce<T>(io: { send(revision: number): Promise<T>; revision(): number; refetch(): Promise<number> }): Promise<CommittedOnce<T>> {
  try {
    return { ok: true, value: await io.send(io.revision()) };
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 409 && e.code === 'staleRevision')) return { ok: false, stale: false, error: e };
  }
  try {
    await io.refetch();
    return { ok: false, stale: true };
  } catch (e) {
    return { ok: false, stale: false, error: e };
  }
}

// ---- Farkın şemada gösterimi ----

export type DiffMark = 'added' | 'moved' | 'removed' | 'ghost';
export const GHOST_SUFFIX = '~was';

export interface DisplayState {
  /** Şemanın çizdiği durum: senaryo + kaldırılanlar (canlıdaki yerinde) + taşınanların eski yer hayaletleri. */
  state: OrgState;
  /** Düğüm kimliği → işaret. İşaretsiz düğüm değişmemiştir. */
  diff: Map<string, DiffMark>;
  /** Hayalet düğüm → gerçek düğüm. */
  ghostOf: Map<string, string>;
}

/**
 * Canlı → senaryo farkını şemada gösterilecek duruma çevirir. Maliyet ve sayımlar her zaman senaryonun kendisinden
 * (`view`) hesaplanır; burada eklenen kaldırılan kişiler ve hayaletler yalnız çizim içindir.
 */
export function displayState(live: OrgState, view: OrgState): DisplayState {
  const diff = new Map<string, DiffMark>();
  const ghostOf = new Map<string, string>();
  const state = structuredClone(view);

  const liveDept = new Map(live.departments.map((d) => [d.id, d]));
  const liveUnit = new Map(live.units.map((u) => [u.id, u]));
  const livePerson = new Map(live.people.map((p) => [p.id, p]));
  const viewUnit = new Map(view.units.map((u) => [u.id, u]));
  const viewPerson = new Map(view.people.map((p) => [p.id, p]));

  for (const d of view.departments) if (!liveDept.has(d.id)) diff.set(nodeIds.department(d.id), 'added');

  // Birimler: eklenen, taşınan (+ hayalet), kaldırılan (canlıdaki yerinde geri konur)
  for (const u of view.units) {
    const lu = liveUnit.get(u.id);
    if (!lu) diff.set(nodeIds.unit(u.id), 'added');
    else if (lu.departmentId !== u.departmentId) {
      diff.set(nodeIds.unit(u.id), 'moved');
      const gid = `${u.id}${GHOST_SUFFIX}`;
      state.units.push({ ...lu, id: gid, headPersonId: null });
      diff.set(nodeIds.unit(gid), 'ghost');
      ghostOf.set(nodeIds.unit(gid), nodeIds.unit(u.id));
    }
  }
  for (const lu of live.units) {
    if (viewUnit.has(lu.id)) continue;
    state.units.push(structuredClone(lu));
    diff.set(nodeIds.unit(lu.id), 'removed');
  }

  // Kişiler
  const removed = new Set<Id>();
  for (const lp of live.people) {
    if (!lp.active) continue;
    const vp = viewPerson.get(lp.id);
    if (vp && !vp.active) removed.add(lp.id);
  }
  const ghosts: Person[] = [];
  for (const vp of view.people) {
    if (!vp.active) continue;
    const lp = livePerson.get(vp.id);
    if (!lp || !lp.active) {
      diff.set(nodeIds.person(vp.id), 'added');
      continue;
    }
    const containerChanged = lp.unitId !== vp.unitId || (lp.unitId === null && lp.departmentId !== vp.departmentId);
    const managerChanged = lp.managerId !== vp.managerId;
    // ayrılan yöneticinin astları yalnız bu yüzden bir üste bağlandıysa taşınmış sayılmaz
    const managerLeft = managerChanged && lp.managerId !== null && removed.has(lp.managerId);
    if (!containerChanged && (!managerChanged || managerLeft)) continue;
    diff.set(nodeIds.person(vp.id), 'moved');
    ghosts.push(lp);
  }
  for (const p of state.people) {
    if (!removed.has(p.id)) continue;
    const lp = livePerson.get(p.id)!;
    Object.assign(p, structuredClone(lp), { active: true });
    diff.set(nodeIds.person(p.id), 'removed');
  }
  // Hayalet kişi: canlıdaki kabında; yöneticisi aynı kapta duruyorsa ona, hayaleti varsa hayaletine bağlanır.
  const ghostIds = new Set(ghosts.map((g) => g.id));
  const displayPerson = new Map(state.people.map((p) => [p.id, p]));
  const sameContainer = (a: Pick<Person, 'unitId' | 'departmentId'>, b: Pick<Person, 'unitId' | 'departmentId'>) =>
    a.unitId === b.unitId && (a.unitId !== null || a.departmentId === b.departmentId);
  for (const lp of ghosts) {
    const gid = `${lp.id}${GHOST_SUFFIX}`;
    let managerId: Id | null = null;
    if (lp.managerId !== null) {
      if (ghostIds.has(lp.managerId)) managerId = `${lp.managerId}${GHOST_SUFFIX}`;
      else {
        const m = displayPerson.get(lp.managerId);
        if (m && m.active && sameContainer(m, lp)) managerId = m.id;
      }
    }
    state.people.push({ ...structuredClone(lp), id: gid, managerId, active: true });
    diff.set(nodeIds.person(gid), 'ghost');
    ghostOf.set(nodeIds.person(gid), nodeIds.person(lp.id));
  }
  return { state, diff, ghostOf };
}

// ---- Değişiklik listesi metni ----

const upperTr = (s: string) => s.toLocaleUpperCase('tr');

/** "Ayşe Kaya" → "Ayşe K." (Türkçe büyük harf: ı → I, i → İ). */
export function shortName(p: Pick<Person, 'firstName' | 'lastName'>): string {
  const last = p.lastName.trim();
  const first = p.firstName.trim();
  if (!last) return first;
  return `${first} ${upperTr(last[0]!)}.`;
}

export interface ChangeRow {
  opId: string;
  kind: OpBody['kind'];
  /** setCostZero için açma/kapama ayrımı (Task 2 arayüzü kullanır). */
  variant?: 'costZeroOn' | 'costZeroOff';
  text: string;
  /** Şemada gösterilecek düğüm (satıra tıklanınca oraya gidilir). */
  focus: string | null;
}

function containerName(s: OrgState, p: Pick<Person, 'unitId' | 'departmentId'>): string {
  const u = p.unitId ? s.units.find((x) => x.id === p.unitId) : undefined;
  if (u) return u.name;
  return s.departments.find((d) => d.id === p.departmentId)?.name ?? t('change.unknown');
}

function describeOne(s: OrgState, b: OpBody): { text: string; focus: string | null } {
  const per = (id: Id) => s.people.find((p) => p.id === id);
  const name = (id: Id | null) => {
    if (id === null) return t('change.noManager');
    const p = per(id);
    return p ? shortName(p) : t('change.unknown');
  };
  const deptName = (id: Id) => s.departments.find((d) => d.id === id)?.name ?? t('change.unknown');
  const unitName = (id: Id) => s.units.find((u) => u.id === id)?.name ?? t('change.unknown');
  const hospName = (id: Id) => s.hospitals.find((h) => h.id === id)?.name ?? t('change.unknown');
  switch (b.kind) {
    case 'movePerson': {
      const p = per(b.personId);
      const focus = nodeIds.person(b.personId);
      if (!p) return { text: t('change.unknown'), focus };
      const to = { unitId: b.toUnitId, departmentId: b.toDepartmentId };
      const same = p.unitId === to.unitId && p.departmentId === to.departmentId;
      if (same) return { text: t('change.manager', { person: shortName(p), from: name(p.managerId), to: name(b.toManagerId) }), focus };
      return { text: t('change.movePerson', { person: shortName(p), from: containerName(s, p), to: containerName(s, to) }), focus };
    }
    case 'addPerson':
      return { text: t('change.addPerson', { person: shortName(b.person), to: containerName(s, b.person) }), focus: nodeIds.person(b.person.id) };
    case 'removePerson': {
      const p = per(b.personId);
      return {
        text: p ? t('change.removePerson', { person: shortName(p), from: containerName(s, p) }) : t('change.unknown'),
        focus: nodeIds.person(b.personId),
      };
    }
    case 'setCostZero': {
      const p = per(b.personId);
      return {
        text: p ? t(b.on ? 'change.costZeroOn' : 'change.costZeroOff', { person: shortName(p) }) : t('change.unknown'),
        focus: nodeIds.person(b.personId),
      };
    }
    case 'moveUnit': {
      const u = s.units.find((x) => x.id === b.unitId);
      return {
        text: u ? t('change.moveUnit', { unit: u.name, from: deptName(u.departmentId), to: deptName(b.toDepartmentId) }) : t('change.unknown'),
        focus: nodeIds.unit(b.unitId),
      };
    }
    case 'addUnit':
      return { text: t('change.addUnit', { unit: b.unit.name, to: deptName(b.unit.departmentId) }), focus: nodeIds.unit(b.unit.id) };
    case 'removeUnit':
      return {
        text: b.moveMembersToUnitId
          ? t('change.removeUnitMove', { unit: unitName(b.unitId), to: unitName(b.moveMembersToUnitId) })
          : t('change.removeUnit', { unit: unitName(b.unitId) }),
        focus: nodeIds.unit(b.unitId),
      };
    case 'addDepartment':
      return { text: t('change.addDepartment', { name: b.department.name }), focus: nodeIds.department(b.department.id) };
    case 'setPayrollHospital': {
      if (b.personIds.length === 1) {
        const p = per(b.personIds[0]!);
        return {
          text: p ? t('change.payroll', { person: shortName(p), from: hospName(p.payrollHospitalId), to: hospName(b.hospitalId) }) : t('change.unknown'),
          focus: nodeIds.person(b.personIds[0]!),
        };
      }
      return { text: t('change.payrollMany', { n: b.personIds.length, to: hospName(b.hospitalId) }), focus: null };
    }
    case 'setEffort':
      return {
        text: b.rdBp === undefined ? t('change.effort', { person: name(b.personId) }) : t('change.effortRd', { person: name(b.personId), pct: rdPct(b.rdBp) }),
        focus: nodeIds.person(b.personId),
      };
    case 'setPay':
      return { text: t('change.pay', { person: name(b.personId) }), focus: nodeIds.person(b.personId) };
    case 'setRd':
      return { text: t('change.rd', { person: name(b.personId), pct: rdPct(b.rdBp) }), focus: nodeIds.person(b.personId) };
    case 'setManualSplit':
      return { text: t(b.split === null ? 'change.manualSplitOff' : 'change.manualSplit', { name: hospName(b.hospitalId) }), focus: null };
  }
}

/** İşlemleri sırayla anlatır: her işlemin "önce"si, öncekilerin uygulandığı durumdur. */
export function describeOps(live: OrgState, ops: readonly ScenarioOp[]): ChangeRow[] {
  let s = live;
  const rows: ChangeRow[] = [];
  for (const o of ops) {
    const { text, focus } = describeOne(s, o.body);
    rows.push({ opId: o.id, kind: o.body.kind, ...(o.body.kind === 'setCostZero' ? { variant: o.body.on ? 'costZeroOn' as const : 'costZeroOff' as const } : {}), text, focus });
    s = applyOps(s, [o]).state;
  }
  return rows;
}

// ---- Karşılaştırma ----

export type Direction = 'up' | 'down' | 'same';
export interface CompareRow { id: string; name: string; a: number; b: number; diff: number; dir: Direction }
export interface CompareSide { state: OrgState; summary: Summary }
export interface CompareTable { total: CompareRow; headcount: CompareRow; departments: CompareRow[]; hospitals: CompareRow[] }

const row = (id: string, name: string, a: number, b: number): CompareRow => ({
  id, name, a, b, diff: b - a, dir: b > a ? 'up' : b < a ? 'down' : 'same',
});

/** İki taraf (canlı ya da senaryo) için özet satırları. Fark = B − A. */
export function compareRows(A: CompareSide, B: CompareSide): CompareTable {
  const depts = new Map<Id, string>();
  for (const d of [...A.state.departments, ...B.state.departments]) if (!depts.has(d.id)) depts.set(d.id, d.name);
  for (const d of B.state.departments) depts.set(d.id, d.name);
  const hospitals = [...A.state.hospitals, ...B.state.hospitals.filter((h) => !A.state.hospitals.some((x) => x.id === h.id))]
    .sort((x, y) => x.sortOrder - y.sortOrder);
  return {
    total: row('total', '', A.summary.total.annual, B.summary.total.annual),
    headcount: row('headcount', '', A.summary.total.headcount, B.summary.total.headcount),
    departments: [...depts].map(([id, name]) =>
      row(id, name, A.summary.byDepartment.get(id)?.annual ?? 0, B.summary.byDepartment.get(id)?.annual ?? 0)),
    hospitals: hospitals.map((h) =>
      row(h.id, h.name, A.summary.byPayrollHospital.get(h.id)?.annual ?? 0, B.summary.byPayrollHospital.get(h.id)?.annual ?? 0)),
  };
}

// ---- Yükleme hatası (fix 1, C1) ----

/** Senaryo bulunamadı (404): sayfa hatası değil, kendi bildirimi var. */
export function isNotFound(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { status?: unknown }).status === 404;
}

/** Sayfanın yükleme hatası: önce canlı ve parametreler, sonra senaryo ayrıntısı (404 hariç). Yoksa null. */
export function loadErrorOf(base: readonly unknown[], detail: unknown): unknown {
  for (const e of base) if (e) return e;
  return detail && !isNotFound(detail) ? detail : null;
}

// ---- Karşılaştırma seçimi (fix 1, C2) ----
// Onaylanan ya da arşivlenen senaryonun işlemleri bugünkü canlıya yeniden uygulanınca anlamsız (sıfıra yakın) bir fark
// çıkar; karşılaştırma yalnız canlı ve taslak arasında yapılır.

export function comparable<T extends { status: string }>(list: readonly T[]): T[] {
  return list.filter((s) => s.status === 'draft');
}

export type CompareChoice = 'live' | 'draft' | 'closed' | 'unknown' | 'pending';

export function compareChoice(sel: string, list: readonly { id: string; status: string }[] | undefined, liveKey: string): CompareChoice {
  if (sel === liveKey) return 'live';
  if (!list) return 'pending';
  const s = list.find((x) => x.id === sel);
  if (!s) return 'unknown';
  return s.status === 'draft' ? 'draft' : 'closed';
}
