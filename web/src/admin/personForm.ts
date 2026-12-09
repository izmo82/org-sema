// Canlı kişi düzeltmesi (PersonEditDialog) ve canlıda yeni işe giriş: saf form modeli (testli).
// Sunucu sözleşmesi server/src/routes/people.ts: PATCH /api/people/:id (ad, soyad, unvan, işe başlama, özel durum),
// POST /api/people (newPerson), POST /api/people/:id/leave { leftAt }. Ücret, efor, birim ve yönetici değişiklikleri
// burada yok: yalnız senaryo + onay ile. Hata değeri bir tr.ts anahtarıdır; tutar hiçbir iletiye girmez.
import type { Id, OrgState, Person } from '@os/domain';
import type { TrKey } from '../i18n/tr.ts';
import { validatePerson, type FormErrors, type PersonForm } from '../scenario/forms.ts';

/** Sunucu Zod sınırları (nameText / shortText 200, sicil 50). */
const NAME_MAX = 200;
const NO_MAX = 50;

export interface PersonEditForm {
  firstName: string;
  lastName: string;
  title: string;
  startDate: string;
  /** '' = özel durum yok */
  specialCase: string;
}
export type PersonPatch = Partial<{ firstName: string; lastName: string; title: string; startDate: string | null; specialCase: string | null; rdBp: number }>;

export function editFormOf(p: Person): PersonEditForm {
  return { firstName: p.firstName, lastName: p.lastName, title: p.title, startDate: p.startDate ?? '', specialCase: p.specialCase ?? '' };
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
export function validDay(s: string): boolean {
  const m = ISO_DAY.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Değişen alanların PATCH gövdesi (kırpılmış); değişiklik yoksa null. */
export function personPatch(f: PersonEditForm, p: Person): { patch: PersonPatch | null; errors: FormErrors<PersonEditForm> } {
  const errors: FormErrors<PersonEditForm> = {};
  const v = { firstName: f.firstName.trim(), lastName: f.lastName.trim(), title: f.title.trim(), specialCase: f.specialCase.trim() };
  if (!v.firstName) errors.firstName = 'person.err.required';
  if (!v.lastName) errors.lastName = 'person.err.required';
  for (const k of ['firstName', 'lastName', 'title', 'specialCase'] as const) if (!errors[k] && v[k].length > NAME_MAX) errors[k] = 'person.err.tooLong';
  const start = f.startDate.trim();
  if (start !== '' && !validDay(start)) errors.startDate = 'person.err.date';
  if (Object.keys(errors).length > 0) return { patch: null, errors };
  const patch: PersonPatch = {};
  if (v.firstName !== p.firstName) patch.firstName = v.firstName;
  if (v.lastName !== p.lastName) patch.lastName = v.lastName;
  if (v.title !== p.title) patch.title = v.title;
  const startDate = start === '' ? null : start;
  if (startDate !== p.startDate) patch.startDate = startDate;
  const special = v.specialCase === '' ? null : v.specialCase;
  if (special !== p.specialCase) patch.specialCase = special;
  return { patch: Object.keys(patch).length > 0 ? patch : null, errors };
}

/** POST /api/people gövdesi (sunucu `newPerson` şeması; efor verilmez: sunucu kadro hastanesine %100 yazar). */
export interface HireBody {
  id: Id;
  employeeNo: string;
  firstName: string;
  lastName: string;
  title: string;
  payType: Person['payType'];
  payAmount: number;
  sgkIncentive: boolean;
  specialCase: string | null;
  departmentId: Id;
  unitId: Id | null;
  managerId: Id | null;
  payrollHospitalId: Id;
  startDate: string;
  /** ARGE süresi payı (bp); verilmezse sunucu 0 yazar. İşe giriş penceresi alanı ayrı tutar (rdInput). */
  rdBp?: number;
}

/** Senaryodaki kişi ekleme formunun doğrulaması canlıya karşı; sicil iletileri canlının diliyle. */
export function hireBody(f: PersonForm, live: OrgState, id: Id): { body: HireBody | null; errors: FormErrors<PersonForm> } {
  const r = validatePerson(f, live, live, id);
  const errors: FormErrors<PersonForm> = { ...r.errors };
  if (errors.employeeNo === 'person.err.employeeNoDup') errors.employeeNo = 'person.err.employeeNoLive';
  if (!errors.employeeNo && f.employeeNo.trim().length > NO_MAX) errors.employeeNo = 'person.err.tooLong';
  for (const k of ['firstName', 'lastName', 'title', 'specialCase'] as const) if (!errors[k] && f[k].trim().length > NAME_MAX) errors[k] = 'person.err.tooLong';
  if (Object.keys(errors).length > 0 || !r.body || r.body.kind !== 'addPerson') return { body: null, errors };
  const p = r.body.person;
  return {
    body: {
      id: p.id, employeeNo: p.employeeNo, firstName: p.firstName, lastName: p.lastName, title: p.title, payType: p.payType,
      payAmount: p.payAmount, sgkIncentive: p.payType === 'direct' ? false : p.sgkIncentive, specialCase: p.specialCase,
      departmentId: p.departmentId, unitId: p.unitId, managerId: p.managerId, payrollHospitalId: p.payrollHospitalId, startDate: p.startDate ?? f.startDate,
    },
    errors,
  };
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
/** İstanbul saatine göre bugünün ISO günü (ayrılış tarihinin varsayılanı). */
export function istanbulDay(now: Date = new Date()): string {
  return dayFmt.format(now);
}

/** Ayrılış tarihi bugünden en çok bu kadar gün sonra olabilir (sunucu kuralı, F-A3). */
export const LEAVE_MAX_AHEAD_DAYS = 366;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

/** Ayrılış tarihi: geçerli gün, işe başlamadan önce değil, bugün + 366 günden sonra değil (sunucuyla aynı kural). */
export function leaveProblem(leftAt: string, startDate: string | null, today: string = istanbulDay()): TrKey | null {
  if (!validDay(leftAt)) return 'person.err.date';
  if (startDate !== null && leftAt < startDate) return 'leave.err.beforeStart';
  if (leftAt > addDays(today, LEAVE_MAX_AHEAD_DAYS)) return 'leave.err.tooFar';
  return null;
}

/** Ayrılışın yapıya etkisi (sunucu removePerson kuralı): ekip kişinin yöneticisine geçer, sorumluluklar boşalır. */
export function leaveEffects(s: OrgState, personId: Id): { reports: number; managerName: string | null; headOf: string[] } {
  const p = s.people.find((x) => x.id === personId);
  const mgr = p?.managerId ? s.people.find((x) => x.id === p.managerId) : undefined;
  return {
    reports: s.people.filter((x) => x.active && x.managerId === personId).length,
    managerName: mgr ? `${mgr.firstName} ${mgr.lastName}`.trim() : null,
    headOf: [...s.departments.filter((d) => d.headPersonId === personId), ...s.units.filter((u) => u.headPersonId === personId)].map((x) => x.name),
  };
}

/** Ayarlar ekranının saklama kuralı (GET /api/settings/retention): null kapalı, sayı gün; okunamadıysa undefined. */
export function retentionLine(days: number | null | undefined): { key: 'leave.retentionOff' } | { key: 'leave.retentionOn'; days: number } | { key: 'leave.retentionUnknown' } {
  if (days === undefined) return { key: 'leave.retentionUnknown' };
  if (days === null) return { key: 'leave.retentionOff' };
  return { key: 'leave.retentionOn', days };
}

/** KVKK m.11 dosyası: kişinin adı dosya adına girmez (sicil + tarih, yalnız [A-Za-z0-9-]). */
export function exportFileName(employeeNo: string, day: string): string {
  const safe = employeeNo.replace(/[^A-Za-z0-9-]+/g, '_');
  return `kvkk-${safe}-${day}.json`;
}

/** Sunucunun fotoğraf sınırları (server/src/storage/photo.ts): JPEG/PNG/WebP, 3 MB. */
export const PHOTO_MAX_BYTES = 3 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function photoProblem(file: { type: string; size: number }): TrKey | null {
  if (file.size === 0) return 'photo.err.empty';
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return 'photo.err.type';
  if (file.size > PHOTO_MAX_BYTES) return 'photo.err.size';
  return null;
}

/** Yapı eksikken işe giriş: girişi gizlemek yerine formda görünür neden + tek dokunuşluk yol (fix round 2 Z4). */
export type HireRoute = 'scenario' | 'import' | 'addHospital';
export interface HireGap {
  reason: TrKey;
  /** true: zorunlu alan (departman / kadro hastanesi) seçilemez, gönderim kapalı. */
  blocking: boolean;
  routes: HireRoute[];
}
export function hireGap(s: Pick<OrgState, 'departments' | 'units' | 'hospitals'>): HireGap | null {
  const noHospital = s.hospitals.length === 0;
  // departman ve birim senaryo (ya da içe aktarma) ile eklenir; hastane canlı yönetimden
  if (s.departments.length === 0) {
    // metin gerçek engeli söyler (fix round 3 M2)
    return noHospital
      ? { reason: 'hire.gap.noDepartmentHospital', blocking: true, routes: ['scenario', 'import', 'addHospital'] }
      : { reason: 'hire.gap.noDepartment', blocking: true, routes: ['scenario', 'import'] };
  }
  if (noHospital) return { reason: 'hire.gap.noHospital', blocking: true, routes: ['addHospital', 'import'] };
  // birim isteğe bağlı (sunucu unitId null kabul eder): kişi birimsiz eklenebilir, yine de yol gösterilir
  if (s.units.length === 0) return { reason: 'hire.gap.unitOptional', blocking: false, routes: ['scenario', 'import'] };
  return null;
}
