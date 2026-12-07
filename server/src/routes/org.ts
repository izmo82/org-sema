// Canlı yapı: okuma (her rol) ve hastane/departman/birim düzeltmeleri (admin; sürüm + 1, denetim).
import { randomUUID } from 'node:crypto';
import type { Department, Hospital, Unit } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../errors.ts';
import { loadLive } from '../repo/org.ts';
import { checkHead, fieldDiff, idParams, liveWrite, longText, nameText } from './common.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

const hospitalBody = z.strictObject({
  code: z.string().trim().min(1).max(20),
  name: nameText,
  isDistributor: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
});
const hospitalPatch = hospitalBody.partial().refine((b) => Object.keys(b).length > 0, 'empty');

const accent = z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/)]);
const departmentPatch = z
  .strictObject({ name: nameText, description: longText, accent, headPersonId: z.guid().nullable() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');
const unitPatch = z
  .strictObject({ name: nameText, description: longText, headPersonId: z.guid().nullable() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');

const H_FIELDS = ['code', 'name', 'isDistributor', 'sortOrder'] as const satisfies readonly (keyof Hospital)[];
const D_FIELDS = ['name', 'description', 'accent', 'headPersonId'] as const satisfies readonly (keyof Department)[];
const U_FIELDS = ['name', 'description', 'headPersonId'] as const satisfies readonly (keyof Unit)[];

export async function orgRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/org', async (req) => {
    requireUser(req);
    return loadLive(ctx.db, ctx.config.payEncKey);
  });

  app.post('/api/hospitals', async (req, reply) => {
    const actor = requireAdmin(req);
    const b = hospitalBody.parse(req.body);
    const id = randomUUID();
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const h: Hospital = { id, ...b };
      after.hospitals.push(h);
      return { after, result: null, audit: { action: 'hospital.create', resourceType: 'hospital', resourceId: id, detail: { after: h } } };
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
      const before = { ...h };
      Object.assign(h, b);
      return { after, result: null, audit: { action: 'hospital.update', resourceType: 'hospital', resourceId: id, detail: fieldDiff(before, h, H_FIELDS) } };
    });
    return { id, version };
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
