import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { normName, type BudgetItem } from '@os/domain';
import type { Db } from '../server/src/db.ts';
import { hospitalMap, loadBudget, lockBudget, putHospitalMap, toBigint, toBigintArray, toBudgetItem, type BudgetItemRow } from '../server/src/repo/budget.ts';
import { roleDb, testDb } from './helpers/env.ts';

let db: Db;
let rdb: Db;
beforeAll(() => { db = testDb(); rdb = roleDb('org_sema_rw'); });
afterAll(async () => { await clean(); await db.end(); await rdb.end(); });

async function clean(): Promise<void> {
  for (const t of ['budget_import_batches', 'budget_items', 'budget_versions', 'budget_vendor_aliases', 'budget_hospital_map', 'budget_settings']) {
    await db.query(`delete from ${t}`);
  }
  await db.query(`delete from hospitals where code like 'BT_%'`);
}
beforeEach(clean);

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
const hosp = async (code: string): Promise<string> =>
  (await db.query<{ id: string }>(`insert into hospitals(code, name) values ($1, $1) returning id`, [`BT_${code}`])).rows[0]!.id;
const version = async (year: number, kind: string, current = true): Promise<string> =>
  (await db.query<{ id: string }>(`insert into budget_versions(year, kind, is_current) values ($1, $2, $3) returning id`, [year, kind, current])).rows[0]!.id;

async function addItem(o: { hospital: string; ver: string; name?: string; year?: number; kind?: string; removed?: string | null; overrides?: Partial<Record<string, string>>; vendorSource?: string | null }): Promise<string> {
  return (await db.query<{ id: string }>(
    `insert into budget_items(year, kind, hospital_id, name, tip1_source, tip2_source, vendor_source, tip1_override, tip2_override, vendor_override,
       monthly_orig, monthly_computed, monthly_try, first_version_id, last_version_id, removed_in_version_id)
     values ($1, $2, $3, $4, 'T1', 'T2', $5, $6, $7, $8, $9, $9, $9, $10, $10, $11) returning id`,
    [o.year ?? 2027, o.kind ?? 'opex', o.hospital, o.name ?? 'Kalem', o.vendorSource === undefined ? 'Acme' : o.vendorSource,
      o.overrides?.tip1 ?? null, o.overrides?.tip2 ?? null, o.overrides?.vendor ?? null, flat(1000), o.ver, o.removed ?? null])).rows[0]!.id;
}

describe('013 göçü', () => {
  it('013: tablolar ve denetimler (12 olmayan dizi reddedilir, bp 0 reddedilir, iki güncel sürüm reddedilir)', async () => {
    const h = await hosp('A');
    const v = await version(2027, 'opex');
    const bad = (arr: number[]) => db.query(
      `insert into budget_items(year, kind, hospital_id, name, monthly_orig, monthly_computed, monthly_try, first_version_id, last_version_id)
       values (2027, 'opex', $1, 'x', $2, $3, $3, $4, $4)`, [h, arr, flat(1), v]);
    await expect(bad(flat(1).slice(0, 11))).rejects.toMatchObject({ code: '23514' });
    await expect(bad(flat(1).concat([1]))).rejects.toMatchObject({ code: '23514' });
    await expect(db.query(
      `insert into budget_items(year, kind, hospital_id, name, monthly_orig, monthly_computed, monthly_try, excel_monthly_try, first_version_id, last_version_id)
       values (2027, 'opex', $1, 'x', $2, $2, $2, $3, $4, $4)`, [h, flat(1), [1, 2], v])).rejects.toMatchObject({ code: '23514' });
    const it1 = await addItem({ hospital: h, ver: v });
    const h2 = await hosp('B');
    await expect(db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 0)', [it1, h2])).rejects.toMatchObject({ code: '23514' });
    await expect(db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 10001)', [it1, h2])).rejects.toMatchObject({ code: '23514' });
    await db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 10000)', [it1, h2]);
    await expect(db.query(`insert into budget_savings(item_id, mode, value) values ($1, 'amount', 0)`, [it1])).rejects.toMatchObject({ code: '23514' });
    await expect(db.query(`insert into budget_versions(year, kind, is_current) values (2027, 'opex', true)`)).rejects.toMatchObject({ code: '23505' });
    // başka tür ya da başka yıl serbest; güncel olmayan ikinci sürüm serbest
    await version(2027, 'capex');
    await version(2028, 'opex');
    await version(2027, 'opex', false);
    await expect(db.query(`insert into budget_versions(year, kind) values (2027, 'x')`)).rejects.toMatchObject({ code: '23514' });
  });

  it('hastane silinince kalem, dağıtım ve eşleme zincirleme silinir, sürüm kalır', async () => {
    const a = await hosp('A');
    const b = await hosp('B');
    const v = await version(2027, 'opex');
    const it1 = await addItem({ hospital: a, ver: v });
    await db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 10000)', [it1, b]);
    await putHospitalMap(db, [{ sheetPrefix: 'Hastane B', hospitalId: b, subLabel: null }]);
    await db.query('delete from hospitals where id = $1', [b]);
    expect((await db.query('select 1 from budget_allocations')).rowCount).toBe(0);
    expect((await db.query('select 1 from budget_hospital_map')).rowCount).toBe(0);
    expect((await db.query('select 1 from budget_items')).rowCount).toBe(1);
    await db.query('delete from hospitals where id = $1', [a]);
    expect((await db.query('select 1 from budget_items')).rowCount).toBe(0);
    expect((await db.query('select 1 from budget_versions where id = $1', [v])).rowCount).toBe(1);
  });

  it('uygulama rolü yeni tablolara okur/yazar (org_sema_rw)', async () => {
    const h = await hosp('A');
    const v = await version(2027, 'opex');
    await rdb.query(`insert into budget_settings(year, raise_pct) values (2027, 12.5)`);
    await rdb.query(`insert into budget_import_batches(year, kind) values (2027, 'opex')`);
    await rdb.query(`insert into budget_vendor_aliases(year, from_norm, to_name) values (2027, 'x', 'Y')`);
    const it1 = await addItem({ hospital: h, ver: v });
    await rdb.query(`update budget_items set name = 'z' where id = $1`, [it1]);
    expect((await rdb.query('select 1 from budget_items')).rowCount).toBe(1);
    await rdb.query('delete from budget_items');
  });
});

describe('loadBudget', () => {
  it('loadBudget override uygular, kaldırılmış kalemi döndürmez', async () => {
    const h = await hosp('A');
    const h2 = await hosp('B');
    const v = await version(2027, 'opex');
    const vOld = await version(2027, 'opex', false);
    await db.query(`insert into budget_fx_rates(version_id, currency, month, rate_micro)
      select $1, 'USD', m, 30000000 + m from generate_series(1, 12) m`, [v]);
    const keep = await addItem({ hospital: h, ver: v, name: 'Kalan', vendorSource: 'acme ltd', overrides: { tip1: 'Elle1' } });
    await addItem({ hospital: h, ver: v, name: 'Giden', removed: vOld });
    await addItem({ hospital: h, ver: v, name: 'Başka yıl', year: 2026 });
    await db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 4000), ($1, $3, 6000)', [keep, h, h2]);
    await db.query(`insert into budget_savings(item_id, mode, value) values ($1, 'percent', 500)`, [keep]);
    await db.query(`insert into budget_vendor_aliases(year, from_norm, to_name) values (2027, $1, 'Acme A.Ş.')`, [normName('Acme Ltd')]);
    await db.query(`insert into budget_settings(year, raise_pct) values (2027, 12.5)`);

    const st = await loadBudget(db, 2027);
    expect(st.year).toBe(2027);
    expect(st.versions.opex?.id).toBe(v);
    expect(st.versions.capex).toBeNull();
    expect(st.fx.capex).toBeNull();
    expect(st.fx.opex!.USD[0]).toBe(30000001);
    expect(st.fx.opex!.TRY).toEqual(flat(1_000_000));
    expect(st.fx.opex!.EUR).toEqual(flat(0));
    expect(st.settings.raisePct).toBe(12.5);
    expect(st.items.map((i) => i.name)).toEqual(['Kalan']);
    const row = st.items[0]!;
    expect(row.monthly_try).toEqual(flat(1000));
    expect(row.allocation).toEqual([{ hospitalId: h, bp: 4000 }, { hospitalId: h2, bp: 6000 }].sort((x, y) => x.hospitalId.localeCompare(y.hospitalId)));
    expect(row.saving).toEqual({ mode: 'percent', value: 500 });
    const bi = toBudgetItem(row, st.aliases);
    expect(bi.tip1).toBe('Elle1');
    expect(bi.tip1Source).toBe('T1');
    expect(bi.tip2).toBe('T2');
    expect(bi.vendor).toBe('Acme A.Ş.');
    expect(bi.vendorSource).toBe('acme ltd');
    expect(bi.monthly).toEqual(flat(1000));
    expect(bi.saving).toEqual({ mode: 'percent', value: 500 });
    // yıl için bütçe yoksa
    const empty = await loadBudget(db, 2030);
    expect(empty.versions).toEqual({ opex: null, capex: null });
    expect(empty.items).toEqual([]);
    expect(empty.settings.raisePct).toBe(0);
  });

  it('lockBudget transaction içinde çalışır', async () => {
    const c = await db.connect();
    try {
      await c.query('begin');
      await lockBudget(c, 2027, 'opex');
      await c.query('rollback');
    } finally { c.release(); }
  });

  it('hospitalMap: sheet_prefix_norm = normName(sheet_prefix), üzerine yazar', async () => {
    const a = await hosp('A');
    await putHospitalMap(db, [{ sheetPrefix: 'Ağrı Hastanesi', hospitalId: a, subLabel: 'x' }]);
    await putHospitalMap(db, [{ sheetPrefix: 'Ağrı Hastanesi', hospitalId: a, subLabel: null }]);
    const m = await hospitalMap(db);
    expect(m).toEqual([{ sheetPrefix: 'Ağrı Hastanesi', hospitalId: a, subLabel: null }]);
    const r = (await db.query<{ sheet_prefix_norm: string }>('select sheet_prefix_norm from budget_hospital_map')).rows;
    expect(r).toEqual([{ sheet_prefix_norm: normName('Ağrı Hastanesi') }]);
  });
});

describe('toBudgetItem ve bigint koruması', () => {
  const base = (over: Partial<BudgetItemRow> = {}): BudgetItemRow => ({
    id: 'i1', year: 2027, kind: 'opex', hospital_id: 'h', sub_label: null, sheet_group: 'G', cost_center: 'CC', name: 'N',
    tip1_source: 'S1', tip2_source: 'S2', vendor_source: 'Acme', priority: null, run_grow: null, currency: 'USD', details: { a: 'b' },
    monthly_orig: flat(5), monthly_computed: flat(6), excel_monthly_try: null, monthly_try: flat(7), amount_source: 'computed', manual: null,
    amount_decided_version_id: 'v9', signature: 's', match_key: 'k', tip1_override: null, tip2_override: null, vendor_override: null,
    allocation: null, saving: null, ...over,
  });
  const al = new Map([[normName('Acme'), 'Acme A.Ş.']]);

  it('override > kaynak; firma: override > eşanlam > ham; boş firma null', () => {
    const plain: BudgetItem = toBudgetItem(base(), al);
    expect(plain).toMatchObject({ tip1: 'S1', tip2: 'S2', vendor: 'Acme A.Ş.', tip1Source: 'S1', tip2Source: 'S2', vendorSource: 'Acme', decidedVersionId: 'v9',
      monthly: flat(7), monthlyOrig: flat(5), monthlyComputed: flat(6), excelMonthly: null, currency: 'USD', details: { a: 'b' } });
    expect(toBudgetItem(base({ tip1_override: 'O1', tip2_override: 'O2', vendor_override: 'Elle' }), al))
      .toMatchObject({ tip1: 'O1', tip2: 'O2', vendor: 'Elle', vendorSource: 'Acme', tip1Source: 'S1' });
    expect(toBudgetItem(base({ vendor_source: 'Başka' }), al).vendor).toBe('Başka');
    expect(toBudgetItem(base({ vendor_source: null }), al).vendor).toBeNull();
    expect(toBudgetItem(base({ vendor_source: '  ' }), al).vendor).toBeNull();
  });

  it('bigint ayrıştırıcı güvenli tamsayı dışını reddeder', () => {
    expect(toBigint('123')).toBe(123);
    expect(toBigint(-5)).toBe(-5);
    expect(() => toBigint('9007199254740993')).toThrow();
    expect(() => toBigint('1.5')).toThrow();
    expect(() => toBigint('abc')).toThrow();
    expect(toBigintArray(['1', '2'])).toEqual([1, 2]);
    expect(() => toBigintArray(['1', '9007199254740993'])).toThrow();
  });
});
