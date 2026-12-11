// Senaryolar: işlem günlüğü (revizyon kapısıyla), onay (çakışma denetimi, tek transaction), arşiv.
// Canlı tablolara yalnız onayda yazılır.
import { applyOps, finalizeForApproval, opBodySchema, validateState, type OpBody, type OpResult, type OrgState } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { bumpVersion, loadLive, lockOrg, persistStateDiff } from '../repo/org.ts';
import { bumpRevision, getScenario, listOps, listScenarios, lockDraft, paramsYearExists, sealOpBody } from '../repo/scenarios.ts';
import { scopeScenario } from '../scope.ts';
import { idParams, idSchema, nameText } from './common.ts';
import { requireAdmin, requireUser, type AppCtx } from './context.ts';

/** numeric(5,2): -100 … 999,99, en çok iki ondalık. */
const raisePct = z.number().min(-100).max(999.99).refine((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6, 'twoDecimals');
const paramsYear = z.number().int().min(2000).max(2200);
const revision = z.number().int().min(0);

const createBody = z.strictObject({ name: nameText, raisePct, paramsYear });
const patchBody = z
  .strictObject({ name: nameText.optional(), raisePct: raisePct.optional(), paramsYear: paramsYear.optional(), revision })
  .refine((b) => b.name !== undefined || b.raisePct !== undefined || b.paramsYear !== undefined, 'empty');
const opBody = z.strictObject({ body: opBodySchema, revision });
const revBody = z.strictObject({ revision });
const opParams = z.strictObject({ id: idSchema, opId: idSchema });

/** İşlemdeki tüm kimlik alanları (…Id, …Ids, id) uuid olmalı: onayda tablolara yazılırlar. */
function assertUuidIds(v: unknown, key = ''): void {
  if (Array.isArray(v)) {
    for (const x of v) assertUuidIds(x, key);
    return;
  }
  if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) assertUuidIds(x, k);
    return;
  }
  if ((key === 'id' || key.endsWith('Id') || key.endsWith('Ids')) && v !== null && !idSchema.safeParse(v).success) {
    throw new AppError(400, 'invalidId');
  }
}

/** Onay sonrası durumda, canlıda olmayan bütünlük sorunları (yol dizinleri varlık kimliğine çevrilerek karşılaştırılır). */
function newProblems(before: OrgState, after: OrgState): { path: string; error: string }[] {
  const keyOf = (s: OrgState, path: string, error: string) => {
    const m = /^(hospitals|departments|units|people)\[(\d+)\](.*)$/.exec(path);
    if (!m) return `${path}:${error}`;
    const coll = s[m[1] as 'people'] as { id: string }[];
    return `${m[1]}:${coll[Number(m[2])]?.id ?? m[2]}${m[3]}:${error}`;
  };
  const had = new Set(validateState(before).map((p) => keyOf(before, p.path, p.error)));
  return validateState(after).filter((p) => !had.has(keyOf(after, p.path, p.error)));
}

const isUniqueViolation = (e: unknown) => (e as { code?: unknown }).code === '23505';

export async function scenarioRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  const meta = async (id: string) => {
    const m = await getScenario(ctx.db, id);
    if (!m) throw notFound();
    return m;
  };

  app.get('/api/scenarios', async (req) => {
    const u = requireUser(req);
    const list = await listScenarios(ctx.db);
    if (u.scope.all) return list;
    // Kapsamlı kullanıcı: değişiklik sayısı yalnız kendi departmanlarına dokunan işlemler.
    const scope = u.scope;
    const live = await loadLive(ctx.db, ctx.config.payEncKey);
    return Promise.all(list.map(async (s) => ({
      ...s, opCount: scopeScenario(live, await listOps(ctx.db, s.id, ctx.config.payEncKey), s.status === 'approved', scope).ops.length,
    })));
  });

  app.post('/api/scenarios', async (req, reply) => {
    const actor = requireAdmin(req);
    const b = createBody.parse(req.body);
    const id = await withTx(ctx.db, async (c) => {
      if (!(await paramsYearExists(c, b.paramsYear))) throw new AppError(400, 'unknownParamsYear');
      const r = await c.query<{ id: string }>(
        `insert into scenarios(name, base_version, raise_pct, params_year, created_by)
         values ($1, (select version from org_meta where id = 1), $2, $3, $4) returning id`,
        [b.name, b.raisePct, b.paramsYear, actor.id]);
      const sid = r.rows[0]!.id;
      await audit(c, { actorId: actor.id, action: 'scenario.create', resourceType: 'scenario', resourceId: sid, detail: b });
      return sid;
    });
    return reply.code(201).send(await meta(id));
  });

  app.get('/api/scenarios/:id', async (req) => {
    const u = requireUser(req);
    const { id } = idParams.parse(req.params);
    const m = await meta(id);
    const ops = await listOps(ctx.db, id, ctx.config.payEncKey);
    if (u.scope.all) return { ...m, ops };
    // Kapsamlı kullanıcı: senaryo tam canlı üzerinde hesaplanır, yalnız kendi departmanlarının payı gönderilir
    // (`scoped`; tarayıcı işlemleri yeniden uygulamaz).
    const r = scopeScenario(await loadLive(ctx.db, ctx.config.payEncKey), ops, m.status === 'approved', u.scope);
    return { ...m, ops: r.ops, scoped: r.scoped };
  });

  app.patch('/api/scenarios/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { revision: rev, ...b } = patchBody.parse(req.body);
    await withTx(ctx.db, async (c) => {
      await lockDraft(c, id, rev);
      if (b.paramsYear !== undefined && !(await paramsYearExists(c, b.paramsYear))) throw new AppError(400, 'unknownParamsYear');
      await c.query(
        `update scenarios set name = coalesce($2, name), raise_pct = coalesce($3, raise_pct), params_year = coalesce($4, params_year)
         where id = $1`, [id, b.name ?? null, b.raisePct ?? null, b.paramsYear ?? null]);
      const nr = await bumpRevision(c, id);
      await audit(c, { actorId: actor.id, action: 'scenario.update', resourceType: 'scenario', resourceId: id, detail: { ...b, revision: nr } });
    });
    return meta(id);
  });

  app.post('/api/scenarios/:id/ops', async (req, reply) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const b = opBody.parse(req.body);
    assertUuidIds(b.body);
    const out = await withTx(ctx.db, async (c) => {
      await lockDraft(c, id, b.revision);
      const r = await c.query<{ id: string; seq: number; created_at: Date }>(
        `insert into scenario_ops(scenario_id, seq, body, created_by)
         values ($1, (select coalesce(max(seq), 0) + 1 from scenario_ops where scenario_id = $1), $2, $3)
         returning id, seq, created_at`, [id, JSON.stringify(sealOpBody(ctx.config.payEncKey, b.body)), actor.id]);
      const row = r.rows[0]!;
      const nr = await bumpRevision(c, id);
      await audit(c, { actorId: actor.id, action: 'scenario.op.add', resourceType: 'scenario', resourceId: id, detail: { scenarioId: id, kind: b.body.kind, seq: row.seq } });
      return { op: { id: row.id, createdAt: row.created_at.toISOString(), createdBy: actor.id, body: b.body as OpBody }, revision: nr };
    });
    return reply.code(201).send(out);
  });

  app.delete('/api/scenarios/:id/ops/:opId', async (req) => {
    const actor = requireAdmin(req);
    const { id, opId } = opParams.parse(req.params);
    const { revision: rev } = revBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockDraft(c, id, rev);
      const d = await c.query<{ seq: number; kind: string }>("delete from scenario_ops where id = $1 and scenario_id = $2 returning seq, body->>'kind' as kind", [opId, id]);
      const row = d.rows[0];
      if (!row) throw notFound();
      const nr = await bumpRevision(c, id);
      await audit(c, { actorId: actor.id, action: 'scenario.op.remove', resourceType: 'scenario', resourceId: id, detail: { scenarioId: id, opId, kind: row.kind, seq: row.seq } });
      return { revision: nr };
    });
  });

  app.post('/api/scenarios/:id/approve', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { revision: rev } = revBody.parse(req.body);
    try {
      return await withTx(ctx.db, async (c) => {
        // Kilit sırası her yerde aynı: önce org_meta, sonra senaryo.
        await lockOrg(c);
        const s = await lockDraft(c, id, rev);
        const live = await loadLive(c, ctx.config.payEncKey);
        // Onay canlı yazma yolunun reddedeceği değeri canlıya asla kopyalamaz: her kayıtlı işlem bugünkü sıkı şemadan
        // yeniden geçer (eski, gevşek doğrulamayla yazılmış işlem → invalidValue çakışması; hiçbir şey yazılmaz).
        const invalid: OpResult[] = [];
        const ops = (await listOps(c, id, ctx.config.payEncKey)).map((o) => {
          const p = opBodySchema.safeParse(o.body);
          if (!p.success) { invalid.push({ opId: o.id, ok: false, error: 'invalidValue' }); return o; }
          return { ...o, body: p.data };
        });
        if (invalid.length > 0) throw new AppError(409, 'conflicts', { conflicts: invalid });
        const applied = applyOps(live, ops);
        const { results } = applied;
        // Senaryoda maliyeti sıfırlanan (çıkış) kişiler canlıda removePerson ile aynı biçimde çıkar; bayrak canlıya yazılmaz.
        const state = finalizeForApproval(applied.state);
        // Sicil tabloda tüm kayıtlar arasında tekil: ayrılmış (ya da senaryoda çıkarılmış) kişinin sicilini kullanan
        // addPerson, toplu 23505 yerine işlem bazında employeeNoTaken çakışması olur.
        const conflicts = results.map((r, i): OpResult => {
          const b = ops[i]!.body;
          if (r.ok && b.kind === 'addPerson' && state.people.some((p) => p.id !== b.person.id && p.employeeNo === b.person.employeeNo)) {
            return { opId: r.opId, ok: false, error: 'employeeNoTaken' };
          }
          return r;
        }).filter((r) => !r.ok);
        if (conflicts.length > 0) throw new AppError(409, 'conflicts', { conflicts });
        const problems = newProblems(live, state);
        if (problems.length > 0) throw new AppError(409, 'invalidState', { problems });
        await persistStateDiff(c, live, state, ctx.config.payEncKey);
        const version = await bumpVersion(c);
        await c.query(`update scenarios set status = 'approved', approved_by = $2, approved_at = now() where id = $1`, [id, actor.id]);
        await audit(c, {
          actorId: actor.id, action: 'scenario.approve', resourceType: 'scenario', resourceId: id,
          detail: { opCount: ops.length, baseVersion: s.baseVersion, liveVersionBefore: live.version, version,
            warnings: results.filter((r) => r.warning).length },
        });
        return { applied: ops.length, version };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError(409, 'duplicate');
      throw e;
    }
  });

  app.post('/api/scenarios/:id/archive', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    await withTx(ctx.db, async (c) => {
      await lockDraft(c, id);
      await c.query(`update scenarios set status = 'archived' where id = $1`, [id]);
      await audit(c, { actorId: actor.id, action: 'scenario.archive', resourceType: 'scenario', resourceId: id });
    });
    return meta(id);
  });
}
