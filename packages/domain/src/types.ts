import { z } from 'zod';
import type { PayType } from '@os/cost';

export type Id = string;

export interface Hospital {
  id: Id;
  code: string;
  name: string;
  isDistributor: boolean;
  sortOrder: number;
  /**
   * ARGE hastanesi (2026-12-10): kişilerin ARGE payı bu hastaneye yazılır. En çok bir hastanede açık.
   * Yok ya da false: ARGE hastanesi değil (eski kayıtlar ve sunucu yanıtı yalnız açıkken `true` taşır).
   */
  isRd?: boolean;
  /**
   * Elle dağıtım kuralı (2026-12-22): yalnız dağıtıcıda ve doluyken taşınır. Hedef → baz puan (bp ≥ 1, Σ = 10000, hedef
   * hastanenin kendisi değil, hastane sırasında). Kadrosu bu hastane olan kişilerin dağıtıcı dışına giden ARGE dışı tutarı
   * kişinin eforuna göre değil bu paylarla bölünür (`effortSplit`).
   */
  manualSplit?: EffortShare[];
}
export interface Department { id: Id; name: string; description: string; accent: string; headPersonId: Id | null }
export interface Unit { id: Id; departmentId: Id; name: string; description: string; headPersonId: Id | null }
export interface EffortShare { hospitalId: Id; bp: number }
export interface Person {
  id: Id;
  employeeNo: string;
  firstName: string;
  lastName: string;
  title: string;
  payType: PayType;
  payAmount: number;
  sgkIncentive: boolean;
  specialCase: string | null;
  departmentId: Id;
  unitId: Id | null;
  managerId: Id | null;
  payrollHospitalId: Id;
  /** YYYY-MM-DD; null: bilinmiyor (kullanıcı kararı 2026-12-09). */
  startDate: string | null;
  hasPhoto: boolean;
  active: boolean;
  effort: EffortShare[];
  /**
   * ARGE süresi payı, baz puan (%100 = 10000); eski kayıtlarda yok = 0. Eforun parçası değildir, ama Kural A
   * (2026-12-10): Σ efor bp + rdBp = 10000.
   */
  rdBp: number;
  /** Yalnız senaryo durumunda: kişi bu senaryoda çıkıyor, maliyeti 0 sayılır (yok = false). Veritabanına yazılmaz. */
  costZeroed?: boolean;
}
export interface OrgState {
  version: number;
  rootName: string;
  hospitals: Hospital[];
  departments: Department[];
  units: Unit[];
  people: Person[];
}

export type OpBody =
  | { kind: 'movePerson'; personId: Id; toDepartmentId: Id; toUnitId: Id | null; toManagerId: Id | null }
  | { kind: 'addPerson'; person: Person }
  | { kind: 'removePerson'; personId: Id }
  | { kind: 'setCostZero'; personId: Id; on: boolean }
  | { kind: 'setRd'; personId: Id; rdBp: number }
  | { kind: 'moveUnit'; unitId: Id; toDepartmentId: Id }
  | { kind: 'addUnit'; unit: Unit }
  | { kind: 'removeUnit'; unitId: Id; moveMembersToUnitId: Id | null }
  | { kind: 'addDepartment'; department: Department }
  | { kind: 'setPayrollHospital'; personIds: Id[]; hospitalId: Id }
  /** `rdBp` (isteğe bağlı): efor ve ARGE birlikte (birleşik düzenleyici); yoksa kişinin kayıtlı ARGE'si sayılır. */
  | { kind: 'setEffort'; personId: Id; effort: EffortShare[]; rdBp?: number }
  | { kind: 'setPay'; personId: Id; payType: PayType; payAmount: number }
  /** Elle dağıtım kuralı (2026-12-22): dağıtıcının hedef payları; null = otomatik (efora göre) dağıtıma dön. */
  | { kind: 'setManualSplit'; hospitalId: Id; split: EffortShare[] | null };

export interface ScenarioOp { id: Id; createdAt: string; createdBy: Id; body: OpBody }
/**
 * `employeeNoTaken`: sicil ayrılmış bir kişiye ait. `applyOps` bunu üretmez (senaryo önizlemesinde ayrılanın sicili
 * yeniden kullanılabilir); sunucu canlı yazma ve onayda verir, çünkü sicil tabloda tüm kayıtlar arasında tekildir.
 */
/** `invalidValue`: onayda, kayıtlı işlemin bir değeri bugünkü alan kurallarına uymuyor (eski işlem; F-A2). */
export type OpError = 'notFound' | 'cycle' | 'invalidTarget' | 'effortSum' | 'inactive' | 'duplicate' | 'employeeNoTaken' | 'invalidValue';
export interface OpResult { opId: Id; ok: boolean; error?: OpError; warning?: 'effortKept' }

// --- Zod şemaları (sıkı: bilinmeyen anahtar reddedilir) ---

const idSchema = z.string().min(1);
const nullableId = idSchema.nullable();

/** YYYY-MM-DD ve takvimde gerçekten var olan gün. */
const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }, 'invalid date');

const payTypeSchema = z.enum(['net', 'sgdp', 'gross', 'direct']);

// --- Ortak alan kuralları (canlı doğrudan yazma, senaryo işlemi ve Excel içe aktarma aynı sınırları kullanır; F-A2) ---

/** Ücret tavanı (kuruş): 1.000.000.000,00 ₺. */
export const MAX_PAY_KURUS = 100_000_000_000;
export const NAME_MAX = 200;
export const LONG_TEXT_MAX = 2000;
export const EMPLOYEE_NO_MAX = 50;
/** Ad, soyad, birim/departman adı: kırpılır, boş olamaz, en çok 200. */
export const nameTextSchema = z.string().trim().min(1).max(NAME_MAX);
/** Unvan, özel durum: kırpılır, en çok 200. */
export const shortTextSchema = z.string().trim().max(NAME_MAX);
/** Açıklama: kırpılır, en çok 2000. */
export const longTextSchema = z.string().trim().max(LONG_TEXT_MAX);
/** Departman rengi: boş ya da #rrggbb. */
export const accentSchema = z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/)]);
export const employeeNoSchema = z.string().trim().min(1).max(EMPLOYEE_NO_MAX);
export const payAmountSchema = z.number().int().min(0).max(MAX_PAY_KURUS);

export const effortShareSchema: z.ZodType<EffortShare> = z.strictObject({
  hospitalId: idSchema,
  bp: z.number().int().min(1).max(10000),
});

/** ARGE süresi payı: 0..10000 baz puan tamsayı. */
export const rdBpSchema = z.number().int().min(0).max(10000);

const personObject = z.strictObject({
  id: idSchema,
  employeeNo: employeeNoSchema,
  firstName: nameTextSchema,
  lastName: nameTextSchema,
  title: shortTextSchema,
  payType: payTypeSchema,
  payAmount: payAmountSchema,
  sgkIncentive: z.boolean(),
  specialCase: shortTextSchema.nullable(),
  departmentId: idSchema,
  unitId: nullableId,
  managerId: nullableId,
  payrollHospitalId: idSchema,
  startDate: dateSchema.nullable(),
  hasPhoto: z.boolean(),
  active: z.boolean(),
  effort: z.array(effortShareSchema),
  // Girdide isteğe bağlı (eski kayıtlar/işlemler), çıktıda zorunlu: yoksa 0.
  rdBp: rdBpSchema.default(0),
});
export const personSchema: z.ZodType<Person, unknown> = personObject;

export const unitSchema: z.ZodType<Unit> = z.strictObject({
  id: idSchema,
  departmentId: idSchema,
  name: nameTextSchema,
  description: longTextSchema,
  headPersonId: nullableId,
});

export const departmentSchema: z.ZodType<Department> = z.strictObject({
  id: idSchema,
  name: nameTextSchema,
  description: longTextSchema,
  accent: accentSchema,
  headPersonId: nullableId,
});

function opBodyOf(p: { person: z.ZodType<Person, unknown>; unit: z.ZodType<Unit>; department: z.ZodType<Department>; payAmount: z.ZodType<number> }): z.ZodType<OpBody, unknown> {
  return z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('movePerson'),
      personId: idSchema,
      toDepartmentId: idSchema,
      toUnitId: nullableId,
      toManagerId: nullableId,
    }),
    z.strictObject({ kind: z.literal('addPerson'), person: p.person }),
    z.strictObject({ kind: z.literal('removePerson'), personId: idSchema }),
    z.strictObject({ kind: z.literal('setCostZero'), personId: idSchema, on: z.boolean() }),
    z.strictObject({ kind: z.literal('setRd'), personId: idSchema, rdBp: rdBpSchema }),
    z.strictObject({ kind: z.literal('moveUnit'), unitId: idSchema, toDepartmentId: idSchema }),
    z.strictObject({ kind: z.literal('addUnit'), unit: p.unit }),
    z.strictObject({ kind: z.literal('removeUnit'), unitId: idSchema, moveMembersToUnitId: nullableId }),
    z.strictObject({ kind: z.literal('addDepartment'), department: p.department }),
    z.strictObject({
      kind: z.literal('setPayrollHospital'),
      personIds: z.array(idSchema).min(1),
      hospitalId: idSchema,
    }),
    z.strictObject({ kind: z.literal('setEffort'), personId: idSchema, effort: z.array(effortShareSchema), rdBp: rdBpSchema.optional() }),
    z.strictObject({
      kind: z.literal('setPay'),
      personId: idSchema,
      payType: payTypeSchema,
      payAmount: p.payAmount,
    }),
    z.strictObject({ kind: z.literal('setManualSplit'), hospitalId: idSchema, split: z.array(effortShareSchema).nullable() }),
  ]);
}

/**
 * Yeni senaryo işlemi ve onay: canlı doğrudan yazmalarla aynı sıkılık (kırpma, uzunluk, renk, sicil, ücret tavanı).
 * addPerson ile gelen fotoğraf işareti yok sayılır (yeni kişinin fotoğrafı yoktur; canlı işe girişle aynı).
 */
export const opBodySchema: z.ZodType<OpBody, unknown> = opBodyOf({
  person: personObject.extend({ hasPhoto: z.boolean().transform(() => false) }),
  unit: unitSchema,
  department: departmentSchema,
  payAmount: payAmountSchema,
});

/**
 * Kayıtlı (eski, gevşek doğrulamayla yazılmış olabilecek) işlemleri okumak için: senaryo açılabilsin ve geçersiz adım
 * geri alınabilsin. Onay her işlemi `opBodySchema` ile yeniden doğrular; geçmeyen `invalidValue` çakışması olur.
 */
export const storedOpBodySchema: z.ZodType<OpBody, unknown> = opBodyOf({
  person: z.strictObject({
    id: idSchema,
    employeeNo: z.string().min(1),
    firstName: z.string(),
    lastName: z.string(),
    title: z.string(),
    payType: payTypeSchema,
    payAmount: z.number().int().min(0).refine(Number.isSafeInteger, 'unsafe integer'),
    sgkIncentive: z.boolean(),
    specialCase: z.string().nullable(),
    departmentId: idSchema,
    unitId: nullableId,
    managerId: nullableId,
    payrollHospitalId: idSchema,
    startDate: dateSchema.nullable(),
    hasPhoto: z.boolean(),
    active: z.boolean(),
    effort: z.array(effortShareSchema),
    rdBp: rdBpSchema.default(0),
  }),
  unit: z.strictObject({ id: idSchema, departmentId: idSchema, name: z.string(), description: z.string(), headPersonId: nullableId }),
  department: z.strictObject({ id: idSchema, name: z.string(), description: z.string(), accent: z.string(), headPersonId: nullableId }),
  payAmount: z.number().int().min(0).refine(Number.isSafeInteger, 'unsafe integer'),
});
