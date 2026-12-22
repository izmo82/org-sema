// Departman kapsamı (docs/superpowers/specs/2026-12-11-departman-yetkisi-design.md): `user` rolündeki kullanıcı tek,
// birden çok ya da tüm departmanları görür. Süzme sunucuda yapılır: kapsam dışındaki kişi ve ücret tarayıcıya gelmez.
import { applyOps, type Id, type OpBody, type OpResult, type OrgState, type ScenarioOp } from '@os/domain';

export type Scope = { all: true } | { all: false; departmentIds: Id[] };
export const ALL: Scope = { all: true };

/** Canlı (ya da senaryo) yapıdan yalnız kapsamdaki departmanlar, birimleri ve kişileri. */
export function scopeOrg(state: OrgState, scope: Scope): OrgState {
  if (scope.all) return state;
  const deps = new Set(scope.departmentIds);
  const people = state.people.filter((p) => deps.has(p.departmentId));
  const ids = new Set(people.map((p) => p.id));
  const keep = (id: Id | null) => (id !== null && ids.has(id) ? id : null);
  return {
    ...state,
    departments: state.departments.filter((d) => deps.has(d.id)).map((d) => ({ ...d, headPersonId: keep(d.headPersonId) })),
    units: state.units.filter((u) => deps.has(u.departmentId)).map((u) => ({ ...u, headPersonId: keep(u.headPersonId) })),
    people: people.map((p) => ({ ...p, managerId: keep(p.managerId) })),
  };
}

/** Kişi kapsamda mı (verilen yapıya göre). */
export function personInScope(state: OrgState, scope: Scope, personId: Id): boolean {
  if (scope.all) return true;
  const p = state.people.find((x) => x.id === personId);
  return p !== undefined && scope.departmentIds.includes(p.departmentId);
}

interface Refs { people: Id[]; units: Id[]; departments: Id[] }
function refs(b: OpBody): Refs {
  switch (b.kind) {
    case 'movePerson': return { people: [b.personId], units: [], departments: [b.toDepartmentId] };
    case 'addPerson': return { people: [b.person.id], units: [], departments: [b.person.departmentId] };
    case 'removePerson': case 'setCostZero': case 'setRd': case 'setEffort': case 'setPay':
      return { people: [b.personId], units: [], departments: [] };
    case 'moveUnit': return { people: [], units: [b.unitId], departments: [b.toDepartmentId] };
    case 'setManualSplit': return { people: [], units: [], departments: [] };
    case 'addUnit': return { people: [], units: [b.unit.id], departments: [b.unit.departmentId] };
    case 'removeUnit': return { people: [], units: [b.unitId, ...(b.moveMembersToUnitId ? [b.moveMembersToUnitId] : [])], departments: [] };
    case 'addDepartment': return { people: [], units: [], departments: [b.department.id] };
    case 'setPayrollHospital': return { people: b.personIds, units: [], departments: [] };
  }
}

function touches(state: OrgState, deps: Set<Id>, r: Refs): boolean {
  if (r.departments.some((d) => deps.has(d))) return true;
  if (r.units.some((u) => { const x = state.units.find((y) => y.id === u); return x !== undefined && deps.has(x.departmentId); })) return true;
  return r.people.some((id) => { const p = state.people.find((x) => x.id === id); return p !== undefined && deps.has(p.departmentId); });
}

/** Çok kişili işlemde kapsam dışındaki kişiler çıkarılır (sayıları ve kimlikleri gönderilmez). */
function trim(state: OrgState, deps: Set<Id>, b: OpBody): OpBody {
  if (b.kind !== 'setPayrollHospital') return b;
  return { ...b, personIds: b.personIds.filter((id) => { const p = state.people.find((x) => x.id === id); return p !== undefined && deps.has(p.departmentId); }) };
}

export interface ScopedScenario { ops: ScenarioOp[]; scoped: { state: OrgState; results: OpResult[] } }

/**
 * Kapsamlı kullanıcıya senaryo: işlemler tam canlıya sırayla uygulanır (onaylanmışta durum güncel canlıdır); sonuç
 * süzülür. Gönderilen işlemler yalnız kapsamdaki bir kişi/birim/departmana (işlemden önce ya da sonra) dokunanlar.
 */
export function scopeScenario(live: OrgState, ops: ScenarioOp[], approved: boolean, scope: Exclude<Scope, { all: true }>): ScopedScenario {
  const deps = new Set(scope.departmentIds);
  let s = live;
  const kept: ScenarioOp[] = [];
  for (const o of ops) {
    const before = s;
    if (!approved) s = applyOps(s, [o]).state;
    // Elle dağıtım kuralı herkesin hastane rakamlarını etkiler: her kapsamlı kullanıcıya gönderilir (2026-12-22).
    if (o.body.kind === 'setManualSplit') { kept.push(o); continue; }
    const r = refs(o.body);
    if (touches(before, deps, r) || touches(s, deps, r)) kept.push({ ...o, body: trim(touches(before, deps, r) ? before : s, deps, o.body) });
  }
  const full = approved ? { state: live, results: [] as OpResult[] } : applyOps(live, ops);
  const keptIds = new Set(kept.map((o) => o.id));
  return { ops: kept, scoped: { state: scopeOrg(full.state, scope), results: full.results.filter((x) => keptIds.has(x.opId)) } };
}
