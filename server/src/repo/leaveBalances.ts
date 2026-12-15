// Kalan izin günü (2026-12-15). Okuma yalnız var olan kişilerin satırları (yabancı anahtar yok; migration 019).
import type { Id } from '@os/domain';
import type { Queryable } from '../db.ts';

export interface LeaveBalance { personId: Id; days: number; asOf: string; updatedAt: string }
export interface LeaveValue { days: number; asOf: string }

interface Row { person_id: string; days: string; as_of: string; updated_at: Date }
const SELECT = `select b.person_id, b.days::text as days, to_char(b.as_of, 'YYYY-MM-DD') as as_of, b.updated_at
  from leave_balances b join people p on p.id = b.person_id`;
const toBalance = (r: Row): LeaveBalance => ({ personId: r.person_id, days: Number(r.days), asOf: r.as_of, updatedAt: r.updated_at.toISOString() });

export async function listLeaveBalances(q: Queryable, ids?: readonly Id[]): Promise<LeaveBalance[]> {
  const { rows } = ids
    ? await q.query<Row>(`${SELECT} where b.person_id = any($1::uuid[]) order by b.person_id`, [ids])
    : await q.query<Row>(`${SELECT} order by b.person_id`);
  return rows.map(toBalance);
}

/** Verilen kişilerin satırları kilitli (yazmadan önce); kişi → satır. */
export async function lockLeaveBalances(q: Queryable, ids: readonly Id[]): Promise<Map<Id, LeaveBalance>> {
  const { rows } = await q.query<Row>(
    `select person_id, days::text as days, to_char(as_of, 'YYYY-MM-DD') as as_of, updated_at
       from leave_balances where person_id = any($1::uuid[]) order by person_id for update`, [ids]);
  return new Map(rows.map((r) => [r.person_id, toBalance(r)]));
}

export async function upsertLeaveBalance(q: Queryable, personId: Id, v: LeaveValue, actorId: Id): Promise<void> {
  await q.query(
    `insert into leave_balances(person_id, days, as_of, updated_by, updated_at)
       values ($1, $2, $3, $4, date_trunc('milliseconds', clock_timestamp()))
     on conflict (person_id) do update set days = excluded.days, as_of = excluded.as_of, updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
    [personId, v.days, v.asOf, actorId]);
}

export async function deleteLeaveBalance(q: Queryable, personId: Id): Promise<void> {
  await q.query('delete from leave_balances where person_id = $1', [personId]);
}
