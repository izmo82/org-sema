// Kalan izin günü ve işe giriş tarihi toplu girişi (2026-12-15; Yönetim > İzinler). GET iki role açık, kapsama göre
// süzülür. PUT yönetici + CSRF + Zod; satır bazında beklenen değer (başka yöneticinin araya giren değişikliği 409
// `stale`), tek transaction: canlı yazma kilidi/sürümü (yalnız işe giriş tarihi değişince sürüm artar) + denetim.
import type { Id } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, type AuditEntry } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { deleteLeaveBalance, listLeaveBalances, lockLeaveBalances, upsertLeaveBalance, type LeaveValue } from '../repo/leaveBalances.ts';
import { bumpVersion, loadLive, lockOrg, persistStateDiff } from '../repo/org.ts';
import { personInScope } from '../scope.ts';
import { dateSchema, fieldDiff, idSchema } from './common.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

const days = z.number().min(0).max(365).refine((n) => Number.isInteger(n * 2), 'halfDay');
const row = z.strictObject({
  personId: idSchema,
  startDate: z.strictObject({ value: dateSchema.nullable(), expected: dateSchema.nullable() }).optional(),
  leave: z.strictObject({
    value: z.strictObject({ days, asOf: dateSchema }).nullable(),
    expectedUpdatedAt: z.iso.datetime().nullable(),
  }).optional(),
}).refine((r) => r.startDate !== undefined || r.leave !== undefined, 'empty');
const body = z.strictObject({ rows: z.array(row).min(1).max(1000) })
  .refine((b) => new Set(b.rows.map((r) => r.personId)).size === b.rows.length, 'duplicate');

const sameInstant = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Date.parse(a) === Date.parse(b));

export async function leaveRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/leave-balances', async (req) => {
    const u = requireUser(req);
    const all = await listLeaveBalances(ctx.db);
    if (u.scope.all) return all;
    const live = await loadLive(ctx.db, ctx.config.payEncKey);
    return all.filter((b) => personInScope(live, u.scope, b.personId));
  });

  app.put('/api/people-leave', async (req) => {
    const actor = requireAdmin(req);
    const { rows } = body.parse(req.body);
    const ids: Id[] = rows.map((r) => r.personId);
    return withTx(ctx.db, async (c) => {
      let version = await lockOrg(c);
      const live = await loadLive(c, ctx.config.payEncKey);
      const after = structuredClone(live);
      for (const r of rows) {
        const p = after.people.find((x) => x.id === r.personId);
        if (!p || !p.active) throw notFound();
        if (r.startDate && p.startDate !== r.startDate.expected) throw new AppError(409, 'stale');
      }
      const current = await lockLeaveBalances(c, ids);
      for (const r of rows) {
        if (r.leave && !sameInstant(current.get(r.personId)?.updatedAt ?? null, r.leave.expectedUpdatedAt)) throw new AppError(409, 'stale');
      }

      const audits: Omit<AuditEntry, 'actorId'>[] = [];
      for (const r of rows) {
        if (!r.startDate) continue;
        const p = after.people.find((x) => x.id === r.personId)!;
        const before = { ...p };
        p.startDate = r.startDate.value;
        const detail = fieldDiff(before, p, ['startDate']);
        if (Object.keys(detail.after).length) audits.push({ action: 'person.update', resourceType: 'person', resourceId: p.id, detail });
      }
      const n = await persistStateDiff(c, live, after, ctx.config.payEncKey, {});
      if (n.inserted + n.updated + n.deleted > 0) version = await bumpVersion(c);

      for (const r of rows) {
        if (!r.leave) continue;
        const cur = current.get(r.personId);
        const prev: LeaveValue | null = cur ? { days: cur.days, asOf: cur.asOf } : null;
        const next = r.leave.value;
        if (prev && next && prev.days === next.days && prev.asOf === next.asOf) continue;
        if (!prev && !next) continue;
        if (next) await upsertLeaveBalance(c, r.personId, next, actor.id);
        else await deleteLeaveBalance(c, r.personId);
        audits.push({ action: 'leave_balance.update', resourceType: 'person', resourceId: r.personId, detail: { before: prev, after: next } });
      }
      for (const a of audits) await audit(c, { ...a, actorId: actor.id });
      return { version, leave: await listLeaveBalances(c, ids) };
    });
  });
}
