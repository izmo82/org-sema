// KVKK saklama: ayrılan kişinin kişisel alanları, kurumun belirlediği süre (gün) geçince silinir. Varsayılan kapalı (null).
// Sicil no ve yapı bağları (departman, birim, yönetici, kadro hastanesi, efor) kalır: geçmiş maliyet ve şema bütünlüğü için.
import { z } from 'zod';
import { audit } from './audit.ts';
import { encryptPay } from './crypto.ts';
import { withTx, type Db, type Queryable } from './db.ts';
import { lockOrg } from './repo/org.ts';
import { getSetting } from './repo/params.ts';
import { photoKey, type BlobStore } from './storage/blob.ts';

export const retentionSchema = z.strictObject({ leaverPurgeDays: z.number().int().min(30).max(3650).nullable() });
export type Retention = z.infer<typeof retentionSchema>;
export const DEFAULT_RETENTION: Retention = { leaverPurgeDays: null };
export const PURGED_NAME = 'Silinmiş';
export const PURGE_INTERVAL_MS = 24 * 3600 * 1000;

export async function getRetention(q: Queryable): Promise<Retention> {
  const v = await getSetting<unknown>(q, 'retention');
  const p = retentionSchema.safeParse(v);
  return p.success ? p.data : DEFAULT_RETENTION;
}

/**
 * `max(left_at, left_recorded_at) + gün < bugün` olan (çok eski ayrılış tarihi girilse de süre kayıt gününden önce
 * dolmaz; eski satırlarda left_recorded_at null → left_at), henüz silinmemiş ayrılanlar: ad 'Silinmiş', soyad/unvan boş, özel durum null, fotoğraf (depodan da)
 * silinir, ücret şifreli sıfır olur, `purged_at` işaretlenir. Tek transaction; fotoğraf silinemezse hiçbir şey yazılmaz
 * (ertesi gün yeniden denenir). Silinen kişi sayısını döner; sayı > 0 ise `privacy.retention` denetimi (aktör yok).
 */
export async function purgeLeavers(db: Db, now: Date, deps: { payKey: Buffer; blobs: BlobStore }): Promise<number> {
  const { leaverPurgeDays: days } = await getRetention(db);
  if (days === null) return 0;
  const today = now.toISOString().slice(0, 10);
  return withTx(db, async (c) => {
    await lockOrg(c); // canlı düzeltmelerle sıralanır (eski görüntüyle ad geri yazılmasın)
    const { rows } = await c.query<{ id: string; has_photo: boolean }>(
      `select id, has_photo from people
        where not active and purged_at is null and left_at is not null
          and greatest(left_at, coalesce(left_recorded_at, left_at)) + $1::int < $2::date
        order by id for update`, [days, today]);
    for (const r of rows) {
      if (r.has_photo) await deps.blobs.delete(photoKey(r.id));
      await c.query(
        `update people set first_name = $2, last_name = '', title = '', special_case = null, has_photo = false,
           pay_amount_enc = $3, purged_at = $4 where id = $1`,
        [r.id, PURGED_NAME, encryptPay(deps.payKey, 0), now]);
    }
    if (rows.length > 0) {
      await audit(c, { actorId: null, action: 'privacy.retention', resourceType: 'person', detail: { count: rows.length, leaverPurgeDays: days } });
    }
    return rows.length;
  });
}
