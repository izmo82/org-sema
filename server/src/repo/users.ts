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
}

interface Row {
  id: string; email: string; display_name: string; role: Role; active: boolean; entra_oid: string | null; created_at: Date; last_login_at: Date | null;
}

const COLS = 'id, email, display_name, role, active, entra_oid, created_at, last_login_at';
const toUser = (r: Row): UserRow => ({
  id: r.id, email: r.email, displayName: r.display_name, role: r.role, active: r.active, pending: r.entra_oid === null,
  createdAt: r.created_at.toISOString(), lastLoginAt: r.last_login_at?.toISOString() ?? null,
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
