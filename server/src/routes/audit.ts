// Denetim kaydı (yalnız admin): en yeniden eskiye, kimliğe dayalı imleçle sayfalı.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, type AppCtx } from './context.ts';

const PAGE = 50;
const query = z.strictObject({
  cursor: z.string().regex(/^[1-9]\d{0,15}$/).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(200)).optional(),
});

interface Row {
  id: number; at: Date; actor_id: string | null; actor_email: string | null; action: string;
  resource_type: string | null; resource_id: string | null; detail: unknown;
}

export async function auditRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/audit', async (req) => {
    requireAdmin(req);
    const q = query.parse(req.query);
    const limit = q.limit ?? PAGE;
    const { rows } = await ctx.db.query<Row>(
      `select a.id, a.at, a.actor_id, u.email as actor_email, a.action, a.resource_type, a.resource_id, a.detail
         from audit_log a left join users u on u.id = a.actor_id
        where ($1::bigint is null or a.id < $1::bigint) and ($2::text is null or a.action = $2)
        order by a.id desc limit $3`,
      [q.cursor ?? null, q.action ?? null, limit + 1]);
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({
        id: r.id, at: r.at.toISOString(), actorId: r.actor_id, actorEmail: r.actor_email, action: r.action,
        resourceType: r.resource_type, resourceId: r.resource_id, detail: r.detail,
      })),
      nextCursor: rows.length > limit ? String(page.at(-1)!.id) : null,
    };
  });
}
