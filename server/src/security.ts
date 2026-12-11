// Güvenlik başlıkları, hız sınırı, gövde sınırı, günlük maskeleme, hata işleyici.
import { timingSafeEqual } from 'node:crypto';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyServerOptions, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import type { Config } from './config.ts';
import { AppError, clientErrorCode, errorForLog } from './errors.ts';

/** Genel istek gövdesi sınırı: 1 MB. */
export const BODY_LIMIT = 1024 * 1024;
/** İçe aktarma ucu (Excel) için gövde sınırı: 5 MB. Rota seçeneğinde `bodyLimit` olarak verilir. */
export const IMPORT_BODY_LIMIT = 5 * 1024 * 1024;
/** Bütçe Excel'i (OPEX/CAPEX) yükleme sınırı: 16 MB (planlama kararı 3; gerçek dosyalar ~4,5 MB). */
export const BUDGET_IMPORT_LIMIT = 16 * 1024 * 1024;

/** Yedek dosyası yükleme (geri yükleme) sınırı: 512 MB (fotoğraflar dahil tüm veri). */
export const BACKUP_UPLOAD_LIMIT = 512 * 1024 * 1024;

export const RATE_LIMIT_GLOBAL = { max: 300, timeWindow: '1 minute' } as const;
/** `/api/auth/*` uçları (oturum okuma `/api/auth/me` hariç) IP başına ortak kova. */
export const RATE_LIMIT_AUTH = { max: 20, timeWindow: '1 minute' } as const;

/** Karma adlı derlenmiş web dosyaları (`/assets/*`): içerik adı değişmeden değişmez, maaş içermez. Başka her yanıt no-store. */
export const STATIC_IMMUTABLE = 'public, max-age=31536000, immutable';

export const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  imgSrc: ["'self'", 'blob:', 'data:'],
  styleSrc: ["'self'"],
  scriptSrc: ["'self'"],
  frameAncestors: ["'none'"],
  baseUri: ["'none'"],
  formAction: ["'self'"],
};

/** Fastify günlük ayarı: çerez, CSRF belirteci ve maaş alanları maskelenir; adreslerde sorgu dizesi yazılmaz. */
export function loggerOptions(): NonNullable<Exclude<FastifyServerOptions['logger'], boolean>> {
  return {
    level: 'info',
    redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]', '*.payAmount', '*.pay_amount'],
    serializers: {
      // OIDC dönüş adresindeki `code`/`state` ve diğer sorgu değerleri günlüğe girmez.
      req: (req: { method?: string; url?: string; ip?: string; id?: string }) => ({
        method: req.method,
        url: (req.url ?? '').split('?')[0],
        remoteAddress: req.ip,
      }),
      err: (err: unknown) => errorForLog(err),
    },
  };
}

/** Ters vekil güveni: yalnız en yakın `hops` vekile güvenilir; 0 → güvenilmez. Asla `true` değil. */
export function trustProxyOption(hops: number): false | ((addr: string, i: number) => boolean) {
  if (!Number.isSafeInteger(hops) || hops <= 0) return false;
  return (_addr: string, i: number) => i < hops;
}

export interface Security {
  /** `/api/auth/*` uçlarına `onRequest` olarak verilir (rota seçeneğinde `config: { rateLimit: false }` ile). */
  authLimiter: preHandlerAsyncHookHandler;
}

export async function registerSecurity(app: FastifyInstance, config: Config): Promise<Security> {
  await app.register(helmet, {
    global: true,
    contentSecurityPolicy: { useDefaults: false, directives: CSP_DIRECTIVES },
    strictTransportSecurity: config.env === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'no-referrer' },
    frameguard: { action: 'deny' }, // frame-ancestors 'none' ile tutarlı (eski tarayıcılar)
  });

  // Kaynak kilidi (Azure): yalnız kendi Front Door profilimizden gelen istek. Hız sınırından önce: Front Door'u atlayan
  // istek (sahte X-Forwarded-For ile) sınır kovasına ve oturum aramasına ulaşmaz. Container Apps yoklamaları kapsayıcıya
  // doğrudan gelir (başlıksız): yalnız GET /api/health muaf; o uç DB'ye ve oturuma dokunmaz.
  if (config.frontDoorId) {
    const want = Buffer.from(config.frontDoorId, 'utf8');
    app.addHook('onRequest', async (req) => {
      if (req.method === 'GET' && req.routeOptions.url === '/api/health') return;
      const got = req.headers['x-azure-fdid'];
      const g = typeof got === 'string' ? Buffer.from(got.trim().toLowerCase(), 'utf8') : null;
      if (!g || g.length !== want.length || !timingSafeEqual(g, want)) throw new AppError(403, 'forbidden');
    });
  }

  await app.register(rateLimit, {
    global: true,
    ...RATE_LIMIT_GLOBAL,
    errorResponseBuilder: (_req, ctx) => new AppError(ctx.statusCode, ctx.statusCode === 429 ? 'rate_limited' : 'forbidden'),
  });
  const authLimiter = app.rateLimit({ ...RATE_LIMIT_AUTH });

  // Maaş içeren yanıtlar hiçbir önbellekte tutulmaz. Uç `no-store` içeren daha sıkı bir değer verdiyse (fotoğraf:
  // `private, no-store`) korunur; `no-store` içermeyen her değer ezilir. Tek istisna: statik web rotasının 200 ile verdiği
  // karma adlı dosya (webDist.ts yalnız `/assets/*` için STATIC_IMMUTABLE koyar); /api ve index.html hep no-store.
  app.addHook('onSend', async (req, reply, payload) => {
    const cur = reply.getHeader('cache-control');
    if (cur === STATIC_IMMUTABLE && req.routeOptions.config.webStatic && reply.statusCode === 200) return payload;
    if (typeof cur !== 'string' || !/(^|[\s,])no-store($|[\s,])/.test(cur)) reply.header('cache-control', 'no-store');
    return payload;
  });

  app.setNotFoundHandler({ preHandler: app.rateLimit() }, (_req, reply) => {
    void reply.code(404).send({ error: 'not_found' });
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send(err.body());
    if (err instanceof z.ZodError) {
      return reply.code(400).send({
        error: 'validation',
        issues: err.issues.map((i) => ({ path: i.path.map((p) => (typeof p === 'symbol' ? String(p.description ?? '') : p)), code: i.code })),
      });
    }
    const status = (err as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: clientErrorCode(status) });
    }
    req.log.error({ err, correlationId: req.id }, 'istek hatası');
    return reply.code(500).send({ error: 'internal', correlationId: req.id });
  });

  return { authLimiter };
}
