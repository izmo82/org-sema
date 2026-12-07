import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { Entra } from './auth/entra.ts';
import { COOKIE, csrfMatches, loadSession } from './auth/session.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import type { AppCtx } from './routes/context.ts';
import { authRoutes } from './routes/auth.ts';
import { BODY_LIMIT, loggerOptions, registerSecurity, trustProxyOption } from './security.ts';

export type { FastifyInstance };

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp(
  db: Db, config: Config,
  o: { logger?: boolean; oidcFetch?: typeof fetch; /** Test: günlük satırlarını yakalar (logger'ı açar). */ logStream?: { write(line: string): void } } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: o.logStream ? { ...loggerOptions(), stream: o.logStream } : o.logger ? loggerOptions() : false,
    bodyLimit: BODY_LIMIT,
    trustProxy: trustProxyOption(config.trustProxyHops),
    requestIdHeader: false, // istemcinin verdiği kimliğe güvenilmez
    genReqId: () => randomUUID(),
  });
  const ctx: AppCtx = { db, config, entra: config.entra ? new Entra(config.entra, o.oidcFetch) : null };
  const allowedOrigin = new URL(config.publicUrl).origin;

  const { authLimiter } = await registerSecurity(app, config);
  await app.register(cookie);
  app.decorateRequest('auth', null);

  // Oturum + CSRF. Hız sınırından (onRequest) sonra çalışır: sınırı aşan istek veritabanına uğramaz.
  app.addHook('preValidation', async (req) => {
    req.auth = null;
    if (req.is404) return;
    const token = req.cookies[COOKIE];
    if (token) req.auth = await loadSession(db, token);
    // Durum değiştiren her istek (uygulama yalnız /api sunar): Origin = publicUrl kökeni; oturum varsa
    // x-csrf-token = oturum csrf. Yola bakılmaz: yüzde kodlu yol (/%61pi/...) aynı rotaya eşlenir.
    // (Entra dönüşü GET'tir; state + nonce + PKCE ile korunur.)
    if (UNSAFE.has(req.method)) {
      if (req.headers.origin !== allowedOrigin) throw new AppError(403, 'csrf');
      if (req.auth && !csrfMatches(req.auth.csrf, req.headers['x-csrf-token'])) throw new AppError(403, 'csrf');
    }
  });

  app.get('/api/health', async () => ({ ok: true }));
  await authRoutes(app, ctx, authLimiter);
  return app;
}
