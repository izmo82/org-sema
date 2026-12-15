// Çıkış hakları parametreleri (yıl başına; 2026-12-15). Bordro parametreleriyle aynı kalıp: sürüm, kilitli okuma, şema.
import { exitParamsSchema, type ExitParams } from '@os/cost';
import type { Queryable } from '../db.ts';

export interface ExitParamsRow { year: number; revision: number; params: ExitParams }

export async function listExitParams(q: Queryable): Promise<ExitParamsRow[]> {
  const { rows } = await q.query<{ year: number; revision: number; params: unknown }>('select year, revision, params from exit_params order by year');
  // Kayıtlı değer de şemadan geçer: elle bozulmuş satır istemciye gitmez, hata verir.
  return rows.map((r) => ({ year: r.year, revision: r.revision, params: exitParamsSchema.parse(r.params) }));
}

/** Yılın kayıtlı satırı (yazmadan önce kilitli okunur); yoksa null. */
export async function lockExitParams(q: Queryable, year: number): Promise<{ revision: number; params: ExitParams } | null> {
  const r = (await q.query<{ revision: number; params: unknown }>('select revision, params from exit_params where year = $1 for update', [year])).rows[0];
  return r ? { revision: r.revision, params: exitParamsSchema.parse(r.params) } : null;
}

/** Yazar ve yeni sürümü döner (yeni yıl 1, var olan yıl +1). */
export async function upsertExitParams(q: Queryable, p: ExitParams, actorId: string): Promise<number> {
  const { rows } = await q.query<{ revision: number }>(
    `insert into exit_params(year, params, updated_by, updated_at, revision) values ($1, $2, $3, now(), 1)
     on conflict (year) do update set params = excluded.params, updated_by = excluded.updated_by, updated_at = now(),
       revision = exit_params.revision + 1
     returning revision`,
    [p.year, JSON.stringify(p), actorId]);
  return rows[0]!.revision;
}
