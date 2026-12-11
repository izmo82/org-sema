// Uygulama kullanıcıları (Entra kimliği bağlanmamışsa "bekleyen").
import type { Queryable } from '../db.ts';

export type Role = 'admin' | 'user';

export interface UserRow {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  active: boolean;
  /** Entra kimliği henüz bağlanmadı (ilk girişte e-posta + kiracı ile bağlanır). */
  pending: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** Departman kapsamı (yalnız `user` rolünde uygulanır): 'all' ya da departman kimlikleri. */
  departments: Departments;
}

export type Departments = 'all' | string[];

interface Row {
  id: string; email: string; display_name: string; role: Role; active: boolean; entra_oid: string | null; created_at: Date; last_login_at: Date | null;
  all_departments: boolean; department_ids: string[];
}

const COLS = `id, email, display_name, role, active, entra_oid, created_at, last_login_at, all_departments,
  coalesce((select array_agg(ud.department_id::text order by ud.department_id) from user_departments ud where ud.user_id = users.id), '{}') department_ids`;
const toUser = (r: Row): UserRow => ({
  id: r.id, email: r.email, displayName: r.display_name, role: r.role, active: r.active, pending: r.entra_oid === null,
  createdAt: r.created_at.toISOString(), lastLoginAt: r.last_login_at?.toISOString() ?? null,
  departments: r.all_departments ? 'all' : r.department_ids,
});

export async function listUsers(q: Queryable): Promise<UserRow[]> {
  return (await q.query<Row>(`select ${COLS} from users order by lower(email), id`)).rows.map(toUser);
}

export async function getUser(q: Queryable, id: string, o: { lock?: boolean } = {}): Promise<UserRow | null> {
  const r = (await q.query<Row>(`select ${COLS} from users where id = $1${o.lock ? ' for update' : ''}`, [id])).rows[0];
  return r ? toUser(r) : null;
}

export async function insertPendingUser(q: Queryable, u: { email: string; displayName: string; role: Role; active: boolean; tid: string }): Promise<UserRow> {
  const r = await q.query<Row>(
    `insert into users(entra_tid, entra_oid, email, display_name, role, active) values ($1, null, $2, $3, $4, $5) returning ${COLS}`,
    [u.tid, u.email, u.displayName, u.role, u.active]);
  return toUser(r.rows[0]!);
}

/** Aktif admin satırlarını kilitler ve sayar (son admin kuralı eşzamanlı isteklerde de korunur). */
export async function lockActiveAdmins(q: Queryable): Promise<string[]> {
  return (await q.query<{ id: string }>(`select id from users where role = 'admin' and active order by id for update`)).rows.map((r) => r.id);
}

export async function updateUser(q: Queryable, id: string, p: { role?: Role; active?: boolean; displayName?: string }): Promise<UserRow> {
  const r = await q.query<Row>(
    `update users set role = coalesce($2, role), active = coalesce($3, active), display_name = coalesce($4, display_name)
      where id = $1 returning ${COLS}`, [id, p.role ?? null, p.active ?? null, p.displayName ?? null]);
  return toUser(r.rows[0]!);
}

/**
 * Kullanıcının departman kapsamını yazar. Seçili departmanların hepsi var olmalı: yoksa false döner (çağıran 400 verir).
 * Departman satırları kilitlenir (eşzamanlı silmede yabancı anahtar hatası yerine tutarlı ret).
 */
export async function setUserDepartments(q: Queryable, id: string, d: Departments): Promise<boolean> {
  if (d !== 'all') {
    const uniq = [...new Set(d)];
    const found = (await q.query<{ id: string }>('select id from departments where id = any($1::uuid[]) for share', [uniq])).rows.length;
    if (found !== uniq.length) return false;
    d = uniq;
  }
  await q.query('update users set all_departments = $2 where id = $1', [id, d === 'all']);
  await q.query('delete from user_departments where user_id = $1', [id]);
  if (d !== 'all') await q.query('insert into user_departments(user_id, department_id) select $1, unnest($2::uuid[])', [id, d]);
  return true;
}
