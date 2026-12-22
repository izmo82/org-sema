// Tam yedek ve geri yükleme. Tablolar şemadan okunur (sonradan eklenen tablo ve sütunlar kendiliğinden yedeğe girer).
// Satırlar PostgreSQL'in kendi JSON'uyla taşınır: sayı, tarih, bytea (şifreli ücret) JS'e çevrilmeden aynen geri yazılır.
//
// Geri yükleme kuralları (hiçbir veri kaybolmasın):
// - İş tabloları yedektekiyle tamamen değiştirilir (tek transaction; herhangi bir hata hepsini geri alır).
// - `users`: yedekteki hesaplar kimliğe göre eklenir/güncellenir; yedekte olmayan güncel hesaplar kalır. Aynı e-posta ya da
//   Entra kimliği başka kimlikle varsa güncel kayıt yedektekine yer açmak için silinir (oturumu kapanır).
// - `audit_log`: birleşim. Denetim kaydı silinmez; yedekteki satırlar eklenir (kimliği dolu ve içeriği farklıysa yeni kimlikle).
// - `sessions`, `oidc_flows`, `schema_migrations` yedeğe girmez, dokunulmaz.
// - Uygulama rolünün yetkileri yeter (TRUNCATE ve setval gerekmez): silme DELETE, dizi ilerletme nextval ile.
import type pg from 'pg';
import { decryptBytes, decryptPay, encryptBytes, encryptPay } from '../crypto.ts';
import { withTx, type Db, type Queryable } from '../db.ts';
import { AppError } from '../errors.ts';
import { photoKey, type BlobStore } from '../storage/blob.ts';
import { detectImageType, PHOTO_CONTENT_TYPE } from '../storage/photo.ts';
import type { BackupPayload, BackupTable } from './format.ts';

/** Yedeğe hiç girmeyen tablolar: geçici oturum/giriş kayıtları ve migration kaydı. */
const SKIP = new Set(['sessions', 'oidc_flows', 'schema_migrations']);
/** Birleştirilen (silinmeyen) tablolar. */
const UPSERT = new Set(['users', 'org_meta']);
const APPEND_ONLY = 'audit_log';
/**
 * Yedekte yoksa silinmeyen tablolar (2026-12-15): tablodan önceki bir yedek geri yüklenince migration'ın yazdığı ve
 * yöneticinin doğruladığı çıkış hakları parametreleri kaybolmasın. Yedekte varsa diğer tablolar gibi değiştirilir.
 * Kalan izin günleri (leave_balances, migration 019) de aynı kuralla.
 */
const KEEP_IF_ABSENT = new Set(['exit_params', 'leave_balances', 'hospital_manual_split']);
/** Geri yükleme öncesi güncel verinin otomatik yedeği (depoda tek dosya; her geri yüklemede yenilenir). */
export const PRE_RESTORE_KEY = 'geri-yukleme-oncesi.osyedek';

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

interface TableInfo {
  name: string;
  /** Yazılabilir sütunlar (üretilmiş sütunlar hariç), sırasıyla. */
  columns: string[];
  pk: string[];
  /** GENERATED ALWAYS kimlik sütunu var mı (açık değer için OVERRIDING SYSTEM VALUE). */
  identityAlways: boolean;
  /** Sütun → bağlı dizi (serial/identity). */
  sequences: { column: string; seq: string }[];
}

async function tables(c: Queryable): Promise<TableInfo[]> {
  const names = (await c.query<{ t: string }>(
    `select tablename t from pg_tables where schemaname = 'public' order by 1`)).rows.map((r) => r.t).filter((t) => !SKIP.has(t));
  const out: TableInfo[] = [];
  for (const name of names) {
    const cols = (await c.query<{ n: string; idn: string }>(
      `select attname n, attidentity idn from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped
       and attgenerated = '' order by attnum`, [`public.${name}`])).rows;
    const pk = (await c.query<{ n: string }>(
      `select a.attname n from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
       where i.indrelid = $1::regclass and i.indisprimary order by array_position(i.indkey, a.attnum)`, [`public.${name}`])).rows.map((r) => r.n);
    const sequences: TableInfo['sequences'] = [];
    for (const col of cols) {
      const s = (await c.query<{ s: string | null }>('select pg_get_serial_sequence($1, $2) s', [`public.${name}`, col.n])).rows[0]!.s;
      if (s) sequences.push({ column: col.n, seq: s });
    }
    out.push({ name, columns: cols.map((x) => x.n), pk, identityAlways: cols.some((x) => x.idn === 'a'), sequences });
  }
  return out;
}

/** Ertelenemeyen yabancı anahtarlara göre sıra (başvurulan önce). Kendine başvuru ve ertelenebilir bağlar atlanır. */
async function insertOrder(c: Queryable, infos: TableInfo[]): Promise<TableInfo[]> {
  const deps = (await c.query<{ child: string; parent: string }>(
    `select conrelid::regclass::text child, confrelid::regclass::text parent from pg_constraint
     where contype = 'f' and not condeferrable and connamespace = 'public'::regnamespace and conrelid <> confrelid`)).rows;
  const byName = new Map(infos.map((t) => [t.name, t]));
  const done = new Set<string>();
  const out: TableInfo[] = [];
  const visit = (n: string, path: Set<string>) => {
    if (done.has(n) || !byName.has(n)) return;
    if (path.has(n)) throw new Error(`Yabancı anahtar döngüsü: ${n}`);
    path.add(n);
    for (const d of deps) if (d.child === n) visit(d.parent, path);
    path.delete(n);
    done.add(n);
    out.push(byName.get(n)!);
  };
  for (const t of infos) visit(t.name, new Set());
  return out;
}

async function appliedMigrations(c: Queryable): Promise<string[]> {
  const cols = (await c.query<{ n: string }>(
    `select column_name n from information_schema.columns where table_schema = 'public' and table_name = 'schema_migrations' order by ordinal_position`)).rows.map((r) => r.n);
  const col = cols.includes('name') ? 'name' : cols.includes('filename') ? 'filename' : cols[0]!;
  return (await c.query<{ m: string }>(`select ${q(col)}::text m from schema_migrations order by 1`)).rows.map((r) => r.m);
}

async function dumpTable(c: Queryable, t: TableInfo): Promise<BackupTable> {
  const order = (t.pk.length ? t.pk : t.columns).map((col) => `x.${q(col)}`).join(', ');
  const r = (await c.query<{ n: number; j: string }>(
    `select count(*)::int n, coalesce(json_agg(x order by ${order})::text, '[]') j
     from (select ${t.columns.map(q).join(', ')} from ${q(t.name)}) x`)).rows[0]!;
  return { columns: t.columns, count: r.n, json: r.j };
}

/** Tutarlı anlık görüntü: tüm tablolar tek REPEATABLE READ transaction'ında okunur; fotoğraflar depodan. */
export async function dumpAll(db: Db, blobs: BlobStore, now = new Date()): Promise<BackupPayload> {
  const c = await db.connect();
  let payload: BackupPayload;
  let photoIds: string[];
  try {
    await c.query('begin isolation level repeatable read read only');
    const infos = await tables(c);
    const out: Record<string, BackupTable> = {};
    for (const t of infos) out[t.name] = await dumpTable(c, t);
    const migrations = await appliedMigrations(c);
    photoIds = (await c.query<{ id: string }>('select id from people where has_photo order by id')).rows.map((r) => r.id);
    await c.query('commit');
    payload = { v: 1, createdAt: now.toISOString(), migrations, tables: out, photos: {}, missingPhotos: [] };
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
  for (const id of photoIds) {
    const b = await blobs.get(photoKey(id));
    if (b) payload.photos[id] = b.toString('base64');
    else payload.missingPhotos.push(id);
  }
  return payload;
}

export interface BackupCounts {
  tables: Record<string, number>;
  photos: number;
}

export const countsOf = (p: BackupPayload): BackupCounts => ({
  tables: Object.fromEntries(Object.entries(p.tables).map(([k, v]) => [k, v.count])),
  photos: Object.keys(p.photos).length,
});

/** Şu anki satır sayıları (yedek ekranındaki karşılaştırma için). */
export async function currentCounts(db: Db): Promise<BackupCounts> {
  const infos = await tables(db);
  const out: Record<string, number> = {};
  for (const t of infos) out[t.name] = (await db.query<{ n: number }>(`select count(*)::int n from ${q(t.name)}`)).rows[0]!.n;
  const photos = (await db.query<{ n: number }>('select count(*)::int n from people where has_photo')).rows[0]!.n;
  return { tables: out, photos };
}

/**
 * Yedek bu sunucuya geri yüklenebilir mi: yedekteki migration'ların hepsi burada uygulanmış olmalı (daha yeni sürümün
 * yedeği eski sunucuya yüklenmez) ve her tablo/sütun burada bulunmalı. Fotoğraflar geçerli WebP olmalı.
 */
export async function checkCompatible(db: Queryable, p: BackupPayload): Promise<void> {
  const here = new Set(await appliedMigrations(db));
  if (p.migrations.some((m) => !here.has(m))) throw new AppError(409, 'backupNewer');
  const infos = new Map((await tables(db)).map((t) => [t.name, t]));
  for (const [name, t] of Object.entries(p.tables)) {
    const info = infos.get(name);
    if (!info || t.columns.some((col) => !info.columns.includes(col))) throw new AppError(409, 'backupNewer');
  }
  if (!p.tables.people || !p.tables.org_meta) throw new AppError(400, 'backupInvalid');
  for (const b64 of Object.values(p.photos)) {
    if (detectImageType(Buffer.from(b64, 'base64')) !== 'webp') throw new AppError(400, 'backupInvalid');
  }
}

async function advanceSequences(c: Queryable, t: TableInfo): Promise<void> {
  for (const s of t.sequences) {
    const max = (await c.query<{ m: number | null }>(`select max(${q(s.column)})::bigint m from ${q(t.name)}`)).rows[0]!.m;
    if (max === null) continue;
    const cur = (await c.query<{ v: number; called: boolean }>(`select last_value v, is_called called from ${s.seq}`)).rows[0]!;
    const next = cur.called ? cur.v + 1 : cur.v;
    const need = max - next + 1;
    if (need > 0) await c.query('select count(nextval($1)) from generate_series(1, $2::bigint)', [s.seq, need]);
  }
}

function insertSql(t: TableInfo, cols: string[], tail = ''): string {
  const list = cols.map(q).join(', ');
  return `insert into ${q(t.name)} (${list}) ${t.identityAlways ? 'overriding system value ' : ''}`
    + `select ${list} from json_populate_recordset(null::${q(t.name)}, $1::json) ${tail}`;
}

async function restoreUsers(c: pg.PoolClient, t: TableInfo, b: BackupTable): Promise<void> {
  const cols = b.columns.filter((x) => t.columns.includes(x));
  // Aynı e-posta ya da Entra kimliği farklı kimlikle duruyorsa güncel kayıt yer açar (benzersizlik kuralları).
  await c.query(
    `delete from users u using json_populate_recordset(null::users, $1::json) b
     where u.id <> b.id and (lower(u.email) = lower(b.email) or (u.entra_oid is not null and u.entra_tid = b.entra_tid and u.entra_oid = b.entra_oid))`,
    [b.json]);
  const set = cols.filter((x) => !t.pk.includes(x)).map((x) => `${q(x)} = excluded.${q(x)}`).join(', ');
  await c.query(insertSql(t, cols, `on conflict (${t.pk.map(q).join(', ')}) do update set ${set}`), [b.json]);
}

async function restoreAudit(c: pg.PoolClient, t: TableInfo, b: BackupTable): Promise<void> {
  const cols = b.columns.filter((x) => t.columns.includes(x));
  const rest = cols.filter((x) => x !== 'id');
  await c.query(insertSql(t, cols, 'where not exists (select 1 from audit_log a where a.id = json_populate_recordset.id)'), [b.json]);
  await advanceSequences(c, t);
  // Aynı kimlikte farklı içerik (yedekten sonra açılmış başka veritabanı): yedekteki kayıt yeni kimlikle eklenir.
  const r = (x: string) => rest.map((col) => `${x}.${q(col)}`).join(', ');
  await c.query(
    `insert into audit_log (${rest.map(q).join(', ')})
     select ${r('b')} from json_populate_recordset(null::audit_log, $1::json) b join audit_log a on a.id = b.id
     where row(${r('a')}) is distinct from row(${r('b')}) order by b.id`, [b.json]);
}

export interface RestoreResult extends BackupCounts {}

/**
 * Yedekteki anahtarla şifreli alanları `from` anahtarından `to` anahtarına çevirir (ör. geliştirme ortamının yedeği canlıya):
 * `people.pay_amount_enc`, senaryo işlemlerindeki `payAmountEnc`, içe aktarma önizlemelerindeki `payload.enc`. Yalnız bu
 * belirteçler metin içinde değiştirilir; tablo JSON'unun geri kalanı bayt bayt aynı kalır. Değerler günlüğe yazılmaz.
 */
export function rekeyPayload(p: BackupPayload, from: Buffer, to: Buffer): { pays: number; ops: number; previews: number } {
  const n = { pays: 0, ops: 0, previews: 0 };
  if (from.equals(to)) return n;
  const bad = () => new AppError(400, 'backupInvalid');
  const edit = (table: string, re: RegExp, fn: (token: string) => string, count: (k: number) => void) => {
    const t = p.tables[table];
    if (!t) return;
    let k = 0;
    t.json = t.json.replace(re, (_m, pre: string, token: string, post: string) => {
      k += 1;
      try { return pre + fn(token) + post; } catch { throw bad(); }
    });
    count(k);
  };
  const payHex = (hex: string) => encryptPay(to, decryptPay(from, Buffer.from(hex, 'hex'))).toString('hex');
  const payB64 = (b64: string) => encryptPay(to, decryptPay(from, Buffer.from(b64, 'base64'))).toString('base64');
  const bytesB64 = (b64: string) => encryptBytes(to, decryptBytes(from, Buffer.from(b64, 'base64'))).toString('base64');
  edit('people', /("pay_amount_enc"\s*:\s*"\\\\x)([0-9a-f]+)(")/g, payHex, (k) => { n.pays = k; });
  edit('scenario_ops', /("payAmountEnc"\s*:\s*")([A-Za-z0-9+/=]+)(")/g, payB64, (k) => { n.ops = k; });
  for (const t of ['import_batches', 'budget_import_batches']) {
    edit(t, /("enc"\s*:\s*")([A-Za-z0-9+/=]+)(")/g, bytesB64, (k) => { n.previews += k; });
  }
  return n;
}

/**
 * Yedeği geri yükler (çağıran yetkiyi ve uyumluluğu denetlemiş olmalı). `actorId`: denetim kaydının sahibi; geri
 * yüklemede silindiyse kayıt sahipsiz yazılır.
 */
export async function restoreAll(db: Db, blobs: BlobStore, p: BackupPayload, actorId: string | null,
  audit: (c: Queryable, actor: string | null, counts: BackupCounts) => Promise<void>): Promise<RestoreResult> {
  const counts = countsOf(p);
  const previousPhotos = await withTx(db, async (c) => {
    await checkCompatible(c, p);
    // Eşzamanlı canlı yazmalar beklesin.
    await c.query('select version from org_meta where id = 1 for update');
    await c.query('set constraints all deferred');
    const before = (await c.query<{ id: string }>('select id from people where has_photo')).rows.map((r) => r.id);
    const infos = await insertOrder(c, await tables(c));
    const replaced = infos.filter((t) => !UPSERT.has(t.name) && t.name !== APPEND_ONLY && !(KEEP_IF_ABSENT.has(t.name) && !p.tables[t.name]));
    for (const t of [...replaced].reverse()) await c.query(`delete from ${q(t.name)}`);
    for (const t of infos) {
      const b = p.tables[t.name];
      if (!b) continue; // yedekte olmayan (sonradan eklenmiş) tablo: değiştirilenlerse boş kalır
      if (t.name === 'users') await restoreUsers(c, t, b);
      else if (t.name === APPEND_ONLY) await restoreAudit(c, t, b);
      else if (UPSERT.has(t.name)) {
        const cols = b.columns.filter((x) => t.columns.includes(x));
        const set = cols.filter((x) => !t.pk.includes(x)).map((x) => `${q(x)} = excluded.${q(x)}`).join(', ');
        await c.query(insertSql(t, cols, `on conflict (${t.pk.map(q).join(', ')}) do update set ${set}`), [b.json]);
      } else {
        await c.query(insertSql(t, b.columns), [b.json]);
      }
      await advanceSequences(c, t);
      const n = (await c.query<{ n: number }>(`select count(*)::int n from ${q(t.name)}`)).rows[0]!.n;
      const ok = UPSERT.has(t.name) || t.name === APPEND_ONLY ? n >= b.count : n === b.count;
      if (!ok) throw new Error(`Geri yükleme sayısı tutmadı: ${t.name}`);
    }
    await c.query('set constraints all immediate');
    // Fotoğraflar transaction açıkken yazılır: depo hatası veritabanını da geri alır.
    for (const [id, b64] of Object.entries(p.photos)) await blobs.put(photoKey(id), Buffer.from(b64, 'base64'), PHOTO_CONTENT_TYPE);
    const actor = actorId && (await c.query('select 1 from users where id = $1', [actorId])).rowCount ? actorId : null;
    await audit(c, actor, counts);
    return before;
  });
  // Yedekte fotoğrafı olmayan eski kişilerin dosyaları (geri yükleme öncesi yedekte duruyor).
  const keep = new Set(Object.keys(p.photos));
  for (const id of previousPhotos) if (!keep.has(id)) await blobs.delete(photoKey(id));
  return counts;
}
