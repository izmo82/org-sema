// Denetim kaydı (yalnız admin): en yeniden eskiye, kimliğe dayalı imleçle sayfalı. Süzgeçler: işlem, kişi (kullanıcı
// kimliği ya da 'system' = aktörsüz kayıt) ve tarih aralığı (İstanbul günü, iki uç dahil).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, type AppCtx } from './context.ts';

const PAGE = 50;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
});
const query = z.strictObject({
  actorId: z.union([z.guid(), z.literal('system')]).optional(),
  from: day.optional(),
  to: day.optional(),
  cursor: z.string().regex(/^[1-9]\d{0,15}$/).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(200)).optional(),
});

interface Row {
  id: number; at: Date; actor_id: string | null; actor_email: string | null; actor_name: string | null; action: string;
  resource_type: string | null; resource_id: string | null; detail: unknown;
}

export async function auditRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/audit', async (req) => {
    requireAdmin(req);
    const q = query.parse(req.query);
    const limit = q.limit ?? PAGE;
    const { rows } = await ctx.db.query<Row>(
      `select a.id, a.at, a.actor_id, u.email as actor_email, nullif(btrim(u.display_name), '') as actor_name, a.action, a.resource_type, a.resource_id, a.detail
         from audit_log a left join users u on u.id = a.actor_id
        where ($1::bigint is null or a.id < $1::bigint) and ($2::text is null or a.action = $2)
          and ($4::text is null or ($4 = 'system' and a.actor_id is null) or a.actor_id::text = $4)
          and ($5::date is null or a.at >= ($5::date)::timestamp at time zone 'Europe/Istanbul')
          and ($6::date is null or a.at < ($6::date + 1)::timestamp at time zone 'Europe/Istanbul')
        order by a.id desc limit $3`,
      [q.cursor ?? null, q.action ?? null, limit + 1, q.actorId ?? null, q.from ?? null, q.to ?? null]);
    const page = rows.slice(0, limit);
    return {
      items: page.map((r) => ({
        id: r.id, at: r.at.toISOString(), actorId: r.actor_id, actorEmail: r.actor_email, actorName: r.actor_name, action: r.action,
        resourceType: r.resource_type, resourceId: r.resource_id, detail: r.detail,
      })),
      nextCursor: rows.length > limit ? String(page.at(-1)!.id) : null,
    };
  });
}
