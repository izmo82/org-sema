// Bütçe: yükleme uçları (önizle → cevapla → onayla / vazgeç). Yalnız admin; Excel içe aktarmanın kalıbı (şifreli yük, 24 saat,
// denetimde yalnız sayılar). Tutar günlüğe, hata iletisine ve denetime yazılmaz.
import { annual, hasRate, manualMonthly, normName, type BudgetKind } from '@os/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { parseBudgetWorkbook } from '../budget/parse.ts';
import {
  computePreview, currentVersionId, emptyAnswers, loadPreviewContext, mergeAnswers, previewCounts, reviveAnswers, writeCommit,
  type AnswersInput, type BatchContent,
} from '../budget/preview.ts';
import { decryptBytes, encryptBytes } from '../crypto.ts';
import { withTx, type Queryable } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { hasZipMagic } from '../excel/zip.ts';
import { currentFx, hospitalMap, loadBudget, lockBudget, toBigint, toBigintArray, toBudgetItem } from '../repo/budget.ts';
import { BUDGET_IMPORT_LIMIT } from '../security.ts';
import { idParams, idSchema, shortText } from './common.ts';
import { requireAdmin, requireAllDepartments, type AppCtx } from './context.ts';

const kindSchema = z.enum(['opex', 'capex']);
const previewQuery = z.strictObject({ year: z.coerce.number().int().min(2000).max(2100), kind: kindSchema.optional() });
const batchParams = z.strictObject({ batchId: idSchema });
/** Onay/vazgeç gövdesi yok ya da boş nesne. */
const emptyBody = z.union([z.undefined(), z.null(), z.strictObject({})]);

/** Elle tutar: orijinal para biriminde yıllık sent (en çok 100 milyar birim), tek ay ya da 12 aya eşit. */
const manualSchema = z.strictObject({
  currency: z.enum(['TRY', 'USD', 'EUR', 'GBP']),
  annualOrig: z.number().int().min(0).max(10_000_000_000_000),
  month: z.union([z.number().int().min(1).max(12), z.literal('even')]),
});
const discrepancyAnswer = z.union([
  z.strictObject({ choice: z.enum(['computed', 'excel', 'exclude']) }),
  z.strictObject({ choice: z.literal('manual'), manual: manualSchema }),
]);
const keyText = z.string().min(1).max(300);
const answersBody = z.strictObject({
  hospital: z.record(keyText, idSchema).optional(),
  discrepancy: z.record(keyText, discrepancyAnswer).optional(),
  ambiguous: z.record(keyText, z.union([idSchema, z.literal('new')])).optional(),
  pairs: z.record(keyText, idSchema.nullable()).optional(),
});

// --- okuma ve düzenleme uçları (Task 7) ---

const yearParams = z.strictObject({ year: z.coerce.number().int().min(2000).max(2100) });
const versionDiffParams = z.strictObject({ a: idSchema, b: idSchema });
/** Excel değerine dönmek için null; boş metin kabul edilmez (null kullanılır). */
const overrideText = shortText.min(1).nullable().optional();
const overrideFields = { tip1: overrideText, tip2: overrideText, vendor: overrideText };
const OVERRIDE_COLUMN = { tip1: 'tip1_override', tip2: 'tip2_override', vendor: 'vendor_override' } as const;
type OverrideKey = keyof typeof OVERRIDE_COLUMN;
const OVERRIDE_KEYS = Object.keys(OVERRIDE_COLUMN) as OverrideKey[];
const savingSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('amount'), value: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }),
  z.strictObject({ mode: z.literal('percent'), value: z.number().int().min(1).max(10000) }),
]);
type SavingBody = z.infer<typeof savingSchema>;
const patchBody = z.strictObject(overrideFields).refine((b) => OVERRIDE_KEYS.some((k) => b[k] !== undefined), 'empty');
const bulkBody = z.strictObject({ ids: z.array(idSchema).min(1).max(1000), ...overrideFields, saving: savingSchema.optional() })
  .refine((b) => b.saving !== undefined || OVERRIDE_KEYS.some((k) => b[k] !== undefined), 'empty');
const allocationBody = z.strictObject({
  shares: z.array(z.strictObject({ hospitalId: idSchema, bp: z.number().int().min(1).max(10000) })).min(1).max(200),
});
const amountBody = z.union([
  z.strictObject({ choice: z.enum(['computed', 'excel', 'exclude', 'restore']) }),
  z.strictObject({ choice: z.literal('manual'), manual: manualSchema }),
]);
const aliasBody = z.strictObject({
  from: z.array(shortText.min(1).refine((x) => normName(x) !== '', 'empty')).min(1).max(50),
  to: shortText.min(1),
});
/** scenarios.ts ile aynı kural: iki ondalık, -100..999,99. */
const raisePct = z.number().min(-100).max(999.99).refine((x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6, 'twoDecimals');
const settingsBody = z.strictObject({ raisePct });

const KINDS: readonly BudgetKind[] = ['opex', 'capex'];

/** Yıl düzeyi yazmalar iki türü de (sabit sırayla) kilitler. */
async function lockYear(c: Queryable, year: number): Promise<void> {
  for (const k of KINDS) await lockBudget(c, year, k);
}

interface ItemHead {
  id: string; year: number; kind: BudgetKind; amount_source: string; monthly: number[]; monthly_computed: number[]; excel: number[] | null;
}

/**
 * Kalemleri kilitleyip okur: önce (yıl, tür) kilitleri sıralı alınır (içe aktarma onayıyla aynı sıra), sonra satırlar yeniden okunur
 * (kilit beklerken onay kalemi kaldırmış olabilir). Kaldırılmış (`removed_in_version_id`) kalem yok sayılır.
 */
async function lockItems(c: Queryable, ids: readonly string[]): Promise<ItemHead[]> {
  const heads = (await c.query<{ year: number; kind: BudgetKind }>(
    `select distinct year, kind from budget_items where id = any($1::uuid[]) and removed_in_version_id is null order by year, kind`, [ids])).rows;
  for (const h of heads) await lockBudget(c, h.year, h.kind);
  const rows = (await c.query<{
    id: string; year: number; kind: BudgetKind; amount_source: string; monthly: string[]; monthly_computed: string[]; excel: string[] | null;
  }>(
    `select id, year, kind, amount_source, monthly_try::text[] as monthly, monthly_computed::text[] as monthly_computed,
            excel_monthly_try::text[] as excel
       from budget_items where id = any($1::uuid[]) and removed_in_version_id is null`, [ids])).rows;
  return rows.map((r) => ({
    ...r, monthly: toBigintArray(r.monthly), monthly_computed: toBigintArray(r.monthly_computed),
    excel: r.excel === null ? null : toBigintArray(r.excel),
  }));
}
async function lockItem(c: Queryable, id: string): Promise<ItemHead> {
  const [it] = await lockItems(c, [id]);
  if (!it) throw notFound();
  return it;
}

/** Tasarruf kuralları (tek kalem): excluded 409; tutar kalemin yıllığını aşarsa 400. Değer hata iletisine yazılmaz. */
function checkSaving(it: ItemHead, s: SavingBody, bulk: boolean): void {
  if (it.amount_source === 'excluded') throw new AppError(bulk ? 400 : 409, 'itemExcluded');
  if (s.mode === 'amount' && s.value > annual(it.monthly)) throw new AppError(400, 'savingTooLarge');
}

const versionMetaOut = (v: { id: string; kind: BudgetKind; label: string; sourceFilename: string; committedAt: string; isCurrent: boolean } | null) =>
  v === null ? null : { id: v.id, kind: v.kind, label: v.label, sourceFilename: v.sourceFilename, committedAt: v.committedAt, isCurrent: v.isCurrent };

interface SnapItem { id: string; name: string; hospitalId: string; annual: number }

interface StoredPayload { v: 1; enc: string }
const seal = (key: Buffer, c: BatchContent): StoredPayload =>
  ({ v: 1, enc: encryptBytes(key, Buffer.from(JSON.stringify(c), 'utf8')).toString('base64') });
function open(key: Buffer, p: StoredPayload): BatchContent {
  const c = JSON.parse(decryptBytes(key, Buffer.from(p.enc, 'base64')).toString('utf8')) as BatchContent;
  return { ...c, answers: reviveAnswers(c.answers) };
}

interface BatchRow {
  status: string; year: number; kind: BudgetKind; payload: StoredPayload | null; base_version_id: string | null;
  superseded: boolean; expired: boolean;
}

/**
 * Önizlemeyi kilitler ve durumunu denetler: yok 404; kapalı 409 batchClosed; süresi dolmuş → yük silinir, 'expired'
 * (hata transaction'dan sonra döner ki silme kalsın); yeni önizlemeyle geçersiz kalmış ya da güncel sürüm değişmişse 409 stale.
 */
async function openBatch(c: Queryable, batchId: string): Promise<BatchRow | 'expired'> {
  const b = (await c.query<BatchRow>(
    `select status, year, kind, payload, base_version_id, coalesce((summary->>'superseded')::boolean, false) as superseded,
            created_at < now() - interval '24 hours' as expired
       from budget_import_batches where id = $1 for update`, [batchId])).rows[0];
  if (!b) throw notFound();
  if (b.status !== 'preview') throw new AppError(409, 'batchClosed');
  if (b.expired) {
    await c.query('update budget_import_batches set payload = null where id = $1', [batchId]);
    return 'expired';
  }
  if (b.superseded || !b.payload) throw new AppError(409, 'stale');
  if (b.base_version_id !== await currentVersionId(c, b.year, b.kind)) throw new AppError(409, 'stale');
  return b;
}

export async function budgetRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  const key = ctx.config.payEncKey;

  app.post('/api/budget/import/preview', async (req) => {
    const actor = requireAdmin(req);
    const q = previewQuery.parse(req.query);
    if (!req.isMultipart()) throw new AppError(400, 'multipartRequired');
    const file = await req.file({ limits: { fileSize: BUDGET_IMPORT_LIMIT, files: 1 } });
    if (!file) throw new AppError(400, 'fileRequired');
    const filename = (file.filename ?? '').slice(0, 200);
    const okName = /\.xlsx$/i.test(filename);
    const buf = await file.toBuffer(); // sınır aşılırsa 413
    if (!okName || !hasZipMagic(buf)) throw new AppError(400, 'invalidFile');
    const parsed = await parseBudgetWorkbook(buf);
    if (q.kind !== undefined && q.kind !== parsed.kind) throw new AppError(400, 'budgetKindMismatch');

    return withTx(ctx.db, async (c) => {
      await c.query(`delete from budget_import_batches where status = 'preview' and created_at < now() - interval '24 hours'`);
      // Aynı yıl + türün açık önizlemeleri geçersiz olur (onayları 409 stale); tutar içeren yükleri silinir.
      await c.query(
        `update budget_import_batches set payload = null, summary = summary || '{"superseded": true}'::jsonb
          where status = 'preview' and year = $1 and kind = $2`, [q.year, parsed.kind]);
      const pctx = await loadPreviewContext(c, q.year, parsed.kind);
      const content: BatchContent = { parsed, filename, answers: emptyAnswers() };
      const { preview } = computePreview(content, pctx, q.year);
      const counts = previewCounts(preview);
      const id = (await c.query<{ id: string }>(
        `insert into budget_import_batches(created_by, status, year, kind, filename, base_version_id, summary, payload)
         values ($1, 'preview', $2, $3, $4, $5, $6, $7) returning id`,
        [actor.id, q.year, parsed.kind, filename, pctx.currentVersionId, JSON.stringify(counts), JSON.stringify(seal(key, content))])).rows[0]!.id;
      await audit(c, { actorId: actor.id, action: 'budget.preview', resourceType: 'budget_import_batch', resourceId: id, detail: { year: q.year, kind: parsed.kind, ...counts } });
      return { batchId: id, preview };
    });
  });

  app.post('/api/budget/import/:batchId/answers', async (req) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    const body = answersBody.parse(req.body ?? {}) as AnswersInput;
    const out = await withTx(ctx.db, async (c) => {
      const b = await openBatch(c, batchId);
      if (b === 'expired') return b;
      const content = open(key, b.payload!);
      const pctx = await loadPreviewContext(c, b.year, b.kind);
      mergeAnswers(content, body, pctx);
      const { preview } = computePreview(content, pctx, b.year);
      const counts = previewCounts(preview);
      await c.query('update budget_import_batches set payload = $2, summary = $3 where id = $1',
        [batchId, JSON.stringify(seal(key, content)), JSON.stringify(counts)]);
      await audit(c, {
        actorId: actor.id, action: 'budget.answers', resourceType: 'budget_import_batch', resourceId: batchId,
        detail: {
          given: {
            hospital: Object.keys(body.hospital ?? {}).length, discrepancy: Object.keys(body.discrepancy ?? {}).length,
            ambiguous: Object.keys(body.ambiguous ?? {}).length, pairs: Object.keys(body.pairs ?? {}).length,
          },
          answered: preview.answered,
        },
      });
      return preview;
    });
    if (out === 'expired') throw new AppError(409, 'batchExpired');
    return out;
  });

  app.post('/api/budget/import/:batchId/commit', async (req) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    emptyBody.parse(req.body);
    const out = await withTx(ctx.db, async (c) => {
      // Kilit sırası: önce bütçe (yıl + tür), sonra önizleme satırı.
      const head = (await c.query<{ year: number; kind: BudgetKind | null }>('select year, kind from budget_import_batches where id = $1', [batchId])).rows[0];
      if (!head) throw notFound();
      if (head.kind === null) throw new AppError(409, 'batchClosed');
      await lockBudget(c, head.year, head.kind);
      const b = await openBatch(c, batchId);
      if (b === 'expired') return b;
      const content = open(key, b.payload!);
      const pctx = await loadPreviewContext(c, b.year, b.kind);
      const { preview, plan } = computePreview(content, pctx, b.year);
      if (!preview.answered) throw new AppError(409, 'budgetUnanswered');
      const { versionId, counts, savingsClamped } = await writeCommit(c, {
        year: b.year, kind: b.kind, filename: content.filename, actorId: actor.id, fx: content.parsed.fx, plan, ctx: pctx,
      });
      await c.query(`update budget_import_batches set status = 'committed', payload = null, summary = $2 where id = $1`,
        [batchId, JSON.stringify({ ...counts, versionId })]);
      await audit(c, {
        actorId: actor.id, action: 'budget.import', resourceType: 'budget_version', resourceId: versionId,
        detail: { batchId, year: b.year, kind: b.kind, ...counts, hospitalMap: plan.hospitalAnswers.length, savingsClamped },
      });
      return { versionId, counts };
    });
    if (out === 'expired') throw new AppError(409, 'batchExpired');
    return out;
  });

  app.post('/api/budget/import/:batchId/discard', async (req) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    emptyBody.parse(req.body);
    await withTx(ctx.db, async (c) => {
      const b = (await c.query<{ status: string }>('select status from budget_import_batches where id = $1 for update', [batchId])).rows[0];
      if (!b) throw notFound();
      if (b.status !== 'preview') throw new AppError(409, 'batchClosed');
      await c.query(`update budget_import_batches set status = 'discarded', payload = null where id = $1`, [batchId]);
      await audit(c, { actorId: actor.id, action: 'budget.discard', resourceType: 'budget_import_batch', resourceId: batchId });
    });
    return { batchId, status: 'discarded' };
  });

  // --- okuma ---

  app.get('/api/budget/:year', async (req) => {
    requireAllDepartments(req);
    const { year } = yearParams.parse(req.params);
    const [s, map] = await Promise.all([loadBudget(ctx.db, year), hospitalMap(ctx.db)]);
    return {
      year, versions: { opex: versionMetaOut(s.versions.opex), capex: versionMetaOut(s.versions.capex) }, fx: s.fx,
      items: s.items.map((r) => toBudgetItem(r, s.aliases)), settings: s.settings, hospitalMap: map,
    };
  });

  app.get('/api/budget/:year/versions', async (req) => {
    requireAllDepartments(req);
    const { year } = yearParams.parse(req.params);
    const rows = (await ctx.db.query<{ id: string; kind: BudgetKind; label: string; committed_at: Date; is_current: boolean; total: string | null }>(
      `select id, kind, label, committed_at, is_current, summary->>'total' as total
         from budget_versions where year = $1 order by committed_at desc, id`, [year])).rows;
    return rows.map((v) => ({
      id: v.id, kind: v.kind, label: v.label, committedAt: v.committed_at.toISOString(), isCurrent: v.is_current,
      total: v.total === null ? 0 : toBigint(v.total),
    }));
  });

  app.get('/api/budget/versions/:a/diff/:b', async (req) => {
    requireAllDepartments(req);
    const { a, b } = versionDiffParams.parse(req.params);
    const rows = (await ctx.db.query<{ id: string; year: number; kind: BudgetKind; total: string | null; snapshot: SnapItem[] }>(
      `select id, year, kind, summary->>'total' as total, snapshot from budget_versions where id = any($1::uuid[])`, [[a, b]])).rows;
    const va = rows.find((r) => r.id === a);
    const vb = rows.find((r) => r.id === b);
    if (!va || !vb) throw notFound();
    if (va.year !== vb.year || va.kind !== vb.kind) throw new AppError(400, 'versionMismatch');
    const ma = new Map(va.snapshot.map((i) => [i.id, i]));
    const mb = new Map(vb.snapshot.map((i) => [i.id, i]));
    const out = (i: SnapItem) => ({ id: i.id, name: i.name, hospitalId: i.hospitalId, annual: i.annual });
    const added = vb.snapshot.filter((i) => !ma.has(i.id)).map(out);
    const removed = va.snapshot.filter((i) => !mb.has(i.id)).map(out);
    const changed = vb.snapshot.flatMap((i) => {
      const p = ma.get(i.id);
      if (!p || (p.annual === i.annual && p.name === i.name && p.hospitalId === i.hospitalId)) return [];
      return [{ id: i.id, name: i.name, hospitalId: i.hospitalId, annualA: p.annual, annualB: i.annual, prevName: p.name, prevHospitalId: p.hospitalId }];
    });
    return {
      totalA: va.total === null ? 0 : toBigint(va.total), totalB: vb.total === null ? 0 : toBigint(vb.total), added, changed, removed,
    };
  });

  // --- düzenleme ---

  /** Verilen alanları (tip1/tip2/vendor) güncelleyen SET parçası; null Excel değerine döner. */
  function overrideSet(b: Partial<Record<OverrideKey, string | null | undefined>>, firstParam: number): { sql: string; params: (string | null)[]; fields: OverrideKey[] } {
    const fields = OVERRIDE_KEYS.filter((k) => b[k] !== undefined);
    return {
      sql: fields.map((k, i) => `${OVERRIDE_COLUMN[k]} = $${firstParam + i}`).join(', '),
      params: fields.map((k) => b[k] ?? null), fields,
    };
  }

  app.patch('/api/budget/items/:id', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const body = patchBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockItem(c, id);
      const set = overrideSet(body, 2);
      await c.query(`update budget_items set ${set.sql} where id = $1`, [id, ...set.params]);
      await audit(c, { actorId: actor.id, action: 'budget.item.update', resourceType: 'budget_item', resourceId: id, detail: { fields: set.fields } });
      return { id };
    });
  });

  app.post('/api/budget/items/bulk', async (req) => {
    const actor = requireAdmin(req);
    const body = bulkBody.parse(req.body);
    const ids = [...new Set(body.ids)];
    return withTx(ctx.db, async (c) => {
      const items = await lockItems(c, ids);
      // Atomik: bilinmeyen/kaldırılmış kalem ya da tasarruf kuralı ihlali bütün çağrıyı düşürür; hiçbir şey yazılmadan 400.
      if (items.length !== ids.length) throw new AppError(400, 'budgetItemsInvalid');
      if (body.saving) for (const it of items) checkSaving(it, body.saving, true);
      const set = overrideSet(body, 2);
      if (set.fields.length > 0) await c.query(`update budget_items set ${set.sql} where id = any($1::uuid[])`, [ids, ...set.params]);
      if (body.saving) {
        await c.query(
          `insert into budget_savings(item_id, mode, value) select unnest($1::uuid[]), $2, $3
           on conflict (item_id) do update set mode = excluded.mode, value = excluded.value`, [ids, body.saving.mode, body.saving.value]);
      }
      const fields = [...set.fields, ...(body.saving ? ['saving'] : [])];
      await audit(c, { actorId: actor.id, action: 'budget.item.bulk', resourceType: 'budget_item', detail: { count: ids.length, fields } });
      return { count: ids.length };
    });
  });

  app.put('/api/budget/items/:id/allocation', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const { shares } = allocationBody.parse(req.body);
    const hospitals = shares.map((s) => s.hospitalId);
    if (new Set(hospitals).size !== hospitals.length) throw new AppError(400, 'allocationDuplicate');
    if (shares.reduce((s, x) => s + x.bp, 0) !== 10000) throw new AppError(400, 'allocationSum');
    return withTx(ctx.db, async (c) => {
      const it = await lockItem(c, id);
      if (it.amount_source === 'excluded') throw new AppError(409, 'itemExcluded');
      const found = (await c.query<{ n: string }>('select count(*)::text as n from hospitals where id = any($1::uuid[])', [hospitals])).rows[0]!;
      if (Number(found.n) !== hospitals.length) throw new AppError(400, 'hospitalNotFound');
      await c.query('delete from budget_allocations where item_id = $1', [id]);
      await c.query('insert into budget_allocations(item_id, hospital_id, bp) select $1, unnest($2::uuid[]), unnest($3::int[])',
        [id, hospitals, shares.map((s) => s.bp)]);
      await audit(c, { actorId: actor.id, action: 'budget.allocation.set', resourceType: 'budget_item', resourceId: id, detail: { itemId: id, shares } });
      return { id };
    });
  });

  app.delete('/api/budget/items/:id/allocation', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    emptyBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockItem(c, id);
      await c.query('delete from budget_allocations where item_id = $1', [id]);
      await audit(c, { actorId: actor.id, action: 'budget.allocation.clear', resourceType: 'budget_item', resourceId: id, detail: { itemId: id } });
      return { id };
    });
  });

  app.put('/api/budget/items/:id/saving', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const body = savingSchema.parse(req.body);
    return withTx(ctx.db, async (c) => {
      const it = await lockItem(c, id);
      checkSaving(it, body, false);
      await c.query(
        `insert into budget_savings(item_id, mode, value) values ($1, $2, $3)
         on conflict (item_id) do update set mode = excluded.mode, value = excluded.value`, [id, body.mode, body.value]);
      await audit(c, { actorId: actor.id, action: 'budget.saving.set', resourceType: 'budget_item', resourceId: id, detail: { itemId: id, mode: body.mode } });
      return { id };
    });
  });

  app.delete('/api/budget/items/:id/saving', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    emptyBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockItem(c, id);
      await c.query('delete from budget_savings where item_id = $1', [id]);
      await audit(c, { actorId: actor.id, action: 'budget.saving.clear', resourceType: 'budget_item', resourceId: id, detail: { itemId: id } });
      return { id };
    });
  });

  app.post('/api/budget/:year/savings/clear', async (req) => {
    const actor = requireAdmin(req);
    const { year } = yearParams.parse(req.params);
    emptyBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockYear(c, year);
      const n = (await c.query('delete from budget_savings where item_id in (select id from budget_items where year = $1)', [year])).rowCount ?? 0;
      await audit(c, { actorId: actor.id, action: 'budget.saving.clear_all', resourceType: 'budget_year', resourceId: String(year), detail: { count: n } });
      return { count: n };
    });
  });

  app.put('/api/budget/:year/vendors/alias', async (req) => {
    const actor = requireAdmin(req);
    const { year } = yearParams.parse(req.params);
    const body = aliasBody.parse(req.body);
    const froms = [...new Set(body.from.map(normName))];
    return withTx(ctx.db, async (c) => {
      await lockYear(c, year);
      await c.query(
        `insert into budget_vendor_aliases(year, from_norm, to_name) select $1, unnest($2::text[]), $3
         on conflict (year, from_norm) do update set to_name = excluded.to_name`, [year, froms, body.to]);
      // Zincir çökertme: hedefi bu adlardan biri olan eski eşanlamlar da yeni hedefe gider (resolveVendor tek aramada kalır).
      // Etkin ad bir birleştirme hedefi olabilir (ham ad değil); yeniden adlandırma o zaman da her şeyi taşır.
      const fromSet = new Set(froms);
      const existing = (await c.query<{ from_norm: string; to_name: string }>(
        'select from_norm, to_name from budget_vendor_aliases where year = $1', [year])).rows;
      const stale = existing.filter((a) => !fromSet.has(a.from_norm) && fromSet.has(normName(a.to_name))).map((a) => a.from_norm);
      if (stale.length > 0) {
        await c.query('update budget_vendor_aliases set to_name = $3 where year = $1 and from_norm = any($2::text[])', [year, stale, body.to]);
      }
      const count = froms.length + stale.length;
      await audit(c, { actorId: actor.id, action: 'budget.vendor.alias', resourceType: 'budget_year', resourceId: String(year), detail: { count } });
      return { count };
    });
  });

  app.put('/api/budget/items/:id/amount', async (req) => {
    const actor = requireAdmin(req);
    const { id } = idParams.parse(req.params);
    const body = amountBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      const it = await lockItem(c, id);
      let source: 'computed' | 'excel' | 'manual' | 'excluded';
      let monthly: number[];
      let manual: object | null = null;
      switch (body.choice) {
        case 'computed': source = 'computed'; monthly = [...it.monthly_computed]; break;
        case 'excel':
          if (it.excel === null) throw new AppError(409, 'noExcelAmount');
          source = 'excel'; monthly = [...it.excel]; break;
        case 'exclude': source = 'excluded'; monthly = Array.from({ length: 12 }, () => 0); break;
        case 'restore':
          if (it.amount_source !== 'excluded') throw new AppError(409, 'notExcluded');
          source = 'computed'; monthly = [...it.monthly_computed]; break;
        case 'manual': {
          const fx = await currentFx(c, it.year, it.kind);
          if (!fx || !hasRate(fx, body.manual.currency)) throw new AppError(400, 'budgetNoFx');
          source = 'manual'; monthly = manualMonthly(body.manual, fx).tl; manual = body.manual; break;
        }
      }
      // R1: karar elle verildi; "içe aktarmada kararlaştırıldı" izi silinir.
      await c.query(
        `update budget_items set amount_source = $2, monthly_try = $3, manual = $4, amount_decided_version_id = null where id = $1`,
        [id, source, monthly, manual === null ? null : JSON.stringify(manual)]);
      // Tutar düşünce mevcut tutar tasarrufu yeni yıllığı aşamaz: yıllık > 0 ise kısılır, 0 ise silinir. exclude dokunmaz
      // (geri alınınca yeniden denetlenir); yüzde tasarruf etkilenmez. Tutar denetime yazılmaz, yalnız işaret.
      let clamped = false;
      if (source !== 'excluded') {
        const newAnnual = annual(monthly);
        const sv = (await c.query<{ value: string }>(`select value::text as value from budget_savings where item_id = $1 and mode = 'amount'`, [id])).rows[0];
        if (sv && toBigint(sv.value) > newAnnual) {
          clamped = true;
          if (newAnnual > 0) await c.query(`update budget_savings set value = $2 where item_id = $1`, [id, newAnnual]);
          else await c.query('delete from budget_savings where item_id = $1', [id]);
        }
      }
      await audit(c, {
        actorId: actor.id, action: 'budget.amount.set', resourceType: 'budget_item', resourceId: id,
        detail: { itemId: id, choice: body.choice, ...(clamped ? { savingClamped: true } : {}) },
      });
      return { id };
    });
  });

  app.put('/api/budget/:year/settings', async (req) => {
    const actor = requireAdmin(req);
    const { year } = yearParams.parse(req.params);
    const body = settingsBody.parse(req.body);
    return withTx(ctx.db, async (c) => {
      await lockYear(c, year);
      await c.query(
        `insert into budget_settings(year, raise_pct) values ($1, $2) on conflict (year) do update set raise_pct = excluded.raise_pct`,
        [year, body.raisePct]);
      await audit(c, { actorId: actor.id, action: 'budget.settings.update', resourceType: 'budget_year', resourceId: String(year), detail: { year } });
      return { raisePct: body.raisePct };
    });
  });
}
