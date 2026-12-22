import { splitByBp } from './costs.ts';
import type { EffortShare, Id, OpBody, OpError, OpResult, OrgState, Person, ScenarioOp } from './types.ts';

type Outcome = { error: OpError } | { warning?: 'effortKept' };

const fail = (error: OpError): Outcome => ({ error });

/**
 * Efor satırlarını denetler: bilinmeyen/yinelenen hastane -> invalidTarget, Σ efor + `rdBp` != 10000 -> effortSum
 * (Kural A, kullanıcı 2026-12-10: "hastaneler toplamı ve arge efor toplamının 100 olması lazım"). `rdBp` verilmezse 0:
 * eski çağrılar aynı davranır. ARGE %100 iken efor boş olabilir; aksi halde en az bir hastane satırı gerekir.
 */
export function validateEffort(e: EffortShare[], hospitalIds: Set<Id>, rdBp = 0): OpError | null {
  const seen = new Set<Id>();
  for (const s of e) {
    if (!hospitalIds.has(s.hospitalId) || seen.has(s.hospitalId)) return 'invalidTarget';
    seen.add(s.hospitalId);
  }
  let sum = 0;
  for (const s of e) {
    if (!Number.isInteger(s.bp) || s.bp < 1) return 'effortSum';
    sum += s.bp;
  }
  return sum + rdBp === 10000 ? null : 'effortSum';
}

/**
 * Eforu ARGE'den kalan paya (10000 − rdBp) orantılı ölçekler: en büyük kalan; eşitlikte hastane sırasında önce gelen
 * (`ord`) kazanır; sıfır paylar atılır; sonuç hastane sırasında. ARGE 0 ise kopya aynen döner. Migration 016 ve tohum
 * verisi aynı kuralı kullanır (eforu tam 10000 olan ARGE'li kişiler Kural A'ya uydurulur).
 */
export function scaleEffortForRd(effort: readonly EffortShare[], rdBp: number, ord: (hospitalId: Id) => number = () => 0): EffortShare[] {
  if (rdBp <= 0) return effort.map((e) => ({ ...e }));
  const sorted = [...effort].sort((a, b) => ord(a.hospitalId) - ord(b.hospitalId));
  const parts = splitByBp(Math.max(0, 10000 - rdBp), sorted.map((e) => e.bp));
  return sorted.map((e, i) => ({ hospitalId: e.hospitalId, bp: parts[i] ?? 0 })).filter((e) => e.bp > 0);
}

/** 10000 bp'yi eşit böler; kalan bp ilk satıra eklenir. */
export function splitEvenly(hospitalIds: Id[]): EffortShare[] {
  const n = hospitalIds.length;
  if (n === 0) return [];
  const base = Math.floor(10000 / n);
  const rest = 10000 - base * n;
  return hospitalIds.map((hospitalId, i) => ({ hospitalId, bp: i === 0 ? base + rest : base }));
}

/** personId'nin yöneticisi newManagerId yapılırsa yönetici zincirinde döngü oluşur mu? */
export function wouldCycle(state: OrgState, personId: Id, newManagerId: Id): boolean {
  const byId = new Map(state.people.map((p) => [p.id, p]));
  const seen = new Set<Id>();
  let cur: Id | null = newManagerId;
  while (cur !== null) {
    if (cur === personId) return true;
    if (seen.has(cur)) return false; // mevcut verideki başka bir döngü; personId'yi içermiyor
    seen.add(cur);
    cur = byId.get(cur)?.managerId ?? null;
  }
  return false;
}

/** Varsayılan efor: ARGE'den kalan payın tamamı kadro hastanesinde (ARGE 0 iken eskisi gibi kadroya %100). */
const isDefaultEffort = (p: Person): boolean =>
  p.effort.length === 1 && p.effort[0]!.hospitalId === p.payrollHospitalId && p.effort[0]!.bp + p.rdBp === 10000;

/** Her işlem önce doğrular, sonra değiştirir; hata dönerse state'e dokunmamıştır. */
function apply(state: OrgState, body: OpBody): Outcome {
  const person = (id: Id) => state.people.find((p) => p.id === id);
  const unit = (id: Id) => state.units.find((u) => u.id === id);
  const dept = (id: Id) => state.departments.find((d) => d.id === id);
  const hospitalIds = () => new Set(state.hospitals.map((h) => h.id));

  /** Sorumlu kişi alanı: yoksa invalidTarget, ayrılmışsa inactive. */
  const checkHead = (id: Id | null): OpError | null => {
    if (id === null) return null;
    const h = person(id);
    if (!h) return 'invalidTarget';
    return h.active ? null : 'inactive';
  };

  switch (body.kind) {
    case 'movePerson': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      if (!dept(body.toDepartmentId)) return fail('invalidTarget');
      if (body.toUnitId !== null) {
        const u = unit(body.toUnitId);
        if (!u || u.departmentId !== body.toDepartmentId) return fail('invalidTarget');
      }
      if (body.toManagerId !== null) {
        const m = person(body.toManagerId);
        if (!m) return fail('invalidTarget');
        if (!m.active) return fail('inactive');
        if (wouldCycle(state, p.id, m.id)) return fail('cycle');
      }
      p.departmentId = body.toDepartmentId;
      p.unitId = body.toUnitId;
      p.managerId = body.toManagerId;
      return {};
    }

    case 'addPerson': {
      const np = body.person;
      if (state.people.some((p) => p.id === np.id)) return fail('duplicate');
      if (state.people.some((p) => p.active && p.employeeNo === np.employeeNo)) return fail('duplicate');
      if (!np.active) return fail('invalidTarget');
      if (!dept(np.departmentId)) return fail('invalidTarget');
      if (np.unitId !== null) {
        const u = unit(np.unitId);
        if (!u || u.departmentId !== np.departmentId) return fail('invalidTarget');
      }
      if (np.managerId !== null) {
        const m = person(np.managerId);
        if (!m) return fail('invalidTarget');
        if (!m.active) return fail('inactive');
      }
      const hs = hospitalIds();
      if (!hs.has(np.payrollHospitalId)) return fail('invalidTarget');
      const ee = validateEffort(np.effort, hs, np.rdBp);
      if (ee) return fail(ee);
      state.people.push(structuredClone(np));
      return {};
    }

    case 'removePerson': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      for (const r of state.people) if (r.managerId === p.id) r.managerId = p.managerId;
      for (const u of state.units) if (u.headPersonId === p.id) u.headPersonId = null;
      for (const d of state.departments) if (d.headPersonId === p.id) d.headPersonId = null;
      p.active = false;
      return {};
    }

    case 'setCostZero': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      if (body.on) p.costZeroed = true;
      else delete p.costZeroed;
      return {};
    }

    case 'setRd': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      if (!Number.isInteger(body.rdBp) || body.rdBp < 0 || body.rdBp > 10000) return fail('invalidTarget');
      // Kural A: yalnız ARGE değişip toplam yine 10000 kalıyorsa (efor da değişecekse setEffort { effort, rdBp })
      if (p.effort.reduce((a, e) => a + e.bp, 0) + body.rdBp !== 10000) return fail('effortSum');
      p.rdBp = body.rdBp;
      return {};
    }

    case 'moveUnit': {
      const u = unit(body.unitId);
      if (!u) return fail('notFound');
      if (!dept(body.toDepartmentId)) return fail('invalidTarget');
      u.departmentId = body.toDepartmentId;
      for (const p of state.people) if (p.unitId === u.id) p.departmentId = body.toDepartmentId;
      return {};
    }

    case 'addUnit': {
      const nu = body.unit;
      if (unit(nu.id)) return fail('duplicate');
      if (!dept(nu.departmentId)) return fail('invalidTarget');
      const he = checkHead(nu.headPersonId);
      if (he) return fail(he);
      state.units.push(structuredClone(nu));
      return {};
    }

    case 'removeUnit': {
      const u = unit(body.unitId);
      if (!u) return fail('notFound');
      let target: { id: Id; departmentId: Id } | null = null;
      if (body.moveMembersToUnitId !== null) {
        const t = unit(body.moveMembersToUnitId);
        if (!t || t.id === u.id) return fail('invalidTarget');
        target = t;
      }
      for (const p of state.people) {
        if (p.unitId !== u.id) continue;
        p.unitId = target ? target.id : null;
        if (target) p.departmentId = target.departmentId;
      }
      state.units = state.units.filter((x) => x.id !== u.id);
      return {};
    }

    case 'addDepartment': {
      const nd = body.department;
      if (dept(nd.id)) return fail('duplicate');
      const he = checkHead(nd.headPersonId);
      if (he) return fail(he);
      state.departments.push(structuredClone(nd));
      return {};
    }

    case 'setPayrollHospital': {
      if (body.personIds.length === 0) return fail('invalidTarget');
      const targets: Person[] = [];
      for (const id of body.personIds) {
        const p = person(id);
        if (!p) return fail('notFound');
        if (!p.active) return fail('inactive');
        targets.push(p);
      }
      if (!hospitalIds().has(body.hospitalId)) return fail('invalidTarget');
      let kept = false;
      for (const p of new Set(targets)) {
        const changed = p.payrollHospitalId !== body.hospitalId;
        if (isDefaultEffort(p)) p.effort = [{ hospitalId: body.hospitalId, bp: 10000 - p.rdBp }];
        else if (changed && p.effort.length > 0) kept = true; // ARGE %100 (efor boş): taşınacak efor yok
        p.payrollHospitalId = body.hospitalId;
      }
      return kept ? { warning: 'effortKept' } : {};
    }

    case 'setEffort': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      // rdBp verilirse efor ile birlikte yazılır (birleşik düzenleyici); verilmezse kayıtlı ARGE sayılır (Kural A)
      const rd = body.rdBp ?? p.rdBp;
      if (!Number.isInteger(rd) || rd < 0 || rd > 10000) return fail('invalidTarget');
      const ee = validateEffort(body.effort, hospitalIds(), rd);
      if (ee) return fail(ee);
      p.effort = structuredClone(body.effort);
      p.rdBp = rd;
      return {};
    }

    case 'setPay': {
      const p = person(body.personId);
      if (!p) return fail('notFound');
      if (!p.active) return fail('inactive');
      if (!Number.isSafeInteger(body.payAmount) || body.payAmount < 0) return fail('invalidTarget');
      p.payType = body.payType;
      p.payAmount = body.payAmount;
      return {};
    }

    case 'setManualSplit': {
      const h = state.hospitals.find((x) => x.id === body.hospitalId);
      if (!h) return fail('notFound');
      if (!h.isDistributor) return fail('invalidTarget');
      if (body.split === null) {
        delete h.manualSplit;
        return {};
      }
      const targets = hospitalIds();
      targets.delete(h.id);
      const err = validateEffort(body.split, targets, 0);
      if (err) return fail(err);
      if (body.split.length === 0) return fail('effortSum');
      const ord = new Map(state.hospitals.map((x, i) => [x.id, i]));
      h.manualSplit = [...body.split].sort((a, b) => ord.get(a.hospitalId)! - ord.get(b.hospitalId)!).map((e) => ({ ...e }));
      return {};
    }
  }
}

/**
 * Canlı durumun üstüne işlemleri sırayla uygular (saf; canlıya dokunmaz).
 * Uygulanamayan işlem atlanır ve sonrakileri engellemez; results sırası ops sırasıdır.
 */
export function applyOps(live: OrgState, ops: ScenarioOp[]): { state: OrgState; results: OpResult[] } {
  const state = structuredClone(live);
  const results: OpResult[] = [];
  for (const o of ops) {
    const out = apply(state, o.body);
    if ('error' in out) results.push({ opId: o.id, ok: false, error: out.error });
    else if (out.warning) results.push({ opId: o.id, ok: true, warning: out.warning });
    else results.push({ opId: o.id, ok: true });
  }
  return { state, results };
}

/**
 * Onaydan hemen önce: senaryo sonunda `costZeroed` olan her aktif kişi `removePerson` ile aynı biçimde çıkar
 * (yönetici/birim başı/departman başı bağları aynı kuralla düzelir) ve bayrak temizlenir. Saf; girdiyi değiştirmez.
 */
export function finalizeForApproval(state: OrgState): OrgState {
  const out = structuredClone(state);
  const flagged = out.people.filter((p) => p.costZeroed);
  for (const p of flagged) {
    if (p.active) apply(out, { kind: 'removePerson', personId: p.id });
    delete p.costZeroed;
  }
  for (const p of out.people) if (p.costZeroed !== undefined) delete p.costZeroed;
  return out;
}
