import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrgState, Person } from '@os/domain';
import { decryptPay } from '../server/src/crypto.ts';
import type { Db } from '../server/src/db.ts';
import { purgeLeavers } from '../server/src/retention.ts';
import { createBlobStore } from '../server/src/storage/blob.ts';
import { LocalBlobStore } from '../server/src/storage/local.ts';
import { detectImageType } from '../server/src/storage/photo.ts';
import { cleanupTestUsers, closeApp, makeApp, TEST_ORIGIN, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, byName, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => {
  await db.query(`delete from settings where key = 'retention'`);
  await cleanupTestUsers(db);
  await db.end();
  await data.cleanup();
});
beforeEach(async () => {
  await resetOrg(db);
  await db.query(`delete from settings where key = 'retention'`);
  await db.query('delete from audit_log');
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

const version = async () => Number((await db.query('select version from org_meta')).rows[0].version);
const send = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown, s: Session = admin) =>
  t.app.inject({ method, url, headers: s.headers, ...(payload === undefined ? {} : { payload: payload as object }) });

describe('GET /api/org', () => {
  it('GET /api/org kişilerde rdBp döner', async () => {
    const s = (await t.app.inject({ method: 'GET', url: '/api/org', headers: { cookie: user.cookie } })).json() as OrgState;
    for (const p of s.people) expect(p.rdBp).toBe(0);
    await db.query('update people set rd_bp = 3000 where id = $1', [s.people[0]!.id]);
    const s2 = (await t.app.inject({ method: 'GET', url: '/api/org', headers: { cookie: user.cookie } })).json() as OrgState;
    expect(s2.people.find((p) => p.id === s.people[0]!.id)!.rdBp).toBe(3000);
  });

  it('canlı yapı: sürüm, kök ad, çözülmüş ücret; user rolü görür; no-store', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/org', headers: { cookie: user.cookie } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const s = r.json() as OrgState;
    expect(s.version).toBe(1);
    expect(s.rootName).toBe('Genel Müdürlük');
    expect(s.hospitals).toHaveLength(1);
    expect(s.departments).toHaveLength(2);
    expect(s.people).toHaveLength(8);
    for (const p of s.people) {
      expect(Number.isSafeInteger(p.payAmount)).toBe(true);
      expect(p.payAmount).toBeGreaterThan(0);
      expect(p.effort.reduce((a, e) => a + e.bp, 0)).toBe(10000);
    }
  });

  it('oturumsuz 401', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/org' })).statusCode).toBe(401);
  });
});

describe('PATCH /api/people/:id', () => {
  it('ad düzeltme sürümü artırır; person.update önce/sonra adı içerir, maaş içermez', async () => {
    const s = await getOrg(t.app, admin);
    const p = byName(s, 'Dilara');
    const r = await send('PATCH', `/api/people/${p.id}`, { firstName: 'Dilay', title: 'Uzman' });
    expect(r.statusCode).toBe(200);
    expect(await version()).toBe(2);
    const after = await getOrg(t.app, admin);
    expect(after.version).toBe(2);
    const q = after.people.find((x) => x.id === p.id)!;
    expect(q.firstName).toBe('Dilay');
    expect(q.title).toBe('Uzman');
    expect(q.payAmount).toBe(p.payAmount); // ücret yeniden yazılmadı ama değişmedi

    const rows = await auditRows(db, 'person.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_id).toBe(admin.userId);
    expect(rows[0]!.resource_id).toBe(p.id);
    expect(rows[0]!.detail).toMatchObject({ before: { firstName: 'Dilara' }, after: { firstName: 'Dilay', title: 'Uzman' } });
    const txt = JSON.stringify(rows[0]!.detail);
    expect(txt).not.toMatch(/pay/i);
    expect(txt).not.toContain(String(p.payAmount));
  });

  it('ücret, birim, yönetici canlıda değiştirilemez (sıkı şema 400); bilinmeyen kişi 404', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    expect((await send('PATCH', `/api/people/${p.id}`, { payAmount: 1 })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/people/${p.id}`, { managerId: null })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/people/${p.id}`, { firstName: '' })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/people/${p.id}`, { startDate: '2026-02-30' })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/people/${randomUUID()}`, { firstName: 'X' })).statusCode).toBe(404);
    expect((await send('PATCH', '/api/people/not-a-uuid', { firstName: 'X' })).statusCode).toBe(400);
    expect(await version()).toBe(1);
  });
});

describe('ARGE oranı (rdBp) kişi uçları', () => {
  it('PATCH rdBp: admin 200, kişi güncel, denetimde rdBp önce/sonra', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    // Kural A (kullanıcı 2026-12-10, Task 2b): ARGE yalnız eforla birlikte değişir (efor %70 + ARGE %30 = %100)
    const r = await send('PATCH', `/api/people/${p.id}`, { rdBp: 3000, effort: [{ hospitalId: p.effort[0]!.hospitalId, bp: 7000 }] });
    expect(r.statusCode).toBe(200);
    const q = (await getOrg(t.app, admin)).people.find((x) => x.id === p.id)!;
    expect(q.rdBp).toBe(3000);
    const rows = await auditRows(db, 'person.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toMatchObject({ before: { rdBp: 0 }, after: { rdBp: 3000 } });
    expect(JSON.stringify(rows[0]!.detail)).not.toContain(String(p.payAmount));
  });

  it('PATCH rdBp: user 403', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    expect((await send('PATCH', `/api/people/${p.id}`, { rdBp: 3000 }, user)).statusCode).toBe(403);
    expect(await version()).toBe(1);
  });

  it('PATCH rdBp: CSRF yok 403', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const r = await t.app.inject({ method: 'PATCH', url: `/api/people/${p.id}`, headers: { cookie: admin.cookie, origin: TEST_ORIGIN }, payload: { rdBp: 3000 } });
    expect(r.statusCode).toBe(403);
    expect(await version()).toBe(1);
  });

  it('PATCH rdBp 10001 → 400, -1 → 400, 12.5 → 400', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    for (const v of [10001, -1, 12.5]) expect((await send('PATCH', `/api/people/${p.id}`, { rdBp: v })).statusCode).toBe(400);
    expect(await version()).toBe(1);
  });

  it('POST kişi rdBp verilmezse 0, 3000 verilirse 3000', async () => {
    const s = await getOrg(t.app, admin);
    const burcu = byName(s, 'Burcu');
    const hire = (employeeNo: string, over: object = {}) => ({
      employeeNo, firstName: 'Yeni', lastName: 'Kişi', title: 'Teknisyen',
      payType: 'net', payAmount: 4_500_000, sgkIncentive: false, specialCase: null,
      departmentId: burcu.departmentId, unitId: burcu.unitId, managerId: burcu.id,
      payrollHospitalId: s.hospitals[0]!.id, startDate: '2026-12-01', ...over,
    });
    const r1 = await send('POST', '/api/people', hire('S900101'));
    const r2 = await send('POST', '/api/people', hire('S900102', { rdBp: 3000 }));
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    const after = await getOrg(t.app, admin);
    expect(after.people.find((x) => x.id === (r1.json() as { id: string }).id)!.rdBp).toBe(0);
    expect(after.people.find((x) => x.id === (r2.json() as { id: string }).id)!.rdBp).toBe(3000);
    expect((await send('POST', '/api/people', hire('S900103', { rdBp: 10001 }))).statusCode).toBe(400);
  });
});

describe('POST /api/people/:id/leave', () => {
  it('kişi pasifleşir, ekibi üst yöneticiye geçer, sorumluluğu boşalır; sürüm artar', async () => {
    const s0 = await getOrg(t.app, admin);
    const sevgi = byName(s0, 'Sevgi');
    const burcu = byName(s0, 'Burcu');
    // Burcu'yu Sevgi'ye bağla (kurulum): ekibi Sevgi'ye geçmeli.
    await db.query('update people set manager_id = $1 where id = $2', [sevgi.id, burcu.id]);
    const r = await send('POST', `/api/people/${burcu.id}/leave`, { leftAt: '2026-12-01' });
    expect(r.statusCode).toBe(200);
    const s = await getOrg(t.app, admin);
    expect(s.version).toBe(2);
    expect(s.people.find((p) => p.id === burcu.id)!.active).toBe(false);
    expect(byName(s, 'Dilara').managerId).toBe(sevgi.id);
    expect(byName(s, 'Ömer').managerId).toBe(sevgi.id);
    expect(s.units.find((u) => u.headPersonId === burcu.id)).toBeUndefined();
    const left = (await db.query('select left_at from people where id = $1', [burcu.id])).rows[0].left_at;
    expect(left).toBe('2026-12-01');
    const rows = await auditRows(db, 'person.leave');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toMatchObject({ leftAt: '2026-12-01' });

    // İkinci kez: 409 inactive, sürüm değişmez.
    const again = await send('POST', `/api/people/${burcu.id}/leave`, { leftAt: '2026-12-02' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'inactive' });
    expect(await version()).toBe(2);
  });

  it('geçersiz tarih 400; bilinmeyen kişi 404', async () => {
    const p = byName(await getOrg(t.app, admin), 'Kemal');
    expect((await send('POST', `/api/people/${p.id}/leave`, { leftAt: '01.12.2026' })).statusCode).toBe(400);
    expect((await send('POST', `/api/people/${randomUUID()}/leave`, { leftAt: '2026-12-01' })).statusCode).toBe(404);
  });
});

describe('POST /api/people', () => {
  const newHire = (s: OrgState, over: Partial<Person> = {}) => {
    const burcu = byName(s, 'Burcu');
    return {
      employeeNo: 'S900001', firstName: 'Yeni', lastName: 'Kişi', title: 'Teknisyen',
      payType: 'net', payAmount: 4_500_000, sgkIncentive: true, specialCase: null,
      departmentId: burcu.departmentId, unitId: burcu.unitId, managerId: burcu.id,
      payrollHospitalId: s.hospitals[0]!.id, startDate: '2026-12-01', ...over,
    };
  };

  it('yeni işe giriş canlıya eklenir (efor varsayılan %100); sürüm artar; denetimde maaş yok', async () => {
    const s = await getOrg(t.app, admin);
    const r = await send('POST', '/api/people', newHire(s));
    expect(r.statusCode).toBe(201);
    const id = (r.json() as { id: string }).id;
    const after = await getOrg(t.app, admin);
    expect(after.version).toBe(2);
    const p = after.people.find((x) => x.id === id)!;
    expect(p).toMatchObject({ firstName: 'Yeni', active: true, hasPhoto: false, payAmount: 4_500_000 });
    expect(p.effort).toEqual([{ hospitalId: s.hospitals[0]!.id, bp: 10000 }]);
    const rows = await auditRows(db, 'person.create');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]!.detail)).not.toContain('4500000');
    expect(JSON.stringify(rows[0]!.detail)).not.toMatch(/pay/i);
  });

  it('denetim kaydı ARGE oranını (rdBp) içerir; maaş yine yok', async () => {
    const s = await getOrg(t.app, admin);
    const r = await send('POST', '/api/people', newHire(s, { rdBp: 3000 }));
    expect(r.statusCode).toBe(201);
    const rows = await auditRows(db, 'person.create');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toMatchObject({ rdBp: 3000 });
    expect(JSON.stringify(rows[0]!.detail)).not.toContain('4500000');
  });

  it('yinelenen sicil 409; bilinmeyen departman 400; eksik alan 400', async () => {
    const s = await getOrg(t.app, admin);
    const r1 = await send('POST', '/api/people', newHire(s, { employeeNo: byName(s, 'Kemal').employeeNo }));
    expect(r1.statusCode).toBe(409);
    expect(r1.json()).toEqual({ error: 'duplicate' });
    const r2 = await send('POST', '/api/people', newHire(s, { departmentId: randomUUID(), unitId: null }));
    expect(r2.statusCode).toBe(400);
    expect(r2.json()).toEqual({ error: 'invalidTarget' });
    const { firstName: _omit, ...missing } = newHire(s);
    expect((await send('POST', '/api/people', missing)).statusCode).toBe(400);
    expect(await version()).toBe(1);
  });
});

describe('POST /api/people — ayrılmış kişinin sicili', () => {
  it('ayrılmış kişinin sicili 409 employeeNoTaken; aktif kişinin sicili duplicate kalır; canlı değişmez', async () => {
    const s = await getOrg(t.app, admin);
    const kemal = byName(s, 'Kemal');
    const burcu = byName(s, 'Burcu');
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: '2026-11-30' })).statusCode).toBe(200);
    const v = await version();
    const hire = (employeeNo: string) => ({
      employeeNo, firstName: 'Yeni', lastName: 'Kişi', title: 'Teknisyen', payType: 'net', payAmount: 4_500_000, sgkIncentive: false,
      specialCase: null, departmentId: burcu.departmentId, unitId: burcu.unitId, managerId: burcu.id, payrollHospitalId: s.hospitals[0]!.id,
      startDate: '2026-12-01',
    });
    const r = await send('POST', '/api/people', hire(kemal.employeeNo));
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'employeeNoTaken' });
    const r2 = await send('POST', '/api/people', hire(burcu.employeeNo));
    expect(r2.statusCode).toBe(409);
    expect(r2.json()).toEqual({ error: 'duplicate' });
    expect(await version()).toBe(v);
  });
});

describe('hastane, departman, birim düzeltmeleri', () => {
  it('hastane ekle/düzenle: sürüm artar, denetim; yinelenen kod 409', async () => {
    const r = await send('POST', '/api/hospitals', { code: 'H2', name: 'İkinci Hastane', isDistributor: false, sortOrder: 2 });
    expect(r.statusCode).toBe(201);
    const id = (r.json() as { id: string }).id;
    expect(await version()).toBe(2);
    const p = await send('PATCH', `/api/hospitals/${id}`, { name: 'İkinci Hastane A.Ş.' });
    expect(p.statusCode).toBe(200);
    expect(await version()).toBe(3);
    const s = await getOrg(t.app, user);
    expect(s.hospitals.find((h) => h.id === id)).toEqual({ id, code: 'H2', name: 'İkinci Hastane A.Ş.', isDistributor: false, sortOrder: 2 });
    expect(await auditRows(db, 'hospital.create')).toHaveLength(1);
    expect((await auditRows(db, 'hospital.update'))[0]!.detail).toMatchObject({ before: { name: 'İkinci Hastane' }, after: { name: 'İkinci Hastane A.Ş.' } });
    const dup = await send('POST', '/api/hospitals', { code: 'H2', name: 'X', isDistributor: false, sortOrder: 3 });
    expect(dup.statusCode).toBe(409);
    expect(await version()).toBe(3);
  });

  it('departman açıklaması düzeltme sürümü artırır ve denetime yazar', async () => {
    const s = await getOrg(t.app, admin);
    const d = s.departments[0]!;
    const r = await send('PATCH', `/api/departments/${d.id}`, { description: 'Yeni açıklama' });
    expect(r.statusCode).toBe(200);
    const after = await getOrg(t.app, admin);
    expect(after.version).toBe(2);
    expect(after.departments.find((x) => x.id === d.id)!.description).toBe('Yeni açıklama');
    const rows = await auditRows(db, 'department.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.resource_id).toBe(d.id);
    expect(rows[0]!.detail).toMatchObject({ before: { description: d.description }, after: { description: 'Yeni açıklama' } });
  });

  it('sorumlu kişi: ayrılmış kişi 409 inactive, bilinmeyen 400; birim adı düzeltme', async () => {
    const s = await getOrg(t.app, admin);
    const kemal = byName(s, 'Kemal');
    await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: '2026-12-01' });
    const d = s.departments[0]!;
    const r1 = await send('PATCH', `/api/departments/${d.id}`, { headPersonId: kemal.id });
    expect(r1.statusCode).toBe(409);
    expect(r1.json()).toEqual({ error: 'inactive' });
    expect((await send('PATCH', `/api/departments/${d.id}`, { headPersonId: randomUUID() })).statusCode).toBe(400);
    const u = s.units[0]!;
    const tolga = byName(s, 'Tolga');
    const r2 = await send('PATCH', `/api/units/${u.id}`, { name: 'Altyapı', headPersonId: tolga.id });
    expect(r2.statusCode).toBe(200);
    const after = await getOrg(t.app, admin);
    expect(after.units.find((x) => x.id === u.id)).toMatchObject({ name: 'Altyapı', headPersonId: tolga.id });
    expect(after.version).toBe(3);
    expect(await auditRows(db, 'unit.update')).toHaveLength(1);
    expect((await send('PATCH', `/api/units/${randomUUID()}`, { name: 'X' })).statusCode).toBe(404);
  });
});

describe('fotoğraf', () => {
  const jpegWithExif = () =>
    sharp({ create: { width: 900, height: 600, channels: 3, background: '#7799bb' } })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'GizliKonum', Artist: 'Test' } })
      .toBuffer();

  it('EXIFli JPEG yüklenir; geri okunan 512×512 webp, EXIF yok; private, no-store; hasPhoto; denetim', async () => {
    const p = byName(await getOrg(t.app, admin), 'Ömer');
    const src = await jpegWithExif();
    expect((await sharp(src).metadata()).exif).toBeDefined();
    const m = multipart('file', 'foto.jpg', 'image/jpeg', src);
    const up = await t.app.inject({ method: 'PUT', url: `/api/people/${p.id}/photo`, headers: { ...admin.headers, ...m.headers }, payload: m.payload });
    expect(up.statusCode).toBe(200);

    const g = await t.app.inject({ method: 'GET', url: `/api/people/${p.id}/photo`, headers: { cookie: user.cookie } });
    expect(g.statusCode).toBe(200);
    expect(g.headers['content-type']).toBe('image/webp');
    expect(g.headers['cache-control']).toBe('private, no-store');
    const meta = await sharp(g.rawPayload).metadata();
    expect(meta.format).toBe('webp');
    expect([meta.width, meta.height]).toEqual([512, 512]);
    expect(meta.exif).toBeUndefined();
    expect(g.rawPayload.includes(Buffer.from('GizliKonum'))).toBe(false);

    expect((await getOrg(t.app, admin)).people.find((x) => x.id === p.id)!.hasPhoto).toBe(true);
    const rows = await auditRows(db, 'photo.set');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.resource_id).toBe(p.id);
    expect(JSON.stringify(rows[0]!.detail).length).toBeLessThan(200);

    const del = await send('DELETE', `/api/people/${p.id}/photo`);
    expect(del.statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/api/people/${p.id}/photo`, headers: { cookie: user.cookie } })).statusCode).toBe(404);
    expect((await getOrg(t.app, admin)).people.find((x) => x.id === p.id)!.hasPhoto).toBe(false);
    expect(await auditRows(db, 'photo.delete')).toHaveLength(1);
  });

  it('adı/türü PNG gösterilen .exe 400; GIF 400; boş istek 400; 3 MB üstü 413; fotoğrafı olmayan 404', async () => {
    const p = byName(await getOrg(t.app, admin), 'Ömer');
    const exe = Buffer.concat([Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary'), randomBytes(2048)]);
    const up = (m: { payload: Buffer; headers: Record<string, string> }) =>
      t.app.inject({ method: 'PUT', url: `/api/people/${p.id}/photo`, headers: { ...admin.headers, ...m.headers }, payload: m.payload });
    const r1 = await up(multipart('file', 'foto.png', 'image/png', exe));
    expect(r1.statusCode).toBe(400);
    expect(r1.json()).toEqual({ error: 'invalidImage' });
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer();
    expect((await up(multipart('file', 'a.png', 'image/png', gif))).statusCode).toBe(400);
    // Sihirli baytı PNG olan ama çözülemeyen dosya
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(500)]);
    expect((await up(multipart('file', 'a.png', 'image/png', fakePng))).statusCode).toBe(400);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(3 * 1024 * 1024)]);
    expect((await up(multipart('file', 'big.jpg', 'image/jpeg', big))).statusCode).toBe(413);
    const json = await send('PUT', `/api/people/${p.id}/photo`, { file: 'x' });
    expect(json.statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: `/api/people/${p.id}/photo`, headers: { cookie: user.cookie } })).statusCode).toBe(404);
    expect((await getOrg(t.app, admin)).people.find((x) => x.id === p.id)!.hasPhoto).toBe(false);
    expect(await auditRows(db, 'photo.set')).toHaveLength(0);
  });

  it('sihirli bayt denetimi: dosya adı ve başlık değil içerik', () => {
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('jpeg');
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(detectImageType(Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'binary'))).toBe('webp');
    expect(detectImageType(Buffer.from('GIF89a'))).toBeNull();
    expect(detectImageType(Buffer.from('MZ'))).toBeNull();
    expect(detectImageType(Buffer.from('RIFF\x10\x00\x00\x00WAVEfmt ', 'binary'))).toBeNull();
  });

  it('yerel depo üretimde başlatılamaz; anahtar dizin dışına çıkamaz', async () => {
    expect(() => new LocalBlobStore(join(data.dir, 'x'), 'production')).toThrow();
    await expect(createBlobStore({ ...t.config, env: 'production', photoStore: 'local' })).rejects.toThrow(/üretimde/);
    await expect(createBlobStore({ ...t.config, photoStore: 'azure', azureBlob: null })).rejects.toThrow(/AZURE_STORAGE_ACCOUNT_URL/);
    const st = new LocalBlobStore(join(data.dir, 'x'), 'test');
    await expect(st.put('../kacak', Buffer.from('a'), 'image/webp')).rejects.toThrow();
    expect(await st.get('yok.webp')).toBeNull();
  });
});

describe('GET /api/people/:id/export (KVKK m.11)', () => {
  it('maaş dahil tam kayıt + denetim sayısı; privacy.subject_export yazılır', async () => {
    const s = await getOrg(t.app, admin);
    const p = byName(s, 'Tolga');
    await send('PATCH', `/api/people/${p.id}`, { title: 'Kıdemli Uzman' });
    const r = await t.app.inject({ method: 'GET', url: `/api/people/${p.id}/export`, headers: { cookie: admin.cookie } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const x = r.json();
    expect(x.person).toMatchObject({ id: p.id, employeeNo: p.employeeNo, firstName: 'Tolga', title: 'Kıdemli Uzman', payAmount: p.payAmount, payType: p.payType });
    expect(x.department).toMatchObject({ id: p.departmentId, name: s.departments.find((d) => d.id === p.departmentId)!.name });
    expect(x.unit).toMatchObject({ id: p.unitId });
    expect(x.payrollHospital).toMatchObject({ id: p.payrollHospitalId, code: 'GM' });
    expect(x.effort).toEqual([{ hospitalId: p.payrollHospitalId, hospitalCode: 'GM', hospitalName: 'Genel Müdürlük', bp: 10000 }]);
    expect(x.manager).toMatchObject({ id: p.managerId });
    expect(x.auditEntryCount).toBe(1);
    const rows = await auditRows(db, 'privacy.subject_export');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.resource_id).toBe(p.id);
    expect(JSON.stringify(rows[0]!.detail)).not.toContain(String(p.payAmount));
    expect((await t.app.inject({ method: 'GET', url: `/api/people/${randomUUID()}/export`, headers: { cookie: admin.cookie } })).statusCode).toBe(404);
  });
});

describe('saklama (ayrılanların kişisel verisi)', () => {
  const daysAgo = (now: Date, n: number) => new Date(now.getTime() - n * 86400_000).toISOString().slice(0, 10);

  it('ayar: varsayılan null; 30–3650 dışı 400; PUT denetime yazılır', async () => {
    const g = await t.app.inject({ method: 'GET', url: '/api/settings/retention', headers: { cookie: admin.cookie } });
    expect(g.statusCode).toBe(200);
    expect(g.json()).toEqual({ leaverPurgeDays: null });
    expect((await send('PUT', '/api/settings/retention', { leaverPurgeDays: 29 })).statusCode).toBe(400);
    expect((await send('PUT', '/api/settings/retention', { leaverPurgeDays: 3651 })).statusCode).toBe(400);
    expect((await send('PUT', '/api/settings/retention', { leaverPurgeDays: 30.5 })).statusCode).toBe(400);
    const p = await send('PUT', '/api/settings/retention', { leaverPurgeDays: 365 });
    expect(p.statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/settings/retention', headers: { cookie: admin.cookie } })).json()).toEqual({ leaverPurgeDays: 365 });
    expect((await auditRows(db, 'settings.update'))[0]!.detail).toMatchObject({ key: 'retention', after: { leaverPurgeDays: 365 } });
  });

  it('30 gün: 31 gün önce ayrılanın kişisel alanları silinir, sicil ve bağlar kalır; 10 gün önce ayrılana dokunulmaz', async () => {
    const now = new Date();
    const s = await getOrg(t.app, admin);
    const kemal = byName(s, 'Kemal');
    const tolga = byName(s, 'Tolga');
    // Kemal'e fotoğraf
    const img = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#123456' } }).png().toBuffer();
    const m = multipart('file', 'k.png', 'image/png', img);
    expect((await t.app.inject({ method: 'PUT', url: `/api/people/${kemal.id}/photo`, headers: { ...admin.headers, ...m.headers }, payload: m.payload })).statusCode).toBe(200);
    await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: daysAgo(now, 31) });
    await send('POST', `/api/people/${tolga.id}/leave`, { leftAt: daysAgo(now, 10) });
    // Final fix wave F-A3: saklama süresi artık max(ayrılış, kaydın girildiği gün)'den sayılır. Bu test ayrılışın o gün
    // kaydedildiği durumu sınar; kayıt günü ayrılış gününe çekilir (yoksa bugün girilen kayıt 30 gün dolmadan silinmez).
    await db.query('update people set left_recorded_at = left_at where left_at is not null');
    await send('PUT', '/api/settings/retention', { leaverPurgeDays: 30 });

    const blobs = new LocalBlobStore(join(data.dir, 'photos'), 'test');
    expect(await blobs.get(`${kemal.id}.webp`)).not.toBeNull();
    const n = await purgeLeavers(db, now, { payKey: t.config.payEncKey, blobs });
    expect(n).toBe(1);

    const row = (await db.query('select * from people where id = $1', [kemal.id])).rows[0];
    expect(row).toMatchObject({ first_name: 'Silinmiş', last_name: '', title: '', special_case: null, has_photo: false, employee_no: kemal.employeeNo, department_id: kemal.departmentId, unit_id: kemal.unitId, active: false });
    expect(decryptPay(t.config.payEncKey, row.pay_amount_enc)).toBe(0);
    expect(row.purged_at).not.toBeNull();
    expect(await blobs.get(`${kemal.id}.webp`)).toBeNull();
    const tRow = (await db.query('select first_name from people where id = $1', [tolga.id])).rows[0];
    expect(tRow.first_name).toBe('Tolga');

    const rows = await auditRows(db, 'privacy.retention');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_id).toBeNull();
    expect(rows[0]!.detail).toMatchObject({ count: 1, leaverPurgeDays: 30 });
    // Canlı yapı hâlâ okunur (şifreli sıfır çözülür).
    const after = await getOrg(t.app, user);
    expect(after.people.find((p) => p.id === kemal.id)).toMatchObject({ firstName: 'Silinmiş', payAmount: 0, active: false });
    // İkinci çalıştırma: yeni silinecek yok.
    expect(await purgeLeavers(db, now, { payKey: t.config.payEncKey, blobs })).toBe(0);
    expect(await auditRows(db, 'privacy.retention')).toHaveLength(1);
  });

  it('null iken hiçbir şey silinmez', async () => {
    const now = new Date();
    const kemal = byName(await getOrg(t.app, admin), 'Kemal');
    // Final fix wave F-A3: ayrılış artık işe başlamadan önce olamaz (400 leftAtRange). Eski `daysAgo(now, 4000)` Kemal'in
    // işe başlamasından (2025-12-24) önceydi ve çağrı sessizce 400 dönüp testi boşa çıkarıyordu; en eski geçerli gün kullanılır.
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: kemal.startDate })).statusCode).toBe(200);
    const blobs = new LocalBlobStore(join(data.dir, 'photos'), 'test');
    expect(await purgeLeavers(db, now, { payKey: t.config.payEncKey, blobs })).toBe(0);
    await send('PUT', '/api/settings/retention', { leaverPurgeDays: null });
    expect(await purgeLeavers(db, now, { payKey: t.config.payEncKey, blobs })).toBe(0);
    expect((await db.query('select first_name from people where id = $1', [kemal.id])).rows[0].first_name).toBe('Kemal');
    expect(await auditRows(db, 'privacy.retention')).toHaveLength(0);
  });
});

it('yazma uçları Origin olmadan 403 (CSRF ilk)', async () => {
  const p = byName(await getOrg(t.app, admin), 'Kemal');
  const r = await t.app.inject({ method: 'PATCH', url: `/api/people/${p.id}`, headers: { cookie: admin.cookie, 'x-csrf-token': admin.csrf }, payload: { firstName: 'X' } });
  expect(r.statusCode).toBe(403);
  const r2 = await t.app.inject({ method: 'PATCH', url: `/api/people/${p.id}`, headers: { cookie: admin.cookie, origin: TEST_ORIGIN }, payload: { firstName: 'X' } });
  expect(r2.statusCode).toBe(403);
});

describe('ayrılış tarihi sınırları ve saklama saati (F-A3)', () => {
  const istanbulDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

  it('işe başlamadan önceki ya da bugün+366 günden sonraki ayrılış 400 leftAtRange; sınırlar kabul; reddedilende hiçbir şey yazılmaz', async () => {
    const s = await getOrg(t.app, admin);
    const kemal = byName(s, 'Kemal');
    const tolga = byName(s, 'Tolga');
    const today = istanbulDay(new Date());
    const before = await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: plusDays(kemal.startDate!, -1) });
    expect(before.statusCode).toBe(400);
    expect(before.json()).toEqual({ error: 'leftAtRange' });
    const far = await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: plusDays(today, 367) });
    expect(far.statusCode).toBe(400);
    expect(far.json()).toEqual({ error: 'leftAtRange' });
    expect(await version()).toBe(1);
    expect(await auditRows(db, 'person.leave')).toHaveLength(0);
    // Sınırların kendisi geçerli.
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: kemal.startDate })).statusCode).toBe(200);
    expect((await send('POST', `/api/people/${tolga.id}/leave`, { leftAt: plusDays(today, 366) })).statusCode).toBe(200);
  });

  it('çok eski ayrılış tarihi girilen kişi hemen silinmez: saklama süresi kaydın girildiği günden de sayılır', async () => {
    const now = new Date();
    const dilara = byName(await getOrg(t.app, admin), 'Dilara');
    // İşe başlamadan sonra ama saklama süresinden (365 gün) çok önce.
    const oldLeave = plusDays(dilara.startDate!, 30);
    expect((await send('POST', `/api/people/${dilara.id}/leave`, { leftAt: oldLeave })).statusCode).toBe(200);
    await send('PUT', '/api/settings/retention', { leaverPurgeDays: 365 });
    const blobs = new LocalBlobStore(join(data.dir, 'photos'), 'test');
    expect(await purgeLeavers(db, now, { payKey: t.config.payEncKey, blobs })).toBe(0);
    expect((await db.query('select first_name, left_at from people where id = $1', [dilara.id])).rows[0]).toEqual({ first_name: 'Dilara', left_at: oldLeave });
    // Kayıt gününden 365 gün sonra hâlâ durur; 366. gün geçince silinir.
    expect(await purgeLeavers(db, new Date(now.getTime() + 365 * 86400_000), { payKey: t.config.payEncKey, blobs })).toBe(0);
    expect(await purgeLeavers(db, new Date(now.getTime() + 367 * 86400_000), { payKey: t.config.payEncKey, blobs })).toBe(1);
    expect((await db.query('select first_name from people where id = $1', [dilara.id])).rows[0].first_name).toBe('Silinmiş');
  });
});

// ---- ARGE payı Teknopark'ta (2026-12-10): hastane sırası, ARGE hastanesi işareti, canlı efor ----

/** Küçük tohumda tek hastane var: iki hastane daha eklenir (H2, H3). Sürüm 3 olur. */
async function threeHospitals(): Promise<string[]> {
  for (const [code, sortOrder] of [['H2', 2], ['H3', 3]] as const) {
    const r = await send('POST', '/api/hospitals', { code, name: `Hastane ${code}`, isDistributor: false, sortOrder });
    expect(r.statusCode).toBe(201);
  }
  return (await getOrg(t.app, admin)).hospitals.map((h) => h.id);
}

describe('PUT /api/hospitals/order', () => {
  it('tam permütasyon 200 { version }; GET /api/org yeni sırada (sortOrder 0..n-1); denetim hospital.reorder', async () => {
    const ids = await threeHospitals();
    const want = [ids[2]!, ids[0]!, ids[1]!];
    const r = await send('PUT', '/api/hospitals/order', { ids: want });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ version: 4 });
    expect(r.headers['cache-control']).toBe('no-store');
    const s = await getOrg(t.app, user);
    expect(s.hospitals.map((h) => h.id)).toEqual(want);
    expect(s.hospitals.map((h) => h.sortOrder)).toEqual([0, 1, 2]);
    const rows = await auditRows(db, 'hospital.reorder');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor_id).toBe(admin.userId);
    expect(rows[0]!.detail).toEqual({ before: ids, after: want });
  });

  it('eksik, fazla, tekrarlı ya da biçimsiz kimlik 400; hiçbir şey yazılmaz', async () => {
    const ids = await threeHospitals();
    const v = await version();
    for (const bad of [
      [ids[0]!, ids[1]!],
      [...ids, randomUUID()],
      [ids[0]!, ids[1]!, ids[1]!],
      [ids[0]!, ids[1]!, randomUUID()],
      [ids[0]!, ids[1]!, 'x'],
      [],
    ]) {
      const r = await send('PUT', '/api/hospitals/order', { ids: bad });
      expect(r.statusCode).toBe(400);
    }
    expect((await send('PUT', '/api/hospitals/order', { ids, extra: 1 })).statusCode).toBe(400);
    const r = await send('PUT', '/api/hospitals/order', { ids: [ids[0]!, ids[1]!, ids[1]!] });
    expect(r.json()).toEqual({ error: 'invalidOrder' });
    expect(await version()).toBe(v);
    expect(await auditRows(db, 'hospital.reorder')).toHaveLength(0);
  });

  it('user 403; CSRF yok 403', async () => {
    const ids = await threeHospitals();
    const v = await version();
    expect((await send('PUT', '/api/hospitals/order', { ids: [...ids].reverse() }, user)).statusCode).toBe(403);
    const r = await t.app.inject({ method: 'PUT', url: '/api/hospitals/order', headers: { cookie: admin.cookie, origin: TEST_ORIGIN }, payload: { ids: [...ids].reverse() } });
    expect(r.statusCode).toBe(403);
    expect(await version()).toBe(v);
  });
});

describe('ARGE hastanesi işareti (isRd)', () => {
  const rdIds = async () => (await db.query('select id from hospitals where is_rd order by id')).rows.map((r) => r.id as string);

  it('PATCH isRd:true açar; başka hastanede açınca önceki kapanır (en çok bir); denetimde önce/sonra', async () => {
    const ids = await threeHospitals();
    const r1 = await send('PATCH', `/api/hospitals/${ids[1]}`, { isRd: true });
    expect(r1.statusCode).toBe(200);
    let s = await getOrg(t.app, user);
    expect(s.hospitals.filter((h) => h.isRd === true).map((h) => h.id)).toEqual([ids[1]]);
    const r2 = await send('PATCH', `/api/hospitals/${ids[2]}`, { isRd: true });
    expect(r2.statusCode).toBe(200);
    s = await getOrg(t.app, user);
    expect(s.hospitals.filter((h) => h.isRd === true).map((h) => h.id)).toEqual([ids[2]]);
    expect(await rdIds()).toEqual([ids[2]]);
    const rows = await auditRows(db, 'hospital.update');
    expect(rows.map((x) => x.detail)).toEqual([
      { before: { isRd: false }, after: { isRd: true } },
      { before: { isRd: false }, after: { isRd: true }, rdClearedFrom: [ids[1]] },
    ]);
    // Kapatma: hiçbir hastanede açık değil
    expect((await send('PATCH', `/api/hospitals/${ids[2]}`, { isRd: false })).statusCode).toBe(200);
    expect(await rdIds()).toEqual([]);
  });

  it('POST isRd:true yeni hastaneyi ARGE hastanesi yapar, öncekini kapatır; verilmezse kapalı', async () => {
    const ids = await threeHospitals();
    await send('PATCH', `/api/hospitals/${ids[0]}`, { isRd: true });
    const r = await send('POST', '/api/hospitals', { code: 'TP', name: 'Teknopark', isDistributor: false, sortOrder: 9, isRd: true });
    expect(r.statusCode).toBe(201);
    expect(await rdIds()).toEqual([(r.json() as { id: string }).id]);
    const s = await getOrg(t.app, user);
    expect(s.hospitals.find((h) => h.code === 'H2')!.isRd ?? false).toBe(false);
  });

  it('geçersiz değer 400; user 403; değişmeyen değer sürümü artırmaz', async () => {
    const ids = await threeHospitals();
    const v = await version();
    expect((await send('PATCH', `/api/hospitals/${ids[1]}`, { isRd: 'evet' })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/hospitals/${ids[1]}`, { isRd: true }, user)).statusCode).toBe(403);
    expect((await send('PATCH', `/api/hospitals/${ids[1]}`, { isRd: false })).statusCode).toBe(200);
    expect(await version()).toBe(v);
  });
});

describe('PATCH /api/people/:id { effort } (canlı efor)', () => {
  it('geçerli dağılım yazılır; GET aynı eforu döner; sürüm artar; denetimde efor önce/sonra, maaş yok', async () => {
    const ids = await threeHospitals();
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const v = await version();
    const effort = [{ hospitalId: ids[0]!, bp: 6000 }, { hospitalId: ids[2]!, bp: 4000 }];
    const r = await send('PATCH', `/api/people/${p.id}`, { effort });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ id: p.id, version: v + 1 });
    const q = (await getOrg(t.app, user)).people.find((x) => x.id === p.id)!;
    expect(q.effort).toEqual(effort);
    expect(q.payAmount).toBe(p.payAmount);
    const rows = await auditRows(db, 'person.update');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toEqual({ before: { effort: p.effort }, after: { effort } });
    expect(JSON.stringify(rows[0]!.detail)).not.toMatch(/pay/i);
  });

  it('toplam 10000 değil 400 effortSum; bilinmeyen ya da tekrarlı hastane 400 effortHospital; boş/0 bp 400; hata metninde tutar yok', async () => {
    const ids = await threeHospitals();
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const v = await version();
    const sum = await send('PATCH', `/api/people/${p.id}`, { effort: [{ hospitalId: ids[0]!, bp: 6000 }, { hospitalId: ids[1]!, bp: 3999 }] });
    expect(sum.statusCode).toBe(400);
    expect(sum.json()).toEqual({ error: 'effortSum' });
    const unknown = await send('PATCH', `/api/people/${p.id}`, { effort: [{ hospitalId: randomUUID(), bp: 10000 }] });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: 'effortHospital' });
    const dup = await send('PATCH', `/api/people/${p.id}`, { effort: [{ hospitalId: ids[0]!, bp: 5000 }, { hospitalId: ids[0]!, bp: 5000 }] });
    expect(dup.statusCode).toBe(400);
    expect(dup.json()).toEqual({ error: 'effortHospital' });
    for (const bad of [[], [{ hospitalId: ids[0]!, bp: 0 }, { hospitalId: ids[1]!, bp: 10000 }], [{ hospitalId: ids[0]!, bp: 10000, x: 1 }], [{ hospitalId: 'x', bp: 10000 }]]) {
      expect((await send('PATCH', `/api/people/${p.id}`, { effort: bad })).statusCode).toBe(400);
    }
    expect(await version()).toBe(v);
    expect(await auditRows(db, 'person.update')).toHaveLength(0);
  });

  it('user 403; CSRF yok 403; ayrılmış kişi 409 inactive', async () => {
    const ids = await threeHospitals();
    const s = await getOrg(t.app, admin);
    const p = byName(s, 'Dilara');
    const effort = [{ hospitalId: ids[1]!, bp: 10000 }];
    const v = await version();
    expect((await send('PATCH', `/api/people/${p.id}`, { effort }, user)).statusCode).toBe(403);
    const r = await t.app.inject({ method: 'PATCH', url: `/api/people/${p.id}`, headers: { cookie: admin.cookie, origin: TEST_ORIGIN }, payload: { effort } });
    expect(r.statusCode).toBe(403);
    expect(await version()).toBe(v);
    const kemal = byName(s, 'Kemal');
    expect((await send('POST', `/api/people/${kemal.id}/leave`, { leftAt: '2026-12-01' })).statusCode).toBe(200);
    const gone = await send('PATCH', `/api/people/${kemal.id}`, { effort });
    expect(gone.statusCode).toBe(409);
    expect(gone.json()).toEqual({ error: 'inactive' });
  });

  it('efor ve ARGE birlikte tek istekte; denetimde ikisi de', async () => {
    const ids = await threeHospitals();
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const effort = [{ hospitalId: ids[1]!, bp: 6000 }]; // Kural A (Task 2b): efor %60 + ARGE %40
    expect((await send('PATCH', `/api/people/${p.id}`, { effort, rdBp: 4000 })).statusCode).toBe(200);
    const q = (await getOrg(t.app, user)).people.find((x) => x.id === p.id)!;
    expect(q).toMatchObject({ effort, rdBp: 4000 });
    expect((await auditRows(db, 'person.update'))[0]!.detail).toEqual({ before: { rdBp: 0, effort: p.effort }, after: { rdBp: 4000, effort } });
  });
});

// ---- Kural A (kullanıcı, 2026-12-10): "hastaneler toplamı ve arge efor toplamının 100 olması lazım" ----
describe('Kural A: hastane eforu + ARGE = %100 (canlı kişi uçları)', () => {
  it('PATCH {rdBp: 4000} tek başına (efor %100) → 400 effortSum; tutar yok; sürüm ve denetim değişmez', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const v = await version();
    const r = await send('PATCH', `/api/people/${p.id}`, { rdBp: 4000 });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'effortSum' });
    expect(await version()).toBe(v);
    expect(await auditRows(db, 'person.update')).toHaveLength(0);
  });

  it('PATCH {effort: [AH 6000], rdBp: 4000} → 200; sonra yalnız efor (AH 3000 + H2 3000) kayıtlı ARGE ile → 200; efor %100 → 400', async () => {
    const ids = await threeHospitals();
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const r = await send('PATCH', `/api/people/${p.id}`, { effort: [{ hospitalId: ids[0]!, bp: 6000 }], rdBp: 4000 });
    expect(r.statusCode).toBe(200);
    expect((await getOrg(t.app, user)).people.find((x) => x.id === p.id)).toMatchObject({ effort: [{ hospitalId: ids[0]!, bp: 6000 }], rdBp: 4000 });
    const split = [{ hospitalId: ids[0]!, bp: 3000 }, { hospitalId: ids[1]!, bp: 3000 }];
    expect((await send('PATCH', `/api/people/${p.id}`, { effort: split })).statusCode).toBe(200);
    const full = await send('PATCH', `/api/people/${p.id}`, { effort: [{ hospitalId: ids[0]!, bp: 10000 }] });
    expect(full.statusCode).toBe(400);
    expect(full.json()).toEqual({ error: 'effortSum' });
    // ARGE değişip toplam yine %100: rdBp tek başına geçerli değil (efor 6000 + 5000)
    expect((await send('PATCH', `/api/people/${p.id}`, { rdBp: 5000 })).json()).toEqual({ error: 'effortSum' });
    expect((await getOrg(t.app, user)).people.find((x) => x.id === p.id)).toMatchObject({ effort: split, rdBp: 4000 });
  });

  it('ARGE %100 ve efor boş → 200 (efor silinir); ARGE < %100 iken boş efor 400 effortSum', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    const bad = await send('PATCH', `/api/people/${p.id}`, { effort: [], rdBp: 9000 });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'effortSum' });
    expect((await send('PATCH', `/api/people/${p.id}`, { effort: [], rdBp: 10000 })).statusCode).toBe(200);
    expect((await getOrg(t.app, user)).people.find((x) => x.id === p.id)).toMatchObject({ effort: [], rdBp: 10000 });
    expect((await db.query('select count(*)::int n from efforts where person_id = $1', [p.id])).rows[0].n).toBe(0);
  });

  it('ad düzeltmesi (efor/ARGE yok) Kural A denetimine girmez', async () => {
    const p = byName(await getOrg(t.app, admin), 'Dilara');
    expect((await send('PATCH', `/api/people/${p.id}`, { title: 'Uzman' })).statusCode).toBe(200);
  });

  it('işe giriş: efor %100 + ARGE %40 → 400 effortSum; efor %60 + ARGE %40 → 201; efor verilmez + ARGE %40 → kadroya %60', async () => {
    const s = await getOrg(t.app, admin);
    const burcu = byName(s, 'Burcu');
    const h = s.hospitals[0]!.id;
    const hire = (employeeNo: string, over: object) => ({
      employeeNo, firstName: 'Yeni', lastName: 'Kişi', title: 'Teknisyen', payType: 'net', payAmount: 4_500_000, sgkIncentive: false,
      specialCase: null, departmentId: burcu.departmentId, unitId: burcu.unitId, managerId: burcu.id, payrollHospitalId: h, startDate: '2026-12-01', ...over,
    });
    const v = await version();
    const bad = await send('POST', '/api/people', hire('S910001', { effort: [{ hospitalId: h, bp: 10000 }], rdBp: 4000 }));
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'effortSum' });
    expect(await version()).toBe(v);
    const ok = await send('POST', '/api/people', hire('S910002', { effort: [{ hospitalId: h, bp: 6000 }], rdBp: 4000 }));
    expect(ok.statusCode).toBe(201);
    const dflt = await send('POST', '/api/people', hire('S910003', { rdBp: 4000 }));
    expect(dflt.statusCode).toBe(201);
    const full = await send('POST', '/api/people', hire('S910004', { rdBp: 10000 }));
    expect(full.statusCode).toBe(201);
    const after = await getOrg(t.app, admin);
    const get = (r: typeof ok) => after.people.find((x) => x.id === (r.json() as { id: string }).id)!;
    expect(get(ok)).toMatchObject({ effort: [{ hospitalId: h, bp: 6000 }], rdBp: 4000 });
    expect(get(dflt)).toMatchObject({ effort: [{ hospitalId: h, bp: 6000 }], rdBp: 4000 });
    expect(get(full)).toMatchObject({ effort: [], rdBp: 10000 });
  });
});
