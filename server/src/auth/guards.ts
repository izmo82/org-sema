// Sunucu tarafı yetki korumaları. Her uç bunlardan birini çağırır; menü gizlemek güvenlik sayılmaz.
import type { FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from '../errors.ts';
import type { AuthContext, AuthUser } from './session.ts';

/** Oturum bağlamı (çıkış gibi belirteç özetine ihtiyaç duyan uçlar için). Oturum yoksa 401. */
export function requireSession(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

/** Oturumlu kullanıcı (her rol). Oturum yoksa 401. */
export function requireUser(req: FastifyRequest): AuthUser {
  return requireSession(req).user;
}

/** Yalnız admin. Oturum yoksa 401, admin değilse 403. */
export function requireAdmin(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (u.role !== 'admin') throw forbidden();
  return u;
}

/** Tüm departmanları gören oturumlu kullanıcı (yönetici ya da kapsamı "tüm departmanlar" olan). Değilse 403. */
export function requireAllDepartments(req: FastifyRequest): AuthUser {
  const u = requireUser(req);
  if (!u.scope.all) throw forbidden();
  return u;
}
