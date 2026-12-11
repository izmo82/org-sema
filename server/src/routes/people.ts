// Kişi doğrudan düzeltmeleri (ad, unvan, işe başlama, özel durum, ARGE süresi, efor), yeni işe giriş, ayrılış, fotoğraf,
// KVKK m.11 dışa aktarma. Yapı (birim/yönetici) ve ücret değişiklikleri burada yok: yalnız senaryo + onay ile.
// Efor canlıda da yazılabilir (kullanıcı kararı 2026-12-10, Liste'de efor düzenleme); senaryoda `setEffort` işlemi sürer.
// Kural A (kullanıcı 2026-12-10): efor ya da ARGE yazılırken Σ efor + rdBp = 10000 denetlenir (gövdede olmayan değer için
// kayıtlı değer sayılır); bozulursa 400 `effortSum` (tutar yok). İşe girişte efor verilmezse kadroya ARGE'den kalan pay.
import { randomUUID } from 'node:crypto';
import { applyOps, employeeNoSchema, payAmountSchema, rdBpSchema, validateEffort, type EffortShare, type Person } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { loadLive, lockOrg } from '../repo/org.ts';
import { photoKey } from '../storage/blob.ts';
import { normalizePhoto, PHOTO_CONTENT_TYPE, PHOTO_MAX_BYTES } from '../storage/photo.ts';
import { addDays, dateSchema, fieldDiff, idParams, istanbulToday, LEAVE_MAX_AHEAD_DAYS, liveWrite, nameText, opError, shortText } from './common.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

/** Efor satırları; boş dizi yalnız ARGE %100 iken geçerlidir (Kural A, `validateEffort`). */
const effortSchema = z.array(z.strictObject({ hospitalId: z.guid(), bp: z.number().int().min(1).max(10000) }));

const personPatch = z
  .strictObject({
    firstName: nameText,
    lastName: nameText,
    title: shortText,
    startDate: dateSchema.nullable(),
    specialCase: shortText.nullable(),
    rdBp: rdBpSchema,
    /** Efor dağılımı (Σ bp + ARGE = 10000, hastaneler var ve tekil); işe girişle aynı şema. */
    effort: effortSchema,
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');
const newPerson = z.strictObject({
  id: z.guid().optional(),
  employeeNo: employeeNoSchema,
  firstName: nameText,
  lastName: nameText,
  title: shortText.default(''),
  payType: z.enum(['net', 'sgdp', 'gross', 'direct']),
  payAmount: payAmountSchema,
  sgkIncentive: z.boolean().default(false),
  specialCase: shortText.nullable().default(null),
  departmentId: z.guid(),
  unitId: z.guid().nullable(),
  managerId: z.guid().nullable(),
  payrollHospitalId: z.guid(),
  startDate: dateSchema,
  /** ARGE süresi payı (bp); verilmezse 0. */
  rdBp: rdBpSchema.default(0),
  /** Verilmezse kadro hastanesine ARGE'den kalan pay (ARGE 0 iken %100). */
  effort: effortSchema.optional(),
});

const leaveBody = z.strictObject({ leftAt: dateSchema });

/** Denetimde önce/sonra gösterilen kişi alanları (ücret yok). */
const P_FIELDS = ['firstName', 'lastName', 'title', 'startDate', 'specialCase', 'rdBp'] as const satisfies readonly (keyof Person)[];
const effortKey = (e: EffortShare[]) => e.map((x) => `${x.hospitalId}:${x.bp}`).sort().join(',');

export async function peopleRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.patch('/api/people/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { effort, ...b } = personPatch.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      const after = structuredClone(live);
      const p = after.people.find((x) => x.id === id);
      if (!p) throw notFound();
      const before = { ...p };
      Object.assign(p, b);
      const detail: { before: Record<string, unknown>; after: Record<string, unknown> } = fieldDiff(before, p, P_FIELDS);
      if (effort !== undefined) {
        // Senaryodaki setEffort ile aynı kural: ayrılmış kişi 409; hata kodunda tutar yok.
        if (!p.active) throw new AppError(409, 'inactive');
        const err = validateEffort(effort, new Set(live.hospitals.map((h) => h.id)), p.rdBp);
        if (err === 'effortSum') throw new AppError(400, 'effortSum');
        if (err) throw new AppError(400, 'effortHospital');
        p.effort = effort;
        if (effortKey(before.effort) !== effortKey(effort)) {
          detail.before.effort = before.effort;
          detail.after.effort = effort;
        }
      } else if (b.rdBp !== undefined && p.effort.reduce((a, e) => a + e.bp, 0) + p.rdBp !== 10000) {
        // Yalnız ARGE: toplam yine %100 kalmalı (efor da değişecekse { effort, rdBp } birlikte; birleşik düzenleyici)
        throw new AppError(400, 'effortSum');
      }
      return { after, result: null, audit: { action: 'person.update', resourceType: 'person', resourceId: id, detail } };
    });
    return { id, version };
  });

  app.post('/api/people', async (req, reply) => {
    const actor = requireAdmin(req);
    const b = newPerson.parse(req.body);
    const person: Person = {
      ...b,
      id: b.id ?? randomUUID(),
      // Varsayılan: ARGE'den kalan pay kadro hastanesine (ARGE 0 iken eskisi gibi %100; ARGE %100 iken efor boş)
      effort: b.effort ?? (b.rdBp < 10000 ? [{ hospitalId: b.payrollHospitalId, bp: 10000 - b.rdBp }] : []),
      hasPhoto: false,
      active: true,
    };
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      // Ayrılmış kişinin sicili: yeniden işe alım Excel içe aktarmayla (kayıt etkinleşir); burada ayrı hata kodu.
      if (live.people.some((p) => !p.active && p.employeeNo === person.employeeNo)) throw new AppError(409, 'employeeNoTaken');
      const { state, results } = applyOps(live, [{ id: 'hire', createdAt: '', createdBy: actor.id, body: { kind: 'addPerson', person } }]);
      const r = results[0]!;
      if (!r.ok) throw opError(r.error!);
      return {
        after: state, result: null,
        audit: {
          action: 'person.create', resourceType: 'person', resourceId: person.id,
          detail: { employeeNo: person.employeeNo, firstName: person.firstName, lastName: person.lastName, title: person.title,
            departmentId: person.departmentId, unitId: person.unitId, managerId: person.managerId, startDate: person.startDate, rdBp: person.rdBp },
        },
      };
    });
    return reply.code(201).send({ id: person.id, version });
  });

  app.post('/api/people/:id/leave', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { leftAt } = leaveBody.parse(req.body);
    const { version } = await liveWrite(ctx, actor.id, (live) => {
      // Senaryodaki "kişi çıkar" ile aynı kural: ekibi kişinin yöneticisine geçer, sorumluluklar boşalır.
      const { state, results } = applyOps(live, [{ id: 'leave', createdAt: '', createdBy: actor.id, body: { kind: 'removePerson', personId: id } }]);
      const r = results[0]!;
      if (!r.ok) throw opError(r.error!);
      const p = live.people.find((x) => x.id === id)!;
      // Ayrılış işe başlamadan önce ya da bugün + 366 günden sonra olamaz (arayüz formuyla aynı kural).
      if ((p.startDate !== null && leftAt < p.startDate) || leftAt > addDays(istanbulToday(), LEAVE_MAX_AHEAD_DAYS)) throw new AppError(400, 'leftAtRange');
      const reports = live.people.filter((x) => x.managerId === id).length;
      return {
        after: state, leftAt, result: null,
        audit: { action: 'person.leave', resourceType: 'person', resourceId: id, detail: { leftAt, reassignedReports: reports, newManagerId: p.managerId } },
      };
    });
    return { id, version };
  });

  app.put('/api/people/:id/photo', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    if (!req.isMultipart()) throw new AppError(400, 'multipartRequired');
    const file = await req.file({ limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } });
    if (!file) throw new AppError(400, 'fileRequired');
    const raw = await file.toBuffer(); // sınır aşılırsa 413
    const row = (await ctx.db.query<{ active: boolean }>('select active from people where id = $1', [id])).rows[0];
    if (!row) throw notFound();
    if (!row.active) throw new AppError(409, 'inactive');
    const webp = await normalizePhoto(raw);
    await ctx.blobs.put(photoKey(id), webp, PHOTO_CONTENT_TYPE);
    await withTx(ctx.db, async (c) => {
      // people satırına yazan her iş org_meta kilidini alır: eşzamanlı canlı düzeltme has_photo'yu eski değerle ezmesin.
      await lockOrg(c);
      await c.query('update people set has_photo = true where id = $1', [id]);
      await audit(c, { actorId: actor.id, action: 'photo.set', resourceType: 'person', resourceId: id, detail: { bytes: webp.length } });
    });
    return { id, hasPhoto: true };
  });

  app.get('/api/people/:id/photo', async (req, reply) => {
    const u = requireUser(req);
    const { id } = idParams.parse(req.params);
    const row = (await ctx.db.query<{ has_photo: boolean; department_id: string }>('select has_photo, department_id from people where id = $1', [id])).rows[0];
    if (!row?.has_photo) throw notFound();
    // Kapsam dışındaki kişinin fotoğrafı yokmuş gibi (varlığı da belli edilmez).
    if (!u.scope.all && !u.scope.departmentIds.includes(row.department_id)) throw notFound();
    const buf = await ctx.blobs.get(photoKey(id));
    if (!buf) throw notFound();
    return reply.header('cache-control', 'private, no-store').type(PHOTO_CONTENT_TYPE).send(buf);
  });

  app.delete('/api/people/:id/photo', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const row = (await ctx.db.query<{ has_photo: boolean }>('select has_photo from people where id = $1', [id])).rows[0];
    if (!row) throw notFound();
    await ctx.blobs.delete(photoKey(id));
    await withTx(ctx.db, async (c) => {
      await lockOrg(c);
      await c.query('update people set has_photo = false where id = $1', [id]);
      await audit(c, { actorId: actor.id, action: 'photo.delete', resourceType: 'person', resourceId: id, detail: { hadPhoto: row.has_photo } });
    });
    return { id, hasPhoto: false };
  });

  /** KVKK m.11: kişinin bu uygulamadaki tüm kaydı (ücret dahil) + denetimde kendisine değinen kayıt sayısı. */
  app.get('/api/people/:id/export', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const live = await loadLive(ctx.db, ctx.config.payEncKey);
    const p = live.people.find((x) => x.id === id);
    if (!p) throw notFound();
    const extra = (await ctx.db.query<{ left_at: string | null; purged_at: Date | null }>(
      'select left_at, purged_at from people where id = $1', [id])).rows[0]!;
    const auditEntryCount = Number((await ctx.db.query<{ n: string }>(
      `select count(*) n from audit_log where resource_id = $1 or strpos(detail::text, $1) > 0`, [id])).rows[0]!.n);
    const hospital = (hid: string) => live.hospitals.find((h) => h.id === hid);
    const dept = live.departments.find((d) => d.id === p.departmentId);
    const unit = p.unitId ? live.units.find((u) => u.id === p.unitId) : undefined;
    const mgr = p.managerId ? live.people.find((x) => x.id === p.managerId) : undefined;
    const ph = hospital(p.payrollHospitalId);
    await audit(ctx.db, { actorId: actor.id, action: 'privacy.subject_export', resourceType: 'person', resourceId: id });
    return {
      exportedAt: new Date().toISOString(),
      person: { ...p, leftAt: extra.left_at, purgedAt: extra.purged_at?.toISOString() ?? null },
      department: dept ? { id: dept.id, name: dept.name } : null,
      unit: unit ? { id: unit.id, name: unit.name } : null,
      manager: mgr ? { id: mgr.id, employeeNo: mgr.employeeNo, firstName: mgr.firstName, lastName: mgr.lastName } : null,
      payrollHospital: ph ? { id: ph.id, code: ph.code, name: ph.name } : null,
      effort: p.effort.map((e) => ({ hospitalId: e.hospitalId, hospitalCode: hospital(e.hospitalId)?.code ?? null, hospitalName: hospital(e.hospitalId)?.name ?? null, bp: e.bp })),
      auditEntryCount,
    };
  });
}
