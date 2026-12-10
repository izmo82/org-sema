// Bütçe yükleme uçları: önizle → cevapla → onayla / vazgeç. Dosyalar sentetiktir (bellekte üretilir).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../server/src/db.ts';
import { putHospitalMap } from '../server/src/repo/budget.ts';
import { cleanupTestUsers, closeApp, makeApp, type Session, type TestApp } from './helpers/app.ts';
import { buildBudgetBook, type BudgetBookSpec, type BudgetRowSpec } from './helpers/budgetXlsx.ts';
import { testDb } from './helpers/env.ts';
import { auditRows, multipart, resetOrg, tempDataDir } from './helpers/org.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const YEAR = 2027;

interface Preview {
  year: number;
  kind: 'opex' | 'capex';
  filename: string;
  counts: { sheets: number; items: number; skippedTemplate: number; unchanged: number };
  total: number;
  excelEmpty: { itemRef: string; name: string }[];
  skipped: unknown[];
  warnings: unknown[];
  groups: {
    added: { ref: string; name: string }[];
    changed: { ref: string; id: string; name: string; signatureChanged: boolean }[];
    removed: { id: string; name: string; hasEdits: boolean }[];
    ambiguous: { ref: string; name: string }[];
  };
  questions: {
    hospital: { prefix: string; suggestion: string | null; answer: string | null }[];
    discrepancy: { ref: string; name: string; hospitalPrefix: string; computed: number; excel: number | null; answer: unknown }[];
    ambiguous: { ref: string; candidates: { id: string; name: string; annual: number }[]; answer: unknown }[];
  };
  answered: boolean;
  autoHospitals?: { prefix: string; hospitalId: string; subLabel: string | null }[];
  mappedHospitals?: { prefix: string; hospitalId: string; subLabel: string | null }[];
  fxCurrencies?: string[];
}

let db: Db;
let t: TestApp;
let admin: Session;
let user: Session;
let data: { dir: string; cleanup(): Promise<void> };
let H: Record<string, string>;
let lines: string[];

beforeAll(async () => { db = testDb(); data = await tempDataDir(); });
afterAll(async () => { await cleanupTestUsers(db); await db.end(); await data.cleanup(); });
beforeEach(async () => {
  await resetOrg(db);
  await db.query('delete from audit_log');
  await db.query('delete from budget_vendor_aliases');
  H = {};
  // Küçük tohumda yalnız GM var; bütçe önekleri için test hastaneleri.
  for (const [code, name] of [['AH', 'Ana Hastane'], ['KUH', 'Kuzey Üniversite'], ['İZAH', 'İzmir Hastanesi'], ['VETA', 'Veteriner'], ['ZT', 'Zeta']] as const) {
    H[code] = (await db.query<{ id: string }>('insert into hospitals(code, name, sort_order) values ($1, $2, 9) returning id', [code, name])).rows[0]!.id;
  }
  lines = [];
  t = await makeApp({ db, config: { dataDir: data.dir }, logStream: { write: (l: string) => { lines.push(l); } } });
  admin = await t.loginAs('admin');
  user = await t.loginAs('user');
});
afterEach(async () => { await closeApp(t, { keepDb: true }); });

// --- yardımcılar ---

/** OPEX satırı: TL ya da döviz; aylık fiyat × adet 1; `tl` verilirse 12 ay aynı Excel TL değeri. */
function row(name: string, price: number, o: { tl?: number | null; currency?: string; cc?: string; tip1?: string } = {}): BudgetRowSpec {
  return {
    fields: {
      'Maliyet Merkezi': o.cc ?? 'MM1', 'Ana Kategori': o.tip1 ?? 'Yazılım', 'Alt Kategori': 'Lisans', 'Bütçe Kalem Adı': name,
      Faturalayan: 'Acme',
    },
    currency: o.currency ?? 'TL',
    price,
    qty: 1,
    tl: o.tl === null ? undefined : Array.from({ length: 12 }, () => o.tl ?? price),
  };
}
const opex = (rows: BudgetRowSpec[], o: { prefix?: string; usd?: number; extra?: BudgetBookSpec['sheets'] } = {}): Promise<Buffer> =>
  buildBudgetBook({
    kind: 'opex',
    fx: o.usd === undefined ? undefined : { USD: Array.from({ length: 12 }, () => o.usd!) },
    sheets: [{ name: `${o.prefix ?? 'AH'} BT Bakım`, rows }, ...(o.extra ?? [])],
  });
/** "AH BT Bakım" sayfasının n. veri satırının ref'i (veri 3. satırdan başlar). */
const ref = (n: number, sheet = 'AH BT Bakım') => `${sheet}!${n + 2}`;

function upload(buf: Buffer, o: { s?: Session; filename?: string; query?: string; headers?: Record<string, string> } = {}) {
  const m = multipart('file', o.filename ?? 'OPEX 2027_v1.xlsx', XLSX, buf);
  return t.app.inject({
    method: 'POST', url: `/api/budget/import/preview?${o.query ?? `year=${YEAR}&kind=opex`}`,
    headers: { ...(o.headers ?? (o.s ?? admin).headers), ...m.headers }, payload: m.payload,
  });
}
async function preview(buf: Buffer, o: { filename?: string } = {}): Promise<{ batchId: string; preview: Preview }> {
  const r = await upload(buf, o);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
const answers = (batchId: string, body: object, s: Session = admin) =>
  t.app.inject({ method: 'POST', url: `/api/budget/import/${batchId}/answers`, headers: s.headers, payload: body });
async function answerOk(batchId: string, body: object): Promise<Preview> {
  const r = await answers(batchId, body);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
const commit = (batchId: string) => t.app.inject({ method: 'POST', url: `/api/budget/import/${batchId}/commit`, headers: admin.headers });
const discard = (batchId: string) => t.app.inject({ method: 'POST', url: `/api/budget/import/${batchId}/discard`, headers: admin.headers });
async function commitOk(batchId: string): Promise<{ versionId: string; counts: Record<string, number> }> {
  const r = await commit(batchId);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
const mapAH = () => putHospitalMap(db, [{ sheetPrefix: 'AH', hospitalId: H.AH!, subLabel: null }]);

interface ItemDb { id: string; name: string; amount_source: string; monthly_try: string[]; manual: unknown; amount_decided_version_id: string | null; removed_in_version_id: string | null; tip1_override: string | null; hospital_id: string; sub_label: string | null }
const items = async (): Promise<ItemDb[]> =>
  (await db.query<ItemDb>(`select id, name, amount_source, monthly_try::text[] as monthly_try, manual, amount_decided_version_id, removed_in_version_id,
     tip1_override, hospital_id, sub_label from budget_items order by name`)).rows;
const byName = async (name: string): Promise<ItemDb> => {
  const it = (await items()).find((i) => i.name === name);
  if (!it) throw new Error(`kalem yok: ${name}`);
  return it;
};
const sum = (a: readonly (string | number)[]) => a.reduce<number>((s, x) => s + Number(x), 0);

// --- testler ---

describe('POST /api/budget/import/preview', () => {
  it('önizleme: user 403, CSRF yok 403, .xlsx değil 400, 6 MB dosya kabul (sınır 16 MB)', async () => {
    await mapAH();
    const ok = await opex([row('Kalem', 1000)]);
    expect((await upload(ok, { s: user })).statusCode).toBe(403);
    const noCsrf = await upload(ok, { headers: { cookie: admin.cookie, origin: admin.headers.origin! } });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toEqual({ error: 'csrf' });
    const xls = await upload(ok, { filename: 'butce.xls' });
    expect(xls.statusCode).toBe(400);
    expect(xls.json()).toEqual({ error: 'invalidFile' });
    // 6 MB: boyut sınırına takılmaz (413 değil); içerik geçersiz olduğu için 400 invalidFile.
    const six = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(6 * 1024 * 1024, 1)]);
    const r6 = await upload(six);
    expect(r6.statusCode).toBe(400);
    expect(r6.json()).toEqual({ error: 'invalidFile' });
    const big = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(17 * 1024 * 1024, 1)]);
    expect((await upload(big)).statusCode).toBe(413);
    expect((await db.query('select 1 from budget_import_batches')).rowCount).toBe(0);
    const good = await upload(ok);
    expect(good.statusCode).toBe(200);
    expect(good.headers['cache-control']).toBe('no-store');
  });

  it('yıl ve tür sorgusu Zod ile; tür dosyayla uyuşmazsa 400 budgetKindMismatch', async () => {
    await mapAH();
    const ok = await opex([row('Kalem', 1000)]);
    for (const q of ['year=1999&kind=opex', 'year=2101', 'kind=opex', 'year=2027.5', 'year=2027&kind=x', 'year=2027&foo=1']) {
      const r = await upload(ok, { query: q });
      expect(r.statusCode, q).toBe(400);
      expect(r.json().error, q).toBe('validation');
    }
    const mm = await upload(ok, { query: 'year=2027&kind=capex' });
    expect(mm.statusCode).toBe(400);
    expect(mm.json()).toEqual({ error: 'budgetKindMismatch' });
    // tür verilmezse dosyadan
    const r = await upload(ok, { query: 'year=2027' });
    expect(r.statusCode).toBe(200);
    expect(r.json().preview.kind).toBe('opex');
  });

  it('önizleme fark sorusu yalnız eşiği aşan kalemde; Excel TL boş kalem excelEmpty listesinde', async () => {
    await mapAH();
    const { batchId, preview: p } = await preview(await opex([
      row('Eşit', 1000), // fark yok
      row('Fark Küçük', 1000, { tl: 1100 }), // 12 × 100 ₺ = 1.200 ₺ ve %10 → sorulur
      row('Tutarı Az', 100, { tl: 101 }), // 12 ₺: 1.000 ₺ altı
      row('Oranı Az', 50000, { tl: 50400 }), // 4.800 ₺ ama %0,8
      row('Boş TL', 2000, { tl: null }), // Excel TL boş
      row('Fark Büyük', 10000, { tl: 12000 }), // en büyük fark önce
    ]));
    expect(p.questions.hospital).toEqual([]);
    expect(p.questions.discrepancy.map((q) => q.ref)).toEqual([ref(6), ref(2)]);
    expect(p.questions.discrepancy[1]).toMatchObject({ name: 'Fark Küçük', hospitalPrefix: 'AH', computed: 1_200_000, excel: 1_320_000, answer: null });
    expect(p.excelEmpty).toEqual([{ itemRef: ref(5), name: 'Boş TL' }]);
    expect(p.counts).toMatchObject({ sheets: 1, items: 6, skippedTemplate: 0 });
    // cevapsız fark hesaplanan sayılır
    expect(p.total).toBe((1000 + 1000 + 100 + 50000 + 2000 + 10000) * 1200);
    expect(p.groups.added).toHaveLength(6);
    expect(p.answered).toBe(false);
    const row1 = (await db.query('select status, kind, year, payload, base_version_id from budget_import_batches where id = $1', [batchId])).rows[0];
    expect(row1).toMatchObject({ status: 'preview', kind: 'opex', year: YEAR, base_version_id: null });
    expect(JSON.stringify(row1.payload)).not.toContain('Fark Küçük');
    expect(await auditRows(db, 'budget.preview')).toHaveLength(1);
  });

  it('önizleme fxCurrencies: dosyada kullanılabilir kuru olan döviz birimleri (TRY hariç), tutar yok', async () => {
    await mapAH();
    const withUsd = await preview(await opex([row('Dolar', 100, { currency: 'USD', tl: null }), row('Lira', 1000)], { usd: 30 }));
    expect(withUsd.preview.fxCurrencies).toEqual(['USD']);
    // cevap sonrası yanıt da aynı alanı taşır
    const again = await answerOk(withUsd.batchId, {});
    expect(again.fxCurrencies).toEqual(['USD']);
    const none = await preview(await opex([row('Lira', 1000)]));
    expect(none.preview.fxCurrencies).toEqual([]);
  });

  it('önerisi olan önek sorulmaz (otomatik eşlenir, autoHospitals); yalnız önerisi olmayan sorulur; onayda eşlemeye yazılır, ikinci yüklemede soru yok', async () => {
    const book = () => buildBudgetBook({
      kind: 'opex',
      sheets: [
        { name: 'AH BT Bakım', rows: [row('A1', 1000)] },
        { name: 'KUH Hastane BT Bakım', rows: [row('K1', 1000)] },
        { name: 'KUH Eğitim BT Eğitim', rows: [row('K2', 1000)] },
        { name: 'IAH BT Bakım', rows: [row('I1', 1000)] },
        { name: 'VET BT Bakım', rows: [row('V1', 1000)] },
        { name: 'Zeta BT Bakım', rows: [row('Z1', 1000)] },
        { name: 'Bilinmez BT Bakım', rows: [row('B1', 1000, { tl: 5000 })] },
      ],
    });
    const { batchId, preview: p } = await preview(await book());
    expect(p.questions.hospital).toEqual([{ prefix: 'Bilinmez', suggestion: null, answer: null }]);
    expect(p.autoHospitals).toEqual([
      { prefix: 'AH', hospitalId: H.AH, subLabel: null },
      { prefix: 'KUH Hastane', hospitalId: H.KUH, subLabel: 'KUH Hastane' },
      { prefix: 'KUH Eğitim', hospitalId: H.KUH, subLabel: 'KUH Eğitim' },
      { prefix: 'IAH', hospitalId: H['İZAH'], subLabel: null },
      { prefix: 'VET', hospitalId: H.VETA, subLabel: null },
      { prefix: 'Zeta', hospitalId: H.ZT, subLabel: null }, // ada göre
    ]);
    expect(await db.query('select 1 from budget_hospital_map')).toHaveProperty('rowCount', 0); // onaydan önce yazılmaz
    // R3: hastanesi belli olmayan kalemin fark sorusu henüz yok
    expect(p.questions.discrepancy).toEqual([]);
    expect(p.groups.added).toHaveLength(6); // Bilinmez'in satırı cevaba kadar bekler
    expect(p.counts.items).toBe(7);

    const bad = await answers(batchId, { hospital: { Yok: H.AH } });
    expect(bad.statusCode).toBe(400);
    const bad2 = await answers(batchId, { hospital: { AH: '00000000-0000-4000-8000-000000000000' } });
    expect(bad2.statusCode).toBe(400);

    const p3 = await answerOk(batchId, { hospital: { Bilinmez: H.ZT } });
    // cevaplar birikir; hastane cevabından sonra fark sorusu belirir
    expect(p3.questions.hospital.every((q) => q.answer !== null)).toBe(true);
    expect(p3.questions.discrepancy.map((q) => q.name)).toEqual(['B1']);
    expect(p3.answered).toBe(false);
    const p4 = await answerOk(batchId, { discrepancy: { [p3.questions.discrepancy[0]!.ref]: { choice: 'computed' } } });
    expect(p4.answered).toBe(true);
    await commitOk(batchId);

    const map = (await db.query('select sheet_prefix, hospital_id, sub_label from budget_hospital_map order by sheet_prefix')).rows;
    expect(map).toHaveLength(7);
    expect(map.find((m) => m.sheet_prefix === 'KUH Hastane')).toMatchObject({ hospital_id: H.KUH, sub_label: 'KUH Hastane' });
    expect(map.find((m) => m.sheet_prefix === 'KUH Eğitim')).toMatchObject({ hospital_id: H.KUH, sub_label: 'KUH Eğitim' });
    expect(map.find((m) => m.sheet_prefix === 'AH')).toMatchObject({ hospital_id: H.AH, sub_label: null });
    expect(await byName('K2')).toMatchObject({ hospital_id: H.KUH, sub_label: 'KUH Eğitim' });

    const again = await preview(await book());
    expect(again.preview.questions.hospital).toEqual([]);
    expect(again.preview.autoHospitals).toEqual([]); // artık eşlemede kayıtlı
    const imp = await auditRows(db, 'budget.import');
    expect(imp).toHaveLength(1);
    expect(JSON.stringify(imp[0])).toContain('"hospitalMap":7'); // otomatik + cevaplanan, aynı onay kaydında
  });
});

describe('POST /api/budget/import/:batchId/answers ve commit', () => {
  it('cevaplar tamamlanmadan commit 409 budgetUnanswered', async () => {
    await mapAH();
    const { batchId } = await preview(await opex([row('Fark', 1000, { tl: 2000 }), row('Fark 2', 3000, { tl: 1000 })]));
    let r = await commit(batchId);
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'budgetUnanswered' });
    await answerOk(batchId, { discrepancy: { [ref(1)]: { choice: 'excel' } } });
    r = await commit(batchId);
    expect(r.json()).toEqual({ error: 'budgetUnanswered' });
    expect((await db.query('select 1 from budget_versions')).rowCount).toBe(0);
    // user ve CSRF'siz cevap yazamaz; bilinmeyen alan 400
    expect((await answers(batchId, { discrepancy: { [ref(2)]: { choice: 'excel' } } }, user)).statusCode).toBe(403);
    expect((await answers(batchId, { foo: 1 })).statusCode).toBe(400);
    expect((await answers(batchId, { discrepancy: { [ref(9)]: { choice: 'excel' } } })).statusCode).toBe(400);
  });

  it('karar seçenekleri', async () => {
    await mapAH();
    const { batchId } = await preview(await opex([
      row('Hesaplanan', 1000, { tl: 2000 }),
      row('Excel', 1000, { tl: 3000 }),
      row('Elle', 1000, { tl: 4000 }),
      row('Çıkar', 1000, { tl: 5000 }),
      row('Normal', 700),
    ], { usd: 30 }));
    const p = await answerOk(batchId, {
      discrepancy: {
        [ref(1)]: { choice: 'computed' },
        [ref(2)]: { choice: 'excel' },
        [ref(3)]: { choice: 'manual', manual: { currency: 'USD', annualOrig: 1_000_000, month: 1 } },
        [ref(4)]: { choice: 'exclude' },
      },
    });
    expect(p.answered).toBe(true);
    // 12.000 + 36.000 + 300.000 (10.000 USD × 30) + 0 + 8.400 ₺
    expect(p.total).toBe(1_200_000 + 3_600_000 + 30_000_000 + 840_000);
    const { versionId, counts } = await commitOk(batchId);
    expect(counts).toMatchObject({ added: 5, removed: 0, excluded: 1, items: 5 });

    const h = await byName('Hesaplanan');
    expect(h).toMatchObject({ amount_source: 'computed', amount_decided_version_id: versionId });
    expect(sum(h.monthly_try)).toBe(1_200_000);
    const e = await byName('Excel');
    expect(e.amount_source).toBe('excel');
    expect(sum(e.monthly_try)).toBe(3_600_000);
    const m = await byName('Elle');
    expect(m.amount_source).toBe('manual');
    expect(m.manual).toEqual({ currency: 'USD', annualOrig: 1_000_000, month: 1 });
    expect(m.monthly_try.map(Number)).toEqual([30_000_000, ...Array.from({ length: 11 }, () => 0)]);
    const x = await byName('Çıkar');
    expect(x.amount_source).toBe('excluded');
    expect(sum(x.monthly_try)).toBe(0);
    // otomatik (soru yok) hesaplanan kararın sürümü yok
    expect(await byName('Normal')).toMatchObject({ amount_source: 'computed', amount_decided_version_id: null });

    const v = (await db.query('select label, source_filename, is_current, summary, snapshot, committed_by from budget_versions where id = $1', [versionId])).rows[0];
    expect(v).toMatchObject({ source_filename: 'OPEX 2027_v1.xlsx', is_current: true, committed_by: admin.userId });
    expect(v.label).toMatch(/^OPEX 2027_v1 \(\d{2}\.\d{2}\.\d{4}\)$/);
    expect(v.snapshot).toHaveLength(5);
    expect(v.snapshot.find((s: { name: string }) => s.name === 'Elle')).toMatchObject({
      hospitalId: H.AH, tip1: 'Yazılım', tip2: 'Lisans', vendor: 'Acme', annual: 30_000_000, amountSource: 'manual',
    });
    const fx = (await db.query(`select currency, count(*)::int n from budget_fx_rates where version_id = $1 group by currency order by currency`, [versionId])).rows;
    expect(fx).toEqual([{ currency: 'USD', n: 12 }]);
    const batch = (await db.query('select status, payload from budget_import_batches where id = $1', [batchId])).rows[0];
    expect(batch).toEqual({ status: 'committed', payload: null });
    expect((await commit(batchId)).json()).toEqual({ error: 'batchClosed' });
  });

  it('elle tutar kuru olmayan para biriminde 400 budgetNoFx; Excel TL yokken excel seçimi 400', async () => {
    await mapAH();
    const { batchId } = await preview(await opex([row('Fark', 1000, { tl: 2000 }), row('Dolar', 100, { currency: 'USD', tl: null })], { usd: 30 }));
    const r = await answers(batchId, { discrepancy: { [ref(1)]: { choice: 'manual', manual: { currency: 'EUR', annualOrig: 100_000, month: 'even' } } } });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'budgetNoFx' });
    const bad = await answers(batchId, { discrepancy: { [ref(1)]: { choice: 'manual', manual: { currency: 'USD', annualOrig: 1, month: 13 } } } });
    expect(bad.statusCode).toBe(400);
    const ex = await answers(batchId, { discrepancy: { [ref(2)]: { choice: 'excel' } } });
    expect(ex.statusCode).toBe(400);
    expect(ex.json()).toEqual({ error: 'noExcelAmount' });
    const ok = await answerOk(batchId, { discrepancy: { [ref(1)]: { choice: 'manual', manual: { currency: 'TRY', annualOrig: 1_300_000, month: 'even' } } } });
    expect(ok.answered).toBe(true);
  });

  it('yeniden yükleme', async () => {
    await mapAH();
    // v1
    const v1Rows = [
      row('Sunucu Bakım', 1000), // düzenlenecek: override, dağıtım, tasarruf
      row('Lisans', 100, { currency: 'USD', tl: 5000 }), // fark → elle USD
      row('Yazıcı', 2000, { tl: 2500 }), // fark → excel
      row('Eski Hizmet', 500), // v2'de yok; dağıtımlı
      row('Ağ Cihazı', 800), // v2'de adı değişir, elle eşlenir
      row('Destek', 3000, { tl: 4000 }), // fark → elle TL; v2'de fiyat değişir
    ];
    const b1 = await preview(await opex(v1Rows, { usd: 30 }));
    await answerOk(b1.batchId, {
      discrepancy: {
        [ref(2)]: { choice: 'manual', manual: { currency: 'USD', annualOrig: 150_000, month: 'even' } },
        [ref(3)]: { choice: 'excel' },
        [ref(6)]: { choice: 'manual', manual: { currency: 'TRY', annualOrig: 4_000_000, month: 'even' } },
      },
    });
    const { versionId: v1 } = await commitOk(b1.batchId);
    const sunucu = await byName('Sunucu Bakım');
    const eski = await byName('Eski Hizmet');
    const ag = await byName('Ağ Cihazı');
    const lisans = await byName('Lisans');
    expect(sum(lisans.monthly_try)).toBe(150_000 * 30);
    await db.query(`update budget_items set tip1_override = 'Altyapı', vendor_override = 'Beta' where id = $1`, [sunucu.id]);
    await db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 6000), ($1, $3, 4000)', [sunucu.id, H.AH, H.KUH]);
    await db.query(`insert into budget_savings(item_id, mode, value) values ($1, 'percent', 1000)`, [sunucu.id]);
    await db.query('insert into budget_allocations(item_id, hospital_id, bp) values ($1, $2, 10000)', [eski.id, H.KUH]);

    // v2: kur 30 → 32; Eski Hizmet yok; Ağ Cihazı yeniden adlandırıldı; Destek fiyatı değişti
    const b2 = await preview(await opex([
      row('Sunucu Bakım', 1000),
      row('Lisans', 100, { currency: 'USD', tl: 5000 }),
      row('Yazıcı', 2000, { tl: 2600 }),
      row('Ağ Cihazı Yeni', 800),
      row('Destek', 3500, { tl: 4000 }),
    ], { usd: 32 }), { filename: 'OPEX 2027_v2.xlsx' });
    const p = b2.preview;
    // imzası aynı elle/excel kalem sorulmaz; imzası değişen sorulur
    expect(p.questions.discrepancy.map((q) => q.name)).toEqual(['Destek']);
    expect(p.groups.removed.map((r) => r.name).sort()).toEqual(['Ağ Cihazı', 'Eski Hizmet']);
    expect(p.groups.removed.find((r) => r.name === 'Eski Hizmet')!.hasEdits).toBe(true);
    expect(p.groups.added.map((a) => a.name)).toEqual(['Ağ Cihazı Yeni']);
    expect(p.groups.changed.find((c) => c.name === 'Destek')).toMatchObject({ id: (await byName('Destek')).id, signatureChanged: true });

    // elle eşleme: yeni kalem → eski kimlik
    const p2 = await answerOk(b2.batchId, { pairs: { [ref(4)]: ag.id }, discrepancy: { [ref(5)]: { choice: 'computed' } } });
    expect(p2.groups.removed.map((r) => r.name)).toEqual(['Eski Hizmet']);
    expect(p2.groups.added).toEqual([]);
    expect(p2.answered).toBe(true);
    const { versionId: v2 } = await commitOk(b2.batchId);

    const s2 = await byName('Sunucu Bakım');
    expect(s2.id).toBe(sunucu.id);
    expect(s2.tip1_override).toBe('Altyapı');
    expect((await db.query('select hospital_id, bp from budget_allocations where item_id = $1 order by bp', [sunucu.id])).rows)
      .toEqual([{ hospital_id: H.KUH, bp: 4000 }, { hospital_id: H.AH, bp: 6000 }]);
    expect((await db.query('select mode from budget_savings where item_id = $1', [sunucu.id])).rows).toEqual([{ mode: 'percent' }]);
    // korunan elle USD kararı yeni kurla
    const l2 = await byName('Lisans');
    expect(l2).toMatchObject({ id: lisans.id, amount_source: 'manual', amount_decided_version_id: v1 });
    expect(sum(l2.monthly_try)).toBe(150_000 * 32);
    // korunan excel kararı yeni dosyanın Excel TL'siyle
    const y2 = await byName('Yazıcı');
    expect(y2).toMatchObject({ amount_source: 'excel', amount_decided_version_id: v1 });
    expect(sum(y2.monthly_try)).toBe(2600 * 1200);
    // imzası değişen yeniden karar
    expect(await byName('Destek')).toMatchObject({ amount_source: 'computed', amount_decided_version_id: v2 });
    // kaldırılan: sürüm işareti, dağıtım silinir
    const e2 = await byName('Eski Hizmet');
    expect(e2.removed_in_version_id).toBe(v2);
    expect((await db.query('select 1 from budget_allocations where item_id = $1', [eski.id])).rowCount).toBe(0);
    // elle eşleme kimliği korur
    const a2 = await byName('Ağ Cihazı Yeni');
    expect(a2.id).toBe(ag.id);
    expect(a2.removed_in_version_id).toBeNull();
    const vs = (await db.query('select id, is_current from budget_versions order by committed_at')).rows;
    expect(vs).toEqual([{ id: v1, is_current: false }, { id: v2, is_current: true }]);
    const snap = (await db.query('select snapshot from budget_versions where id = $1', [v2])).rows[0].snapshot as { id: string; tip1: string; vendor: string }[];
    expect(snap.map((s) => s.id).sort()).toEqual([sunucu.id, lisans.id, y2.id, ag.id, (await byName('Destek')).id].sort());
    expect(snap.find((s) => s.id === sunucu.id)).toMatchObject({ tip1: 'Altyapı', vendor: 'Beta' });
  });

  it('belirsiz eşleşmenin adayları kaldırılanlarda görünmez; cevap sonrası kalan kaldırılır', async () => {
    await mapAH();
    const b1 = await preview(await opex([row('Lisans', 1000), row('Lisans', 1050)]));
    await commitOk(b1.batchId);
    const [l1, l2] = (await items()).sort((a, b) => sum(a.monthly_try) - sum(b.monthly_try));
    const b2 = await preview(await opex([row('Lisans', 1025)]));
    expect(b2.preview.questions.ambiguous).toHaveLength(1);
    expect(b2.preview.questions.ambiguous[0]!.candidates.map((c) => c.id).sort()).toEqual([l1!.id, l2!.id].sort());
    expect(b2.preview.groups.ambiguous.map((a) => a.ref)).toEqual([ref(1)]);
    expect(b2.preview.groups.removed).toEqual([]);
    expect(b2.preview.answered).toBe(false);
    expect((await answers(b2.batchId, { ambiguous: { [ref(1)]: '00000000-0000-4000-8000-000000000000' } })).statusCode).toBe(400);
    const p = await answerOk(b2.batchId, { ambiguous: { [ref(1)]: l2!.id } });
    expect(p.groups.removed.map((r) => r.id)).toEqual([l1!.id]);
    expect(p.groups.ambiguous).toEqual([]);
    expect(p.answered).toBe(true);
    await commitOk(b2.batchId);
    expect((await items()).filter((i) => i.removed_in_version_id === null).map((i) => i.id)).toEqual([l2!.id]);
  });

  it('aynı dosya yeniden yüklenince birebir aynı satırlar soru çıkarmaz, sırayla eşleşir', async () => {
    await mapAH();
    const file = await opex([row('Yenileme Bedeli', 1200), row('Yenileme Bedeli', 1200), row('Lisans', 500), row('Yenileme Bedeli', 1200)]);
    const b1 = await preview(file);
    await commitOk(b1.batchId);
    const before = (await db.query<{ id: string }>('select id from budget_items order by seq')).rows.map((r) => r.id);
    expect(before).toHaveLength(4);
    const b2 = await preview(file);
    expect(b2.preview.questions.ambiguous).toEqual([]);
    expect(b2.preview.groups.ambiguous).toEqual([]);
    // Değişmeyen sayısı satır sayısına eşit: ne eklenen, ne değişen, ne kaldırılan var.
    expect(b2.preview.counts.items).toBe(4);
    expect(b2.preview.groups.added).toEqual([]);
    expect(b2.preview.groups.changed).toEqual([]);
    expect(b2.preview.groups.removed).toEqual([]);
    await commitOk(b2.batchId);
    const after = (await db.query<{ id: string }>('select id from budget_items where removed_in_version_id is null order by seq')).rows.map((r) => r.id);
    expect(after).toEqual(before);
  });

  it('F7: çıkarılmış karar aynı dosya yeniden yüklenince korunur: toplamda yok, soru yok', async () => {
    await mapAH();
    const file = await opex([row('Kalan', 1000), row('Çıkarılan', 2000, { tl: 9000 })]);
    const b1 = await preview(file);
    await answerOk(b1.batchId, { discrepancy: { [ref(2)]: { choice: 'exclude' } } });
    await commitOk(b1.batchId);
    expect(await byName('Çıkarılan')).toMatchObject({ amount_source: 'excluded' });
    const b2 = await preview(file);
    expect(b2.preview.questions.discrepancy).toEqual([]);
    expect(b2.preview.questions.ambiguous).toEqual([]);
    expect(b2.preview.groups.added).toEqual([]);
    expect(b2.preview.groups.changed).toEqual([]);
    expect(b2.preview.total).toBe(1_200_000); // yalnız Kalan: çıkarılan toplamda yok
    expect(b2.preview.answered).toBe(true);
    await commitOk(b2.batchId);
    const x = await byName('Çıkarılan');
    expect(x.amount_source).toBe('excluded');
    expect(sum(x.monthly_try)).toBe(0);
  });

  it('F6: yeniden yüklemede yıllık düşerse tutar tasarrufu yeni yıllığa kısılır; yıllık sıfırsa silinir; yüzde dokunulmaz', async () => {
    await mapAH();
    const b1 = await preview(await opex([row('Sunucu', 1000), row('Sıfırlanan', 1000), row('Yüzde', 1000), row('Sabit', 1000)]));
    await commitOk(b1.batchId);
    const ids = Object.fromEntries((await items()).map((i) => [i.name, i.id]));
    await db.query(`insert into budget_savings(item_id, mode, value) values ($1, 'amount', 500000), ($2, 'amount', 500000), ($3, 'percent', 1000), ($4, 'amount', 500000)`,
      [ids.Sunucu, ids['Sıfırlanan'], ids['Yüzde'], ids.Sabit]);
    // v2: Sunucu 3.000 TL/yıl'a (300.000 kuruş) iner; Sıfırlanan 0; Yüzde düşer; Sabit aynı
    const b2 = await preview(await opex([row('Sunucu', 250), row('Sıfırlanan', 0), row('Yüzde', 250), row('Sabit', 1000)]));
    expect(b2.preview.questions.ambiguous).toEqual([]);
    await commitOk(b2.batchId);
    const sv = Object.fromEntries((await db.query<{ item_id: string; mode: string; value: string }>('select item_id, mode, value::text as value from budget_savings')).rows.map((r) => [r.item_id, r]));
    expect(sv[ids.Sunucu!]).toMatchObject({ mode: 'amount', value: '300000' });
    expect(sv[ids['Sıfırlanan']!]).toBeUndefined();
    expect(sv[ids['Yüzde']!]).toMatchObject({ mode: 'percent', value: '1000' });
    expect(sv[ids.Sabit!]).toMatchObject({ mode: 'amount', value: '500000' });
    const imp = await auditRows(db, 'budget.import');
    expect(JSON.stringify(imp.at(-1))).toContain('"savingsClamped":2');
    expect(JSON.stringify(imp.at(-1))).not.toContain('300000');
  });

  it('F2: kayıtlı eşleme, cevapla değiştirilir: önizleme yeni hastaneyi gösterir, onay eşlemeyi ve kalemlerin hastanesini günceller, sonraki yükleme cevapsız yeni hastaneyi kullanır', async () => {
    await putHospitalMap(db, [{ sheetPrefix: 'AH', hospitalId: H.KUH!, subLabel: null }]); // X = KUH
    const file = () => opex([row('Lisans', 1000), row('Bakım', 2000)]);
    const b1 = await preview(await file());
    expect(b1.preview.mappedHospitals).toEqual([{ prefix: 'AH', hospitalId: H.KUH, subLabel: null }]);
    await commitOk(b1.batchId);
    expect(await byName('Lisans')).toMatchObject({ hospital_id: H.KUH });
    const [lisansBefore] = (await items()).filter((i) => i.name === 'Lisans');

    const b2 = await preview(await file());
    const p2 = await answerOk(b2.batchId, { hospital: { AH: H.ZT } }); // Y = ZT
    expect(p2.mappedHospitals).toEqual([{ prefix: 'AH', hospitalId: H.ZT, subLabel: null }]);
    expect(p2.questions.hospital).toEqual([]);
    expect(p2.answered).toBe(true);
    // kalemler yeni hastaneye taşınır: eklenen/kaldırılan yok, değişmeyen 2
    expect(p2.groups.added).toEqual([]);
    expect(p2.groups.removed).toEqual([]);
    expect(p2.counts.unchanged).toBe(2);
    expect((await byName('Lisans')).hospital_id).toBe(H.KUH); // onaydan önce yazılmaz
    await commitOk(b2.batchId);
    expect((await db.query('select hospital_id from budget_hospital_map where sheet_prefix = $1', ['AH'])).rows).toEqual([{ hospital_id: H.ZT }]);
    const lisans = await byName('Lisans');
    expect(lisans).toMatchObject({ hospital_id: H.ZT, removed_in_version_id: null });
    expect(lisans.id).toBe(lisansBefore!.id); // aynı kalem taşındı
    expect(await byName('Bakım')).toMatchObject({ hospital_id: H.ZT });

    const b3 = await preview(await file()); // cevap yok: yeni eşleme kullanılır
    expect(b3.preview.questions.hospital).toEqual([]);
    expect(b3.preview.mappedHospitals).toEqual([{ prefix: 'AH', hospitalId: H.ZT, subLabel: null }]);
    expect(b3.preview.groups.added).toEqual([]);
    expect(b3.preview.groups.removed).toEqual([]);
    expect(b3.preview.counts.unchanged).toBe(2);
  });

  it('F2: otomatik eşlenen önek cevapla geçersiz kılınır; onayda eşleme cevaptaki hastaneyi yazar', async () => {
    const { batchId, preview: p } = await preview(await opex([row('Lisans', 1000)]));
    expect(p.autoHospitals).toEqual([{ prefix: 'AH', hospitalId: H.AH, subLabel: null }]);
    const p2 = await answerOk(batchId, { hospital: { AH: H.KUH } });
    expect(p2.autoHospitals).toEqual([{ prefix: 'AH', hospitalId: H.KUH, subLabel: null }]);
    expect(p2.questions.hospital).toEqual([]);
    expect(p2.answered).toBe(true);
    await commitOk(batchId);
    expect((await db.query('select hospital_id from budget_hospital_map where sheet_prefix = $1', ['AH'])).rows).toEqual([{ hospital_id: H.KUH }]);
    expect(await byName('Lisans')).toMatchObject({ hospital_id: H.KUH });
  });

  it('ikinci önizleme sonrası birincinin commit\'i 409 stale', async () => {
    await mapAH();
    const a = await preview(await opex([row('Kalem', 1000)]));
    const b = await preview(await opex([row('Kalem', 1200)]));
    const r = await commit(a.batchId);
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'stale' });
    expect((await answers(a.batchId, {})).statusCode).toBe(409);
    await commitOk(b.batchId);
    // başka bir onay araya girerse de stale
    const c = await preview(await opex([row('Kalem', 1300)]));
    await db.query(`update budget_import_batches set base_version_id = gen_random_uuid() where id = $1`, [c.batchId]);
    expect((await commit(c.batchId)).json()).toEqual({ error: 'stale' });
  });

  it('vazgeç payload null; 24 saatten eski önizleme yeni önizlemede silinir', async () => {
    await mapAH();
    const a = await preview(await opex([row('Kalem', 1000)]));
    expect((await t.app.inject({ method: 'POST', url: `/api/budget/import/${a.batchId}/discard`, headers: user.headers })).statusCode).toBe(403);
    const d = await discard(a.batchId);
    expect(d.statusCode).toBe(200);
    expect(d.json()).toEqual({ batchId: a.batchId, status: 'discarded' });
    expect((await db.query('select status, payload from budget_import_batches where id = $1', [a.batchId])).rows[0]).toEqual({ status: 'discarded', payload: null });
    expect((await discard(a.batchId)).json()).toEqual({ error: 'batchClosed' });
    expect((await commit(a.batchId)).json()).toEqual({ error: 'batchClosed' });
    expect(await auditRows(db, 'budget.discard')).toHaveLength(1);

    const old = (await db.query(`insert into budget_import_batches(created_by, created_at, year, kind, payload) values ($1, now() - interval '25 hours', 2026, 'capex', '{"enc":"x"}') returning id`, [admin.userId])).rows[0].id;
    const fresh = (await db.query(`insert into budget_import_batches(created_by, created_at, year, kind, payload) values ($1, now() - interval '1 hours', 2026, 'capex', '{"enc":"x"}') returning id`, [admin.userId])).rows[0].id;
    const b = await preview(await opex([row('Kalem', 1000)]));
    const ids = (await db.query('select id from budget_import_batches')).rows.map((r) => r.id);
    expect(ids).not.toContain(old);
    expect(ids).toContain(fresh);

    // süresi dolmuş önizleme: 409 batchExpired, yük silinir
    await db.query(`update budget_import_batches set created_at = now() - interval '25 hours' where id = $1`, [b.batchId]);
    const r = await commit(b.batchId);
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'batchExpired' });
    expect((await db.query('select payload from budget_import_batches where id = $1', [b.batchId])).rows[0].payload).toBeNull();
    expect((await commit('not-a-uuid')).statusCode).toBe(400);
    expect((await commit('00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });

  it('denetim ayrıntısında ve sunucu günlüğünde tutar yok', async () => {
    await mapAH();
    // ayırt edici sentetik tutarlar: fiyat 987.654,32 ₺ → 98765432 kuruş/ay, yıllık 1185185184
    const { batchId } = await preview(await opex([row('Gizli', 987654.32, { tl: 1234567.89 }), row('Dolar', 4321.98, { currency: 'USD', tl: null })], { usd: 30 }));
    await answerOk(batchId, { discrepancy: { [ref(1)]: { choice: 'manual', manual: { currency: 'USD', annualOrig: 55_443_322, month: 'even' } } } });
    // hatalı cevap da günlüğe tutar yazmaz
    await answers(batchId, { discrepancy: { [ref(1)]: { choice: 'manual', manual: { currency: 'EUR', annualOrig: 66_554_433, month: 1 } } } });
    await commitOk(batchId);
    const audits = (await db.query('select action, detail from audit_log where action like $1', ['budget.%'])).rows;
    expect(audits.map((a) => a.action).sort()).toEqual(['budget.answers', 'budget.import', 'budget.preview']);
    expect(lines.length).toBeGreaterThan(0);
    const secrets = ['98765432', '1185185184', '123456789', '1481481468', '55443322', '66554433', '432198'];
    const hay = [...lines, JSON.stringify(audits)].join('\n');
    for (const s of secrets) expect(hay, s).not.toContain(s);
  });
});

describe('tohum', () => {
  it('geliştirme tohumu bütçe sürümlerini, kurlarını ve önizlemelerini de temizler; eşanlam ve ayar kalır', async () => {
    await mapAH();
    const { batchId } = await preview(await opex([row('Kalem', 1000, { currency: 'USD', tl: null })], { usd: 30 }));
    await commitOk(batchId);
    await preview(await opex([row('Kalem', 1100)]));
    await db.query(`insert into budget_vendor_aliases(year, from_norm, to_name) values (2027, 'acme', 'Acme')`);
    await db.query(`insert into budget_settings(year, raise_pct) values (2099, 5) on conflict (year) do nothing`);
    await resetOrg(db);
    for (const tb of ['budget_versions', 'budget_fx_rates', 'budget_import_batches', 'budget_items', 'budget_hospital_map']) {
      expect((await db.query(`select 1 from ${tb}`)).rowCount, tb).toBe(0);
    }
    expect((await db.query('select 1 from budget_vendor_aliases')).rowCount).toBe(1);
    expect((await db.query('select 1 from budget_settings where year = 2099')).rowCount).toBe(1);
    await db.query('delete from budget_settings where year = 2099');
  });
});
