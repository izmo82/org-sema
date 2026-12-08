// Bordro parametreleri (yıl başına) ve ayarlar (saklama süresi).
import { payrollParamsSchema } from '@os/cost';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError } from '../errors.ts';
import { listParams, lockParams, putSetting, upsertParams } from '../repo/params.ts';
import { getRetention, retentionSchema } from '../retention.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

const yearParams = z.strictObject({ year: z.string().regex(/^\d{4}$/).transform(Number) });
/** İstemcinin okuduğu satır sürümü; yeni yıl için gönderilmez (ya da 0). */
const revisionHeader = z.string().regex(/^\d{1,9}$/).transform(Number).optional();

export async function paramsRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/payroll-params', async (req) => {
    requireUser(req);
    return listParams(ctx.db);
  });

  app.put('/api/payroll-params/:year', async (req) => {
    const actor = requireAdmin(req);
    const { year } = yearParams.parse(req.params);
    const p = payrollParamsSchema.parse(req.body);
    if (p.year !== year) throw new AppError(400, 'yearMismatch');
    const rev = revisionHeader.safeParse(req.headers['x-params-revision']);
    if (!rev.success) throw new AppError(400, 'invalidRevision');
    const revision = await withTx(ctx.db, async (c) => {
      // Eşzamanlı yazma: istemcinin okuduğu sürüm kayıtlı sürüm değilse yazılmaz (başkasının kaydı korunur).
      const cur = await lockParams(c, year);
      if ((cur?.revision ?? 0) !== (rev.data ?? 0)) throw new AppError(409, 'paramsStale');
      const next = await upsertParams(c, p, actor.id);
      await audit(c, {
        actorId: actor.id, action: 'params.update', resourceType: 'payroll_params', resourceId: String(year),
        detail: { year, verified: p.verified, revision: next, before: cur?.params ?? null, after: p },
      });
      return next;
    });
    return { year, revision, params: p };
  });

  app.get('/api/settings/retention', async (req) => {
    requireAdmin(req);
    return getRetention(ctx.db);
  });

  app.put('/api/settings/retention', async (req) => {
    const actor = requireAdmin(req);
    const b = retentionSchema.parse(req.body);
    await withTx(ctx.db, async (c) => {
      const before = await getRetention(c);
      await putSetting(c, 'retention', b);
      await audit(c, { actorId: actor.id, action: 'settings.update', resourceType: 'settings', resourceId: 'retention', detail: { key: 'retention', before, after: b } });
    });
    return b;
  });
}
