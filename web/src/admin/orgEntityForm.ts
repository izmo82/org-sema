// Departman / birim / hastane düzeltmesi ve hastane ekleme (OrgEntityDialog): saf form modeli (testli).
// Sunucu sözleşmesi server/src/routes/org.ts: PATCH /api/departments/:id { name, description, accent, headPersonId },
// PATCH /api/units/:id { name, description, headPersonId }, POST /api/hospitals { code, name, isDistributor, sortOrder, isRd? },
// PATCH /api/hospitals/:id (kısmi). Aksan yalnız mevcut palet tonlarından (tokens.css --dept-1…8) ya da otomatik ('').
// ARGE hastanesi işareti (`isRd`, en çok bir hastanede; sunucu açılınca diğerlerini kapatır): `Hospital.isRd` gibi
// isteğe bağlıdır; formda ve gövdede yalnız açıkken ya da değiştiyse bulunur (kapalı işaret alan olarak taşınmaz).
import type { Department, Hospital, Id, OrgState, Person, Unit } from '@os/domain';
import type { DeptTone } from '../components/Avatar.tsx';
import { departmentTones, TONE_HEX } from '../chart/tones.ts';
import type { FormErrors } from '../scenario/forms.ts';

const NAME_MAX = 200;
const DESC_MAX = 2000;
const CODE_MAX = 20;
const SORT_MAX = 100_000;

/** Palet: tokens.css departman tonları (sırasıyla --dept-1…8). */
export const ACCENTS: readonly string[] = TONE_HEX;

const norm = (s: string) => s.trim().toLocaleLowerCase('tr');

export interface DeptForm { name: string; description: string; accent: string; headPersonId: string }
export interface UnitEditForm { name: string; description: string; headPersonId: string }
export interface HospitalForm { name: string; code: string; isDistributor: boolean; isRd?: boolean }

export type DeptPatch = Partial<{ name: string; description: string; accent: string; headPersonId: Id | null }>;
export type UnitPatch = Partial<{ name: string; description: string; headPersonId: Id | null }>;
export type HospitalBody = Partial<{ name: string; code: string; isDistributor: boolean; sortOrder: number; isRd: boolean }>;

export const deptFormOf = (d: Department): DeptForm => ({ name: d.name, description: d.description, accent: d.accent, headPersonId: d.headPersonId ?? '' });
export const unitFormOf = (u: Unit): UnitEditForm => ({ name: u.name, description: u.description, headPersonId: u.headPersonId ?? '' });
export const hospitalFormOf = (h: Hospital | null): HospitalForm => ({
  name: h?.name ?? '', code: h?.code ?? '', isDistributor: h?.isDistributor ?? false, ...(h?.isRd === true ? { isRd: true } : {}),
});

/** ARGE işareti şu an açık olan başka hastane (bu hastanede açılınca oradaki kalkar); yoksa null. */
export function rdHolder(hospitals: readonly Hospital[], selfId: Id | null): Hospital | null {
  return hospitals.find((h) => h.isRd === true && h.id !== selfId) ?? null;
}

function common<F extends { name: string; description: string; headPersonId: string }>(f: F, s: OrgState, errors: FormErrors<F>) {
  const name = f.name.trim();
  const description = f.description.trim();
  if (!name) errors.name = 'person.err.required';
  else if (name.length > NAME_MAX) errors.name = 'person.err.tooLong';
  if (description.length > DESC_MAX) errors.description = 'entity.err.descriptionLong';
  let head: Id | null = null;
  if (f.headPersonId) {
    const p = s.people.find((x) => x.id === f.headPersonId);
    if (!p || !p.active) errors.headPersonId = 'entity.err.headInactive';
    else head = p.id;
  }
  return { name, description, head };
}

export function deptPatch(f: DeptForm, d: Department, s: OrgState): { patch: DeptPatch | null; errors: FormErrors<DeptForm> } {
  const errors: FormErrors<DeptForm> = {};
  const { name, description, head } = common(f, s, errors);
  if (!errors.name && s.departments.some((x) => x.id !== d.id && norm(x.name) === norm(name))) errors.name = 'unit.err.deptDup';
  // mevcut (paletten önce verilmiş) aksan korunabilir; yeni seçim yalnız paletten
  if (f.accent !== '' && f.accent !== d.accent && !ACCENTS.includes(f.accent)) errors.accent = 'entity.err.accent';
  if (Object.keys(errors).length > 0) return { patch: null, errors };
  const patch: DeptPatch = {};
  if (name !== d.name) patch.name = name;
  if (description !== d.description) patch.description = description;
  if (f.accent !== d.accent) patch.accent = f.accent;
  if (head !== d.headPersonId) patch.headPersonId = head;
  return { patch: Object.keys(patch).length > 0 ? patch : null, errors };
}

export function unitPatch(f: UnitEditForm, u: Unit, s: OrgState): { patch: UnitPatch | null; errors: FormErrors<UnitEditForm> } {
  const errors: FormErrors<UnitEditForm> = {};
  const { name, description, head } = common(f, s, errors);
  if (!errors.name && s.units.some((x) => x.id !== u.id && x.departmentId === u.departmentId && norm(x.name) === norm(name))) errors.name = 'unit.err.nameDup';
  if (Object.keys(errors).length > 0) return { patch: null, errors };
  const patch: UnitPatch = {};
  if (name !== u.name) patch.name = name;
  if (description !== u.description) patch.description = description;
  if (head !== u.headPersonId) patch.headPersonId = head;
  return { patch: Object.keys(patch).length > 0 ? patch : null, errors };
}

export function nextSortOrder(hospitals: readonly { sortOrder: number }[]): number {
  if (hospitals.length === 0) return 0;
  return Math.min(SORT_MAX, Math.max(...hospitals.map((h) => h.sortOrder)) + 1);
}

/** Yeni hastane (h null) tam gövde; düzenlemede yalnız değişenler (yoksa null). */
export function hospitalSubmit(f: HospitalForm, h: Hospital | null, s: OrgState): { body: HospitalBody | null; errors: FormErrors<HospitalForm> } {
  const errors: FormErrors<HospitalForm> = {};
  const name = f.name.trim();
  const code = f.code.trim();
  if (!name) errors.name = 'person.err.required';
  else if (name.length > NAME_MAX) errors.name = 'person.err.tooLong';
  if (!code) errors.code = 'person.err.required';
  else if (code.length > CODE_MAX) errors.code = 'entity.err.codeLong';
  else if (s.hospitals.some((x) => x.id !== h?.id && norm(x.code) === norm(code))) errors.code = 'entity.err.codeDup';
  if (Object.keys(errors).length > 0) return { body: null, errors };
  const rd = f.isRd === true;
  if (!h) return { body: { name, code, isDistributor: f.isDistributor, sortOrder: nextSortOrder(s.hospitals), ...(rd ? { isRd: true } : {}) }, errors };
  const body: HospitalBody = {};
  if (name !== h.name) body.name = name;
  if (code !== h.code) body.code = code;
  if (f.isDistributor !== h.isDistributor) body.isDistributor = f.isDistributor;
  if (rd !== (h.isRd === true)) body.isRd = rd;
  return { body: Object.keys(body).length > 0 ? body : null, errors };
}

/**
 * Aksan seçiminin şemadaki sonucu: departmana düşecek ton (tonlar departman sırasıyla tekil dağıtılır, chart/tones.ts)
 * ve tonu bu yüzden değişecek diğer departmanlar.
 */
export function toneImpact(departments: readonly Department[], deptId: Id, accent: string): { tone: DeptTone | null; changed: { id: Id; name: string; from: DeptTone; to: DeptTone }[] } {
  const before = departmentTones(departments);
  const after = departmentTones(departments.map((d) => (d.id === deptId ? { ...d, accent } : d)));
  const changed = departments
    .filter((d) => d.id !== deptId && before.get(d.id) !== after.get(d.id))
    .map((d) => ({ id: d.id, name: d.name, from: before.get(d.id)!, to: after.get(d.id)! }));
  return { tone: after.get(deptId) ?? null, changed };
}

const collator = new Intl.Collator('tr');
/** Sorumlu kişi seçicisi: etkin kişiler; ad, soyad, unvan ya da sicilde arar (Türkçe harf duyarsız), ada göre sıralı. */
export function searchPeople(people: readonly Person[], query: string, limit = 50): Person[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  return people
    .filter((p) => p.active)
    .filter((p) => {
      if (words.length === 0) return true;
      const hay = norm(`${p.firstName} ${p.lastName} ${p.title} ${p.employeeNo}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => collator.compare(`${a.firstName} ${a.lastName}`, `${b.firstName} ${b.lastName}`))
    .slice(0, limit);
}
