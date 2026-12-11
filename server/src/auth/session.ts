// Sunucu tarafı oturum: çerezde yalnız rastgele belirteç; veritabanında SHA-256 özeti.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Id } from '@os/domain';
import type { Queryable } from '../db.ts';
import { ALL, type Scope } from '../scope.ts';

export const COOKIE = 'os_session';
/** Mutlak ömür. */
export const SESSION_HOURS = 12;
/** Boşta kalma sınırı (last_seen_at). */
export const IDLE_MINUTES = 30;
/** last_seen_at en çok bu aralıkta bir yazılır (yazma yükünü sınırlar). */
export const TOUCH_SECONDS = 60;

export type Role = 'admin' | 'user';

export interface AuthUser {
  id: Id;
  email: string;
  displayName: string;
  role: Role;
  /** Departman kapsamı: yönetici her zaman tüm departmanlar; kullanıcı tek, birden çok ya da tüm departmanlar. */
  scope: Scope;
}

export interface AuthContext {
  user: AuthUser;
  csrf: string;
  tokenHash: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Süresi dolmuş ya da boşta kalmış tüm oturumları siler (fırsat buldukça çağrılır). */
export async function purgeExpiredSessions(db: Queryable, now = new Date()): Promise<void> {
  await db.query(`delete from sessions where expires_at <= $1 or last_seen_at <= $1::timestamptz - make_interval(mins => $2)`, [now, IDLE_MINUTES]);
}

export async function createSession(db: Queryable, userId: Id, now = new Date()): Promise<{ token: string; csrf: string; expiresAt: Date }> {
  await purgeExpiredSessions(db, now);
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600_000);
  await db.query(
    'insert into sessions(token_hash, user_id, csrf, expires_at, last_seen_at, created_at) values ($1,$2,$3,$4,$5,$5)',
    [hashToken(token), userId, csrf, expiresAt, now],
  );
  return { token, csrf, expiresAt };
}

interface Row {
  csrf: string;
  last_seen_at: Date;
  expires_at: Date;
  id: string;
  email: string;
  display_name: string;
  role: Role;
  active: boolean;
  all_departments: boolean;
  department_ids: string[];
}

/**
 * Her istekte oturum ve hesap yeniden okunur: pasifleştirilen hesap, değişen rol, süresi dolan ya da
 * 30 dk boşta kalan oturum bir sonraki istekte etkili olur. Geçersiz oturum satırı silinir.
 */
export async function loadSession(db: Queryable, token: string, now = new Date()): Promise<AuthContext | null> {
  if (token.length === 0 || token.length > 200) return null;
  const tokenHash = hashToken(token);
  const { rows } = await db.query<Row>(
    `select s.csrf, s.last_seen_at, s.expires_at, u.id, u.email, u.display_name, u.role, u.active, u.all_departments,
            coalesce((select array_agg(ud.department_id::text order by ud.department_id) from user_departments ud where ud.user_id = u.id), '{}') department_ids
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [tokenHash],
  );
  const r = rows[0];
  if (!r) return null;
  const idleMs = now.getTime() - r.last_seen_at.getTime();
  if (r.expires_at.getTime() <= now.getTime() || idleMs >= IDLE_MINUTES * 60_000 || !r.active) {
    await deleteSession(db, tokenHash);
    return null;
  }
  if (idleMs >= TOUCH_SECONDS * 1000) {
    await db.query('update sessions set last_seen_at = $2 where token_hash = $1', [tokenHash, now]);
  }
  const scope: Scope = r.role === 'admin' || r.all_departments ? ALL : { all: false, departmentIds: r.department_ids };
  return { csrf: r.csrf, tokenHash, user: { id: r.id, email: r.email, displayName: r.display_name, role: r.role, scope } };
}

export async function deleteSession(db: Queryable, tokenHash: string): Promise<void> {
  await db.query('delete from sessions where token_hash = $1', [tokenHash]);
}

/** Zamanlama-güvenli karşılaştırma (uzunluk farkı erken döner; belirteç uzunluğu gizli değildir). */
export function csrfMatches(expected: string, given: unknown): boolean {
  if (typeof given !== 'string' || given.length === 0) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
