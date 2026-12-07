import type { Id } from '@os/domain';
import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { audit } from '../audit.ts';
import { devLoginBody, devLoginEnabled, findDevUser } from '../auth/dev.ts';
import { FLOW_COOKIE, FLOW_COOKIE_PATH, FLOW_MINUTES, type EntraResult } from '../auth/entra.ts';
import { requireSession } from '../auth/guards.ts';
import { COOKIE, SESSION_HOURS, createSession, deleteSession, loadSession } from '../auth/session.ts';
import { withTx } from '../db.ts';
import { AppError, unauthorized } from '../errors.ts';
import type { AppCtx } from './context.ts';

/** Entra dönüşü reddedilirse (kayıtsız, pasif, konuk, başka kiracı) web giriş ekranı bu adresle açılır. */
export const LOGIN_DENIED = '/giris?hata=yetkisiz';
/** Entra başlangıcı ya da dönüşü tamamlanamazsa (sağlayıcıya ulaşılamadı; state, kod, jeton geçersiz) web giriş ekranı bu adresle açılır. */
export const LOGIN_FAILED = '/giris?hata=giris';
/** Entra bu ortamda yapılandırılmamışsa başlangıç web giriş ekranını bu adresle açar. */
export const LOGIN_NOT_CONFIGURED = '/giris?hata=entra_yok';

export async function authRoutes(app: FastifyInstance, ctx: AppCtx, authLimiter: preHandlerAsyncHookHandler): Promise<void> {
  // /api/auth/* (me hariç): genel sınır yerine IP başına ortak, daha sıkı kova.
  const limited = { config: { rateLimit: false as const }, onRequest: authLimiter };
  // Üretimde çerez her zaman Secure (COOKIE_SECURE unutulsa bile).
  const secure = ctx.config.cookieSecure || ctx.config.env === 'production';
  const redirectUri = `${ctx.config.publicUrl}/api/auth/entra/callback`;

  /** Oturum açar: varsa eski oturum silinir (sabitleme yok), giriş zamanı ve denetim aynı transaction'da. */
  async function startSession(req: FastifyRequest, reply: FastifyReply, userId: Id, method: 'entra' | 'dev'): Promise<string> {
    const s = await withTx(ctx.db, async (c) => {
      if (req.auth) await deleteSession(c, req.auth.tokenHash);
      const created = await createSession(c, userId);
      await c.query('update users set last_login_at = now() where id = $1', [userId]);
      await audit(c, { actorId: userId, action: 'auth.login', resourceType: 'user', resourceId: userId, detail: { method } });
      return created;
    });
    reply.setCookie(COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SESSION_HOURS * 3600 });
    return s.token;
  }

  app.get('/api/auth/me', async (req) => {
    const a = requireSession(req);
    return { user: a.user, csrf: a.csrf };
  });

  app.post('/api/auth/logout', limited, async (req, reply) => {
    const a = requireSession(req);
    await withTx(ctx.db, async (c) => {
      await audit(c, { actorId: a.user.id, action: 'auth.logout', resourceType: 'user', resourceId: a.user.id });
      await deleteSession(c, a.tokenHash);
    });
    reply.clearCookie(COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure });
    return { ok: true };
  });

  // Başlangıç tam sayfa gezinmedir: tarayıcı hiçbir durumda ham JSON görmez, giriş ekranına sabit bir kodla döner.
  app.get('/api/auth/entra/start', limited, async (req, reply) => {
    if (!ctx.entra) {
      req.log.warn('entra yapılandırılmamış; giriş ekranına dönülüyor');
      return reply.redirect(LOGIN_NOT_CONFIGURED, 302);
    }
    let url: string;
    let state: string;
    try {
      ({ url, state } = await ctx.entra.begin(ctx.db, redirectUri));
    } catch (err) {
      if (err instanceof AppError) req.log.warn({ code: err.code }, 'entra başlangıcı tamamlanamadı');
      else req.log.error({ err, correlationId: req.id }, 'entra başlangıcı hatası');
      return reply.redirect(LOGIN_FAILED, 302);
    }
    reply.setCookie(FLOW_COOKIE, state, { httpOnly: true, sameSite: 'lax', secure, path: FLOW_COOKIE_PATH, maxAge: FLOW_MINUTES * 60 });
    return reply.redirect(url, 302);
  });

  app.get('/api/auth/entra/callback', limited, async (req, reply) => {
    if (!ctx.entra) throw new AppError(503, 'entra_not_configured');
    const query = new URLSearchParams(req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '');
    const cookieState = req.cookies[FLOW_COOKIE];
    reply.clearCookie(FLOW_COOKIE, { path: FLOW_COOKIE_PATH, httpOnly: true, sameSite: 'lax', secure });
    let r: EntraResult;
    try {
      r = await ctx.entra.complete(ctx.db, redirectUri, query, cookieState);
    } catch (err) {
      // Sağlayıcıya ulaşılamadı (entra_unavailable) ya da beklenmeyen hata: kullanıcı yine giriş ekranına döner.
      if (err instanceof AppError) req.log.warn({ code: err.code }, 'entra dönüşü tamamlanamadı');
      else req.log.error({ err, correlationId: req.id }, 'entra dönüşü hatası');
      return reply.redirect(LOGIN_FAILED, 302);
    }
    if (r.ok) {
      await startSession(req, reply, r.userId, 'entra');
      return reply.redirect('/', 302);
    }
    // Tarayıcı tam sayfa dönüşte JSON değil giriş ekranını görür; neden yalnız sabit bir kodla (değer içermez) iletilir.
    if (r.status === 403) {
      await audit(ctx.db, { actorId: null, action: 'auth.denied', detail: { tid: r.tid, oid: r.oid } });
      req.log.warn({ reason: r.reason }, 'entra girişi reddedildi');
      return reply.redirect(LOGIN_DENIED, 302);
    }
    req.log.warn({ reason: r.reason }, 'entra dönüşü geçersiz');
    return reply.redirect(LOGIN_FAILED, 302);
  });

  if (devLoginEnabled(ctx.config)) {
    app.post('/api/auth/dev-login', limited, async (req, reply) => {
      const { email } = devLoginBody.parse(req.body);
      const userId = await findDevUser(ctx.db, email);
      if (!userId) throw unauthorized();
      const token = await startSession(req, reply, userId, 'dev');
      const a = await loadSession(ctx.db, token);
      if (!a) throw unauthorized();
      return { user: a.user, csrf: a.csrf };
    });
  }
}
