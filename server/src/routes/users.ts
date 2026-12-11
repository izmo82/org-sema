// Kullanıcı yönetimi (admin): bekleyen kullanıcı ekleme, rol/aktiflik/ad değişikliği; son aktif admin korunur.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { getUser, insertPendingUser, listUsers, lockActiveAdmins, setUserDepartments, updateUser, type Departments } from '../repo/users.ts';
import { idParams } from './common.ts';
import { requireAdmin, type AppCtx } from './context.ts';

const role = z.enum(['admin', 'user']);
const displayName = z.string().trim().max(200);
/** Departman kapsamı: tüm departmanlar ya da en az bir departman (tek ya da birden çok). */
const departments = z.union([z.literal('all'), z.array(z.guid()).min(1).max(1000)]);
const createBody = z.strictObject({
  email: z.string().trim().max(320).pipe(z.email()),
  displayName: displayName.default(''),
  role,
  active: z.boolean().default(true),
  departments: departments.default('all'),
});
const patchBody = z
  .strictObject({ role, active: z.boolean(), displayName, departments })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'empty');

export async function userRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  app.get('/api/users', async (req) => {
    requireAdmin(req);
    return listUsers(ctx.db);
  });

  app.post('/api/users', async (req, reply) => {
    const actor = requireAdmin(req);
    const b = createBody.parse(req.body);
    try {
      const u = await withTx(ctx.db, async (c) => {
        const created = await insertPendingUser(c, { ...b, tid: ctx.config.entra?.tenantId ?? 'dev' });
        if (!(await setUserDepartments(c, created.id, b.departments))) throw new AppError(400, 'unknownDepartment');
        await audit(c, { actorId: actor.id, action: 'user.create', resourceType: 'user', resourceId: created.id,
          detail: { email: b.email, role: b.role, active: b.active, departments: b.departments } });
        return (await getUser(c, created.id))!;
      });
      return reply.code(201).send(u);
    } catch (e) {
      if ((e as { code?: unknown }).code === '23505') throw new AppError(409, 'duplicateEmail');
      throw e;
    }
  });

  app.patch('/api/users/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const b = patchBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      const admins = await lockActiveAdmins(c);
      const before = await getUser(c, id, { lock: true });
      if (!before) throw notFound();
      const role = b.role ?? before.role;
      const active = b.active ?? before.active;
      const losesAdmin = before.role === 'admin' && before.active && (role !== 'admin' || !active);
      if (losesAdmin && admins.filter((x) => x !== id).length === 0) throw new AppError(409, 'lastAdmin');
      const { departments: deps, ...rest } = b;
      if (deps !== undefined && !(await setUserDepartments(c, id, deps))) throw new AppError(400, 'unknownDepartment');
      const after = Object.keys(rest).length > 0 ? await updateUser(c, id, rest) : (await getUser(c, id))!;
      // Pasifleşen kullanıcının oturumları kapanır (oturum her istekte de aktifliği denetler).
      if (before.active && !after.active) await c.query('delete from sessions where user_id = $1', [id]);
      const changed: ('role' | 'active' | 'displayName' | 'departments')[] = (['role', 'active', 'displayName'] as const).filter((k) => before[k] !== after[k]);
      if (!sameDepartments(before.departments, after.departments)) changed.push('departments');
      await audit(c, {
        actorId: actor.id, action: 'user.update', resourceType: 'user', resourceId: id,
        detail: { email: before.email, before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) },
      });
      return after;
    });
  });
}

const sameDepartments = (a: Departments, b: Departments): boolean =>
  a === 'all' || b === 'all' ? a === b : a.length === b.length && [...a].sort().join() === [...b].sort().join();
