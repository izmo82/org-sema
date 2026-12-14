// Excel uçları: şablon, önizleme → onay/vazgeç, personel ve dağıtım dışa aktarma.
import type { OrgState } from '@os/domain';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, byName, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';
import { buildBook, personRow, readBook, sheetRows, type BookSpec } from './helpers/xlsx.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); await data.cleanup(); });
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

const version = async () => Number((await db.query('select version from org_meta')).rows[0].version);

function upload(buf: Buffer, o: { s?: Session; filename?: string; contentType?: string } = {}) {
  const m = multipart('file', o.filename ?? 'personel.xlsx', o.contentType ?? XLSX, buf);
  return t.app.inject({ method: 'POST', url: '/api/excel/import/preview', headers: { ...(o.s ?? admin).headers, ...m.headers }, payload: m.payload });
}
const post = (url: string, s: Session = admin) => t.app.inject({ method: 'POST', url, headers: s.headers });
const get = (url: string, s: Session = user) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });

/** Küçük tohuma (GM, Bilgi Teknolojileri / Altyapı ve Sistemler, İnsan Kaynakları / Özlük ve Bordro) uyan dosya. */
function okSpec(): BookSpec {
  return {
    Hastaneler: [['GM', 'Genel Müdürlük', 'Evet', 0], ['MRK', 'Merkez Hastanesi', 'Hayır', 1]],
    Departmanlar: [],
    Birimler: [['Bilgi Teknolojileri', 'Kullanıcı Destek', 'Yardım masası', null]],
    Personel: [
      personRow({ no: 'X1001', first: 'Şükrü Çağlar', last: 'Işık', dept: 'Bilgi Teknolojileri', unit: 'Kullanıcı Destek', hospital: 'GM', manager: 'S000101', amount: '45.000,00' }),
      personRow({ no: 'X1002', first: 'Gülşen', last: 'Öztürk', dept: 'Bilgi Teknolojileri', unit: 'Kullanıcı Destek', hospital: 'GM', manager: 'X1001', amount: 38000, sgk: 'Evet' }),
    ],
    Efor: [['X1002', 'GM', 60], ['X1002', 'MRK', '40']],
  };
}

async function previewOk(spec: BookSpec = okSpec()) {
  const r = await upload(await buildBook(spec));
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as { batchId: string; summary: { add: number; update: number; unchanged: number; missingFromFile: string[]; reactivated: string[] }; errors: unknown[] };
}

describe('GET /api/excel/template', () => {
  it('admin indirir: xlsx, ek dosya adı, no-store; user 403', async () => {
    const r = await get('/api/excel/template', admin);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe(XLSX);
    expect(r.headers['content-disposition']).toBe('attachment; filename="personel-sablonu.xlsx"');
    expect(r.headers['cache-control']).toBe('no-store');
    const wb = await readBook(r.rawPayload);
    expect(wb.worksheets.map((w) => w.name)).toContain('Açıklama');
    expect((await get('/api/excel/template', user)).statusCode).toBe(403);
  });

  it('Personel başlığında 14. hücre "ARGE %" (isteğe bağlı sütun); şablon hatasız içe aktarılır', async () => {
    const r = await get('/api/excel/template', admin);
    const wb = await readBook(r.rawPayload);
    const head = sheetRows(wb, 'Personel')[0]!;
    expect(head).toHaveLength(14);
    expect(head[13]).toBe('ARGE %');
    const help = sheetRows(wb, 'Açıklama').flat().filter((x) => typeof x === 'string').join('\n');
    expect(help).toContain('ARGE %');
  });
});

describe('POST /api/excel/import/preview', () => {
  it('user 403; oturumsuz 401', async () => {
    const buf = await buildBook(okSpec());
    expect((await upload(buf, { s: user })).statusCode).toBe(403);
    const m = multipart('file', 'a.xlsx', XLSX, buf);
    const r = await t.app.inject({ method: 'POST', url: '/api/excel/import/preview', headers: { origin: admin.headers.origin!, ...m.headers }, payload: m.payload });
    expect(r.statusCode).toBe(401);
  });

  it('6 MB dosya 413; .xls uzantısı 400; zip olmayan .xlsx 400; multipart değil 400', async () => {
    const big = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(6 * 1024 * 1024, 1)]);
    expect((await upload(big)).statusCode).toBe(413);
    const ok = await buildBook(okSpec());
    const xls = await upload(ok, { filename: 'personel.xls', contentType: 'application/vnd.ms-excel' });
    expect(xls.statusCode).toBe(400);
    expect(xls.json()).toEqual({ error: 'invalidFile' });
    const csv = await upload(Buffer.from('Sicil No;Ad\nS1;Ali\n'), { filename: 'personel.xlsx' });
    expect(csv.statusCode).toBe(400);
    expect(csv.json()).toEqual({ error: 'invalidFile' });
    const json = await t.app.inject({ method: 'POST', url: '/api/excel/import/preview', headers: admin.headers, payload: {} });
    expect(json.statusCode).toBe(400);
    expect(await db.query('select 1 from import_batches')).toHaveProperty('rowCount', 0);
  });

  it('geçerli dosya: özet sayıları, hata yok; payload şifreli (ad ve tutar düz metin değil); canlı değişmez', async () => {
    const v0 = await version();
    const p = await previewOk();
    expect(p.errors).toEqual([]);
    expect(p.summary).toMatchObject({ add: 2, update: 0, missingFromFile: expect.arrayContaining(['S000101', 'S000108']), reactivated: [] });
    expect(p.summary.missingFromFile).toHaveLength(8);
    const row = (await db.query('select status, created_by, payload, summary from import_batches where id = $1', [p.batchId])).rows[0];
    expect(row.status).toBe('preview');
    expect(row.created_by).toBe(admin.userId);
    const raw = JSON.stringify(row.payload);
    expect(raw).not.toContain('4500000');
    expect(raw).not.toContain('3800000');
    expect(raw).not.toContain('Gülşen');
    expect(row.payload).toHaveProperty('enc');
    expect(await version()).toBe(v0);
    expect(await auditRows(db, 'excel.preview')).toHaveLength(1);
  });

  it('hatalı dosya: satır/sütun hataları döner; maaş değeri yanıtta yok', async () => {
    const spec = okSpec();
    spec.Personel!.push(personRow({ no: 'X1001', dept: 'Bilgi Teknolojileri', unit: 'Yok Birim', hospital: 'GM', amount: '77.777,77' }));
    spec.Efor = [['X1002', 'GM', 60], ['X1002', 'MRK', '39,5']];
    const p = await previewOk(spec);
    expect(p.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheet: 'Personel', row: 4, column: 'Sicil No', code: 'duplicate' }),
      expect.objectContaining({ sheet: 'Efor', row: 2, column: 'Yüzde', code: 'effortSum' }),
    ]));
    expect(JSON.stringify(p)).not.toContain('777');
    const row = (await db.query('select payload from import_batches where id = $1', [p.batchId])).rows[0];
    expect(row.payload).toBeNull();
    const c = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(c.statusCode).toBe(409);
    expect(c.json()).toEqual({ error: 'hasErrors' });
  });

  it('24 saatten eski önizlemeler her önizlemede silinir', async () => {
    const old = (await db.query(`insert into import_batches(created_by, created_at, status, payload) values ($1, now() - interval '25 hours', 'preview', '{"enc":"x"}') returning id`, [admin.userId])).rows[0].id;
    const fresh = (await db.query(`insert into import_batches(created_by, created_at, status, payload) values ($1, now() - interval '1 hours', 'preview', '{"enc":"x"}') returning id`, [admin.userId])).rows[0].id;
    await previewOk();
    const ids = (await db.query('select id from import_batches')).rows.map((r) => r.id);
    expect(ids).not.toContain(old);
    expect(ids).toContain(fresh);
  });
});

describe('POST /api/excel/import/:batchId/commit', () => {
  it('uygular: payload null, sürüm + 1, /api/org yeni kişileri içerir, denetimde yalnız sayılar', async () => {
    const v0 = await version();
    const p = await previewOk();
    const c = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json()).toMatchObject({ applied: { add: 2, update: 0, unchanged: 0 }, version: v0 + 1 });
    const row = (await db.query('select status, payload from import_batches where id = $1', [p.batchId])).rows[0];
    expect(row).toEqual({ status: 'committed', payload: null });
    const org = await getOrg(t.app, user);
    const a = org.people.find((x) => x.employeeNo === 'X1001')!;
    const b = org.people.find((x) => x.employeeNo === 'X1002')!;
    const mrk = org.hospitals.find((h) => h.code === 'MRK')!;
    const gm = org.hospitals.find((h) => h.code === 'GM')!;
    expect(a).toMatchObject({ firstName: 'Şükrü Çağlar', lastName: 'Işık', payAmount: 4_500_000, active: true });
    expect(byName(org, 'Şükrü Çağlar').id).toBe(a.id);
    expect(a.managerId).toBe(org.people.find((x) => x.employeeNo === 'S000101')!.id);
    expect(b).toMatchObject({ managerId: a.id, payAmount: 3_800_000, sgkIncentive: true });
    expect(b.effort).toEqual([{ hospitalId: gm.id, bp: 6000 }, { hospitalId: mrk.id, bp: 4000 }]);
    expect(org.units.some((u) => u.name === 'Kullanıcı Destek')).toBe(true);
    expect(org.people.filter((x) => x.active)).toHaveLength(10); // tohumdaki 8 kişi silinmedi
    const au = await auditRows(db, 'excel.import');
    expect(au).toHaveLength(1);
    expect(au[0]!.resource_id).toBe(p.batchId);
    const detail = JSON.stringify(au[0]!.detail);
    expect(detail).not.toMatch(/4500000|3800000|payAmount|Şükrü/);
    expect(au[0]!.detail).toMatchObject({ people: { add: 2, update: 0, unchanged: 0 }, missingFromFile: 8 });
    // İkinci onay: kapalı.
    const again = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'batchClosed' });
  });

  it('ikinci içe aktarma sicille günceller, dosyada olmayanı silmez ama missingFromFile listeler', async () => {
    await post(`/api/excel/import/${(await previewOk()).batchId}/commit`);
    const spec = okSpec();
    spec.Personel = [personRow({ no: 'X1001', first: 'Şükrü Çağlar', last: 'Işık', title: 'Kıdemli Uzman', dept: 'Bilgi Teknolojileri', unit: 'Kullanıcı Destek', hospital: 'GM', manager: 'S000101', amount: '47.000' })];
    spec.Efor = [];
    const p = await previewOk(spec);
    expect(p.errors).toEqual([]);
    expect(p.summary).toMatchObject({ add: 0, update: 1, unchanged: 0 });
    expect(p.summary.missingFromFile).toContain('X1002');
    expect(p.summary.missingFromFile).toHaveLength(9);
    const c = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(c.statusCode, c.body).toBe(200);
    const org = await getOrg(t.app, user);
    expect(org.people.find((x) => x.employeeNo === 'X1001')).toMatchObject({ title: 'Kıdemli Uzman', payAmount: 4_700_000 });
    expect(org.people.find((x) => x.employeeNo === 'X1002')).toMatchObject({ active: true });
    expect(org.people.filter((x) => x.active)).toHaveLength(10);
  });

  it('yeniden içe aktarma: Efor sayfası olmayan dosya özel 3 hastaneli eforu korur; kadro değişip efor varsayılansa yeni hastaneye %100; önizleme değişen alanları listeler', async () => {
    const spec = okSpec();
    spec.Hastaneler!.push(['KZY', 'Kuzey Tıp Merkezi', 'Hayır', 2]);
    spec.Efor = [['X1002', 'GM', 50], ['X1002', 'MRK', 30], ['X1002', 'KZY', 20]];
    expect((await post(`/api/excel/import/${(await previewOk(spec)).batchId}/commit`)).statusCode).toBe(200);
    const before = await getOrg(t.app, admin);
    const x2before = before.people.find((x) => x.employeeNo === 'X1002')!;
    expect(x2before.effort).toHaveLength(3);

    // Yalnız Personel: X1001 kadro GM → MRK (efor varsayılan) + görev + tutar; X1002 aynen.
    const again = okSpec();
    again.Personel![0] = personRow({ no: 'X1001', first: 'Şükrü Çağlar', last: 'Işık', title: 'Kıdemli Uzman', dept: 'Bilgi Teknolojileri', unit: 'Kullanıcı Destek', hospital: 'MRK', manager: 'S000101', amount: '46.000,00' });
    again.omit = ['Efor'];
    const p = await previewOk(again);
    expect(p.errors).toEqual([]);
    expect(p.summary).toMatchObject({ add: 0, update: 1, unchanged: 1 });
    expect((p.summary as unknown as { changes: unknown }).changes).toEqual([
      { employeeNo: 'X1001', fields: ['Görev', 'Kadro Hastanesi Kodu', 'Tutar', 'Efor'] },
    ]);
    expect(JSON.stringify(p)).not.toMatch(/4600000|46\.000|4500000/);
    expect((await post(`/api/excel/import/${p.batchId}/commit`)).statusCode).toBe(200);
    const after = await getOrg(t.app, admin);
    const mrk = after.hospitals.find((h) => h.code === 'MRK')!;
    expect(after.people.find((x) => x.employeeNo === 'X1002')!.effort).toEqual(x2before.effort);
    expect(after.people.find((x) => x.employeeNo === 'X1001')).toMatchObject({ payrollHospitalId: mrk.id, effort: [{ hospitalId: mrk.id, bp: 10000 }] });
    const au = await auditRows(db, 'excel.import');
    expect(JSON.stringify(au.at(-1)!.detail)).not.toMatch(/X1001|Tutar/); // denetimde yalnız sayılar
  });

  it('ayrılmış kişinin sicili: yeniden işe alım (reactivated), kayıt aynı kimlikle etkinleşir', async () => {
    const before = await getOrg(t.app, admin);
    const leaver = before.people.find((x) => x.employeeNo === 'S000108')!;
    const l = await t.app.inject({ method: 'POST', url: `/api/people/${leaver.id}/leave`, headers: admin.headers, payload: { leftAt: '2026-11-30' } });
    expect(l.statusCode).toBe(200);
    const spec = okSpec();
    spec.Personel!.push(personRow({ no: 'S000108', first: leaver.firstName, last: leaver.lastName, dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.12.2026' }));
    const p = await previewOk(spec);
    expect(p.errors).toEqual([]);
    expect(p.summary.reactivated).toEqual(['S000108']);
    expect(p.summary).toMatchObject({ add: 2, update: 1 });
    expect((await post(`/api/excel/import/${p.batchId}/commit`)).statusCode).toBe(200);
    const org = await getOrg(t.app, admin);
    expect(org.people.find((x) => x.employeeNo === 'S000108')).toMatchObject({ id: leaver.id, active: true, startDate: '2026-12-01' });
    expect((await db.query('select left_at from people where id = $1', [leaver.id])).rows[0].left_at).toBeNull();
  });

  it('kişisel alanları silinmiş (purged) eski çalışan yeniden işe alınınca purged_at temizlenir (sonraki ayrılışta yine silinebilsin)', async () => {
    const before = await getOrg(t.app, admin);
    const leaver = before.people.find((x) => x.employeeNo === 'S000108')!;
    // Final fix wave F-A3: ayrılış işe başlamadan (seed: 2025-12-24) önce olamaz; eski '2020-01-31' artık 400 döner ve kişi
    // pasifleşmezdi. Yeniden işe alım kuralını sınamak için işe başlamadan sonraki bir gün kullanılır (davranış aynı).
    const l = await t.app.inject({ method: 'POST', url: `/api/people/${leaver.id}/leave`, headers: admin.headers, payload: { leftAt: '2026-01-31' } });
    expect(l.statusCode).toBe(200);
    await db.query(`update people set first_name = 'Silindi', last_name = '', purged_at = now() where id = $1`, [leaver.id]);
    const spec = okSpec();
    spec.Personel!.push(personRow({ no: 'S000108', first: 'Yeniden', last: 'Gelen', dept: 'Bilgi Teknolojileri', hospital: 'GM', start: '01.12.2026' }));
    const p = await previewOk(spec);
    expect(p.summary.reactivated).toEqual(['S000108']);
    expect((await post(`/api/excel/import/${p.batchId}/commit`)).statusCode).toBe(200);
    const row = (await db.query('select first_name, active, left_at, purged_at from people where id = $1', [leaver.id])).rows[0];
    expect(row).toEqual({ first_name: 'Yeniden', active: true, left_at: null, purged_at: null });
  });

  it('önizlemeden sonra canlı değişip birleştirme geçersizleşirse 409 stale + hatalar; hiçbir şey yazılmaz', async () => {
    const p = await previewOk();
    const org = await getOrg(t.app, admin);
    const mgr = org.people.find((x) => x.employeeNo === 'S000101')!;
    const l = await t.app.inject({ method: 'POST', url: `/api/people/${mgr.id}/leave`, headers: admin.headers, payload: { leftAt: '2026-11-30' } });
    expect(l.statusCode).toBe(200);
    const v = await version();
    const c = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(c.statusCode).toBe(409);
    const body = c.json() as { error: string; errors: unknown[] };
    expect(body.error).toBe('stale');
    expect(body.errors).toContainEqual(expect.objectContaining({ sheet: 'Personel', row: 2, column: 'Yönetici Sicil No', code: 'unknownRef' }));
    expect(await version()).toBe(v);
    expect((await getOrg(t.app, admin)).people.some((x) => x.employeeNo === 'X1001')).toBe(false);
    expect((await db.query('select status from import_batches where id = $1', [p.batchId])).rows[0].status).toBe('preview');
  });

  it('önizlemeden sonra çakışmayan bir canlı düzeltme (dosya dışı kişi) ya da onaylanan ücret değişikliği: 409 stale; canlı ve payload değişmez', async () => {
    const payloadOf = async (id: string) => (await db.query('select status, payload from import_batches where id = $1', [id])).rows[0];
    // 1) Dosyada olmayan kişinin unvanı değişir.
    const p1 = await previewOk();
    const before1 = await payloadOf(p1.batchId);
    const org = await getOrg(t.app, admin);
    const other = org.people.find((x) => x.employeeNo === 'S000105')!;
    expect((await t.app.inject({ method: 'PATCH', url: `/api/people/${other.id}`, headers: admin.headers, payload: { title: 'Başka Unvan' } })).statusCode).toBe(200);
    const liveBefore = await getOrg(t.app, admin);
    const c1 = await post(`/api/excel/import/${p1.batchId}/commit`);
    expect(c1.statusCode).toBe(409);
    expect(c1.json()).toMatchObject({ error: 'stale', baseVersion: liveBefore.version - 1, version: liveBefore.version });
    expect(await getOrg(t.app, admin)).toEqual(liveBefore);
    expect(await payloadOf(p1.batchId)).toEqual(before1);
    expect(await auditRows(db, 'excel.import')).toHaveLength(0);

    // 2) Senaryo onayıyla bir kişinin ücreti değişir (dosyadaki kişileri etkilemese de).
    const p2 = await previewOk();
    const s = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Ücret', raisePct: 0, paramsYear: 2026 } });
    const sid = s.json().id as string;
    const mgr = liveBefore.people.find((x) => x.employeeNo === 'S000101')!;
    const op = await t.app.inject({ method: 'POST', url: `/api/scenarios/${sid}/ops`, headers: admin.headers, payload: { body: { kind: 'setPay', personId: mgr.id, payType: 'net', payAmount: 9_000_000 }, revision: 0 } });
    expect(op.statusCode).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: `/api/scenarios/${sid}/approve`, headers: admin.headers, payload: { revision: 1 } })).statusCode).toBe(200);
    const live2 = await getOrg(t.app, admin);
    const c2 = await post(`/api/excel/import/${p2.batchId}/commit`);
    expect(c2.statusCode).toBe(409);
    expect(c2.json()).toMatchObject({ error: 'stale' });
    expect(JSON.stringify(c2.json())).not.toContain('9000000');
    expect(await getOrg(t.app, admin)).toEqual(live2);
    expect((await payloadOf(p2.batchId)).payload).not.toBeNull();
  });

  it('24 saatten eski önizleme: onay 409 batchExpired, payload null; canlı değişmez; tekrar denemede yine batchExpired', async () => {
    const p = await previewOk();
    await db.query(`update import_batches set created_at = now() - interval '25 hours' where id = $1`, [p.batchId]);
    const v = await version();
    const c = await post(`/api/excel/import/${p.batchId}/commit`);
    expect(c.statusCode).toBe(409);
    expect(c.json()).toEqual({ error: 'batchExpired' });
    expect((await db.query('select payload from import_batches where id = $1', [p.batchId])).rows[0].payload).toBeNull();
    expect(await version()).toBe(v);
    expect((await getOrg(t.app, admin)).people.some((x) => x.employeeNo === 'X1001')).toBe(false);
    expect((await post(`/api/excel/import/${p.batchId}/commit`)).json()).toEqual({ error: 'batchExpired' });
  });

  it('bilinmeyen batch 404; biçimsiz kimlik 400', async () => {
    expect((await post('/api/excel/import/7c1d2e3f-0000-4000-8000-000000000999/commit')).statusCode).toBe(404);
    expect((await post('/api/excel/import/abc/commit')).statusCode).toBe(400);
  });
});

describe('POST /api/excel/import/:batchId/discard', () => {
  it('payload null, durum discarded, denetim; sonra onay 409', async () => {
    const p = await previewOk();
    const d = await post(`/api/excel/import/${p.batchId}/discard`);
    expect(d.statusCode).toBe(200);
    expect((await db.query('select status, payload from import_batches where id = $1', [p.batchId])).rows[0]).toEqual({ status: 'discarded', payload: null });
    expect(await auditRows(db, 'excel.discard')).toHaveLength(1);
    expect((await post(`/api/excel/import/${p.batchId}/commit`)).statusCode).toBe(409);
    expect((await post(`/api/excel/import/${p.batchId}/discard`, user)).statusCode).toBe(403);
  });
});

describe('GET /api/excel/staff', () => {
  it('user indirir; "=" ile başlayan ad kaçışlı; dosya adı ASCII; denetimde tür + satır sayısı (maaş yok)', async () => {
    const org = await getOrg(t.app, admin);
    const target = org.people.find((x) => x.employeeNo === 'S000103')!;
    const pr = await t.app.inject({ method: 'PATCH', url: `/api/people/${target.id}`, headers: admin.headers, payload: { firstName: '=HYPERLINK("http://kötü","tık")' } });
    expect(pr.statusCode).toBe(200);
    const r = await get('/api/excel/staff');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe(XLSX);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="personel-\d{4}-\d{2}-\d{2}\.xlsx"$/);
    expect(r.headers['cache-control']).toBe('no-store');
    const wb = await readBook(r.rawPayload);
    const rows = sheetRows(wb, 'Personel');
    const header = rows[0]!;
    expect(header).toEqual(expect.arrayContaining(['Sicil No', 'Ad', 'Soyad', 'Birim', 'Kadro Hastanesi', 'Ücret Tipi', 'Yıllık maliyet (12 ay)']));
    const ad = header.indexOf('Ad');
    const no = header.indexOf('Sicil No');
    const row = rows.find((x) => x[no] === 'S000103')!;
    expect(row[ad]).toBe(`'=HYPERLINK("http://kötü","tık")`);
    // Hiçbir metin hücresi formül değil.
    for (const ws of wb.worksheets) ws.eachRow((rw) => rw.eachCell((c) => expect(typeof c.value === 'object' && c.value !== null && 'formula' in c.value).toBe(false)));
    const dataRows = rows.slice(1).filter((x) => typeof x[no] === 'string' && /^S\d+$/.test(x[no] as string));
    expect(dataRows).toHaveLength(8);
    const au = await auditRows(db, 'excel.export');
    expect(au).toHaveLength(1);
    expect(au[0]!.detail).toEqual({ kind: 'staff', rows: 8 });
  });

  it('ARGE % sütunu var; dışa aktarılan değerler yeniden içe aktarılınca rdBp aynı (gidiş-dönüş)', async () => {
    const org = await getOrg(t.app, admin);
    const a = org.people.find((x) => x.employeeNo === 'S000103')!;
    const b = org.people.find((x) => x.employeeNo === 'S000104')!;
    for (const [p, rdBp] of [[a, 4000], [b, 1250]] as const) {
      // Kural A (kullanıcı 2026-12-10, Task 2b): ARGE eforla birlikte yazılır (kadro %60 + ARGE %40; %87,5 + %12,5)
      const effort = [{ hospitalId: p.effort[0]!.hospitalId, bp: 10000 - rdBp }];
      const pr = await t.app.inject({ method: 'PATCH', url: `/api/people/${p.id}`, headers: admin.headers, payload: { rdBp, effort } });
      expect(pr.statusCode, pr.body).toBe(200);
    }
    const r = await get('/api/excel/staff');
    const wb = await readBook(r.rawPayload);
    const ws = wb.getWorksheet('Personel')!;
    const rows = sheetRows(wb, 'Personel');
    const header = rows[0]!;
    const noCol = header.indexOf('Sicil No');
    const argeCol = header.indexOf('ARGE %');
    expect(argeCol).toBe(header.length - 1); // mevcut sütunlar yerinde, ARGE % en sonda
    expect(header.indexOf('Yıllık maliyet (12 ay)')).toBe(11);
    // Dışa aktarılan her kişinin ARGE değerini içe aktarma dosyasına olduğu gibi (değer + hücre biçimi) taşı.
    const people = rows.map((x, i) => ({ x, i })).filter(({ x }) => typeof x[noCol] === 'string' && /^S\d+$/.test(x[noCol] as string));
    expect(people).toHaveLength(8);
    const spec: BookSpec = {
      Hastaneler: [['GM', 'Genel Müdürlük', 'Evet', 0]], Departmanlar: [], Birimler: [], personelExtraHeader: 'ARGE %', numFmt: {},
      Personel: people.map(({ x }) => personRow({ no: x[noCol] as string, dept: 'Bilgi Teknolojileri', hospital: 'GM', arge: x[argeCol] ?? null })),
    };
    people.forEach(({ i }, k) => { spec.numFmt![`Personel!N${k + 2}`] = ws.getRow(i + 1).getCell(argeCol + 1).numFmt; });
    const { parseWorkbook } = await import('../server/src/excel/parse.ts');
    const parsed = await parseWorkbook(await buildBook(spec));
    expect(parsed.errors).toEqual([]);
    const got = new Map(parsed.org.people.map((p) => [p.employeeNo, p.rdBp]));
    const want = new Map((await getOrg(t.app, admin)).people.map((p) => [p.employeeNo, p.rdBp]));
    expect(got.get('S000103')).toBe(4000);
    expect(got.get('S000104')).toBe(1250);
    for (const [no, bp] of got) expect(bp, no).toBe(want.get(no));
    // Efor Dağılımı metni ARGE payını da yazar (yalnız gösterim; içe aktarmada efor Efor sayfasından, ARGE bu sütundan gelir)
    const effCol = header.indexOf('Efor Dağılımı');
    const rowOf = (no: string) => people.find(({ x }) => x[noCol] === no)!.x;
    expect(rowOf('S000103')[effCol]).toBe('GM %60, ARGE %40');
    expect(rowOf('S000104')[effCol]).toBe('GM %87,5, ARGE %12,5');
    // Dışa aktarılan ARGE + canlı efor yeniden içe aktarılınca Kural A'yı geçer (gidiş-dönüş; canlıya karşı birleştirme)
    const liveNow = await getOrg(t.app, admin);
    const code = new Map(liveNow.hospitals.map((h) => [h.id, h.code]));
    const { mergeImport } = await import('../server/src/excel/validate.ts');
    const full = await parseWorkbook(await buildBook({
      ...spec,
      Departmanlar: [['Bilgi Teknolojileri', null, null]],
      Efor: liveNow.people.filter((p) => p.active).flatMap((p) => p.effort.map((e) => [p.employeeNo, code.get(e.hospitalId)!, e.bp / 100])),
    }));
    expect(full.errors).toEqual([]);
    expect(mergeImport(liveNow, full.org).errors.filter((e) => e.code === 'effortSum')).toEqual([]);
  });

  it('senaryo: artış oranıyla yıllık maliyet büyür; bilinmeyen senaryo 404', async () => {
    const live = sheetRows(await readBook((await get('/api/excel/staff')).rawPayload), 'Personel');
    const s = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Zam', raisePct: 10, paramsYear: 2026 } });
    expect(s.statusCode).toBe(201);
    const r = await get(`/api/excel/staff?scenarioId=${s.json().id}`);
    expect(r.statusCode).toBe(200);
    const sc = sheetRows(await readBook(r.rawPayload), 'Personel');
    const col = live[0]!.indexOf('Yıllık maliyet (12 ay)');
    const no = live[0]!.indexOf('Sicil No');
    const liveCost = live.find((x) => x[no] === 'S000101')![col] as number;
    const scCost = sc.find((x) => x[no] === 'S000101')![col] as number;
    expect(typeof liveCost).toBe('number');
    expect(scCost).toBeGreaterThan(liveCost);
    expect((await get('/api/excel/staff?scenarioId=7c1d2e3f-0000-4000-8000-000000000999')).statusCode).toBe(404);
    expect((await get('/api/excel/staff?scenarioId=abc')).statusCode).toBe(400);
  });
});

describe('GET /api/excel/allocation', () => {
  it('kaynak hastane matrisi: hedef sütunları, toplam = kaynak toplamı; departman filtresi; hospitalId zorunlu', async () => {
    await post(`/api/excel/import/${(await previewOk()).batchId}/commit`);
    const org: OrgState = await getOrg(t.app, admin);
    const gm = org.hospitals.find((h) => h.code === 'GM')!;
    const it = org.departments.find((d) => d.name === 'Bilgi Teknolojileri')!;
    const r = await get(`/api/excel/allocation?hospitalId=${gm.id}`);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="dagitim-\d{4}-\d{2}-\d{2}\.xlsx"$/);
    const rows = sheetRows(await readBook(r.rawPayload), 'Dağıtım');
    const flat = rows.flat();
    expect(flat).toContain('Merkez Hastanesi');
    expect(flat).toContain('Dağıtılamayan (efor girilmemiş)');
    const au = await auditRows(db, 'excel.export');
    expect(au[0]!.detail).toMatchObject({ kind: 'allocation' });
    expect(Object.keys(au[0]!.detail).sort()).toEqual(['kind', 'rows']);

    expect((await get(`/api/excel/allocation?hospitalId=${gm.id}&departmentId=${it.id}`)).statusCode).toBe(200);
    expect((await get('/api/excel/allocation')).statusCode).toBe(400);
    expect((await get('/api/excel/allocation?hospitalId=7c1d2e3f-0000-4000-8000-000000000999')).statusCode).toBe(404);
  });

  it('birim filtresi (Task 14): yalnız o birimin satırları; birim departmanda değilse ya da yoksa 404; biçimsiz 400', async () => {
    await post(`/api/excel/import/${(await previewOk()).batchId}/commit`);
    const org: OrgState = await getOrg(t.app, admin);
    const gm = org.hospitals.find((h) => h.code === 'GM')!;
    const mrk = org.hospitals.find((h) => h.code === 'MRK')!;
    const it = org.departments.find((d) => d.name === 'Bilgi Teknolojileri')!;
    const hr = org.departments.find((d) => d.name === 'İnsan Kaynakları')!;
    const support = org.units.find((u) => u.name === 'Kullanıcı Destek')!;
    const infra = org.units.find((u) => u.name === 'Altyapı ve Sistemler')!;
    const hrUnit = org.units.find((u) => u.departmentId === hr.id)!;
    // Taslak senaryoda Altyapı ve Sistemler'den bir kişi de iki hastaneye hizmet verir: departman matrisinde iki birim
    // satırı olur (canlı efor yalnız senaryo onayıyla değişir; dışa aktarma taslağı canlı + işlemler olarak hesaplar)
    const infraPerson = org.people.find((p) => p.unitId === infra.id && p.payrollHospitalId === gm.id && p.active)!;
    const s = await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Dağıtım', raisePct: 0, paramsYear: 2026 } });
    const sid = s.json().id as string;
    const op = await t.app.inject({ method: 'POST', url: `/api/scenarios/${sid}/ops`, headers: admin.headers, payload: { body: { kind: 'setEffort', personId: infraPerson.id, effort: [{ hospitalId: gm.id, bp: 5000 }, { hospitalId: mrk.id, bp: 5000 }] }, revision: 0 } });
    expect(op.statusCode, op.body).toBe(201);

    /** Matris satırlarının birim sütunu (başlık satırı ile "Toplam" arası). */
    const unitsIn = async (url: string) => {
      const r = await get(url);
      expect(r.statusCode, r.body).toBe(200);
      const rows = sheetRows(await readBook(r.rawPayload), 'Dağıtım');
      const head = rows.findIndex((x) => x[0] === 'Departman' && x[1] === 'Birim');
      const end = rows.findIndex((x, i) => i > head && x[0] === 'Toplam');
      return { units: rows.slice(head + 1, end).map((x) => x[1]), filterRows: rows.slice(0, head) };
    };
    const base = `/api/excel/allocation?hospitalId=${gm.id}&scenarioId=${sid}`;
    expect((await unitsIn(`${base}&departmentId=${it.id}`)).units.sort()).toEqual(['Altyapı ve Sistemler', 'Kullanıcı Destek']);

    const one = await unitsIn(`${base}&departmentId=${it.id}&unitId=${support.id}`);
    expect(one.units).toEqual(['Kullanıcı Destek']);
    expect(one.filterRows).toContainEqual(expect.arrayContaining(['Birim', 'Kullanıcı Destek']));
    // departman verilmeden de birim tek başına süzer
    expect((await unitsIn(`${base}&unitId=${infra.id}`)).units).toEqual(['Altyapı ve Sistemler']);

    expect((await get(`${base}&departmentId=${it.id}&unitId=${hrUnit.id}`)).statusCode).toBe(404);
    expect((await get(`${base}&unitId=7c1d2e3f-0000-4000-8000-000000000999`)).statusCode).toBe(404);
    expect((await get(`${base}&unitId=abc`)).statusCode).toBe(400);
  });
  it('çoklu kaynak (2026-12-14): hospitalId tekrarlanır; sütunlar bütün hastaneler; toplamlar kaynakların toplamı', async () => {
    await post(`/api/excel/import/${(await previewOk()).batchId}/commit`);
    const org: OrgState = await getOrg(t.app, admin);
    const gm = org.hospitals.find((h) => h.code === 'GM')!;
    const mrk = org.hospitals.find((h) => h.code === 'MRK')!;
    /** "Kaynak toplam" vb. özet satırının tutarı. */
    const figures = async (url: string) => {
      const r = await get(url);
      expect(r.statusCode, r.body).toBe(200);
      const rows = sheetRows(await readBook(r.rawPayload), 'Dağıtım');
      const fig = (k: string) => rows.find((x) => x[0] === k)![2] as number;
      const head = rows.find((x) => x[0] === 'Departman' && x[1] === 'Birim')!;
      return { total: fig('Kaynak toplam'), retained: fig('Kaynakta kalan'), head, source: rows.find((x) => typeof x[0] === 'string' && (x[0] as string).startsWith('Kaynak hastane'))! };
    };
    const a = await figures(`/api/excel/allocation?hospitalId=${gm.id}`);
    const b = await figures(`/api/excel/allocation?hospitalId=${mrk.id}`);
    const both = await figures(`/api/excel/allocation?hospitalId=${gm.id}&hospitalId=${mrk.id}`);
    expect(both.total).toBeCloseTo(a.total + b.total, 2);
    expect(both.retained).toBeCloseTo(a.retained + b.retained, 2);
    expect(both.head.slice(2, -1)).toEqual(org.hospitals.map((h) => h.name));
    expect(a.head.slice(2, -1)).toEqual(org.hospitals.filter((h) => h.id !== gm.id).map((h) => h.name));
    expect(both.source[0]).toBe('Kaynak hastaneler');
    expect(String(both.source[1])).toContain(gm.name);
    expect(String(both.source[1])).toContain(mrk.name);
    expect((await get(`/api/excel/allocation?hospitalId=${gm.id}&hospitalId=7c1d2e3f-0000-4000-8000-000000000999`)).statusCode).toBe(404);
  });
});

describe('GET /api/excel/import/:batchId/errors (F-C1)', () => {
  it('bütün hatalar (500 sınırı olmadan) Excel olarak; yalnız admin; denetimde yalnız sayı; tutar yok; vazgeçince 409', async () => {
    const spec = okSpec();
    for (let i = 0; i < 150; i++) spec.Personel!.push([`H-${2000 + i}`]);
    spec.Personel!.push(personRow({ no: 'X1001', dept: 'Bilgi Teknolojileri', unit: 'Yok Birim', hospital: 'GM', amount: '77.777,77' }));
    const p = await previewOk(spec);
    const total = (p.summary as unknown as { errorCount: number }).errorCount;
    expect(total).toBeGreaterThan(500);
    expect(p.errors).toHaveLength(500);
    const r = await get(`/api/excel/import/${p.batchId}/errors`, admin);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe(XLSX);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="hata-raporu-\d{4}-\d{2}-\d{2}\.xlsx"$/);
    const rows = sheetRows(await readBook(r.rawPayload), 'Hatalar');
    expect(rows[0]).toEqual(['Sayfa', 'Satır', 'Sütun', 'Sorun']);
    expect(rows.length - 1).toBe(total);
    // ilk 500 satır ekrandakiyle aynı sırada
    expect(rows.slice(1, 501).map((x) => [x[0], x[1], x[3]])).toEqual((p.errors as { sheet: string; row: number; message: string }[]).map((e) => [e.sheet, e.row, e.message]));
    expect(JSON.stringify(rows)).not.toContain('777');
    expect((await auditRows(db, 'excel.errorReport'))[0]!.detail).toEqual({ errorCount: total });
    expect((await get(`/api/excel/import/${p.batchId}/errors`, user)).statusCode).toBe(403);
    expect((await post(`/api/excel/import/${p.batchId}/discard`)).statusCode).toBe(200);
    const after = await get(`/api/excel/import/${p.batchId}/errors`, admin);
    expect(after.statusCode).toBe(409);
    expect(after.json()).toEqual({ error: 'batchClosed' });
    expect((await db.query('select errors from import_batches where id = $1', [p.batchId])).rows[0].errors).toBeNull();
  });

  it('hatasız önizlemede rapor yok (404); bilinmeyen kayıt 404', async () => {
    const p = await previewOk();
    expect((await get(`/api/excel/import/${p.batchId}/errors`, admin)).statusCode).toBe(404);
    expect((await get('/api/excel/import/00000000-0000-4000-8000-000000000000/errors', admin)).statusCode).toBe(404);
  });
});
