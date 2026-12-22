import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { Entra } from './auth/entra.ts';
import { COOKIE, csrfMatches, loadSession } from './auth/session.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import type { AppCtx } from './routes/context.ts';
import { auditRoutes } from './routes/audit.ts';
import { authRoutes } from './routes/auth.ts';
import { backupRoutes } from './routes/backup.ts';
import { budgetRoutes } from './routes/budget.ts';
import { excelRoutes } from './routes/excel.ts';
import { orgRoutes } from './routes/org.ts';
import { exitParamsRoutes } from './routes/exitParams.ts';
import { leaveRoutes } from './routes/leave.ts';
import { reportExportRoutes } from './routes/reportExport.ts';
import { paramsRoutes } from './routes/params.ts';
import { peopleRoutes } from './routes/people.ts';
import { scenarioRoutes } from './routes/scenarios.ts';
import { userRoutes } from './routes/users.ts';
import { lazyBlobStore, type BlobStore } from './storage/blob.ts';
import { BODY_LIMIT, IMPORT_BODY_LIMIT, loggerOptions, registerSecurity, trustProxyOption } from './security.ts';
import { registerWebDist } from './webDist.ts';

export type { FastifyInstance };

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp(
  db: Db, config: Config,
  o: {
    logger?: boolean;
    oidcFetch?: typeof fetch;
    /** Test: günlük satırlarını yakalar (logger'ı açar). */
    logStream?: { write(line: string): void };
    /** Verilmezse yapılandırmadan kurulur (main.ts aynı depoyu saklama işiyle paylaşır). */
    blobStore?: BlobStore;
  } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: o.logStream ? { ...loggerOptions(), stream: o.logStream } : o.logger ? loggerOptions() : false,
    bodyLimit: BODY_LIMIT,
    trustProxy: trustProxyOption(config.trustProxyHops),
    requestIdHeader: false, // istemcinin verdiği kimliğe güvenilmez
    genReqId: () => randomUUID(),
  });
  const blobs = o.blobStore ?? lazyBlobStore(config);
  const ctx: AppCtx = { db, config, entra: config.entra ? new Entra(config.entra, o.oidcFetch) : null, blobs };
  const allowedOrigin = new URL(config.publicUrl).origin;

  const { authLimiter } = await registerSecurity(app, config);
  await app.register(cookie);
  // Çok parçalı yükleme (fotoğraf; Task 8: Excel). Tek dosya, alan yok; uç kendi dosya sınırını `req.file({ limits })` ile verir.
  // Bu ayrıştırıcı gövdeyi okumaz: CSRF/oturum (preValidation) ve rota koruması dosya okunmadan önce çalışır.
  await app.register(multipart, { limits: { files: 1, fields: 0, parts: 1, fileSize: IMPORT_BODY_LIMIT, headerPairs: 50 } });
  app.decorateRequest('auth', null);

  // Oturum + CSRF. Hız sınırından (onRequest) sonra çalışır: sınırı aşan istek veritabanına uğramaz.
  app.addHook('preValidation', async (req) => {
    req.auth = null;
    if (req.is404 || req.routeOptions.config.webStatic) return;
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
  await orgRoutes(app, ctx);
  await peopleRoutes(app, ctx);
  await scenarioRoutes(app, ctx);
  await paramsRoutes(app, ctx);
  await exitParamsRoutes(app, ctx);
  await leaveRoutes(app, ctx);
  await userRoutes(app, ctx);
  await auditRoutes(app, ctx);
  await reportExportRoutes(app, ctx);
  await excelRoutes(app, ctx);
  await budgetRoutes(app, ctx);
  await backupRoutes(app, ctx);
  // Üretim kapsayıcısı: derlenmiş web aynı köken ve aynı başlıklarla (CSP, no-store). Yalnız GET/HEAD.
  if (config.webDistDir) registerWebDist(app, config.webDistDir);
  return app;
}
