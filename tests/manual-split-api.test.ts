// Elle dağıtım (2026-12-22): senaryo işlemi → onay → canlı tablo; hastane düzeltmesi, yedek ve Excel dışa aktarma.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EffortShare, OpBody, OrgState } from '@os/domain';
import { openBackup, sealBackup } from '../server/src/backup/format.ts';
import type { Db } from '../server/src/db.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, getOrg, multipart, resetOrg, tempDataDir } from './helpers/org.ts';
import { readBook, sheetRows } from './helpers/xlsx.ts';

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };
let live: OrgState;

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); await data.cleanup(); });
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
  // Küçük tohumda yalnız GM (dağıtıcı) var: iki hedef hastane eklenir
  for (const [code, name, sortOrder] of [['MRK', 'Merkez Hastanesi', 1], ['GNY', 'Güney Hastanesi', 2]] as const) {
    const r = await t.app.inject({ method: 'POST', url: '/api/hospitals', headers: admin.headers, payload: { code, name, isDistributor: false, sortOrder } });
    expect(r.statusCode, r.body).toBe(201);
  }
  live = await getOrg(t.app, admin);
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

const send = (method: 'POST' | 'PATCH', url: string, payload?: unknown, s: Session = admin) =>
  t.app.inject({ method, url, headers: s.headers, ...(payload === undefined ? {} : { payload: payload as object }) });
const hosp = (s: OrgState, code: string) => s.hospitals.find((h) => h.code === code)!;
const rule = (): EffortShare[] => [{ hospitalId: hosp(live, 'MRK').id, bp: 6000 }, { hospitalId: hosp(live, 'GNY').id, bp: 4000 }];
const setSplit = (split: EffortShare[] | null): OpBody => ({ kind: 'setManualSplit', hospitalId: hosp(live, 'GM').id, split });

async function scenarioWith(bodies: OpBody[]): Promise<{ id: string; revision: number }> {
  const c = await send('POST', '/api/scenarios', { name: 'Elle dağıtım', raisePct: 0, paramsYear: 2026 });
  expect(c.statusCode).toBe(201);
  const id = (c.json() as { id: string }).id;
  let revision = 0;
  for (const body of bodies) {
    const r = await send('POST', `/api/scenarios/${id}/ops`, { body, revision });
    expect(r.statusCode, r.body).toBe(201);
    revision = (r.json() as { revision: number }).revision;
  }
  return { id, revision };
}
async function approveWith(bodies: OpBody[]): Promise<void> {
  const { id, revision } = await scenarioWith(bodies);
  const r = await send('POST', `/api/scenarios/${id}/approve`, { revision });
  expect(r.statusCode, r.body).toBe(200);
}

describe('elle dağıtım: tohum', () => {
  it('tohum yüklemesi kural tablosunu boşaltır (önceki testin onayladığı kural taşınmaz)', async () => {
    await db.query("insert into hospital_manual_split(distributor_id, target_hospital_id, bp) values (gen_random_uuid(), gen_random_uuid(), 10000)");
    await resetOrg(db);
    expect((await db.query('select count(*)::int n from hospital_manual_split')).rows[0].n).toBe(0);
  });
});

describe('elle dağıtım: senaryo ve onay', () => {
  it('işlem senaryoda kalır; onayla canlıya yazılır; null ile kaldırılır; denetim', async () => {
    const { id } = await scenarioWith([setSplit(rule())]);
    expect(hosp(await getOrg(t.app, user), 'GM').manualSplit).toBeUndefined();
    const sc = (await t.app.inject({ method: 'GET', url: `/api/scenarios/${id}`, headers: { cookie: user.cookie } }));
    expect(sc.statusCode).toBe(200);
    expect((sc.json() as { ops: { body: OpBody }[] }).ops.map((o) => o.body)).toEqual([setSplit(rule())]);
    const au = await auditRows(db, 'scenario.op.add');
    expect(au.map((a) => a.detail.kind)).toEqual(['setManualSplit']);

    await approveWith([setSplit(rule())]);
    const after = await getOrg(t.app, user);
    expect(hosp(after, 'GM').manualSplit).toEqual(rule());
    expect((await db.query('select count(*)::int n from hospital_manual_split')).rows[0].n).toBe(2);

    await approveWith([setSplit(null)]);
    expect(hosp(await getOrg(t.app, user), 'GM').manualSplit).toBeUndefined();
    expect((await db.query('select count(*)::int n from hospital_manual_split')).rows[0].n).toBe(0);
  });

  it('user rolü işlem ekleyemez (403); CSRF olmadan 403', async () => {
    const { id } = await scenarioWith([]);
    expect((await send('POST', `/api/scenarios/${id}/ops`, { body: setSplit(rule()), revision: 0 }, user)).statusCode).toBe(403);
    const r = await t.app.inject({ method: 'POST', url: `/api/scenarios/${id}/ops`, headers: { cookie: admin.cookie }, payload: { body: setSplit(rule()), revision: 0 } });
    expect(r.statusCode).toBe(403);
  });

  it('geçersiz kural 400 (Σ ≠ 10000 Zod geçer ama işlem uygulanamaz; bp 0 Zod reddi)', async () => {
    const { id } = await scenarioWith([]);
    const bad = await send('POST', `/api/scenarios/${id}/ops`, { body: setSplit([{ hospitalId: hosp(live, 'MRK').id, bp: 0 }]), revision: 0 });
    expect(bad.statusCode).toBe(400);
  });
});

describe('elle dağıtım: canlı kural korunur', () => {
  beforeEach(async () => { await approveWith([setSplit(rule())]); });

  it('hastane düzeltmesi (ad değişikliği) kuralı silmez', async () => {
    const gm = hosp(live, 'GM');
    const p = await send('PATCH', `/api/hospitals/${gm.id}`, { name: 'Genel Müdürlük A.Ş.' });
    expect(p.statusCode, p.body).toBe(200);
    expect(hosp(await getOrg(t.app, user), 'GM').manualSplit).toEqual(rule());
  });

  it('tabloyu içermeyen eski yedek geri yüklenince kural korunur; bilinmeyen hastaneye başvuran kalıntı yok sayılır', async () => {
    const file = (await t.app.inject({ method: 'GET', url: '/api/backup/download', headers: { cookie: admin.cookie } })).rawPayload;
    const restore = async (mutate: (p: ReturnType<typeof openBackup>) => void) => {
      const p = openBackup(t.config.payEncKey, file);
      mutate(p);
      const m = multipart('file', 'yedek.osyedek', 'application/octet-stream', sealBackup(t.config.payEncKey, p));
      const r = await t.app.inject({ method: 'POST', url: '/api/backup/restore', headers: { ...admin.headers, ...m.headers }, payload: m.payload });
      expect(r.statusCode, r.body).toBe(200);
    };
    await restore((p) => {
      delete p.tables.hospital_manual_split;
      p.migrations = p.migrations.filter((x) => !x.startsWith('020'));
    });
    expect(hosp(await getOrg(t.app, user), 'GM').manualSplit).toEqual(rule());

    // Kalıntı: bilinmeyen hedef → kural yüklenmez, hata yok
    await db.query('update hospital_manual_split set target_hospital_id = gen_random_uuid() where bp = 4000');
    const r = await t.app.inject({ method: 'GET', url: '/api/org', headers: { cookie: user.cookie } });
    expect(r.statusCode).toBe(200);
    expect(hosp(r.json() as OrgState, 'GM').manualSplit).toBeUndefined();
  });

  it('Excel dağıtım dışa aktarımında kural etkinken "Manuel dağıtım" satırı var, kural yokken yok', async () => {
    const gm = hosp(live, 'GM');
    const flat = async () => sheetRows(await readBook((await t.app.inject({ method: 'GET', url: `/api/excel/allocation?hospitalId=${gm.id}`, headers: { cookie: user.cookie } })).rawPayload), 'Dağıtım').flat();
    expect(await flat()).toContain('Manuel dağıtım');
    await approveWith([setSplit(null)]);
    expect(await flat()).not.toContain('Manuel dağıtım');
  });
});
