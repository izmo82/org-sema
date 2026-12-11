// Yedekleme: tam yedek indirme, yedek dosyasını önizleme ve geri yükleme, geri yükleme öncesi otomatik yedeği indirme.
// Yalnız admin. Dosya içeriği ve tutarlar günlüğe yazılmaz; denetim kaydında yalnız sayılar var.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { audit } from '../audit.ts';
import { countsOf, currentCounts, dumpAll, checkCompatible, PRE_RESTORE_KEY, rekeyPayload, restoreAll } from '../backup/backup.ts';
import { BACKUP_CONTENT_TYPE, BACKUP_EXT, openBackupForServer, readBackupHeader, sealBackup } from '../backup/format.ts';
import { AppError, notFound } from '../errors.ts';
import { BACKUP_UPLOAD_LIMIT } from '../security.ts';
import { requireAdmin, type AppCtx } from './context.ts';

/** Dosya adı için Europe/Istanbul tarih-saati: 20261211-1430 (yalnız ASCII rakam ve tire). */
const stamp = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
};

function sendBackup(reply: FastifyReply, filename: string, buf: Buffer) {
  return reply
    .header('content-type', BACKUP_CONTENT_TYPE)
    .header('content-disposition', `attachment; filename="${filename}"`)
    .header('cache-control', 'no-store')
    .header('x-content-type-options', 'nosniff')
    .send(buf);
}

/** Yükleneni açar; başka (geliştirme) anahtarıyla alınmışsa şifreli alanlar bu sunucunun anahtarına çevrilir. */
async function openUpload(req: FastifyRequest, key: Buffer) {
  const { payload, sourceKey } = openBackupForServer(key, await readUpload(req));
  const keyConverted = !sourceKey.equals(key);
  if (keyConverted) rekeyPayload(payload, sourceKey, key);
  return { payload, keyConverted };
}

async function readUpload(req: FastifyRequest): Promise<Buffer> {
  if (!req.isMultipart()) throw new AppError(400, 'multipartRequired');
  const file = await req.file({ limits: { fileSize: BACKUP_UPLOAD_LIMIT, files: 1 } });
  if (!file) throw new AppError(400, 'fileRequired');
  return file.toBuffer(); // sınır aşılırsa 413
}

export async function backupRoutes(app: FastifyInstance, ctx: AppCtx): Promise<void> {
  const key = ctx.config.payEncKey;

  /** Ekran özeti: şu anki sayılar ve geri yükleme öncesi otomatik yedeğin tarihi. */
  app.get('/api/backup/summary', async (req) => {
    requireAdmin(req);
    const counts = await currentCounts(ctx.db);
    const pre = await ctx.blobs.get(PRE_RESTORE_KEY);
    let preRestore: { createdAt: string } | null = null;
    if (pre) {
      try { preRestore = { createdAt: readBackupHeader(pre).createdAt }; } catch { preRestore = null; }
    }
    return { counts, preRestore };
  });

  app.get('/api/backup/download', async (req, reply) => {
    const actor = requireAdmin(req);
    const payload = await dumpAll(ctx.db, ctx.blobs);
    const buf = sealBackup(key, payload);
    const c = countsOf(payload);
    await audit(ctx.db, { actorId: actor.id, action: 'backup.export', detail: { people: c.tables.people ?? 0, photos: c.photos, bytes: buf.length } });
    return sendBackup(reply, `org-sema-yedek-${stamp(new Date(payload.createdAt))}.${BACKUP_EXT}`, buf);
  });

  app.get('/api/backup/pre-restore', async (req, reply) => {
    requireAdmin(req);
    const buf = await ctx.blobs.get(PRE_RESTORE_KEY);
    if (!buf) throw notFound();
    let name = 'org-sema-geri-yukleme-oncesi';
    try { name = `${name}-${stamp(new Date(readBackupHeader(buf).createdAt))}`; } catch { /* başlık okunamadı: sade ad */ }
    return sendBackup(reply, `${name}.${BACKUP_EXT}`, buf);
  });

  /** Dosyayı açıp denetler, hiçbir şey yazmaz. */
  app.post('/api/backup/preview', async (req) => {
    requireAdmin(req);
    const { payload, keyConverted } = await openUpload(req, key);
    await checkCompatible(ctx.db, payload);
    return { createdAt: payload.createdAt, counts: countsOf(payload), missingPhotos: payload.missingPhotos.length, keyConverted };
  });

  app.post('/api/backup/restore', async (req) => {
    const actor = requireAdmin(req);
    const { payload, keyConverted } = await openUpload(req, key);
    await checkCompatible(ctx.db, payload);
    // Önce güncel verinin tam yedeği depoya: geri yükleme sonrası bile eski hâle dönülebilsin.
    const before = await dumpAll(ctx.db, ctx.blobs);
    await ctx.blobs.put(PRE_RESTORE_KEY, sealBackup(key, before), BACKUP_CONTENT_TYPE);
    const counts = await restoreAll(ctx.db, ctx.blobs, payload, actor.id, (c, actorId, n) =>
      audit(c, { actorId, action: 'backup.restore', detail: { backupCreatedAt: payload.createdAt, people: n.tables.people ?? 0, photos: n.photos, keyConverted } }));
    return { createdAt: payload.createdAt, counts };
  });
}
