// Bordro parametreleri (yıl başına) ve uygulama ayarları.
import { payrollParamsSchema, type PayrollParams } from '@os/cost';
import type { Queryable } from '../db.ts';

export async function listParams(q: Queryable): Promise<{ year: number; params: PayrollParams }[]> {
  const { rows } = await q.query<{ year: number; params: unknown }>('select year, params from payroll_params order by year');
  // Kayıtlı değer de şemadan geçer: elle bozulmuş satır istemciye gitmez, hata verir.
  return rows.map((r) => ({ year: r.year, params: payrollParamsSchema.parse(r.params) }));
}

export async function upsertParams(q: Queryable, p: PayrollParams, actorId: string): Promise<void> {
  await q.query(
    `insert into payroll_params(year, params, updated_by, updated_at) values ($1, $2, $3, now())
     on conflict (year) do update set params = excluded.params, updated_by = excluded.updated_by, updated_at = now()`,
    [p.year, JSON.stringify(p), actorId]);
}

export async function getSetting<T>(q: Queryable, key: string): Promise<T | null> {
  const r = (await q.query<{ value: T }>('select value from settings where key = $1', [key])).rows[0];
  return r ? r.value : null;
}

export async function putSetting(q: Queryable, key: string, value: unknown): Promise<void> {
  await q.query(
    `insert into settings(key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
    [key, JSON.stringify(value)]);
}
