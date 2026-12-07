import { z } from 'zod';
import type { PayType } from '@os/cost';

export type Id = string;

export interface Hospital { id: Id; code: string; name: string; isDistributor: boolean; sortOrder: number }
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
  startDate: string; // YYYY-MM-DD
  hasPhoto: boolean;
  active: boolean;
  effort: EffortShare[];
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
  | { kind: 'moveUnit'; unitId: Id; toDepartmentId: Id }
  | { kind: 'addUnit'; unit: Unit }
  | { kind: 'removeUnit'; unitId: Id; moveMembersToUnitId: Id | null }
  | { kind: 'addDepartment'; department: Department }
  | { kind: 'setPayrollHospital'; personIds: Id[]; hospitalId: Id }
  | { kind: 'setEffort'; personId: Id; effort: EffortShare[] }
  | { kind: 'setPay'; personId: Id; payType: PayType; payAmount: number };

export interface ScenarioOp { id: Id; createdAt: string; createdBy: Id; body: OpBody }
/**
 * `employeeNoTaken`: sicil ayrılmış bir kişiye ait. `applyOps` bunu üretmez (senaryo önizlemesinde ayrılanın sicili
 * yeniden kullanılabilir); sunucu canlı yazma ve onayda verir, çünkü sicil tabloda tüm kayıtlar arasında tekildir.
 */
export type OpError = 'notFound' | 'cycle' | 'invalidTarget' | 'effortSum' | 'inactive' | 'duplicate' | 'employeeNoTaken';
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
const payAmountSchema = z.number().int().min(0).refine(Number.isSafeInteger, 'unsafe integer');

export const effortShareSchema: z.ZodType<EffortShare> = z.strictObject({
  hospitalId: idSchema,
  bp: z.number().int().min(1).max(10000),
});

export const personSchema: z.ZodType<Person> = z.strictObject({
  id: idSchema,
  employeeNo: z.string().min(1),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string(),
  payType: payTypeSchema,
  payAmount: payAmountSchema,
  sgkIncentive: z.boolean(),
  specialCase: z.string().nullable(),
  departmentId: idSchema,
  unitId: nullableId,
  managerId: nullableId,
  payrollHospitalId: idSchema,
  startDate: dateSchema,
  hasPhoto: z.boolean(),
  active: z.boolean(),
  effort: z.array(effortShareSchema),
});

export const unitSchema: z.ZodType<Unit> = z.strictObject({
  id: idSchema,
  departmentId: idSchema,
  name: z.string(),
  description: z.string(),
  headPersonId: nullableId,
});

export const departmentSchema: z.ZodType<Department> = z.strictObject({
  id: idSchema,
  name: z.string(),
  description: z.string(),
  accent: z.string(),
  headPersonId: nullableId,
});

export const opBodySchema: z.ZodType<OpBody> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('movePerson'),
    personId: idSchema,
    toDepartmentId: idSchema,
    toUnitId: nullableId,
    toManagerId: nullableId,
  }),
  z.strictObject({ kind: z.literal('addPerson'), person: personSchema }),
  z.strictObject({ kind: z.literal('removePerson'), personId: idSchema }),
  z.strictObject({ kind: z.literal('moveUnit'), unitId: idSchema, toDepartmentId: idSchema }),
  z.strictObject({ kind: z.literal('addUnit'), unit: unitSchema }),
  z.strictObject({ kind: z.literal('removeUnit'), unitId: idSchema, moveMembersToUnitId: nullableId }),
  z.strictObject({ kind: z.literal('addDepartment'), department: departmentSchema }),
  z.strictObject({
    kind: z.literal('setPayrollHospital'),
    personIds: z.array(idSchema).min(1),
    hospitalId: idSchema,
  }),
  z.strictObject({ kind: z.literal('setEffort'), personId: idSchema, effort: z.array(effortShareSchema) }),
  z.strictObject({
    kind: z.literal('setPay'),
    personId: idSchema,
    payType: payTypeSchema,
    payAmount: payAmountSchema,
  }),
]);
