// Çıkış hakları parametreleri (2026-12-15): GET iki role açık; PUT yönetici + CSRF + Zod + sürüm (409) + denetim.
import { exitParamsSchema } from '@os/cost';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError } from '../errors.ts';
import { listExitParams, lockExitParams, upsertExitParams } from '../repo/exitParams.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

const yearParams = z.strictObject({ year: z.string().regex(/^\d{4}$/).transform(Number) });
/** İstemcinin okuduğu satır sürümü; yeni yıl için gönderilmez (ya da 0). */
const revisionHeader = z.string().regex(/^\d{1,9}$/).transform(Number).optional();

export async function exitParamsRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/exit-params', async (req) => {
    requireUser(req);
    return listExitParams(ctx.db);
  });

  app.put('/api/exit-params/:year', async (req) => {
    const actor = requireAdmin(req);
    const { year } = yearParams.parse(req.params);
    const p = exitParamsSchema.parse(req.body);
    if (p.year !== year) throw new AppError(400, 'yearMismatch');
    const rev = revisionHeader.safeParse(req.headers['x-params-revision']);
    if (!rev.success) throw new AppError(400, 'invalidRevision');
    const revision = await withTx(ctx.db, async (c) => {
      const cur = await lockExitParams(c, year);
      if ((cur?.revision ?? 0) !== (rev.data ?? 0)) throw new AppError(409, 'paramsStale');
      const next = await upsertExitParams(c, p, actor.id);
      await audit(c, {
        actorId: actor.id, action: 'exit_params.update', resourceType: 'exit_params', resourceId: String(year),
        detail: { year, verified: p.verified, revision: next, before: cur?.params ?? null, after: p },
      });
      return next;
    });
    return { year, revision, params: p };
  });
}
