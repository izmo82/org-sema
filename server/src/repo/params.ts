// Bordro parametreleri (yıl başına) ve uygulama ayarları.
import { payrollParamsSchema, type PayrollParams } from '@os/cost';
import type { Queryable } from '../db.ts';

export async function listParams(q: Queryable): Promise<{ year: number; revision: number; params: PayrollParams }[]> {
  const { rows } = await q.query<{ year: number; revision: number; params: unknown }>('select year, revision, params from payroll_params order by year');
  // Kayıtlı değer de şemadan geçer: elle bozulmuş satır istemciye gitmez, hata verir.
  return rows.map((r) => ({ year: r.year, revision: r.revision, params: payrollParamsSchema.parse(r.params) }));
}

/** Yılın kayıtlı satırı (yazmadan önce kilitli okunur); yoksa null. */
export async function lockParams(q: Queryable, year: number): Promise<{ revision: number; params: PayrollParams } | null> {
  const r = (await q.query<{ revision: number; params: unknown }>('select revision, params from payroll_params where year = $1 for update', [year])).rows[0];
  return r ? { revision: r.revision, params: payrollParamsSchema.parse(r.params) } : null;
}

/** Yazar ve yeni sürümü döner (yeni yıl 1, var olan yıl +1). */
export async function upsertParams(q: Queryable, p: PayrollParams, actorId: string): Promise<number> {
  const { rows } = await q.query<{ revision: number }>(
    `insert into payroll_params(year, params, updated_by, updated_at, revision) values ($1, $2, $3, now(), 1)
     on conflict (year) do update set params = excluded.params, updated_by = excluded.updated_by, updated_at = now(),
       revision = payroll_params.revision + 1
     returning revision`,
    [p.year, JSON.stringify(p), actorId]);
  return rows[0]!.revision;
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
