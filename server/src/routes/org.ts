// Canlı yapı: okuma (her rol) ve hastane/departman/birim düzeltmeleri, hastane sırası (admin; sürüm + 1, denetim).
import { randomUUID } from 'node:crypto';
import { accentSchema, type Department, type Hospital, type OrgState, type Unit } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, notFound } from '../errors.ts';
import { loadLive } from '../repo/org.ts';
import { scopeOrg } from '../scope.ts';
import { checkHead, fieldDiff, idParams, liveWrite, longText, nameText } from './common.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

const hospitalFields = {
  code: z.string().trim().min(1).max(20),
  name: nameText,
  isDistributor: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
};
/** Yeni hastane: `isRd` isteğe bağlı (verilmezse kapalı; açıksa önceki ARGE hastanesi kapanır). */
const hospitalBody = z.strictObject({ ...hospitalFields, isRd: z.boolean().optional() });
const hospitalPatch = z
  .strictObject({ ...hospitalFields, isRd: z.boolean() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');
/** Hastane sırası: bütün hastanelerin kimlikleri, yeni sırada (tam permütasyon; denetim yolda). */
const orderBody = z.strictObject({ ids: z.array(z.guid()).min(1).max(1000) });

const accent = accentSchema;
const departmentPatch = z
  .strictObject({ name: nameText, description: longText, accent, headPersonId: z.guid().nullable() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');
const unitPatch = z
  .strictObject({ name: nameText, description: longText, headPersonId: z.guid().nullable() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');

const H_FIELDS = ['code', 'name', 'isDistributor', 'sortOrder', 'isRd'] as const satisfies readonly (keyof Hospital)[];
const D_FIELDS = ['name', 'description', 'accent', 'headPersonId'] as const satisfies readonly (keyof Department)[];
const U_FIELDS = ['name', 'description', 'headPersonId'] as const satisfies readonly (keyof Unit)[];

/** Denetim ve karşılaştırma için: `isRd` her zaman boolean. */
const hospitalView = (h: Hospital): Hospital & { isRd: boolean } => ({ ...h, isRd: h.isRd === true });

/**
 * `h` ARGE hastanesi yapıldıysa (isRd: true) diğer hastanelerdeki işaret kaldırılır (en çok bir ARGE hastanesi).
 * İşareti kaldırılan hastanelerin kimlikleri döner. Kapalı işaret alan olarak taşınmaz (yok = kapalı).
 */
function keepSingleRd(after: OrgState, h: Hospital): string[] {
  if (h.isRd !== true) {
    delete h.isRd;
    return [];
  }
  const cleared: string[] = [];
  for (const x of after.hospitals) {
    if (x.id === h.id || x.isRd !== true) continue;
    delete x.isRd;
    cleared.push(x.id);
  }
  return cleared;
}

export async function orgRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/org', async (req) => {
    const u = requireUser(req);
    // Kapsamlı kullanıcıya yalnız kendi departmanları (diğerlerinin kişi ve ücreti gönderilmez).
    return scopeOrg(await loadLive(ctx.db, ctx.config.payEncKey), u.scope);
  });

  app.post('/api/hospitals', async (req, reply) => {
    const actor = requireAdmin(req);
    const b = hospitalBody.parse(req.body);
    const id = randomUUID();
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const h: Hospital = { id, ...b };
      after.hospitals.push(h);
      const cleared = keepSingleRd(after, h);
      return {
        after, result: null,
        audit: { action: 'hospital.create', resourceType: 'hospital', resourceId: id, detail: { after: h, ...(cleared.length ? { rdClearedFrom: cleared } : {}) } },
      };
    });
    return reply.code(201).send({ id, version });
  });

  app.patch('/api/hospitals/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const b = hospitalPatch.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const h = after.hospitals.find((x) => x.id === id);
      if (!h) throw notFound();
      const before = hospitalView(h);
      Object.assign(h, b);
      const cleared = keepSingleRd(after, h);
      const detail = { ...fieldDiff(before, hospitalView(h), H_FIELDS), ...(cleared.length ? { rdClearedFrom: cleared } : {}) };
      return { after, result: null, audit: { action: 'hospital.update', resourceType: 'hospital', resourceId: id, detail } };
    });
    return { id, version };
  });

  // Hastane sırası (sütun sürükle-bırak): tam permütasyon; sortOrder = yeni sıra (0..n-1). Tek transaction (liveWrite).
  app.put('/api/hospitals/order', async (req) => {
    const actor = requireAdmin(req);
    const { ids } = orderBody.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const known = new Set(live.hospitals.map((h) => h.id));
      if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((x) => !known.has(x))) {
        throw new AppError(400, 'invalidOrder');
      }
      const after = structuredClone(live);
      const pos = new Map(ids.map((x, i) => [x, i]));
      for (const h of after.hospitals) h.sortOrder = pos.get(h.id)!;
      after.hospitals.sort((a, b) => a.sortOrder - b.sortOrder);
      return {
        after, result: null,
        audit: { action: 'hospital.reorder', resourceType: 'hospital', detail: { before: live.hospitals.map((h) => h.id), after: ids } },
      };
    });
    return { version };
  });

  app.patch('/api/departments/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const b = departmentPatch.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const d = after.departments.find((x) => x.id === id);
      if (!d) throw notFound();
      checkHead(live, b.headPersonId);
      const before = { ...d };
      Object.assign(d, b);
      return { after, result: null, audit: { action: 'department.update', resourceType: 'department', resourceId: id, detail: fieldDiff(before, d, D_FIELDS) } };
    });
    return { id, version };
  });

  app.patch('/api/units/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const b = unitPatch.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const u = after.units.find((x) => x.id === id);
      if (!u) throw notFound();
      checkHead(live, b.headPersonId);
      const before = { ...u };
      Object.assign(u, b);
      return { after, result: null, audit: { action: 'unit.update', resourceType: 'unit', resourceId: id, detail: fieldDiff(before, u, U_FIELDS) } };
    });
    return { id, version };
  });
}
