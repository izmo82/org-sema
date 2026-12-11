// Yedek dosyası biçimi: düz başlık (sihirli satır + JSON satırı) ardından gzip'lenmiş JSON yükün AES-256-GCM ile şifresi.
// Anahtar uygulamanın ücret anahtarıdır (PAY_ENC_KEY): ücretler zaten bu anahtarla şifreli olduğundan yedek de yalnız aynı
// anahtarlı sunucuda açılır. GCM etiketi dosyanın bozulmadığını ve bu sunucu anahtarıyla üretildiğini doğrular.
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
import { DEV_ONLY_PAY_ENC_KEY } from '../config.ts';
import { decryptBytes, encryptBytes } from '../crypto.ts';
import { AppError } from '../errors.ts';

export const BACKUP_MAGIC = Buffer.from('ORGSEMA-YEDEK\n', 'latin1');
export const BACKUP_CONTENT_TYPE = 'application/octet-stream';
export const BACKUP_EXT = 'osyedek';
/** Açılmış yükün üst sınırı (sıkıştırma bombasına karşı). */
const MAX_PAYLOAD_BYTES = 1024 * 1024 * 1024;

export interface BackupHeader { v: 1; fp: string; createdAt: string }

export interface BackupTable {
  /** Yedeklenen sütunlar (tablo sırasıyla). */
  columns: string[];
  count: number;
  /** PostgreSQL `json_agg` çıktısı, olduğu gibi metin: sayı/tarih/bytea JS'e çevrilmeden saklanır (kayıpsız). */
  json: string;
}

export interface BackupPayload {
  v: 1;
  createdAt: string;
  /** Yedeğin alındığı şemadaki uygulanmış migration dosyaları. */
  migrations: string[];
  tables: Record<string, BackupTable>;
  /** Kişi kimliği → WebP baytları (base64). */
  photos: Record<string, string>;
  /** `has_photo` işaretli olup depoda dosyası bulunmayan kişiler (kaynakta da yoktu). */
  missingPhotos: string[];
}

const headerSchema = z.strictObject({ v: z.literal(1), fp: z.string().regex(/^[0-9a-f]{16}$/), createdAt: z.iso.datetime() });
const ident = z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/);
const payloadSchema = z.strictObject({
  v: z.literal(1),
  createdAt: z.iso.datetime(),
  migrations: z.array(z.string().max(200)).max(10_000),
  tables: z.record(ident, z.strictObject({ columns: z.array(ident).min(1), count: z.number().int().nonnegative(), json: z.string() })),
  photos: z.record(z.guid(), z.string()),
  missingPhotos: z.array(z.guid()),
});

const invalid = () => new AppError(400, 'backupInvalid');

/** Anahtarın kısa parmak izi (anahtarı açığa vermez): farklı anahtarla alınmış yedeği "bozuk"tan ayırmak için. */
export function keyFingerprint(key: Buffer): string {
  return createHash('sha256').update('org-sema-yedek-fp:').update(key).digest('hex').slice(0, 16);
}

export function sealBackup(key: Buffer, payload: BackupPayload): Buffer {
  const header: BackupHeader = { v: 1, fp: keyFingerprint(key), createdAt: payload.createdAt };
  const body = encryptBytes(key, gzipSync(Buffer.from(JSON.stringify(payload), 'utf8')));
  return Buffer.concat([BACKUP_MAGIC, Buffer.from(`${JSON.stringify(header)}\n`, 'utf8'), body]);
}

function split(buf: Buffer): { header: BackupHeader; body: Buffer } {
  if (buf.length < BACKUP_MAGIC.length + 2 || !buf.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)) throw invalid();
  const nl = buf.indexOf(0x0a, BACKUP_MAGIC.length);
  if (nl < 0 || nl - BACKUP_MAGIC.length > 1024) throw invalid();
  let raw: unknown;
  try {
    raw = JSON.parse(buf.toString('utf8', BACKUP_MAGIC.length, nl));
  } catch {
    throw invalid();
  }
  const h = headerSchema.safeParse(raw);
  if (!h.success) throw invalid();
  return { header: h.data, body: buf.subarray(nl + 1) };
}

/** Yalnız düz başlık (şifre çözülmez). */
export function readBackupHeader(buf: Buffer): BackupHeader {
  return split(buf).header;
}

/**
 * Geri yükleme için açar: yedek bu sunucunun anahtarıyla alınmışsa olduğu gibi; geliştirme ortamının (herkesçe bilinen) anahtarıyla
 * alınmışsa o anahtarla açar ve `sourceKey` olarak onu döndürür (çağıran ücretleri sunucu anahtarıyla yeniden şifreler). Başka
 * anahtar 400 backupKeyMismatch.
 */
export function openBackupForServer(serverKey: Buffer, buf: Buffer): { payload: BackupPayload; sourceKey: Buffer } {
  const { header } = split(buf);
  if (header.fp === keyFingerprint(serverKey)) return { payload: openBackup(serverKey, buf), sourceKey: serverKey };
  if (header.fp === keyFingerprint(DEV_ONLY_PAY_ENC_KEY)) return { payload: openBackup(DEV_ONLY_PAY_ENC_KEY, buf), sourceKey: DEV_ONLY_PAY_ENC_KEY };
  throw new AppError(400, 'backupKeyMismatch');
}

/** Dosyayı açar: biçim bozuksa 400 backupInvalid, başka anahtarla alınmışsa 400 backupKeyMismatch. */
export function openBackup(key: Buffer, buf: Buffer): BackupPayload {
  const { header, body } = split(buf);
  if (header.fp !== keyFingerprint(key)) throw new AppError(400, 'backupKeyMismatch');
  let json: string;
  try {
    json = gunzipSync(decryptBytes(key, body), { maxOutputLength: MAX_PAYLOAD_BYTES }).toString('utf8');
  } catch {
    throw invalid();
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw invalid();
  }
  const p = payloadSchema.safeParse(raw);
  if (!p.success) throw invalid();
  return p.data;
}
