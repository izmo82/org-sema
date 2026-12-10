// Bütçe okuma ve düzenleme uçları: GET durumu, kalem düzenleme, dağıtım, tasarruf, tutar kararı, eşanlam, ayar, sürümler ve fark.
// Bütçe, yükleme uçlarıyla (sentetik dosya) kurulur.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../server/src/db.ts';
import { putHospitalMap } from '../server/src/repo/budget.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { buildBudgetBook, type BudgetRowSpec } from './helpers/budgetXlsx.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const YEAR = 2027;
const ANNUAL_A = 1_200_000; // 1.000 ₺ × 12 ay (kuruş)

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };
let H: Record<string, string>;

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); await data.cleanup(); });
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  await db.query('delete from budget_vendor_aliases');
  await db.query('delete from budget_settings');
  H = {};
  for (const [code, name] of [['AH', 'Ana Hastane'], ['KUH', 'Kuzey Üniversite']] as const) {
    H[code] = (await db.query<{ id: string }>('insert into hospitals(code, name, sort_order) values ($1, $2, 9) returning id', [code, name])).rows[0]!.id;
  }
  t = await makeApp({ db, config: { dataDir: data.dir } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
  await putHospitalMap(db, [{ sheetPrefix: 'AH', hospitalId: H.AH!, subLabel: null }]);
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

// --- yardımcılar ---

function row(name: string, price: number, o: { tl?: number | null; currency?: string } = {}): BudgetRowSpec {
  return {
    fields: { 'Maliyet Merkezi': 'MM1', 'Ana Kategori': 'Yazılım', 'Alt Kategori': 'Lisans', 'Bütçe Kalem Adı': name, Faturalayan: 'Acme' },
    currency: o.currency ?? 'TL',
    price,
    qty: 1,
    tl: o.tl === null ? undefined : Array.from({ length: 12 }, () => o.tl ?? price),
  };
}
const book = (rows: BudgetRowSpec[], usd?: number) =>
  buildBudgetBook({
    kind: 'opex',
    fx: usd === undefined ? undefined : { USD: Array.from({ length: 12 }, () => usd) },
    sheets: [{ name: 'AH BT Bakım', rows }],
  });

/** Yükle → onayla; sürüm kimliğini döner. Fark sorusu çıkmasın diye Excel TL = hesap. */
async function importBook(buf: Buffer, year = YEAR): Promise<string> {
  const m = multipart('file', `OPEX ${year}.xlsx`, XLSX, buf);
  const p = await t.app.inject({
    method: 'POST', url: `/api/budget/import/preview?year=${year}&kind=opex`, headers: { ...admin.headers, ...m.headers }, payload: m.payload,
  });
  expect(p.statusCode, p.body).toBe(200);
  const { batchId, preview } = p.json() as { batchId: string; preview: { answered: boolean } };
  expect(preview.answered).toBe(true);
  const c = await t.app.inject({ method: 'POST', url: `/api/budget/import/${batchId}/commit`, headers: admin.headers });
  expect(c.statusCode, c.body).toBe(200);
  return (c.json() as { versionId: string }).versionId;
}

const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object, s: Session = admin) =>
  t.app.inject({
    method, url, headers: method === 'GET' ? { cookie: s.cookie } : s.headers, ...(payload === undefined ? {} : { payload }),
  });

interface StateItem {
  id: string; name: string; tip1: string; tip2: string; vendor: string | null; vendorSource: string | null; tip1Source: string;
  monthly: number[]; amountSource: string; allocation: { hospitalId: string; bp: number }[] | null;
  saving: { mode: string; value: number } | null; decidedVersionId: string | null; excelMonthly: number[] | null;
}
interface State {
  year: number; versions: { opex: { id: string } | null; capex: unknown }; items: StateItem[];
  hospitalMap: { sheetPrefix: string; hospitalId: string }[];
}
async function state(year = YEAR): Promise<State> {
  const r = await call('GET', `/api/budget/${year}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
async function itemOf(name: string): Promise<StateItem> {
  const it = (await state()).items.find((i) => i.name === name);
  if (!it) throw new Error(`kalem yok: ${name}`);
  return it;
}
const annualOf = (i: StateItem) => i.monthly.reduce((a, b) => a + b, 0);
const totalOf = async () => (await state()).items.reduce((s, i) => s + annualOf(i), 0);

async function seedBudget(): Promise<string> {
  return importBook(await book([row('Kalem A', 1000), row('Kalem B', 2000), row('Kalem C', 500)]));
}

// --- testler ---

describe('GET /api/budget/:year', () => {
  it('no-store, user okur; kalem R1 şekliyle gelir, hastane eşlemesi eklenir', async () => {
    const vid = await seedBudget();
    const r = await call('GET', `/api/budget/${YEAR}`, undefined, user);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    const s = r.json() as State;
    expect(s.versions.opex!.id).toBe(vid);
    expect(s.items.map((i) => i.name).sort()).toEqual(['Kalem A', 'Kalem B', 'Kalem C']);
    const a = s.items.find((i) => i.name === 'Kalem A')!;
    expect(a).toMatchObject({ tip1: 'Yazılım', tip1Source: 'Yazılım', vendor: 'Acme', amountSource: 'computed', allocation: null, saving: null, decidedVersionId: null });
    expect(annualOf(a)).toBe(ANNUAL_A);
    expect(s.hospitalMap).toEqual([expect.objectContaining({ sheetPrefix: 'AH', hospitalId: H.AH })]);
  });

  it('sürüm yokken GET boş liste 200', async () => {
    const r = await call('GET', '/api/budget/2031', undefined, user);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toMatchObject({ year: 2031, versions: { opex: null, capex: null }, items: [] });
    expect((await call('GET', '/api/budget/1999')).statusCode).toBe(400);
    expect((await call('GET', '/api/budget/abc')).statusCode).toBe(400);
  });
});

describe('her yazma ucu (tablo güdümlü)', () => {
  it('user 403, CSRF yok 403, bilinmeyen alan 400, admin 2xx ve denetim satırı (tutarsız)', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A');
    const b = await itemOf('Kalem B');
    const ex = await itemOf('Kalem C');
    type W = { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string; body: object; action: string; id?: string };
    const writes: W[] = [
      { method: 'PATCH', url: `/api/budget/items/${a.id}`, body: { tip1: 'Donanım', vendor: 'Yeni Firma' }, action: 'budget.item.update', id: a.id },
      { method: 'POST', url: '/api/budget/items/bulk', body: { ids: [a.id, b.id], tip2: 'Toplu', saving: { mode: 'percent', value: 1000 } }, action: 'budget.item.bulk' },
      { method: 'PUT', url: `/api/budget/items/${a.id}/allocation`, body: { shares: [{ hospitalId: H.AH, bp: 6000 }, { hospitalId: H.KUH, bp: 4000 }] }, action: 'budget.allocation.set', id: a.id },
      { method: 'DELETE', url: `/api/budget/items/${a.id}/allocation`, body: {}, action: 'budget.allocation.clear', id: a.id },
      { method: 'PUT', url: `/api/budget/items/${a.id}/saving`, body: { mode: 'amount', value: 123_457 }, action: 'budget.saving.set', id: a.id },
      { method: 'DELETE', url: `/api/budget/items/${a.id}/saving`, body: {}, action: 'budget.saving.clear', id: a.id },
      { method: 'POST', url: `/api/budget/${YEAR}/savings/clear`, body: {}, action: 'budget.saving.clear_all' },
      { method: 'PUT', url: `/api/budget/${YEAR}/vendors/alias`, body: { from: ['Acme'], to: 'Acme A.Ş.' }, action: 'budget.vendor.alias' },
      { method: 'PUT', url: `/api/budget/items/${ex.id}/amount`, body: { choice: 'exclude' }, action: 'budget.amount.set', id: ex.id },
      { method: 'PUT', url: `/api/budget/${YEAR}/settings`, body: { raisePct: 12.5 }, action: 'budget.settings.update' },
    ];
    for (const w of writes) {
      const tag = `${w.method} ${w.url}`;
      const send = (h: Record<string, string>, body: object) =>
        t.app.inject({ method: w.method, url: w.url, headers: h, payload: body });
      expect((await send(user.headers, w.body)).statusCode, tag).toBe(403);
      const noCsrf = await send({ cookie: admin.cookie, origin: admin.headers.origin! }, w.body);
      expect(noCsrf.statusCode, tag).toBe(403);
      expect(noCsrf.json(), tag).toEqual({ error: 'csrf' });
      const extra = await send(admin.headers, { ...w.body, zzz: 1 });
      expect(extra.statusCode, tag).toBe(400);
      expect(extra.json().error, tag).toBe('validation');
      const ok = await send(admin.headers, w.body);
      expect(ok.statusCode, `${tag} ${ok.body}`).toBeLessThan(300);
      const rows = await auditRows(db, w.action);
      expect(rows.length, tag).toBeGreaterThanOrEqual(1);
      const last = rows.at(-1)!;
      if (w.id) expect(last.resource_id, tag).toBe(w.id);
      expect(last.actor_id, tag).not.toBeNull();
      // Tutar yok: 123457 (tasarruf), 1200000 (yıllık) ve 12 haneli tutarlar denetimde geçmez.
      expect(JSON.stringify(last.detail), tag).not.toMatch(/123457|1200000|2400000/);
    }
    // Etkin firma eşanlamla değişti; override'lı kalem etkilenmedi.
    expect((await itemOf('Kalem B')).vendor).toBe('Acme A.Ş.');
    expect((await itemOf('Kalem A')).vendor).toBe('Yeni Firma');
    expect((await db.query('select raise_pct::text from budget_settings where year = $1', [YEAR])).rows[0].raise_pct).toBe('12.50');
  });
});

describe('PATCH /api/budget/items/:id', () => {
  it('PATCH null ile Excel değerine dönüş', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A');
    expect((await call('PATCH', `/api/budget/items/${a.id}`, { tip1: 'Özel', vendor: 'Başka' })).statusCode).toBe(200);
    expect(await itemOf('Kalem A')).toMatchObject({ tip1: 'Özel', vendor: 'Başka', tip1Source: 'Yazılım' });
    expect((await call('PATCH', `/api/budget/items/${a.id}`, { tip1: null, vendor: null })).statusCode).toBe(200);
    expect(await itemOf('Kalem A')).toMatchObject({ tip1: 'Yazılım', vendor: 'Acme' });
    const detail = (await auditRows(db, 'budget.item.update')).map((r) => r.detail);
    expect(detail[0]).toEqual({ fields: ['tip1', 'vendor'] });
    expect((await call('PATCH', `/api/budget/items/${a.id}`, {})).statusCode).toBe(400);
    expect((await call('PATCH', `/api/budget/items/${a.id}`, { tip1: 'x'.repeat(201) })).statusCode).toBe(400);
  });
});

describe('dağıtım', () => {
  it('toplam 9999 → 400 allocationSum; yinelenen hastane 400; bilinmeyen hastane 400; excluded 409', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A');
    const put = (shares: object[]) => call('PUT', `/api/budget/items/${a.id}/allocation`, { shares });
    const bad = await put([{ hospitalId: H.AH, bp: 5999 }, { hospitalId: H.KUH, bp: 4000 }]);
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'allocationSum' });
    expect((await put([{ hospitalId: H.AH, bp: 5000 }, { hospitalId: H.AH, bp: 5000 }])).statusCode).toBe(400);
    const unk = await put([{ hospitalId: '00000000-0000-4000-8000-000000000001', bp: 10000 }]);
    expect(unk.statusCode).toBe(400);
    expect(unk.json()).toEqual({ error: 'hospitalNotFound' });
    expect((await put([{ hospitalId: H.AH, bp: 0 }, { hospitalId: H.KUH, bp: 10000 }])).statusCode).toBe(400);
    expect((await put([])).statusCode).toBe(400);
    expect((await put([{ hospitalId: H.AH, bp: 6000 }, { hospitalId: H.KUH, bp: 4000 }])).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).allocation).toEqual(expect.arrayContaining([{ hospitalId: H.AH, bp: 6000 }, { hospitalId: H.KUH, bp: 4000 }]));
    // yeniden yazmak öncekini değiştirir
    expect((await put([{ hospitalId: H.KUH, bp: 10000 }])).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).allocation).toEqual([{ hospitalId: H.KUH, bp: 10000 }]);
    expect((await call('DELETE', `/api/budget/items/${a.id}/allocation`)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).allocation).toBeNull();
    expect((await call('PUT', `/api/budget/items/${a.id}/amount`, { choice: 'exclude' })).statusCode).toBe(200);
    const ex = await put([{ hospitalId: H.KUH, bp: 10000 }]);
    expect(ex.statusCode).toBe(409);
    expect(ex.json()).toEqual({ error: 'itemExcluded' });
  });
});

describe('tasarruf', () => {
  it('tasarruf tutarı yıllığı aşarsa 400; yıllığa eşit kabul; yüzde 1..10000', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A');
    const put = (body: object) => call('PUT', `/api/budget/items/${a.id}/saving`, body);
    const big = await put({ mode: 'amount', value: ANNUAL_A + 1 });
    expect(big.statusCode).toBe(400);
    expect(big.json()).toEqual({ error: 'savingTooLarge' });
    expect(JSON.stringify(big.json())).not.toContain(String(ANNUAL_A));
    expect((await put({ mode: 'amount', value: 0 })).statusCode).toBe(400);
    expect((await put({ mode: 'percent', value: 10001 })).statusCode).toBe(400);
    expect((await put({ mode: 'amount', value: ANNUAL_A })).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'amount', value: ANNUAL_A });
    expect((await put({ mode: 'percent', value: 2500 })).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'percent', value: 2500 });
    expect((await call('DELETE', `/api/budget/items/${a.id}/saving`)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toBeNull();
  });

  it('excluded kaleme tasarruf 409 itemExcluded', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A');
    await call('PUT', `/api/budget/items/${a.id}/amount`, { choice: 'exclude' });
    const r = await call('PUT', `/api/budget/items/${a.id}/saving`, { mode: 'percent', value: 1000 });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'itemExcluded' });
  });

  it('toplu tasarruf atomik: biri başarısızsa hiçbiri yazılmaz; sonuç 400', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A'); // yıllık 1.200.000
    const c = await itemOf('Kalem C'); // yıllık 600.000
    const r = await call('POST', '/api/budget/items/bulk', { ids: [a.id, c.id], tip1: 'Değişti', saving: { mode: 'amount', value: 700_000 } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'savingTooLarge' });
    expect((await state()).items.every((i) => i.saving === null && i.tip1 === 'Yazılım')).toBe(true);
    // excluded kalem de bütün çağrıyı düşürür
    await call('PUT', `/api/budget/items/${c.id}/amount`, { choice: 'exclude' });
    const r2 = await call('POST', '/api/budget/items/bulk', { ids: [a.id, c.id], saving: { mode: 'percent', value: 1000 } });
    expect(r2.statusCode).toBe(400);
    expect(r2.json()).toEqual({ error: 'itemExcluded' });
    expect((await itemOf('Kalem A')).saving).toBeNull();
    // geçerli toplu çağrı hepsini yazar
    const ok = await call('POST', '/api/budget/items/bulk', { ids: [a.id], saving: { mode: 'amount', value: 700_000 }, vendor: 'Toplu' });
    expect(ok.statusCode).toBe(200);
    expect(await itemOf('Kalem A')).toMatchObject({ vendor: 'Toplu', saving: { mode: 'amount', value: 700_000 } });
    expect((await auditRows(db, 'budget.item.bulk')).at(-1)!.detail).toEqual({ count: 1, fields: ['vendor', 'saving'] });
  });

  it('tüm tasarrufları temizle: sayı döner, denetimde yalnız sayı', async () => {
    await seedBudget();
    for (const n of ['Kalem A', 'Kalem B']) {
      await call('PUT', `/api/budget/items/${(await itemOf(n)).id}/saving`, { mode: 'percent', value: 500 });
    }
    const r = await call('POST', `/api/budget/${YEAR}/savings/clear`, {});
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ count: 2 });
    expect((await state()).items.every((i) => i.saving === null)).toBe(true);
    expect((await auditRows(db, 'budget.saving.clear_all')).at(-1)!.detail).toEqual({ count: 2 });
  });
});

describe('silinmiş ve bilinmeyen kalem', () => {
  it('kaldırılmış kalem her uçta 404; toplu çağrıda 400 ve hiçbir şey değişmez', async () => {
    await importBook(await book([row('Kalem A', 1000), row('Kalem B', 2000), row('Kalem C', 500)]));
    const c = await itemOf('Kalem C');
    const a = await itemOf('Kalem A');
    await importBook(await book([row('Kalem A', 1000), row('Kalem B', 2000)])); // C kalkar
    const calls: [string, string, object?][] = [
      ['PATCH', `/api/budget/items/${c.id}`, { tip1: 'x' }],
      ['PUT', `/api/budget/items/${c.id}/allocation`, { shares: [{ hospitalId: H.AH, bp: 10000 }] }],
      ['DELETE', `/api/budget/items/${c.id}/allocation`],
      ['PUT', `/api/budget/items/${c.id}/saving`, { mode: 'percent', value: 100 }],
      ['DELETE', `/api/budget/items/${c.id}/saving`],
      ['PUT', `/api/budget/items/${c.id}/amount`, { choice: 'exclude' }],
      ['PATCH', '/api/budget/items/00000000-0000-4000-8000-000000000009', { tip1: 'x' }],
    ];
    for (const [m, u, b] of calls) {
      const r = await call(m as 'PATCH', u, b);
      expect(r.statusCode, `${m} ${u}`).toBe(404);
    }
    const bulk = await call('POST', '/api/budget/items/bulk', { ids: [a.id, c.id], tip1: 'Değişti' });
    expect(bulk.statusCode).toBe(400);
    expect((await itemOf('Kalem A')).tip1).toBe('Yazılım');
  });
});

describe('tutar kararı', () => {
  it('amount restore excluded kalemi toplama geri getirir; excluded olmayana 409', async () => {
    await seedBudget();
    const total = await totalOf();
    const a = await itemOf('Kalem A');
    const put = (body: object) => call('PUT', `/api/budget/items/${a.id}/amount`, body);
    const early = await put({ choice: 'restore' });
    expect(early.statusCode).toBe(409);
    expect(early.json()).toEqual({ error: 'notExcluded' });
    expect((await put({ choice: 'exclude' })).statusCode).toBe(200);
    expect(await itemOf('Kalem A')).toMatchObject({ amountSource: 'excluded', decidedVersionId: null });
    expect(await totalOf()).toBe(total - ANNUAL_A);
    expect((await put({ choice: 'restore' })).statusCode).toBe(200);
    expect(await itemOf('Kalem A')).toMatchObject({ amountSource: 'computed' });
    expect(await totalOf()).toBe(total);
    expect((await auditRows(db, 'budget.amount.set')).map((r) => r.detail)).toEqual([{ itemId: a.id, choice: 'exclude' }, { itemId: a.id, choice: 'restore' }]);
  });

  it('tutar düşünce tutar tasarrufu yeni yıllığa kısılır; sıfırsa silinir; yüzde değişmez; exclude dokunmaz', async () => {
    await seedBudget();
    const a = await itemOf('Kalem A'); // computed yıllık 1.200.000
    const amount = (body: object) => call('PUT', `/api/budget/items/${a.id}/amount`, body);
    const saving = (body: object) => call('PUT', `/api/budget/items/${a.id}/saving`, body);
    const manual = (annualOrig: number) => amount({ choice: 'manual', manual: { currency: 'TRY', annualOrig, month: 'even' } });
    const lastDetail = async () => (await auditRows(db, 'budget.amount.set')).at(-1)!.detail;
    // elle düşük tutar → kısılır
    expect((await saving({ mode: 'amount', value: 1_000_000 })).statusCode).toBe(200);
    expect((await manual(500_004)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'amount', value: 500_004 });
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'manual', savingClamped: true });
    // sınır içindeyse dokunulmaz ve işaret yok
    expect((await saving({ mode: 'amount', value: 100_000 })).statusCode).toBe(200);
    expect((await manual(600_000)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'amount', value: 100_000 });
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'manual' });
    // exclude dokunmaz; restore (computed 1.200.000) üstüne çıkmaz → önce yüksek elle tutar, sonra exclude, restore
    expect((await manual(2_000_004)).statusCode).toBe(200);
    expect((await saving({ mode: 'amount', value: 1_500_000 })).statusCode).toBe(200);
    expect((await amount({ choice: 'exclude' })).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'amount', value: 1_500_000 });
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'exclude' });
    expect((await amount({ choice: 'restore' })).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'amount', value: ANNUAL_A });
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'restore', savingClamped: true });
    // yıllık 0 → satır silinir
    expect((await manual(0)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toBeNull();
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'manual', savingClamped: true });
    // yüzde tasarruf etkilenmez
    expect((await amount({ choice: 'computed' })).statusCode).toBe(200);
    expect((await saving({ mode: 'percent', value: 2500 })).statusCode).toBe(200);
    expect((await manual(1_200)).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).saving).toEqual({ mode: 'percent', value: 2500 });
    expect(await lastDetail()).toEqual({ itemId: a.id, choice: 'manual' });
  });

  it('excel seçeneği: Excel TL yoksa 409 noExcelAmount; varsa kararı kaydeder', async () => {
    await importBook(await book([row('Excelsiz', 1000, { tl: null }), row('Excelli', 1000, { tl: 1000 })]));
    const none = await itemOf('Excelsiz');
    expect(none.excelMonthly).toBeNull();
    const r = await call('PUT', `/api/budget/items/${none.id}/amount`, { choice: 'excel' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'noExcelAmount' });
    const has = await itemOf('Excelli');
    expect((await call('PUT', `/api/budget/items/${has.id}/amount`, { choice: 'excel' })).statusCode).toBe(200);
    expect(await itemOf('Excelli')).toMatchObject({ amountSource: 'excel', decidedVersionId: null });
    expect((await call('PUT', `/api/budget/items/${has.id}/amount`, { choice: 'computed' })).statusCode).toBe(200);
    expect(await itemOf('Excelli')).toMatchObject({ amountSource: 'computed' });
  });

  it('manuel tutar: kur yoksa 400 budgetNoFx; TL ve kurlu döviz hesaplanır', async () => {
    await importBook(await book([row('Dövizli', 10, { currency: 'USD', tl: null })], 30));
    const d = await itemOf('Dövizli');
    const put = (manual: object) => call('PUT', `/api/budget/items/${d.id}/amount`, { choice: 'manual', manual });
    const noFx = await put({ currency: 'EUR', annualOrig: 100_00, month: 'even' });
    expect(noFx.statusCode).toBe(400);
    expect(noFx.json()).toEqual({ error: 'budgetNoFx' });
    expect((await put({ currency: 'TRY', annualOrig: 1_200_000, month: 'even' })).statusCode).toBe(200);
    let it = await itemOf('Dövizli');
    expect(it.amountSource).toBe('manual');
    expect(annualOf(it)).toBe(1_200_000);
    expect((await put({ currency: 'USD', annualOrig: 12_000, month: 3 })).statusCode).toBe(200);
    it = await itemOf('Dövizli');
    expect(annualOf(it)).toBe(12_000 * 30);
    expect(it.monthly[2]).toBe(12_000 * 30);
    expect((await db.query('select manual from budget_items where id = $1', [d.id])).rows[0].manual).toEqual({ currency: 'USD', annualOrig: 12_000, month: 3 });
    expect((await auditRows(db, 'budget.amount.set')).at(-1)!.detail).toEqual({ itemId: d.id, choice: 'manual' });
  });
});

describe('eşanlam ve ayar', () => {
  it('eşanlam mevcut kalemlere uygulanır; boş hedef 400; normlanmış anahtar', async () => {
    await seedBudget();
    expect((await itemOf('Kalem A')).vendor).toBe('Acme');
    const empty = await call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from: ['Acme'], to: '  ' });
    expect(empty.statusCode).toBe(400);
    expect((await call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from: [], to: 'X' })).statusCode).toBe(400);
    const ok = await call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from: ['ACME', 'Acme Ltd'], to: ' Acme Teknoloji ' });
    expect(ok.statusCode).toBe(200);
    expect((await state()).items.every((i) => i.vendor === 'Acme Teknoloji')).toBe(true);
    expect((await itemOf('Kalem A')).vendorSource).toBe('Acme');
    expect((await auditRows(db, 'budget.vendor.alias')).at(-1)!.detail).toEqual({ count: 2 });
    // yeniden yazmak üzerine yazar (yıl + anahtar başına tek satır)
    await call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from: ['acme'], to: 'Başka' });
    expect((await db.query('select to_name from budget_vendor_aliases where year = $1 and from_norm = $2', [YEAR, 'acme'])).rows).toEqual([{ to_name: 'Başka' }]);
    expect((await itemOf('Kalem A')).vendor).toBe('Başka');
  });

  it('birleştirilmiş firma yeniden adlandırılınca zincir çöker: bütün kalemler yeni ada geçer', async () => {
    await seedBudget();
    const alias = (from: string[], to: string) => call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from, to });
    expect((await alias(['Acme', 'Acme İletişim A.Ş.'], 'Telco')).statusCode).toBe(200);
    expect((await itemOf('Kalem A')).vendor).toBe('Telco');
    // "Telco" ham ad değil, birleştirme hedefi: yeniden adlandırma yine de her şeyi taşır
    const r = await alias(['Telco'], 'Telco A.Ş.');
    expect(r.statusCode).toBe(200);
    expect((await state()).items.every((i) => i.vendor === 'Telco A.Ş.')).toBe(true);
    expect((await itemOf('Kalem A')).vendorSource).toBe('Acme');
    const rows = (await db.query<{ from_norm: string; to_name: string }>(
      'select from_norm, to_name from budget_vendor_aliases where year = $1 order by from_norm', [YEAR])).rows;
    expect(rows).toEqual([
      { from_norm: 'acme', to_name: 'Telco A.Ş.' },
      { from_norm: 'acme iletisim a.s.', to_name: 'Telco A.Ş.' },
      { from_norm: 'telco', to_name: 'Telco A.Ş.' },
    ]);
    // yazılan satır sayısı: 1 yeni + 2 zincir
    expect((await auditRows(db, 'budget.vendor.alias')).at(-1)!.detail).toEqual({ count: 3 });
  });

  it('zincirde ikinci tur: eski hedefi gösteren eşanlamlar da en yeni ada gider', async () => {
    await seedBudget();
    const alias = (from: string[], to: string) => call('PUT', `/api/budget/${YEAR}/vendors/alias`, { from, to });
    await alias(['Acme'], 'Telco');
    await alias(['Telco'], 'Telco A.Ş.');
    await alias(['Telco A.Ş.'], 'Telco Grup');
    expect((await itemOf('Kalem A')).vendor).toBe('Telco Grup');
    const targets = (await db.query<{ to_name: string }>('select distinct to_name from budget_vendor_aliases where year = $1', [YEAR])).rows;
    expect(targets).toEqual([{ to_name: 'Telco Grup' }]);
  });

  it('ayar: raisePct iki ondalık, -100..999,99', async () => {
    for (const v of [1000, -101, 1.234, 'x']) expect((await call('PUT', `/api/budget/${YEAR}/settings`, { raisePct: v })).statusCode, String(v)).toBe(400);
    const r = await call('PUT', `/api/budget/${YEAR}/settings`, { raisePct: 7.25 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ raisePct: 7.25 });
    expect((await call('PUT', `/api/budget/${YEAR}/settings`, { raisePct: 3 })).statusCode).toBe(200);
    expect((await call('GET', `/api/budget/${YEAR}`)).json().settings).toEqual({ raisePct: 3 });
  });
});

describe('sürümler ve fark', () => {
  it('sürüm listesi toplamla; sürüm farkı: yeni, değişen, kaldırılan', async () => {
    const v1 = await importBook(await book([row('Kalem A', 1000), row('Kalem B', 2000), row('Kalem C', 500)]));
    const c = await itemOf('Kalem C');
    const b = await itemOf('Kalem B');
    const v2 = await importBook(await book([row('Kalem A', 1000), row('Kalem B', 3000), row('Kalem D', 100)])); // B değişir, C kalkar, D gelir
    const list = await call('GET', `/api/budget/${YEAR}/versions`, undefined, user);
    expect(list.statusCode).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    const versions = list.json() as { id: string; kind: string; isCurrent: boolean; total: number; committedAt: string; label: string }[];
    expect(versions.map((v) => v.id).sort()).toEqual([v1, v2].sort());
    expect(versions.find((v) => v.id === v1)).toMatchObject({ kind: 'opex', isCurrent: false, total: (1000 + 2000 + 500) * 1200 });
    expect(versions.find((v) => v.id === v2)).toMatchObject({ isCurrent: true, total: (1000 + 3000 + 100) * 1200 });

    const r = await call('GET', `/api/budget/versions/${v1}/diff/${v2}`, undefined, user);
    expect(r.statusCode).toBe(200);
    const d = r.json() as {
      totalA: number; totalB: number; added: { name: string; annual: number }[]; removed: { id: string; name: string; annual: number }[];
      changed: { id: string; name: string; hospitalId: string; annualA: number; annualB: number }[];
    };
    expect(d.totalA).toBe(3500 * 1200);
    expect(d.totalB).toBe(4100 * 1200);
    expect(d.added).toEqual([expect.objectContaining({ name: 'Kalem D', annual: 100 * 1200, hospitalId: H.AH })]);
    expect(d.removed).toEqual([expect.objectContaining({ id: c.id, name: 'Kalem C', annual: 500 * 1200 })]);
    expect(d.changed).toEqual([expect.objectContaining({ id: b.id, name: 'Kalem B', hospitalId: H.AH, annualA: 2000 * 1200, annualB: 3000 * 1200 })]);
  });

  it('fark: farklı yıl 400, bilinmeyen sürüm 404', async () => {
    const v1 = await importBook(await book([row('Kalem A', 1000)]));
    const other = await importBook(await book([row('Kalem A', 1000)]), 2028);
    const mm = await call('GET', `/api/budget/versions/${v1}/diff/${other}`);
    expect(mm.statusCode).toBe(400);
    expect(mm.json()).toEqual({ error: 'versionMismatch' });
    expect((await call('GET', `/api/budget/versions/${v1}/diff/00000000-0000-4000-8000-000000000009`)).statusCode).toBe(404);
    expect((await call('GET', `/api/budget/versions/${v1}/diff/${v1}`)).statusCode).toBe(200);
  });
});
