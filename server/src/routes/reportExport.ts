// Rapor indirme denetimi (2026-12-22; docs/superpowers/specs/2026-12-22-cikis-pdf-raporu-design.md). Çıkışlar PDF
// raporu tarayıcıda üretilir; sunucu yalnız indirme olayını denetime yazar (Excel çıktısının `excel.export` kaydıyla
// simetri). İSTİSNA (kullanıcı onayı 2026-12-22): "her yazma ucu admin" kuralına karşın iki role açık, çünkü ekranı ve
// raporu iki rol de görür ve uç hiçbir veriyi değiştirmez; yalnız kendi denetim satırını yazar. Oturum + CSRF (genel
// preValidation) + Zod; detayda tutar yok.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { requireUser, type AppCtx } from './context.ts';

const body = z.strictObject({
  kind: z.literal('exitsPdf'),
  rows: z.number().int().min(0).max(100_000),
});

export async function reportExportRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.post('/api/audit/export', async (req, reply) => {
    const actor = requireUser(req);
    const b = body.parse(req.body);
    await audit(ctx.db, { actorId: actor.id, action: 'report.export', resourceType: 'report', detail: { kind: b.kind, rows: b.rows } });
    return reply.code(204).send();
  });
}
