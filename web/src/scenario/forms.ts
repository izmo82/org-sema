// Senaryoya kişi / birim / departman ekleme formlarının saf doğrulaması (bileşenden bağımsız, testli).
// Hata değeri bir tr.ts anahtarıdır; tutar hiçbir hata iletisine girmez.
import type { PayType } from '@os/cost';
import { EMPLOYEE_NO_MAX, LONG_TEXT_MAX, MAX_PAY_KURUS, NAME_MAX, type Id, type OpBody, type OrgState, type Person } from '@os/domain';
import { parseMoneyTR } from '../format.ts';
import type { TrKey } from '../i18n/tr.ts';

export interface PersonForm {
  firstName: string;
  lastName: string;
  title: string;
  employeeNo: string;
  departmentId: string;
  /** '' = birimsiz */
  unitId: string;
  /** '' = yöneticisiz */
  managerId: string;
  payrollHospitalId: string;
  startDate: string;
  payType: PayType;
  amount: string;
  sgk: boolean;
  specialCase: string;
}
export type FormErrors<F> = Partial<Record<keyof F, TrKey>>;

export function blankPerson(today: string): PersonForm {
  return {
    firstName: '', lastName: '', title: '', employeeNo: '', departmentId: '', unitId: '', managerId: '',
    payrollHospitalId: '', startDate: today, payType: 'net', amount: '', sgk: false, specialCase: '',
  };
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
function validDay(s: string): boolean {
  const m = ISO_DAY.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr');

/**
 * Formu addPerson gövdesine çevirir. `view` senaryonun şu anki hâli (sicil tekilliği etkin kişilerde), `live` canlı yapı
 * (ayrılmış çalışanın sicili: onayda employeeNoTaken; yeniden işe alma Excel içe aktarmayla).
 */
export function validatePerson(f: PersonForm, view: OrgState, live: OrgState, id: Id): { body: OpBody | null; errors: FormErrors<PersonForm> } {
  const errors: FormErrors<PersonForm> = {};
  const req = (k: keyof PersonForm) => { if (String(f[k]).trim() === '') errors[k] = 'person.err.required'; };
  req('firstName');
  req('lastName');
  req('employeeNo');
  req('departmentId');
  req('payrollHospitalId');
  const employeeNo = f.employeeNo.trim();
  if (employeeNo) {
    if (view.people.some((p) => p.active && p.employeeNo === employeeNo)) errors.employeeNo = 'person.err.employeeNoDup';
    else if ([...live.people, ...view.people].some((p) => !p.active && p.employeeNo === employeeNo)) errors.employeeNo = 'opErr.employeeNoTaken';
  }
  // Sunucuyla aynı alan sınırları (domain şemaları; F-A2): ad/soyad/unvan/özel durum 200, sicil 50, ücret tavanı.
  if (!errors.employeeNo && employeeNo.length > EMPLOYEE_NO_MAX) errors.employeeNo = 'person.err.tooLong';
  for (const k of ['firstName', 'lastName', 'title', 'specialCase'] as const) if (!errors[k] && f[k].trim().length > NAME_MAX) errors[k] = 'person.err.tooLong';
  if (!validDay(f.startDate)) errors.startDate = 'person.err.date';
  const amount = parseMoneyTR(f.amount);
  if (f.amount.trim() === '') errors.amount = 'person.err.required';
  else if (amount === null) errors.amount = 'person.err.amount';
  else if (amount > MAX_PAY_KURUS) errors.amount = 'person.err.amountMax';
  if (Object.keys(errors).length > 0 || amount === null) return { body: null, errors };

  const unit = f.unitId ? view.units.find((u) => u.id === f.unitId && u.departmentId === f.departmentId) : undefined;
  const manager = f.managerId ? view.people.find((p) => p.id === f.managerId && p.active) : undefined;
  const special = f.specialCase.trim();
  const person: Person = {
    id,
    employeeNo,
    firstName: f.firstName.trim(),
    lastName: f.lastName.trim(),
    title: f.title.trim(),
    payType: f.payType,
    payAmount: amount,
    sgkIncentive: f.sgk,
    specialCase: special === '' ? null : special,
    departmentId: f.departmentId,
    unitId: unit?.id ?? null,
    managerId: manager?.id ?? null,
    payrollHospitalId: f.payrollHospitalId,
    startDate: f.startDate,
    hasPhoto: false,
    active: true,
    // Efor varsayılanı: kadro hastanesine %100 (dağıtım ekranından değiştirilir)
    effort: [{ hospitalId: f.payrollHospitalId, bp: 10000 }],
    rdBp: 0, // Senaryo işe girişinde ARGE alanı yok (bilerek): kişi %0 ile başlar, ARGE onaydan sonra canlıda düzenlenir
  };
  return { body: { kind: 'addPerson', person }, errors };
}

/** Seçili düğümden ön doldurma: birim → birim sorumlusunun altı; kişi → o kişinin altı; departman → müdürün altı. */
export function defaultsFor(s: OrgState, nodeId: string | null): Pick<PersonForm, 'departmentId' | 'unitId' | 'managerId' | 'payrollHospitalId'> {
  const activePerson = (id: Id | null) => (id ? s.people.find((p) => p.id === id && p.active) : undefined);
  const firstHospital = [...s.hospitals].sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? '';
  const out = (departmentId: string, unitId: string, managerId: string) => ({
    departmentId, unitId, managerId, payrollHospitalId: activePerson(managerId)?.payrollHospitalId ?? firstHospital,
  });
  const [kind, id] = nodeId ? [nodeId.slice(0, nodeId.indexOf(':')), nodeId.slice(nodeId.indexOf(':') + 1)] : ['', ''];
  if (kind === 'unit') {
    const u = s.units.find((x) => x.id === id);
    if (u) return out(u.departmentId, u.id, activePerson(u.headPersonId)?.id ?? '');
  }
  if (kind === 'per') {
    const p = activePerson(id);
    if (p) return out(p.departmentId, p.unitId ?? '', p.id);
  }
  if (kind === 'dep') {
    const d = s.departments.find((x) => x.id === id);
    if (d) return out(d.id, '', activePerson(d.headPersonId)?.id ?? '');
  }
  const d = s.departments[0];
  return out(d?.id ?? '', '', activePerson(d?.headPersonId ?? null)?.id ?? '');
}

export interface UnitForm {
  kind: 'unit' | 'department';
  name: string;
  description: string;
  departmentId: string;
  /** '' = sorumlu yok */
  headPersonId: string;
}

export function blankUnit(): UnitForm {
  return { kind: 'unit', name: '', description: '', departmentId: '', headPersonId: '' };
}

export function validateUnit(f: UnitForm, view: OrgState, id: Id, accent: string): { body: OpBody | null; errors: FormErrors<UnitForm> } {
  const errors: FormErrors<UnitForm> = {};
  const name = f.name.trim();
  if (!name) errors.name = 'person.err.required';
  else if (name.length > NAME_MAX) errors.name = 'person.err.tooLong';
  if (f.description.trim().length > LONG_TEXT_MAX) errors.description = 'entity.err.descriptionLong';
  const head = f.headPersonId ? view.people.find((p) => p.id === f.headPersonId && p.active)?.id ?? null : null;
  if (f.kind === 'unit') {
    if (!f.departmentId) errors.departmentId = 'person.err.required';
    if (name && view.units.some((u) => u.departmentId === f.departmentId && same(u.name, name))) errors.name = 'unit.err.nameDup';
    if (Object.keys(errors).length > 0) return { body: null, errors };
    return { body: { kind: 'addUnit', unit: { id, departmentId: f.departmentId, name, description: f.description.trim(), headPersonId: head } }, errors };
  }
  if (name && view.departments.some((d) => same(d.name, name))) errors.name = 'unit.err.deptDup';
  if (Object.keys(errors).length > 0) return { body: null, errors };
  return { body: { kind: 'addDepartment', department: { id, name, description: f.description.trim(), accent, headPersonId: head } }, errors };
}
