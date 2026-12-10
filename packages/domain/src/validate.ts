import type { OrgState } from './types.ts';

export interface StateProblem { path: string; error: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Durumun bütünlüğünü denetler (içe aktarma ve onay öncesi). Tüm sorunları döner.
 * Hata kodları: duplicateId, duplicateEmployeeNo, unknownDepartment, unknownUnit,
 * unitDepartmentMismatch, unknownManager, inactiveManager, cycle, unknownHospital,
 * unknownPerson, effortSum, effortBp, effortDuplicateHospital, invalidPayAmount, invalidStartDate.
 */
export function validateState(s: OrgState): StateProblem[] {
  const out: StateProblem[] = [];
  const add = (path: string, error: string) => out.push({ path, error });

  const dupIds = (path: string, rows: { id: string }[]) => {
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      if (seen.has(r.id)) add(`${path}[${i}].id`, 'duplicateId');
      seen.add(r.id);
    });
  };
  dupIds('hospitals', s.hospitals);
  dupIds('departments', s.departments);
  dupIds('units', s.units);
  dupIds('people', s.people);

  const hospitals = new Set(s.hospitals.map((h) => h.id));
  const depts = new Set(s.departments.map((d) => d.id));
  const unitDept = new Map(s.units.map((u) => [u.id, u.departmentId]));
  const peopleById = new Map(s.people.map((p) => [p.id, p]));

  s.departments.forEach((d, i) => {
    if (d.headPersonId !== null && !peopleById.has(d.headPersonId)) add(`departments[${i}].headPersonId`, 'unknownPerson');
  });
  s.units.forEach((u, i) => {
    if (!depts.has(u.departmentId)) add(`units[${i}].departmentId`, 'unknownDepartment');
    if (u.headPersonId !== null && !peopleById.has(u.headPersonId)) add(`units[${i}].headPersonId`, 'unknownPerson');
  });

  const activeNos = new Set<string>();
  s.people.forEach((p, i) => {
    const at = `people[${i}]`;
    if (p.active) {
      if (activeNos.has(p.employeeNo)) add(`${at}.employeeNo`, 'duplicateEmployeeNo');
      activeNos.add(p.employeeNo);
    }
    if (!depts.has(p.departmentId)) add(`${at}.departmentId`, 'unknownDepartment');
    if (p.unitId !== null) {
      const ud = unitDept.get(p.unitId);
      if (ud === undefined) add(`${at}.unitId`, 'unknownUnit');
      else if (ud !== p.departmentId) add(`${at}.unitId`, 'unitDepartmentMismatch');
    }
    if (p.managerId !== null) {
      const m = peopleById.get(p.managerId);
      if (!m) add(`${at}.managerId`, 'unknownManager');
      else if (p.active && !m.active) add(`${at}.managerId`, 'inactiveManager');
    }
    if (!hospitals.has(p.payrollHospitalId)) add(`${at}.payrollHospitalId`, 'unknownHospital');
    if (!Number.isSafeInteger(p.payAmount) || p.payAmount < 0) add(`${at}.payAmount`, 'invalidPayAmount');
    if (p.startDate !== null && !DATE_RE.test(p.startDate)) add(`${at}.startDate`, 'invalidStartDate');

    let sum = 0;
    const seenH = new Set<string>();
    p.effort.forEach((e, j) => {
      if (!hospitals.has(e.hospitalId)) add(`${at}.effort[${j}].hospitalId`, 'unknownHospital');
      if (seenH.has(e.hospitalId)) add(`${at}.effort[${j}].hospitalId`, 'effortDuplicateHospital');
      seenH.add(e.hospitalId);
      if (!Number.isInteger(e.bp) || e.bp < 1 || e.bp > 10000) add(`${at}.effort[${j}].bp`, 'effortBp');
      sum += e.bp;
    });
    // Kural A (2026-12-10): hastane eforu + ARGE = %100 (ARGE 0 iken eskisi gibi efor %100)
    if (sum + p.rdBp !== 10000) add(`${at}.effort`, 'effortSum');
  });

  // Döngü: yönetici zincirini izle; zincirde kendine dönen her kişi işaretlenir.
  s.people.forEach((p, i) => {
    let cur = p.managerId;
    const seen = new Set<string>([p.id]);
    while (cur !== null) {
      if (cur === p.id) {
        add(`people[${i}].managerId`, 'cycle');
        return;
      }
      if (seen.has(cur)) return; // başka bir döngüye girdi; o üyeler kendi satırında işaretlenir
      seen.add(cur);
      cur = peopleById.get(cur)?.managerId ?? null;
    }
  });

  return out;
}
