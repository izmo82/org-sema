// Excel: şablon, içe aktarma (önizleme → onay/vazgeç), personel ve dağıtım dışa aktarma.
// İçe aktarma yalnız admin; dışa aktarma her rol (user maaş dahil her şeyi görür). Gövde ve tutarlar günlüğe yazılmaz.
import { allocateMany, applyOps, costPeople, type OrgState } from '@os/domain';
import type { PayrollParams } from '@os/cost';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { decryptBytes, encryptBytes } from '../crypto.ts';
import { withTx } from '../db.ts';
import { AppError, notFound } from '../errors.ts';
import { allocationWorkbook, errorReportWorkbook, staffWorkbook, XLSX_CONTENT_TYPE, type ExportContext } from '../excel/export.ts';
import { parseWorkbook, type ImportError, type ImportedOrg } from '../excel/parse.ts';
import { buildTemplate } from '../excel/template.ts';
import { mergeImport, sortErrors, type ImportSummary } from '../excel/validate.ts';
import { hasZipMagic } from '../excel/zip.ts';
import { bumpVersion, loadLive, lockOrg, persistStateDiff } from '../repo/org.ts';
import { listParams } from '../repo/params.ts';
import { getScenario, listOps } from '../repo/scenarios.ts';
import { IMPORT_BODY_LIMIT } from '../security.ts';
import { idSchema } from './common.ts';
import { requireAdmin, requireAllDepartments, type AppCtx } from './context.ts';

/** Yanıtta en çok bu kadar hata satırı döner (toplam sayı özette; hepsi "Hata raporunu indir" ile Excel olarak alınır). */
const MAX_ERRORS = 500;

const batchParams = z.strictObject({ batchId: idSchema });
/** Onay/vazgeç gövdesi yok ya da boş nesne. */
const emptyBody = z.union([z.undefined(), z.null(), z.strictObject({})]);
const staffQuery = z.strictObject({ scenarioId: idSchema.optional() });
/** Dağıtım kapsamı ekranla aynı: departman ve/veya birim (birim verilen departmana ait olmalı, yoksa 404). */
// hospitalId tekrarlanabilir (çoklu kaynak, 2026-12-14): tek değer de dizi de kabul; en çok 200 kaynak
const allocationQuery = z.strictObject({
  hospitalId: z.union([idSchema, z.array(idSchema).min(1).max(200)]).transform((v) => (Array.isArray(v) ? v : [v])),
  departmentId: idSchema.optional(), unitId: idSchema.optional(), scenarioId: idSchema.optional(),
});

const isUniqueViolation = (e: unknown) => (e as { code?: unknown }).code === '23505';

/** Bugünün tarihi (Europe/Istanbul), YYYY-MM-DD. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function sendXlsx(reply: FastifyReply, filename: string, buf: Buffer) {
  // Dosya adı yalnız ASCII [a-z0-9.-]: başlık enjeksiyonu ve kodlama sorunu olmaz.
  return reply
    .header('content-type', XLSX_CONTENT_TYPE)
    .header('content-disposition', `attachment; filename="${filename}"`)
    .header('cache-control', 'no-store')
    .header('x-content-type-options', 'nosniff')
    .send(buf);
}

interface StoredPayload { v: 1; enc: string }

const sealPayload = (key: Buffer, org: ImportedOrg): StoredPayload =>
  ({ v: 1, enc: encryptBytes(key, Buffer.from(JSON.stringify(org), 'utf8')).toString('base64') });
const openPayload = (key: Buffer, p: StoredPayload): ImportedOrg =>
  JSON.parse(decryptBytes(key, Buffer.from(p.enc, 'base64')).toString('utf8')) as ImportedOrg;

/** Denetim ayrıntısı: yalnız sayılar (sicil listesi, ad ya da tutar yok). */
const summaryDetail = (s: ImportSummary, errorCount: number) => ({
  people: { add: s.add, update: s.update, unchanged: s.unchanged },
  structure: s.structure,
  missingFromFile: s.missingFromFile.length,
  reactivated: s.reactivated.length,
  errorCount,
});

export async function excelRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  const key = ctx.config.payEncKey;

  /** Dışa aktarma için durum + bordro parametreleri: canlı ya da senaryo (taslak: canlı + işlemler; onaylı: canlı). */
  async function costSource(scenarioId: string | undefined): Promise<{ state: OrgState; params: PayrollParams; info: Omit<ExportContext, 'date'> }> {
    const live = await loadLive(ctx.db, key);
    const all = await listParams(ctx.db);
    const pick = (year: number) => all.find((p) => p.year === year)?.params;
    if (scenarioId) {
      const m = await getScenario(ctx.db, scenarioId);
      if (!m) throw notFound();
      if (m.status === 'archived') throw new AppError(409, 'scenarioArchived');
      const params = pick(m.paramsYear);
      if (!params) throw new AppError(409, 'unknownParamsYear');
      const state = m.status === 'draft' ? applyOps(live, await listOps(ctx.db, scenarioId, key)).state : live;
      return { state, params, info: { scenarioName: m.name, paramsYear: m.paramsYear, raisePct: m.raisePct } };
    }
    // Canlı: bu yılın parametreleri, yoksa kayıtlı en son yıl.
    const year = Number(today().slice(0, 4));
    const chosen = all.find((p) => p.year === year) ?? all.at(-1);
    if (!chosen) throw new AppError(409, 'noPayrollParams');
    return { state: live, params: chosen.params, info: { scenarioName: null, paramsYear: chosen.year, raisePct: 0 } };
  }

  app.get('/api/excel/template', async (req, reply) => {
    requireAdmin(req);
    return sendXlsx(reply, 'personel-sablonu.xlsx', await buildTemplate());
  });

  app.post('/api/excel/import/preview', async (req) => {
    const actor = requireAdmin(req);
    if (!req.isMultipart()) throw new AppError(400, 'multipartRequired');
    const file = await req.file({ limits: { fileSize: IMPORT_BODY_LIMIT, files: 1 } });
    if (!file) throw new AppError(400, 'fileRequired');
    const okName = /\.xlsx$/i.test(file.filename ?? '');
    const buf = await file.toBuffer(); // sınır aşılırsa 413
    if (!okName || !hasZipMagic(buf)) throw new AppError(400, 'invalidFile');

    const { org, errors: parseErrors } = await parseWorkbook(buf);
    return withTx(ctx.db, async (c) => {
      await c.query(`delete from import_batches where status = 'preview' and created_at < now() - interval '24 hours'`);
      const live = await loadLive(c, key);
      const { summary, errors: mergeErrors } = mergeImport(live, org);
      const errors = sortErrors([...parseErrors, ...mergeErrors]);
      const payload = errors.length === 0 ? sealPayload(key, org) : null;
      const id = (await c.query<{ id: string }>(
        `insert into import_batches(created_by, status, summary, payload, base_version, errors) values ($1, 'preview', $2, $3, $4, $5) returning id`,
        [actor.id, JSON.stringify({ ...summary, errorCount: errors.length }), payload === null ? null : JSON.stringify(payload), live.version,
          errors.length === 0 ? null : JSON.stringify(errors.map(({ sheet, row, column, code, message }) => ({ sheet, row, column, code, message })))])).rows[0]!.id;
      await audit(c, { actorId: actor.id, action: 'excel.preview', resourceType: 'import_batch', resourceId: id, detail: summaryDetail(summary, errors.length) });
      return { batchId: id, summary: { ...summary, errorCount: errors.length }, errors: errors.slice(0, MAX_ERRORS) };
    });
  });

  app.post('/api/excel/import/:batchId/commit', async (req) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    emptyBody.parse(req.body);
    let out: { applied: object; version: number } | 'expired';
    try {
      out = await withTx(ctx.db, async (c) => {
        // Kilit sırası her yerde aynı: önce org_meta, sonra kayıt.
        const current = await lockOrg(c);
        const b = (await c.query<{ status: string; payload: StoredPayload | null; base_version: number | null; expired: boolean }>(
          `select status, payload, base_version, created_at < now() - interval '24 hours' as expired
             from import_batches where id = $1 for update`, [batchId])).rows[0];
        if (!b) throw notFound();
        if (b.status !== 'preview') throw new AppError(409, 'batchClosed');
        if (b.expired) {
          // Süresi dolan önizlemenin maaş içeren yükü hemen silinir; hata transaction'dan sonra döner (güncelleme kalsın).
          await c.query('update import_batches set payload = null where id = $1', [batchId]);
          return 'expired' as const;
        }
        if (!b.payload) throw new AppError(409, 'hasErrors');
        const org = openPayload(key, b.payload);
        const live = await loadLive(c, key);
        const { state, summary, errors } = mergeImport(live, org);
        // Önizlemeden sonra canlı değiştiyse (çakışmasa bile) onaylanan önizleme artık uygulanacak şeyle aynı değil:
        // hiçbir şey yazılmaz, yeniden önizleme gerekir. Güncel canlıya karşı birleştirme hataları da bilgi olarak döner.
        if (b.base_version !== current || errors.length > 0) {
          throw new AppError(409, 'stale', { baseVersion: b.base_version, version: current, errors: errors.slice(0, MAX_ERRORS) });
        }
        const n = await persistStateDiff(c, live, state, key);
        const version = n.inserted + n.updated + n.deleted > 0 ? await bumpVersion(c) : live.version;
        await c.query(`update import_batches set status = 'committed', payload = null, summary = $2 where id = $1`,
          [batchId, JSON.stringify({ ...summary, errorCount: 0 })]);
        await audit(c, { actorId: actor.id, action: 'excel.import', resourceType: 'import_batch', resourceId: batchId, detail: { ...summaryDetail(summary, 0), version } });
        return { applied: { add: summary.add, update: summary.update, unchanged: summary.unchanged, structure: summary.structure }, version };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError(409, 'duplicate');
      throw e;
    }
    if (out === 'expired') throw new AppError(409, 'batchExpired');
    return out;
  });

  app.post('/api/excel/import/:batchId/discard', async (req) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    emptyBody.parse(req.body);
    await withTx(ctx.db, async (c) => {
      const b = (await c.query<{ status: string }>('select status from import_batches where id = $1 for update', [batchId])).rows[0];
      if (!b) throw notFound();
      if (b.status !== 'preview') throw new AppError(409, 'batchClosed');
      await c.query(`update import_batches set status = 'discarded', payload = null, errors = null where id = $1`, [batchId]);
      await audit(c, { actorId: actor.id, action: 'excel.discard', resourceType: 'import_batch', resourceId: batchId });
    });
    return { batchId, status: 'discarded' };
  });

  /** Önizlemenin bütün hataları (ekrandaki 500 sınırı olmadan) Excel olarak; yalnız admin, denetlenir (yalnız sayı). */
  app.get('/api/excel/import/:batchId/errors', async (req, reply) => {
    const actor = requireAdmin(req);
    const { batchId } = batchParams.parse(req.params);
    const b = (await ctx.db.query<{ status: string; errors: ImportError[] | null; expired: boolean }>(
      `select status, errors, created_at < now() - interval '24 hours' as expired from import_batches where id = $1`, [batchId])).rows[0];
    if (!b) throw notFound();
    if (b.status !== 'preview') throw new AppError(409, 'batchClosed');
    if (b.expired) throw new AppError(409, 'batchExpired');
    if (!b.errors || b.errors.length === 0) throw new AppError(404, 'noErrors');
    const buf = await errorReportWorkbook(b.errors);
    await audit(ctx.db, { actorId: actor.id, action: 'excel.errorReport', resourceType: 'import_batch', resourceId: batchId, detail: { errorCount: b.errors.length } });
    return sendXlsx(reply, `hata-raporu-${today()}.xlsx`, buf);
  });

  app.get('/api/excel/staff', async (req, reply) => {
    const actor = requireAllDepartments(req);
    const q = staffQuery.parse(req.query);
    const src = await costSource(q.scenarioId);
    const costs = costPeople(src.state, src.params, src.info.raisePct);
    const date = today();
    const { buf, rows } = await staffWorkbook(src.state, costs, { ...src.info, date });
    await audit(ctx.db, { actorId: actor.id, action: 'excel.export', resourceType: 'excel', detail: { kind: 'staff', rows } });
    return sendXlsx(reply, `personel-${date}.xlsx`, buf);
  });

  app.get('/api/excel/allocation', async (req, reply) => {
    const actor = requireAllDepartments(req);
    const q = allocationQuery.parse(req.query);
    const src = await costSource(q.scenarioId);
    if (!q.hospitalId.every((id) => src.state.hospitals.some((h) => h.id === id))) throw notFound();
    const dept = q.departmentId === undefined ? null : src.state.departments.find((d) => d.id === q.departmentId);
    if (dept === undefined) throw notFound();
    const unit = q.unitId === undefined ? null : src.state.units.find((u) => u.id === q.unitId);
    if (unit === undefined || (unit && dept && unit.departmentId !== dept.id)) throw notFound();
    const filter = dept || unit ? { ...(dept ? { departmentId: dept.id } : {}), ...(unit ? { unitId: unit.id } : {}) } : undefined;
    const costs = costPeople(src.state, src.params, src.info.raisePct);
    const a = allocateMany(src.state, costs, q.hospitalId, filter);
    const date = today();
    const { buf, rows } = await allocationWorkbook(src.state, a, { ...src.info, date }, { departmentName: dept?.name ?? null, unitName: unit?.name ?? null });
    await audit(ctx.db, { actorId: actor.id, action: 'excel.export', resourceType: 'excel', detail: { kind: 'allocation', rows } });
    return sendXlsx(reply, `dagitim-${date}.xlsx`, buf);
  });
}
