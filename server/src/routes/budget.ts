// Bütçe: yükleme uçları (önizle → cevapla → onayla / vazgeç). Yalnız admin; Excel içe aktarmanın kalıbı (şifreli yük, 24 saat,
// denetimde yalnız sayılar). Tutar günlüğe, hata iletisine ve denetime yazılmaz.
import type { BudgetKind } from '@os/domain';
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
import { lockBudget } from '../repo/budget.ts';
import { BUDGET_IMPORT_LIMIT } from '../security.ts';
import { idSchema } from './common.ts';
import { requireAdmin, type AppCtx } from './context.ts';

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
      const { versionId, counts } = await writeCommit(c, {
        year: b.year, kind: b.kind, filename: content.filename, actorId: actor.id, fx: content.parsed.fx, plan, ctx: pctx,
      });
      await c.query(`update budget_import_batches set status = 'committed', payload = null, summary = $2 where id = $1`,
        [batchId, JSON.stringify({ ...counts, versionId })]);
      await audit(c, {
        actorId: actor.id, action: 'budget.import', resourceType: 'budget_version', resourceId: versionId,
        detail: { batchId, year: b.year, kind: b.kind, ...counts, hospitalMap: plan.hospitalAnswers.length },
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
}
