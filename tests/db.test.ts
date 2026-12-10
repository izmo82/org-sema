import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { payrollParamsSchema } from '@os/cost';
import { scaleEffortForRd, validateState } from '@os/domain';
import { loadConfig } from '../server/src/config.ts';
import { decryptPay } from '../server/src/crypto.ts';
import { assertOrgDb, withTx, type Db } from '../server/src/db.ts';
import { migrate } from '../server/src/migrate.ts';
import { loadLive } from '../server/src/repo/org.ts';
import { SEED_PARAMS_2026, assertSeedAllowedEnv, buildSeedState, seed } from '../server/src/seed.ts';
import { TEST_URL, testDb } from './helpers/env.ts';

const key = loadConfig({ NODE_ENV: 'test' }).payEncKey;
let db: Db;
beforeAll(() => { db = testDb(); });
afterAll(async () => { await db.end(); });

const count = async (sql: string): Promise<number> => Number((await db.query<{ n: string }>(sql)).rows[0]!.n);

describe('assertOrgDb', () => {
  it('yalnız org_sema / org_sema_test', () => {
    expect(() => assertOrgDb('postgres://localhost:5432/org_sema')).not.toThrow();
    expect(() => assertOrgDb('postgres://u:p@h:5432/org_sema_test?sslmode=require')).not.toThrow();
    expect(() => assertOrgDb('postgres://localhost/intranet')).toThrow(/Yanlış veritabanı/);
    expect(() => assertOrgDb('postgres://localhost/video_portal_test')).toThrow();
    expect(() => assertOrgDb('postgres://localhost/org_sema_x')).toThrow();
    expect(() => assertOrgDb('postgres://localhost/org_sema', { test: true })).toThrow(/org_sema_test/);
    expect(() => assertOrgDb('postgres://localhost/org_sema_test', { test: true })).not.toThrow();
  });
  it('uçtan uca testlerin kendi veritabanı org_sema_e2e (Task 17 fix round 1 Z3): sunucu ve test korumasından geçer', () => {
    expect(() => assertOrgDb('postgres://localhost:5432/org_sema_e2e')).not.toThrow();
    expect(() => assertOrgDb('postgres://localhost:5432/org_sema_e2e', { test: true })).not.toThrow();
    expect(() => assertOrgDb('postgres://localhost/org_sema_e2e_x')).toThrow(/Yanlış veritabanı/);
    expect(() => assertOrgDb('postgres://localhost/org_sema', { test: true })).toThrow(/org_sema_e2e/);
  });
});

describe('migrate', () => {
  it('ikinci çalıştırma boş liste döner', async () => {
    await migrate(TEST_URL);
    expect(await migrate(TEST_URL)).toEqual([]);
  });

  it('test dışı veritabanını reddeder', async () => {
    await expect(migrate('postgres://localhost/intranet')).rejects.toThrow(/Yanlış veritabanı/);
  });

  it('beklenen tablolar var', async () => {
    const { rows } = await db.query<{ tablename: string }>(`select tablename from pg_tables where schemaname='public'`);
    const names = rows.map((r) => r.tablename);
    for (const t of ['hospitals', 'departments', 'units', 'people', 'efforts', 'org_meta', 'users', 'sessions',
      'audit_log', 'payroll_params', 'settings', 'scenarios', 'scenario_ops', 'import_batches', 'schema_migrations']) {
      expect(names).toContain(t);
    }
  });

  it('kısıtlar: efor bp aralığı, ücret tipi, rol, org_meta tek satır', async () => {
    await seed(db, { size: 'small', payKey: key });
    const p = (await db.query<{ id: string; hospital_id: string }>(
      'select p.id, e.hospital_id from people p join efforts e on e.person_id = p.id limit 1')).rows[0]!;
    await expect(db.query('insert into efforts(person_id, hospital_id, bp) values ($1,$2,0)', [p.id, p.hospital_id])).rejects.toThrow();
    await expect(db.query(`update people set pay_type = 'x' where id = $1`, [p.id])).rejects.toThrow();
    await expect(db.query(`insert into users(entra_tid, entra_oid, email, role) values ('t','o','a@b','root')`)).rejects.toThrow();
    await expect(db.query(`insert into org_meta(id, version, root_name) values (2, 1, 'x')`)).rejects.toThrow();
  });
});

describe('012: rd_bp', () => {
  it('012: rd_bp varsayılan 0 ve sınır denetimi', async () => {
    await seed(db, { size: 'small', payKey: key });
    const id = (await db.query<{ id: string }>('select id from people limit 1')).rows[0]!.id;
    expect((await db.query<{ rd_bp: number }>('select rd_bp from people where id = $1', [id])).rows[0]!.rd_bp).toBe(0);
    await expect(db.query('update people set rd_bp = 10001 where id = $1', [id])).rejects.toThrow();
    await expect(db.query('update people set rd_bp = -1 where id = $1', [id])).rejects.toThrow();
    await db.query('update people set rd_bp = 10000 where id = $1', [id]);
  });

  it('büyük tohum: her 5. aktif kişi (departman sırası) {2000,4000,5000} döngüsüyle; küçük tohum hepsi 0', () => {
    const active = buildSeedState('large').people.filter((p) => p.active);
    active.forEach((p, i) => expect(p.rdBp).toBe(i % 5 === 4 ? [2000, 4000, 5000][Math.floor(i / 5) % 3]! : 0));
    expect(active.some((p) => p.rdBp > 0)).toBe(true);
    expect(buildSeedState('large').people.filter((p) => !p.active).every((p) => p.rdBp === 0)).toBe(true);
    expect(buildSeedState('small').people.every((p) => p.rdBp === 0)).toBe(true);
  });

  it('büyük tohum DB\'ye yazılır ve geri okunur', async () => {
    await seed(db, { size: 'large', payKey: key });
    const n = await count('select count(*) n from people where rd_bp > 0');
    expect(n).toBe(buildSeedState('large').people.filter((p) => p.rdBp > 0).length);
    expect(n).toBeGreaterThan(0);
  });
});

describe('016: efor + ARGE = %100 (Kural A, kullanıcı 2026-12-10)', () => {
  const sql = () => readFile(join(import.meta.dirname, '../server/migrations/016_effort_plus_rd.sql'), 'utf8');
  /** Göçü (yeniden) uygular: tek transaction; Kural A'ya uyan kişilere dokunmaz (tekrar güvenli). */
  const runMigration = async () => { const text = await sql(); await withTx(db, async (c) => { await c.query(text); }); };
  const effortsOf = async (id: string) => (await db.query<{ code: string; bp: number }>(
    'select h.code, e.bp from efforts e join hospitals h on h.id = e.hospital_id where e.person_id = $1 order by h.sort_order, h.code', [id])).rows;

  it('efor AH 5000 / KUH 5000, ARGE 4000 → AH 3000 / KUH 3000; tek hastane 10000 + ARGE 10000 → efor boş; uyanlar ve ARGE 0 değişmez; sürüm bir kez artar; tekrar çalıştırma bir şey değiştirmez', async () => {
    await seed(db, { size: 'large', payKey: key });
    const hs = (await db.query<{ id: string; code: string }>('select id, code from hospitals order by sort_order, code')).rows;
    const [h1, h2, h3] = [hs[0]!, hs[1]!, hs[2]!];
    const ids = (await db.query<{ id: string }>("select id from people where active and rd_bp = 0 order by employee_no limit 4")).rows.map((r) => r.id);
    const [a, b, c, d] = ids as [string, string, string, string];
    const setEffort = async (id: string, rd: number, rows: [string, number][]) => {
      await db.query('delete from efforts where person_id = $1', [id]);
      await db.query('update people set rd_bp = $2 where id = $1', [id, rd]);
      for (const [h, bp] of rows) await db.query('insert into efforts(person_id, hospital_id, bp) values ($1, $2, $3)', [id, h, bp]);
    };
    await setEffort(a, 4000, [[h1.id, 5000], [h2.id, 5000]]); // eski veri: Kural A'yı bozar
    await setEffort(b, 10000, [[h3.id, 10000]]); // tam ARGE, eski efor
    await setEffort(c, 4000, [[h1.id, 3000], [h2.id, 3000]]); // zaten uyuyor
    await setEffort(d, 0, [[h1.id, 6000], [h2.id, 4000]]); // ARGE yok
    // Tohumun ARGE'li kişileri zaten Kural A'ya uyar (yalnız bu testin bozduğu iki kişi değişir)
    const before = await count('select version n from org_meta');
    const others = (await db.query<{ person_id: string; hospital_id: string; bp: number }>(
      'select person_id, hospital_id, bp from efforts where person_id <> all($1) order by 1, 2', [[a, b]])).rows;

    await runMigration();
    expect(await effortsOf(a)).toEqual([{ code: h1.code, bp: 3000 }, { code: h2.code, bp: 3000 }]);
    expect(await effortsOf(b)).toEqual([]);
    expect(await effortsOf(c)).toEqual([{ code: h1.code, bp: 3000 }, { code: h2.code, bp: 3000 }]);
    expect(await effortsOf(d)).toEqual([{ code: h1.code, bp: 6000 }, { code: h2.code, bp: 4000 }]);
    expect(await count('select version n from org_meta')).toBe(before + 1);
    expect((await db.query('select person_id, hospital_id, bp from efforts where person_id <> all($1) order by 1, 2', [[a, b]])).rows).toEqual(others);

    await runMigration();
    expect(await count('select version n from org_meta')).toBe(before + 1);
    expect(await effortsOf(a)).toEqual([{ code: h1.code, bp: 3000 }, { code: h2.code, bp: 3000 }]);
    const live = await loadLive(db, key);
    expect(validateState(live)).toEqual([]);
  });

  it('en büyük kalan; eşitlikte hastane sırası önce gelen; scaleEffortForRd ile aynı sonuç', async () => {
    await seed(db, { size: 'large', payKey: key });
    const hs = (await db.query<{ id: string; code: string; sort_order: number }>('select id, code, sort_order from hospitals order by sort_order, code')).rows;
    const id = (await db.query<{ id: string }>("select id from people where active and rd_bp = 0 order by employee_no limit 1")).rows[0]!.id;
    await db.query('delete from efforts where person_id = $1', [id]);
    await db.query('update people set rd_bp = 6667 where id = $1', [id]);
    const rows: [string, number][] = [[hs[1]!.id, 3334], [hs[2]!.id, 3333], [hs[3]!.id, 3333]];
    for (const [h, bp] of rows) await db.query('insert into efforts(person_id, hospital_id, bp) values ($1, $2, $3)', [id, h, bp]);
    await runMigration();
    const ord = (h: string) => hs.findIndex((x) => x.id === h);
    const want = scaleEffortForRd(rows.map(([hospitalId, bp]) => ({ hospitalId, bp })), 6667, ord);
    const got = (await db.query<{ hospital_id: string; bp: number }>('select hospital_id, bp from efforts where person_id = $1', [id])).rows
      .map((r) => ({ hospitalId: r.hospital_id, bp: r.bp })).sort((x, y) => ord(x.hospitalId) - ord(y.hospitalId));
    expect(got).toEqual(want);
    expect(got.reduce((x, e) => x + e.bp, 0)).toBe(3333);
  });
});

describe('seed', () => {
  it('large: 4 hastane, 8 departman, 180–220 aktif kişi, validateState boş', async () => {
    await seed(db, { size: 'large', payKey: key });
    expect(await count('select count(*) n from hospitals')).toBe(4);
    expect(await count('select count(*) n from hospitals where is_distributor')).toBe(1);
    expect((await db.query(`select 1 from hospitals where is_distributor and name = 'Genel Müdürlük'`)).rowCount).toBe(1);
    expect(await count('select count(*) n from departments')).toBe(8);
    const units = await count('select count(*) n from units');
    expect(units).toBeGreaterThanOrEqual(16);
    expect(units).toBeLessThanOrEqual(32);
    const active = await count('select count(*) n from people where active');
    expect(active).toBeGreaterThanOrEqual(180);
    expect(active).toBeLessThanOrEqual(220);
    expect(await count('select count(*) n from people where has_photo')).toBe(0);
    expect(await count(`select count(*) n from people where employee_no !~ '^S[0-9]{6}$'`)).toBe(0);
    const meta = (await db.query<{ version: number; root_name: string }>('select version, root_name from org_meta')).rows;
    expect(meta).toEqual([{ version: 1, root_name: 'Genel Müdürlük' }]);
  });

  it('large: efor toplamı 10000, ~%40 çok hastaneli, ücret tipi dağılımı', async () => {
    // Kural A (kullanıcı 2026-12-10, Task 2b): efor + ARGE = %100 (ARGE'siz kişide eskisi gibi efor %100)
    const sums = await db.query<{ s: string }>('select sum(e.bp) + p.rd_bp s from efforts e join people p on p.id = e.person_id group by e.person_id, p.rd_bp');
    expect(sums.rows.every((r) => Number(r.s) === 10000)).toBe(true);
    const total = await count('select count(*) n from people');
    const multi = await count('select count(*) n from (select person_id from efforts group by person_id having count(*) > 1) x');
    expect(multi / total).toBeGreaterThan(0.3);
    expect(multi / total).toBeLessThan(0.5);
    const by = Object.fromEntries((await db.query<{ pay_type: string; n: string }>(
      'select pay_type, count(*) n from people where active group by pay_type')).rows.map((r) => [r.pay_type, Number(r.n)]));
    const active = await count('select count(*) n from people where active');
    expect(by.net! / active).toBeGreaterThan(0.72);
    expect(by.net! / active).toBeLessThan(0.88);
    for (const t of ['sgdp', 'gross', 'direct']) expect(by[t] ?? 0).toBeGreaterThan(0);
  });

  it('large: yapı sağlam (departman sorumlusu, birim sorumlusu, yönetici derinliği ≤ 3)', async () => {
    expect(await count('select count(*) n from departments where head_person_id is null')).toBe(0);
    const heads = await count('select count(*) n from people p join departments d on d.head_person_id = p.id where p.unit_id is null and p.department_id = d.id');
    expect(heads).toBe(8);
    expect(await count('select count(*) n from units where head_person_id is null')).toBe(0);
    const depth = await db.query<{ d: number }>(`
      with recursive t as (
        select id, manager_id, 1 as d from people where manager_id is null
        union all select p.id, p.manager_id, t.d + 1 from people p join t on p.manager_id = t.id)
      select max(d) d from t`);
    expect(depth.rows[0]!.d).toBeGreaterThanOrEqual(3);
    expect(depth.rows[0]!.d).toBeLessThanOrEqual(3);
  });

  it('large: validateState boş (DB\'den okunan durumla)', async () => {
    const state = buildSeedState('large');
    expect(validateState(state)).toEqual([]);
    expect(state.people.filter((p) => p.active).length).toBe(await count('select count(*) n from people where active'));
  });

  it('ücretler şifreli: ham bytea düz metin içermez, çözülünce gerçekçi aralıkta', async () => {
    const { rows } = await db.query<{ pay_type: string; pay_amount_enc: Buffer }>('select pay_type, pay_amount_enc from people');
    const state = buildSeedState('large');
    const want = new Map(state.people.map((p) => [p.employeeNo, p.payAmount]));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(Buffer.isBuffer(r.pay_amount_enc)).toBe(true);
      const v = decryptPay(key, r.pay_amount_enc);
      expect(r.pay_amount_enc.toString('utf8')).not.toContain(String(v));
      expect(r.pay_amount_enc.toString('hex')).not.toContain(Buffer.from(String(v)).toString('hex'));
      if (r.pay_type === 'net') {
        expect(v).toBeGreaterThanOrEqual(30_000_00);
        expect(v).toBeLessThanOrEqual(250_000_00);
      }
    }
    const nos = (await db.query<{ employee_no: string; pay_amount_enc: Buffer }>('select employee_no, pay_amount_enc from people')).rows;
    for (const r of nos) expect(decryptPay(key, r.pay_amount_enc)).toBe(want.get(r.employee_no));
  });

  // Fix round 1 (Z1): tohumdaki ikinci özel durum 'Engelli indirimli' → 'Stajyer' (sağlık verisi örneği yok). Test aynı
  // şeyi sınar; yalnız etiket değişti.
  it('large: yarı zamanlı ve stajyer kişiler net/brüt girilir (kartta "maliyet yaklaşık" örneği)', () => {
    const active = buildSeedState('large').people.filter((p) => p.active);
    const partTime = active.filter((p) => p.specialCase === 'Yarı zamanlı');
    const disabled = active.filter((p) => p.specialCase === 'Stajyer');
    expect(partTime.length).toBeGreaterThanOrEqual(1);
    expect(disabled.length).toBeGreaterThanOrEqual(1);
    for (const p of [...partTime, ...disabled]) expect(['net', 'gross']).toContain(p.payType);
    // SGDP ve doğrudan maliyet etiketleri değişmedi
    for (const p of active) {
      if (p.payType === 'sgdp') expect(p.specialCase).toBe('Emekli (SGDP)');
      if (p.payType === 'direct') expect(p.specialCase).toBe('Dış kaynak');
    }
  });

  it('deterministik', () => {
    expect(JSON.stringify(buildSeedState('large'))).toBe(JSON.stringify(buildSeedState('large')));
  });

  it('small: 1 hastane, 2 departman, 8 kişi; büyük veri tamamen değişir', async () => {
    await seed(db, { size: 'small', payKey: key });
    expect(await count('select count(*) n from hospitals')).toBe(1);
    expect(await count('select count(*) n from departments')).toBe(2);
    expect(await count('select count(*) n from people')).toBe(8);
    expect(validateState(buildSeedState('small'))).toEqual([]);
  });

  it('kullanıcı, oturum ve denetim kaydına dokunmaz; senaryolar temizlenir', async () => {
    const u = (await db.query<{ id: string }>(
      `insert into users(entra_tid, entra_oid, email, display_name, role) values ('t','seed-test','x@y.z','X','admin') returning id`)).rows[0]!.id;
    await db.query(`insert into sessions(token_hash, user_id, csrf, expires_at) values ('h', $1, 'c', now() + interval '1 hour')`, [u]);
    await db.query(`insert into audit_log(actor_id, action, resource_type) values ($1, 'seed.test', 'x')`, [u]);
    await db.query(`insert into scenarios(name, base_version, params_year, created_by) values ('s', 1, 2026, $1)`, [u]);
    await seed(db, { size: 'large', payKey: key });
    expect(await count(`select count(*) n from users where entra_oid = 'seed-test'`)).toBe(1);
    expect(await count(`select count(*) n from sessions where token_hash = 'h'`)).toBe(1);
    expect(await count(`select count(*) n from audit_log where action = 'seed.test'`)).toBe(1);
    expect(await count('select count(*) n from scenarios')).toBe(0);
    await db.query(`delete from audit_log where action = 'seed.test'`);
    await db.query(`delete from users where entra_oid = 'seed-test'`);
  });

  // Task 15a: yer tutucu (Task 5) resmî 2026 değerleriyle değişti; eski /yer tutucu/ beklentisi bu yüzden güncellendi.
  it('2026 bordro parametresi resmî kaynaklı, doğrulanmamış ve şemaya uyar', async () => {
    const row = (await db.query<{ params: unknown }>('select params from payroll_params where year = 2026')).rows[0]!;
    const p = payrollParamsSchema.parse(row.params);
    expect(p.year).toBe(2026);
    expect(p.verified).toBe(false);
    expect(p.sourceNote).toMatch(/Resmî kaynaklardan derlendi/);
    expect(p).toEqual(SEED_PARAMS_2026);
  });

  it('tohum yalnız kendi yazdığı satırı yeniler; yöneticinin düzenlediği satır ezilmez', async () => {
    const u = (await db.query<{ id: string }>(
      `insert into users(entra_tid, entra_oid, email, display_name, role) values ('t','seed-params','p@y.z','P','admin') returning id`)).rows[0]!.id;
    try {
      const stale = { ...SEED_PARAMS_2026, sourceNote: 'eski tohum' };
      await db.query('update payroll_params set params = $1, updated_by = null where year = 2026', [JSON.stringify(stale)]);
      await seed(db, { size: 'small', payKey: key });
      expect((await db.query('select params from payroll_params where year = 2026')).rows[0].params).toEqual(SEED_PARAMS_2026);
      const edited = { ...SEED_PARAMS_2026, verified: true, sourceNote: 'yönetici' };
      await db.query('update payroll_params set params = $1, updated_by = $2 where year = 2026', [JSON.stringify(edited), u]);
      await seed(db, { size: 'small', payKey: key });
      expect((await db.query('select params from payroll_params where year = 2026')).rows[0].params).toEqual(edited);
    } finally {
      await db.query('update payroll_params set params = $1, updated_by = null where year = 2026', [JSON.stringify(SEED_PARAMS_2026)]);
      await db.query(`delete from users where entra_oid = 'seed-params'`);
    }
  });

  it('withTx hata olursa geri alır', async () => {
    const before = await count('select count(*) n from people');
    await expect(withTx(db, async () => { throw new Error('geri al'); })).rejects.toThrow('geri al');
    expect(await count('select count(*) n from people')).toBe(before);
  });

  it('üretimde tohum reddedilir', () => {
    expect(() => assertSeedAllowedEnv('production')).toThrow(/Üretimde/);
    expect(() => assertSeedAllowedEnv('development')).not.toThrow();
  });

  it('yanlış veritabanına bağlı havuzda hiçbir şey yazmaz', async () => {
    const calls: string[] = [];
    const stub = { query: async (sql: string) => { calls.push(sql); return { rows: [{ n: 'intranet' }] }; }, connect: async () => { throw new Error('bağlanmamalı'); } };
    await expect(seed(stub as unknown as Db, { size: 'small', payKey: key })).rejects.toThrow(/Yanlış veritabanı: intranet/);
    expect(calls).toHaveLength(1);
  });

  it('org_sema\'da kişi varken --force olmadan reddeder, force ile çalışır', async () => {
    let people = 3;
    const calls: string[] = [];
    const stub = {
      query: async (sql: string) => { calls.push(sql); return { rows: [sql.includes('current_database') ? { n: 'org_sema' } : { n: String(people) }] }; },
      connect: async () => { throw new Error('yazma denemesi'); },
    } as unknown as Db;
    await expect(seed(stub, { size: 'small', payKey: key })).rejects.toThrow(/--force/);
    expect(calls.some((s) => s.includes('truncate'))).toBe(false);
    // force ile guard geçilir (connect taklidi yazma noktasına ulaşıldığını gösterir)
    await expect(seed(stub, { size: 'small', payKey: key, force: true })).rejects.toThrow(/yazma denemesi/);
    // boş DB'de force gerekmez
    people = 0;
    await expect(seed(stub, { size: 'small', payKey: key })).rejects.toThrow(/yazma denemesi/);
  });
});
