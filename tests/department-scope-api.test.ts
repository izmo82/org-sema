// Departman bazlı kullanıcı yetkisi (docs/superpowers/specs/2026-12-11-departman-yetkisi-design.md): yönetici kullanıcıya
// tek, birden çok ya da tüm departmanları verir; kapsamlı kullanıcıya diğer departmanların kişi ve ücreti hiç gelmez.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OrgState } from '@os/domain';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { auditRows, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

let t: TestApp;
let db: Db;
let admin: Session;
let user: Session;
let full: OrgState;
let d1: string;
let d2: string;
let data: { dir: string; cleanup(): Promise<void> };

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
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
  full = await getOrg(t.app, admin);
  [d1, d2] = full.departments.map((d) => d.id) as [string, string];
});
afterEach(async () => { await cleanupTestUsers(db); });

const setDeps = (id: string, departments: 'all' | string[], s: Session = admin) =>
  t.app.inject({ method: 'PATCH', url: `/api/users/${id}`, headers: s.headers, payload: { departments } });
const get = (url: string, s: Session = user) => t.app.inject({ method: 'GET', url, headers: { cookie: s.cookie } });
const peopleOf = (o: OrgState, dep: string) => o.people.filter((p) => p.departmentId === dep);

describe('varsayılan ve yönetim', () => {
  it('mevcut kullanıcı tüm departmanları görür (gerileme yok); /api/auth/me kapsamı döner', async () => {
    expect((await getOrg(t.app, user)).people).toEqual(full.people);
    expect((await get('/api/auth/me')).json().user.scope).toEqual({ all: true });
    const list = (await get('/api/users', admin)).json() as { id: string; departments: unknown }[];
    expect(list.find((u) => u.id === user.userId)!.departments).toBe('all');
  });

  it('tek departman: yalnız o departmanın kişileri; diğerinin kimliği ve ücreti yanıtta yok', async () => {
    const r = await setDeps(user.userId, [d2]);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().departments).toEqual([d2]);
    const o = await getOrg(t.app, user);
    expect(o.departments.map((d) => d.id)).toEqual([d2]);
    expect(o.people.map((p) => p.id).sort()).toEqual(peopleOf(full, d2).map((p) => p.id).sort());
    expect(o.hospitals).toEqual(full.hospitals);
    const body = JSON.stringify(o);
    for (const p of peopleOf(full, d1)) expect(body).not.toContain(p.id);
    expect((await get('/api/auth/me')).json().user.scope).toEqual({ all: false, departmentIds: [d2] });
  });

  it('birden çok departman ve tekrar tüm departmanlar', async () => {
    await setDeps(user.userId, [d1, d2]);
    expect((await getOrg(t.app, user)).people).toHaveLength(full.people.length);
    expect((await get('/api/auth/me')).json().user.scope.all).toBe(false);
    await setDeps(user.userId, 'all');
    expect((await get('/api/auth/me')).json().user.scope).toEqual({ all: true });
  });

  it('boş liste, bilinmeyen departman ve geçersiz değer reddedilir; hiçbir şey değişmez', async () => {
    expect((await setDeps(user.userId, [])).statusCode).toBe(400);
    const u = await setDeps(user.userId, [randomUUID()]);
    expect(u.statusCode).toBe(400);
    expect(u.json().error).toBe('unknownDepartment');
    const bad = await t.app.inject({ method: 'PATCH', url: `/api/users/${user.userId}`, headers: admin.headers, payload: { departments: 'hepsi' } });
    expect(bad.statusCode).toBe(400);
    expect((await get('/api/auth/me')).json().user.scope).toEqual({ all: true });
  });

  it('yalnız yönetici değiştirebilir; denetim kaydına önce/sonra yazılır', async () => {
    expect((await setDeps(user.userId, [d1], user)).statusCode).toBe(403);
    await setDeps(user.userId, [d1]);
    const a = await auditRows(db, 'user.update');
    expect(a.at(-1)!.detail).toMatchObject({ before: { departments: 'all' }, after: { departments: [d1] } });
  });

  it('yeni kullanıcı departmanla eklenir; varsayılan tüm departmanlar', async () => {
    const r1 = await t.app.inject({ method: 'POST', url: '/api/users', headers: admin.headers, payload: { email: `a-${randomUUID().slice(0, 6)}@test.local`, role: 'user', departments: [d1] } });
    expect(r1.statusCode, r1.body).toBe(201);
    expect(r1.json().departments).toEqual([d1]);
    const r2 = await t.app.inject({ method: 'POST', url: '/api/users', headers: admin.headers, payload: { email: `b-${randomUUID().slice(0, 6)}@test.local`, role: 'user' } });
    expect(r2.json().departments).toBe('all');
    const r3 = await t.app.inject({ method: 'POST', url: '/api/users', headers: admin.headers, payload: { email: `c-${randomUUID().slice(0, 6)}@test.local`, role: 'user', departments: [randomUUID()] } });
    expect(r3.statusCode).toBe(400);
    expect((await db.query('select 1 from users where email like $1', ['c-%@test.local'])).rowCount).toBe(0);
  });

  it('yönetici, kayıtlı kapsamı ne olursa olsun tüm departmanları görür', async () => {
    await db.query('update users set all_departments = false where id = $1', [admin.userId]);
    expect((await getOrg(t.app, admin)).people).toHaveLength(full.people.length);
  });
});

describe('kapsamlı kullanıcının ekranları', () => {
  beforeEach(async () => { await setDeps(user.userId, [d2]); });

  it('Bütçe ve Excel dışa aktarmaları kapalı (403); tüm departmanları gören kullanıcıya açık', async () => {
    const h = full.hospitals[0]!.id;
    for (const url of ['/api/budget/2026', '/api/budget/2026/versions', '/api/excel/staff', `/api/excel/allocation?hospitalId=${h}`]) {
      expect((await get(url)).statusCode, url).toBe(403);
    }
    await setDeps(user.userId, 'all');
    for (const url of ['/api/budget/2026', '/api/excel/staff']) expect((await get(url)).statusCode, url).not.toBe(403);
  });

  it('kapsam dışındaki kişinin fotoğrafı 404, kapsamdakinin 200', async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#335' } }).png().toBuffer();
    const put = async (id: string) => {
      const m = multipart('file', 'a.png', 'image/png', png);
      const r = await t.app.inject({ method: 'PUT', url: `/api/people/${id}/photo`, headers: { ...admin.headers, ...m.headers }, payload: m.payload });
      expect(r.statusCode, r.body).toBe(200);
    };
    const out = peopleOf(full, d1)[0]!.id;
    const inn = peopleOf(full, d2)[0]!.id;
    await put(out);
    await put(inn);
    expect((await get(`/api/people/${out}/photo`)).statusCode).toBe(404);
    expect((await get(`/api/people/${inn}/photo`)).statusCode).toBe(200);
    expect((await get(`/api/people/${out}/photo`, admin)).statusCode).toBe(200);
  });

  it('senaryo: yalnız kendi departmanının işlemleri ve hesaplanmış payı; diğerinin ücreti yanıtta yok', async () => {
    const sc = (await t.app.inject({ method: 'POST', url: '/api/scenarios', headers: admin.headers, payload: { name: 'Kapsam', raisePct: 0, paramsYear: 2026 } })).json() as { id: string; revision: number };
    const pOut = peopleOf(full, d1)[0]!;
    const pIn = peopleOf(full, d2)[0]!;
    let rev = sc.revision;
    for (const [p, amount] of [[pOut, 987_654_321], [pIn, 123_456_789]] as const) {
      const r = await t.app.inject({ method: 'POST', url: `/api/scenarios/${sc.id}/ops`, headers: admin.headers,
        payload: { body: { kind: 'setPay', personId: p.id, payType: p.payType, payAmount: amount }, revision: rev } });
      expect(r.statusCode, r.body).toBe(201);
      rev = r.json().revision;
    }
    const d = await get(`/api/scenarios/${sc.id}`);
    expect(d.statusCode).toBe(200);
    expect(d.body).not.toContain('987654321');
    expect(d.body).not.toContain(pOut.id);
    const j = d.json();
    expect(j.ops).toHaveLength(1);
    expect(j.scoped.state.people.find((p: { id: string }) => p.id === pIn.id).payAmount).toBe(123_456_789);
    const adminView = (await get(`/api/scenarios/${sc.id}`, admin)).json();
    expect(adminView.ops).toHaveLength(2);
    expect(adminView.scoped).toBeUndefined();
    const listU = (await get('/api/scenarios')).json() as { id: string; opCount: number }[];
    const listA = (await get('/api/scenarios', admin)).json() as { id: string; opCount: number }[];
    expect(listU.find((s) => s.id === sc.id)!.opCount).toBe(1);
    expect(listA.find((s) => s.id === sc.id)!.opCount).toBe(2);
  });

  it('kapsam değişikliği açık oturumda bir sonraki istekte geçerli', async () => {
    expect((await getOrg(t.app, user)).departments).toHaveLength(1);
    await setDeps(user.userId, 'all');
    expect((await getOrg(t.app, user)).departments).toHaveLength(2);
  });

  it('departman silinince kapsamdan düşer (yabancı anahtar zinciri)', async () => {
    await db.query('delete from user_departments where department_id = $1', [d2]);
    const o = await getOrg(t.app, user);
    expect(o.people).toEqual([]);
    expect(o.departments).toEqual([]);
  });
});

describe('yedekleme', () => {
  it('kullanıcının departman kapsamı yedekle gidip gelir', async () => {
    await setDeps(user.userId, [d2]);
    const file = (await get('/api/backup/download', admin)).rawPayload;
    await setDeps(user.userId, 'all');
    const m = multipart('file', 'y.osyedek', 'application/octet-stream', file);
    const r = await t.app.inject({ method: 'POST', url: '/api/backup/restore', headers: { ...admin.headers, ...m.headers }, payload: m.payload });
    expect(r.statusCode, r.body).toBe(200);
    expect((await get('/api/auth/me')).json().user.scope).toEqual({ all: false, departmentIds: [d2] });
    expect((await getOrg(t.app, user)).departments.map((d) => d.id)).toEqual([d2]);
  });
});
