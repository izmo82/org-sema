// Yedekleme ve geri yükleme: yetki, gidiş-dönüş (her tablo ve fotoğraf birebir), anahtar/bozuk dosya, birleşen denetim
// kaydı ve kullanıcılar, geri yükleme öncesi otomatik yedek. TEST_APP_ROLE=org_sema_rw ile en az yetkili rolde de çalışır.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { dumpAll } from '../server/src/backup/backup.ts';
import { openBackup, readBackupHeader } from '../server/src/backup/format.ts';
import type { Db } from '../server/src/db.ts';
import { LocalBlobStore } from '../server/src/storage/local.ts';
import { photoKey } from '../server/src/storage/blob.ts';
import { cleanupTestUsers, closeApp, createUser, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { auditRows, byName, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

let t: TestApp;
let db: Db;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

const png = (bg: string) => sharp({ create: { width: 64, height: 64, channels: 3, background: bg } }).png().toBuffer();

beforeAll(async () => {
  data = await tempDataDir();
  t = await makeApp({ config: { dataDir: data.dir } });
  db = t.db;
});
afterAll(async () => {
  await resetOrg(db);
  await cleanupTestUsers(db);
  await closeApp(t);
  await data.cleanup();
});
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await cleanupTestUsers(db); });

const get = (url: string, s: Session = admin) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });
const upload = (url: string, file: Buffer, s: Session = admin) => {
  const m = multipart('file', 'yedek.osyedek', 'application/octet-stream', file);
  return t.app.inject({ method: 'POST', url, headers: { ...s.headers, ...m.headers }, payload: m.payload });
};
const blobs = () => new LocalBlobStore(`${data.dir}/photos`, 'test');

async function setPhoto(personId: string, bg: string) {
  const m = multipart('file', 'f.png', 'image/png', await png(bg));
  const r = await t.app.inject({ method: 'PUT', url: `/api/people/${personId}/photo`, headers: { ...admin.headers, ...m.headers }, payload: m.payload });
  expect(r.statusCode).toBe(200);
}

/** Karşılaştırma için tüm tabloların JSON'u (denetim kaydı ve kullanıcılar ayrıca denetlenir). */
async function snapshot() {
  const p = await dumpAll(db, blobs());
  const { audit_log: _a, users: _u, ...rest } = p.tables;
  return { tables: Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.json])), photos: p.photos, users: p.tables.users!.json };
}

describe('yetki', () => {
  it('oturumsuz 401, user 403; CSRF olmadan yazma 403', async () => {
    for (const url of ['/api/backup/summary', '/api/backup/download', '/api/backup/pre-restore']) {
      expect((await t.app.inject({ method: 'GET', url })).statusCode, url).toBe(401);
      expect((await get(url, user)).statusCode, url).toBe(403);
    }
    for (const url of ['/api/backup/preview', '/api/backup/restore']) {
      expect((await upload(url, Buffer.from('x'), user)).statusCode, url).toBe(403);
      const m = multipart('file', 'y', 'application/octet-stream', Buffer.from('x'));
      const r = await t.app.inject({ method: 'POST', url, headers: { cookie: admin.cookie, origin: admin.headers.origin!, ...m.headers }, payload: m.payload });
      expect(r.statusCode, url).toBe(403);
    }
  });
});

describe('gidiş-dönüş', () => {
  it('yedek → veri bozulur → geri yükleme: her tablo, fotoğraf ve şifreli ücret birebir; denetim kaydı birleşir', async () => {
    const org = await getOrg(t.app, admin);
    const p1 = org.people[0]!;
    const p2 = org.people[1]!;
    await setPhoto(p1.id, '#336699');
    await setPhoto(p2.id, '#993366');
    const sc = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Yedek senaryosu', raisePct: 0, paramsYear: 2026 } });
    expect(sc.statusCode).toBe(201);

    const before = await snapshot();
    const auditBefore = (await db.query<{ id: number; action: string }>('select id, action from audit_log order by id')).rows;
    const dl = await get('/api/backup/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['cache-control']).toBe('no-store');
    expect(String(dl.headers['content-disposition'])).toMatch(/^attachment; filename="org-sema-yedek-\d{8}-\d{4}\.osyedek"$/);
    const file = dl.rawPayload;
    // Dosya şifreli: düz metin ad ya da fotoğraf baytı içermez.
    expect(file.includes(Buffer.from(p1.firstName))).toBe(false);

    const pv = await upload('/api/backup/preview', file);
    expect(pv.statusCode).toBe(200);
    expect(pv.json().counts.photos).toBe(2);
    expect(pv.json().counts.tables.people).toBe(org.people.length);

    // Veriyi boz: kişi sil, fotoğraf değiştir, yeni senaryo, hastane adı.
    await db.query('delete from efforts where person_id = $1', [p2.id]);
    await db.query('update people set manager_id = null where manager_id = $1', [p2.id]);
    await db.query('update departments set head_person_id = null where head_person_id = $1', [p2.id]);
    await db.query('update units set head_person_id = null where head_person_id = $1', [p2.id]);
    await db.query('delete from people where id = $1', [p2.id]);
    await setPhoto(p1.id, '#000000');
    await db.query(`update hospitals set name = 'Bozuk'`);
    await db.query(`update scenarios set name = 'Bozuk'`);
    expect((await snapshot()).tables).not.toEqual(before.tables);

    const rs = await upload('/api/backup/restore', file);
    expect(rs.statusCode, rs.body).toBe(200);
    const after = await snapshot();
    expect(after.tables).toEqual(before.tables);
    expect(after.photos).toEqual(before.photos);
    // Ücretler çözülebilir ve aynı (API üzerinden).
    const org2 = await getOrg(t.app, admin);
    expect(org2.people).toEqual(org.people.map((p) => ({ ...p, hasPhoto: p.id === p1.id || p.id === p2.id ? true : p.hasPhoto })));

    // Denetim: önceki kayıtların hepsi duruyor, geri yükleme kaydı eklendi.
    const auditAfter = (await db.query<{ id: number; action: string }>('select id, action from audit_log order by id')).rows;
    for (const a of auditBefore) expect(auditAfter).toContainEqual(a);
    const r = await auditRows(db, 'backup.restore');
    expect(r).toHaveLength(1);
    expect(r[0]!.actor_id).toBe(admin.userId);
    expect(JSON.stringify(r[0]!.detail)).not.toMatch(/pay|ücret/i);

    // Geri yükleme öncesi otomatik yedek: bozuk hâli içerir, indirilebilir.
    const sum = await get('/api/backup/summary');
    expect(sum.json().preRestore).not.toBeNull();
    const pre = await get('/api/backup/pre-restore');
    expect(pre.statusCode).toBe(200);
    const prePayload = openBackup(t.config.payEncKey, pre.rawPayload);
    expect(prePayload.tables.people!.count).toBe(org.people.length - 1);
    expect(readBackupHeader(pre.rawPayload).createdAt).toBe(prePayload.createdAt);
  });

  it('yedekteki fotoğrafı olmayan kişinin sonradan eklenen fotoğrafı silinir; dosyası olmayan işaret aynen kalır', async () => {
    const org = await getOrg(t.app, admin);
    const p = byName(org, org.people[2]!.firstName);
    const file = (await get('/api/backup/download')).rawPayload;
    await setPhoto(p.id, '#123456');
    expect(await blobs().get(photoKey(p.id))).not.toBeNull();
    expect((await upload('/api/backup/restore', file)).statusCode).toBe(200);
    expect(await blobs().get(photoKey(p.id))).toBeNull();
    expect((await db.query('select has_photo from people where id = $1', [p.id])).rows[0]!.has_photo).toBe(false);
  });

  it('boş veritabanına geri yükleme: aynı e-postalı yeni yönetici ve çakışan denetim kimlikleri kayıpsız birleşir', async () => {
    const backupAdmin = await createUser(db, { role: 'admin', email: `yonetici-${randomUUID().slice(0, 6)}@test.local` });
    await db.query(`insert into audit_log(actor_id, action, detail) values ($1, 'eski.kayit', '{}')`, [backupAdmin.id]);
    // Yedeğe giren kayıtlar: indirmeden önceki hâl (indirme kaydı yedekten sonra yazılır).
    const oldAudit = (await db.query<{ action: string; at: string }>(`select action, at::text from audit_log order by id`)).rows;
    const minId = (await db.query<{ m: number }>('select min(id)::int m from audit_log')).rows[0]!.m;
    const file = (await get('/api/backup/download')).rawPayload;

    // "Yeni kurulum": aynı e-postayla farklı kimlikte yönetici, denetim kaydı sıfırdan (aynı kimlik numaraları).
    await db.query('delete from audit_log');
    await db.query('delete from users where id = $1', [backupAdmin.id]);
    const fresh = await createUser(db, { role: 'admin', email: backupAdmin.email.toUpperCase() });
    await db.query(`insert into audit_log(id, action, detail) values ($1, 'yeni.kurulum', '{}')`, [minId]);

    const rs = await upload('/api/backup/restore', file);
    expect(rs.statusCode, rs.body).toBe(200);
    const users = (await db.query<{ id: string }>('select id from users where lower(email) = lower($1)', [backupAdmin.email])).rows;
    expect(users).toEqual([{ id: backupAdmin.id }]);
    expect(fresh.id).not.toBe(backupAdmin.id);
    const actions = (await db.query<{ action: string; at: string }>('select action, at::text from audit_log order by id')).rows;
    for (const a of oldAudit) expect(actions).toContainEqual(a);
    expect(actions.map((a) => a.action)).toContain('yeni.kurulum');
    // Dizi ilerletildi: yeni kayıt çakışmadan eklenir.
    await db.query(`insert into audit_log(action, detail) values ('sonra', '{}')`);
  });
});

describe('hatalı dosya', () => {
  it('bozuk dosya 400 backupInvalid; başka anahtarla alınmış yedek 400 backupKeyMismatch; hiçbir şey değişmez', async () => {
    const before = await snapshot();
    const bad = await upload('/api/backup/restore', Buffer.from('ORGSEMA-YEDEK\n{bozuk'));
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe('backupInvalid');

    const file = (await get('/api/backup/download')).rawPayload;
    const flipped = Buffer.from(file);
    flipped[flipped.length - 5]! ^= 0xff;
    expect((await upload('/api/backup/restore', flipped)).json().error).toBe('backupInvalid');

    // Ne bu sunucunun ne geliştirme ortamının anahtarı: açılamaz.
    const { sealBackup } = await import('../server/src/backup/format.ts');
    const foreign = sealBackup(Buffer.alloc(32, 9), openBackup(t.config.payEncKey, file));
    const r = await upload('/api/backup/restore', foreign);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('backupKeyMismatch');
    expect((await snapshot()).tables).toEqual(before.tables);
    expect(await auditRows(db, 'backup.restore')).toHaveLength(0);
  });

  it('geliştirme anahtarıyla alınmış yedek canlı anahtarlı sunucuya geri yüklenir: ücretler ve senaryo ücretleri aynı', async () => {
    const org = await getOrg(t.app, admin);
    const p0 = org.people[0]!;
    const sc = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Ücret senaryosu', raisePct: 0, paramsYear: 2026 } });
    const s = sc.json() as { id: string; revision: number };
    const op = await t.app.inject({ method: 'POST', url: `/api/scenarios/${s.id}/ops`, headers: admin.headers,
      payload: { body: { kind: 'setPay', personId: p0.id, payType: p0.payType, payAmount: p0.payAmount + 12345 }, revision: s.revision } });
    expect(op.statusCode, op.body).toBe(201);
    const scenarioBefore = (await t.app.inject({ method: 'GET', url: `/api/scenarios/${s.id}`, headers: { cookie: admin.cookie } })).json();
    expect(t.config.payEncKey.equals((await import('../server/src/config.ts')).DEV_ONLY_PAY_ENC_KEY)).toBe(true);
    const devFile = (await get('/api/backup/download')).rawPayload;

    const live = await makeApp({ db, config: { dataDir: data.dir, payEncKey: Buffer.alloc(32, 7) } });
    try {
      const a2 = await live.loginAs('admin');
      const send = (url: string) => {
        const m = multipart('file', 'y', 'application/octet-stream', devFile);
        return live.app.inject({ method: 'POST', url, headers: { ...a2.headers, ...m.headers }, payload: m.payload });
      };
      const pv = await send('/api/backup/preview');
      expect(pv.statusCode, pv.body).toBe(200);
      expect(pv.json().keyConverted).toBe(true);
      expect((await send('/api/backup/restore')).statusCode).toBe(200);
      // Canlı anahtarla okunur; değerler aynı.
      expect((await getOrg(live.app, a2)).people).toEqual(org.people);
      const scenarioAfter = (await live.app.inject({ method: 'GET', url: `/api/scenarios/${s.id}`, headers: { cookie: a2.cookie } })).json();
      expect(scenarioAfter.ops).toEqual(scenarioBefore.ops);
      // Geliştirme anahtarıyla artık çözülmez (gerçekten yeniden şifrelendi).
      expect((await getOrg(t.app, admin).catch(() => null))).toBeNull();
      const back = await dumpAll(db, blobs());
      expect(back.tables.people!.json).not.toBe(openBackup(t.config.payEncKey, devFile).tables.people!.json);
    } finally {
      await closeApp(live, { keepDb: true });
    }
  });

  it('5 MB üstü dosya kabul edilir (genel yükleme sınırı yedeğe uygulanmaz): bozuk içerik 400, 413 değil', async () => {
    const big = Buffer.alloc(8 * 1024 * 1024, 1);
    const r = await upload('/api/backup/preview', big);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('backupInvalid');
  });

  it('daha yeni sürümün yedeği 409 backupNewer', async () => {
    const file = (await get('/api/backup/download')).rawPayload;
    const p = openBackup(t.config.payEncKey, file);
    p.migrations.push('999_gelecek.sql');
    const { sealBackup } = await import('../server/src/backup/format.ts');
    const r = await upload('/api/backup/preview', sealBackup(t.config.payEncKey, p));
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('backupNewer');
  });
});
