// Bütçe Excel ayrıştırıcısı (veritabanısız). Dosyalar `buildBudgetBook` ile bellekte üretilir; tüm veri sentetiktir.
import { describe, expect, it } from 'vitest';
import { buildBudgetBook, type BudgetRowSpec } from '../../../tests/helpers/budgetXlsx.ts';
import { hasRate } from '@os/domain';
import { AppError } from '../errors.ts';
import { parseBudgetWorkbook } from './parse.ts';

const months = (f: (i: number) => number): number[] => Array.from({ length: 12 }, (_, i) => f(i));
const FX = { USD: months((i) => 30 + i / 4), EUR: months(() => 35.5), GPB: months(() => 40) };

const opexRow = (over: Partial<BudgetRowSpec> & { fields?: Record<string, unknown> } = {}): BudgetRowSpec => ({
  fields: {
    'Maliyet Merkezi': 'CC-100', 'Ana Kategori': 'Yazılım', 'Alt Kategori': 'Lisans', 'Bütçe Kalem Adı': 'Kalem A',
    'Maliyet Türü': 'Run - Opex', Faturalayan: 'Firma X', Öncelik: '1. Öncelik', ...(over.fields as object),
  },
  price: 100,
  qty: 2,
  currency: 'TL',
  ...(({ fields: _f, ...rest }) => rest)(over),
});

const capexRow = (over: Partial<BudgetRowSpec> & { fields?: Record<string, unknown> } = {}): BudgetRowSpec => ({
  fields: {
    'Maliyet Merkezi': 'CC-200', 'Talep Eden': 'Talep Sahibi', Açıklama: 'Cihaz A', Kategori: 'Sunucu', Öncelik: '2. Öncelik',
    ...(over.fields as object),
  },
  price: 10,
  qty: 1,
  currency: 'TL',
  ...(({ fields: _f, ...rest }) => rest)(over),
});

const opexBook = (rows: BudgetRowSpec[], extra: Partial<Parameters<typeof buildBudgetBook>[0]> = {}) =>
  buildBudgetBook({ kind: 'opex', sheets: [{ name: 'AH BT Bakım', rows }], ...extra });

describe('parseBudgetWorkbook', () => {
  it('başlık satırı sayfaya göre bulunur: grup etiketleri ile başlıklar arasında boş satır olan sayfa da okunur', async () => {
    const buf = await buildBudgetBook({
      kind: 'opex',
      sheets: [
        { name: 'AH BT Bakım', rows: [opexRow({ fields: { 'Bütçe Kalem Adı': 'Düz A' }, price: 100, qty: 2 })] },
        {
          name: 'ATM BT Bakım',
          blankRowBeforeHeader: true,
          rows: [
            opexRow({ fields: { 'Bütçe Kalem Adı': 'Boşluklu A' }, price: 50, qty: 3 }),
            opexRow({ fields: { 'Bütçe Kalem Adı': 'Boşluklu B' }, price: 10, qty: 1 }),
          ],
        },
      ],
    });
    const out = await parseBudgetWorkbook(buf);
    expect(out.sheets).toBe(2);
    expect(out.rows.map((r) => [r.sheet, r.row, r.name])).toEqual([
      ['AH BT Bakım', 3, 'Düz A'],
      ['ATM BT Bakım', 4, 'Boşluklu A'],
      ['ATM BT Bakım', 5, 'Boşluklu B'],
    ]);
    expect(out.rows[1]!.price).toEqual(Array(12).fill(50));
    expect(out.rows[1]!.qty).toEqual(Array(12).fill(3));
    expect(out.rows[1]!.tip1).toBe('Yazılım');
    expect(out.skippedTemplate).toBe(0);
    expect(out.skipped).toEqual([]);
  });

  it('başlık satırı hiç bulunamazsa invalidFile', async () => {
    const buf = await buildBudgetBook({ kind: 'opex', sheets: [{ name: 'AH BT Bakım', rows: [opexRow()] }] });
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    wb.getWorksheet('AH BT Bakım')!.getRow(2).values = [];
    const broken = Buffer.from(await wb.xlsx.writeBuffer());
    await expect(parseBudgetWorkbook(broken)).rejects.toMatchObject({ code: 'invalidFile' });
  });

  it('OPEX tanınır, kur tablosu GPB → GBP, TL kuru 1', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow()], { fx: FX }));
    expect(out.kind).toBe('opex');
    expect(out.fx.TRY).toEqual(Array(12).fill(1_000_000));
    expect(out.fx.USD[0]).toBe(30_000_000);
    expect(out.fx.USD[1]).toBe(30_250_000);
    expect(out.fx.EUR).toEqual(Array(12).fill(35_500_000));
    expect(out.fx.GBP).toEqual(Array(12).fill(40_000_000));
    expect(out.rows).toHaveLength(1);
    const r = out.rows[0]!;
    expect(r).toMatchObject({
      kind: 'opex', sheet: 'AH BT Bakım', row: 3, prefix: 'AH', sheetGroup: 'BT Bakım', costCenter: 'CC-100', name: 'Kalem A',
      tip1: 'Yazılım', tip2: 'Lisans', vendor: 'Firma X', priority: '1. Öncelik', runGrow: 'Run - Opex', currency: 'TRY',
    });
    expect(r.price).toEqual(Array(12).fill(100));
    expect(r.qty).toEqual(Array(12).fill(2));
    expect(r.excelTry).toBeNull();
  });

  it('kur "Ocak" başlığının konumundan bulunur (sütun harfi sabit değil)', async () => {
    const a = await parseBudgetWorkbook(await opexBook([opexRow()], { fx: FX, fxColumn: 4 }));
    const b = await parseBudgetWorkbook(await opexBook([opexRow()], { fx: FX, fxColumn: 9 }));
    expect(a.fx).toEqual(b.fx);
    expect(a.fx.EUR[11]).toBe(35_500_000);
  });

  it('CAPEX tanınır, Tip 1 = sayfa grubu, firma null, Talep Eden ayrıntıda', async () => {
    const buf = await buildBudgetBook({
      kind: 'capex',
      sheets: [
        { name: 'KUH Hastane Donanım', rows: [capexRow()] },
        { name: 'KUH Hastane Yazılım', rows: [capexRow({ fields: { Açıklama: 'Yazılım B', 'Talep Eden': '' } })] },
      ],
    });
    const out = await parseBudgetWorkbook(buf);
    expect(out.kind).toBe('capex');
    expect(out.rows.map((r) => r.tip1)).toEqual(['Donanım', 'Yazılım']);
    const r = out.rows[0]!;
    expect(r).toMatchObject({ kind: 'capex', prefix: 'KUH Hastane', sheetGroup: 'Donanım', name: 'Cihaz A', tip2: 'Sunucu', vendor: null, runGrow: null, priority: '2. Öncelik' });
    expect(r.details).toEqual({ 'Talep Eden': 'Talep Sahibi' });
    expect(out.rows[1]!.details).toEqual({});
  });

  it('Özet ve Parametreler okunmaz; başlık tekrarı satırı ve adı boş satır atlanır', async () => {
    const buf = await buildBudgetBook({
      kind: 'opex',
      sheets: [{
        name: 'AH BT Bakım',
        rows: [
          opexRow(),
          opexRow({ fields: { 'Bütçe Kalem Adı': '' }, price: 0, qty: 0 }),
          opexRow({ fields: { 'Alt Kategori': 'Alt Kategori', 'Bütçe Kalem Adı': 'Başlık tekrarı' } }),
          opexRow({ fields: { 'Bütçe Kalem Adı': 'Kalem B' } }),
        ],
      }],
      extraSheets: ['AH Özet', 'Konsolide Özet'],
    });
    const out = await parseBudgetWorkbook(buf);
    expect(out.rows.map((r) => r.name)).toEqual(['Kalem A', 'Kalem B']);
    expect(out.rows.map((r) => r.row)).toEqual([3, 6]);
    expect(out.skippedTemplate).toBe(2);
    expect(out.skipped).toEqual([]);
  });

  it('para birimi küçük harf ve boş → TRY; USD kuru satırla eşlenir', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ currency: 'tl', fields: { 'Bütçe Kalem Adı': 'a' } }),
      opexRow({ currency: null, fields: { 'Bütçe Kalem Adı': 'b' } }),
      opexRow({ currency: 'usd', fields: { 'Bütçe Kalem Adı': 'c' } }),
      opexRow({ currency: 'GPB', fields: { 'Bütçe Kalem Adı': 'd' } }),
    ], { fx: FX }));
    expect(out.rows.map((r) => r.currency)).toEqual(['TRY', 'TRY', 'USD', 'GBP']);
  });

  it('TL hücreleri sonuçsuz formül → excelTry null', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ tl: Array.from({ length: 12 }, () => ({ formula: 'A1*2' })) }),
    ]));
    expect(out.rows[0]!.excelTry).toBeNull();
    expect(out.warnings).toEqual([]);
  });

  it('TL hücresi #N/A → o ay boş, satır çökmez', async () => {
    const tl = [{ error: '#N/A' as const }, 12.34, { formula: 'X', result: 5 }, ...Array(9).fill(null)];
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ tl })]));
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]!.excelTry).toEqual([0, 1234, 500, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('Ana Kategori sonuçsuz formül → boş metin, uyarı formulaNoResult', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ fields: { 'Ana Kategori': { formula: 'B3' } } })]));
    expect(out.rows[0]!.tip1).toBe('');
    expect(out.warnings).toEqual([{ sheet: 'AH BT Bakım', row: 3, code: 'formulaNoResult' }]);
  });

  it('fiyat/adet formülü sonuçsuz ya da hata → 0, satır uyarılarda (atlananlarda değil)', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ price: [{ formula: 'A1' }, 5, ...Array(10).fill(5)], qty: [1, { error: '#N/A' as const }, ...Array(10).fill(1)] }),
    ]));
    expect(out.skipped).toEqual([]);
    expect(out.rows[0]!.price[0]).toBe(0);
    expect(out.rows[0]!.qty[1]).toBe(0);
    expect(out.warnings).toEqual([{ sheet: 'AH BT Bakım', row: 3, code: 'formulaNoResult' }]);
  });

  it('negatif fiyat → skipped negative; negatif adet de', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ price: [10, -1, ...Array(10).fill(10)], fields: { 'Bütçe Kalem Adı': 'neg-fiyat' } }),
      opexRow({ qty: [1, 1, 1, -2, ...Array(8).fill(1)], fields: { 'Bütçe Kalem Adı': 'neg-adet' } }),
      opexRow({ fields: { 'Bütçe Kalem Adı': 'iyi' } }),
    ]));
    expect(out.rows.map((r) => r.name)).toEqual(['iyi']);
    expect(out.skipped).toEqual([
      { sheet: 'AH BT Bakım', row: 3, reason: 'negative' },
      { sheet: 'AH BT Bakım', row: 4, reason: 'negative' },
    ]);
  });

  it('tanınmayan para birimi → skipped unknownCurrency', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ currency: 'XYZ' })], { fx: FX }));
    expect(out.rows).toEqual([]);
    expect(out.skipped).toEqual([{ sheet: 'AH BT Bakım', row: 3, reason: 'unknownCurrency' }]);
  });

  it('kur bloğu var ama o para birimi yok → skipped noFx', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ currency: 'EUR' })], { fx: { USD: FX.USD } }));
    expect(out.rows).toEqual([]);
    expect(out.skipped).toEqual([{ sheet: 'AH BT Bakım', row: 3, reason: 'noFx' }]);
  });

  it('kur bloğu hiç yok + TL dışı satır → budgetNoFx; yalnız TL ise geçer', async () => {
    const err = await parseBudgetWorkbook(await opexBook([opexRow({ currency: 'USD' })])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ status: 400, code: 'budgetNoFx' });
    const ok = await parseBudgetWorkbook(await opexBook([opexRow()]));
    expect(ok.rows).toHaveLength(1);
    expect(ok.fx.TRY).toEqual(Array(12).fill(1_000_000));
  });

  it('Maliyet Türü Transform - Capex → uyarı, OPEX', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ fields: { 'Maliyet Türü': 'Transform - Capex' } })]));
    expect(out.kind).toBe('opex');
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]!.runGrow).toBe('Transform - Capex');
    expect(out.warnings).toEqual([{ sheet: 'AH BT Bakım', row: 3, code: 'capexMarkedOpex' }]);
  });

  it('karışık sayfa grupları → budgetUnknownKind; veri sayfası yoksa da', async () => {
    const mixed = await buildBudgetBook({
      kind: 'opex',
      sheets: [{ name: 'AH BT Bakım', rows: [opexRow()] }, { name: 'AH Donanım', rows: [] }],
    });
    await expect(parseBudgetWorkbook(mixed)).rejects.toMatchObject({ status: 400, code: 'budgetUnknownKind' });
    const none = await buildBudgetBook({ kind: 'opex', sheets: [], extraSheets: ['AH Özet'] });
    await expect(parseBudgetWorkbook(none)).rejects.toMatchObject({ status: 400, code: 'budgetUnknownKind' });
  });

  it('Diğer firma metni', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ fields: { Faturalayan: 'Diğer', 'Faturalayan Diğer ise Giriniz': 'Küçük Firma', 'Bütçe Kalem Adı': 'a' } }),
      opexRow({ fields: { Faturalayan: '', 'Üretici / Tedarikçi / Hizmet Sağlayıcı': 'Tedarikçi Y', 'Bütçe Kalem Adı': 'b' } }),
      opexRow({ fields: { Faturalayan: '', 'Bütçe Kalem Adı': 'c' } }),
    ]));
    expect(out.rows.map((r) => r.vendor)).toEqual(['Küçük Firma', 'Tedarikçi Y', null]);
  });

  it('önekler listesi: AH, KUH Hastane, KUH Eğitim (sayfa sırasıyla, tekrarsız)', async () => {
    const buf = await buildBudgetBook({
      kind: 'opex',
      sheets: [
        { name: 'AH BT Bakım', rows: [opexRow()] },
        { name: 'KUH Hastane BT Bakım', rows: [opexRow()] },
        { name: 'KUH Eğitim BT Eğitim', rows: [opexRow()] },
        { name: 'AH BT Eğitim', rows: [opexRow()] },
      ],
    });
    const out = await parseBudgetWorkbook(buf);
    expect(out.prefixes).toEqual(['AH', 'KUH Hastane', 'KUH Eğitim']);
    expect(out.rows.map((r) => r.sheetGroup)).toEqual(['BT Bakım', 'BT Bakım', 'BT Eğitim', 'BT Eğitim']);
  });

  it('OPEX ayrıntıları: eşlenmeyen başlıklar başlık adıyla, boşlar yok, tarih GG.AA.YYYY', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({
      fields: {
        'Lisans Sayısı': 25,
        'Sözleşme Başlangıç Tarihi': new Date(Date.UTC(2027, 0, 1)),
        'Sözleşme Bitiş Tarihi': '31.12.2027',
        'Ürün / Çözüm Adı': 'Ürün Z',
        'BT Sahibi': '  ',
        Açıklama: 'not',
      },
    })]));
    expect(out.rows[0]!.details).toEqual({
      'Lisans Sayısı': '25',
      'Sözleşme Başlangıç Tarihi': '01.01.2027',
      'Sözleşme Bitiş Tarihi': '31.12.2027',
      'Ürün / Çözüm Adı': 'Ürün Z',
      Açıklama: 'not',
    });
  });

  it('TL hücreleri kuruşa çevrilir (ikili kayan nokta artığı yutulur)', async () => {
    const tl = [0.1 + 0.2, 1.005, 2000, ...Array(9).fill(null)];
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ tl })]));
    expect(out.rows[0]!.excelTry!.slice(0, 3)).toEqual([30, 101, 200000]);
  });

  it('kur değeri rate_micro tamsayı olur', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow()], { fx: { USD: months(() => 0.1 + 0.2) } }));
    expect(out.fx.USD[0]).toBe(300_000);
  });

  it('makro/zip olmayan dosya → invalidFile', async () => {
    await expect(parseBudgetWorkbook(Buffer.from('düz metin'))).rejects.toMatchObject({ status: 400, code: 'invalidFile' });
  });

  it('biçimli boş satırlar ve formül-only satırlar yok sayılır, sayılmaz; adsız ama tutarlı satır noName ile atlananlarda', async () => {
    const buf = await buildBudgetBook({
      kind: 'opex',
      trailingStyled: 300,
      sheets: [{
        name: 'AH BT Bakım',
        rows: [
          opexRow(),
          // yalnız formüllü hücreler (Ana Kategori, Tutar): boş satır
          { fields: { 'Ana Kategori': { formula: 'B3', result: 'x' } }, tl: Array.from({ length: 12 }, () => ({ formula: 'A1', result: 0 })) },
          opexRow({ fields: { 'Bütçe Kalem Adı': '' } }), // ad yok ama tutar var
        ],
      }],
    });
    const out = await parseBudgetWorkbook(buf);
    expect(out.rows.map((r) => r.row)).toEqual([3]);
    expect(out.skippedTemplate).toBe(0);
    expect(out.skipped).toEqual([{ sheet: 'AH BT Bakım', row: 5, reason: 'noName' }]);
  });

  it('metin sayı yalnız tr-TR biçiminde: 1.250 → 1250, 1.250,50 → 1250.5, 12,5 → 12.5', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ price: ['1.250', '1.250,50', '12,5', '7', ...Array(8).fill(null)], qty: 1 }),
    ]));
    expect(out.rows[0]!.price.slice(0, 5)).toEqual([1250, 1250.5, 12.5, 7, 0]);
    expect(out.warnings).toEqual([]);
  });

  it('metin sayı "12.5" ya da "abc" → 0 + notANumber (formulaNoResult değil)', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ price: ['12.5', 'abc', ...Array(10).fill(null)], qty: 1 }),
    ]));
    expect(out.rows[0]!.price.slice(0, 2)).toEqual([0, 0]);
    expect(out.warnings).toEqual([{ sheet: 'AH BT Bakım', row: 3, code: 'notANumber' }]);
  });

  it('"Ocak" ilk 50 satırda herhangi bir satırda olabilir; etiketler altındaki satırlardan okunur', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow({ currency: 'EUR' })], { fx: FX, fxRow: 7, fxColumn: 5 }));
    expect(out.fx.EUR).toEqual(Array(12).fill(35_500_000));
    expect(out.fx.USD[1]).toBe(30_250_000);
    expect(out.rows).toHaveLength(1);
  });

  it('atlanan satırın uyarısı yazılmaz', async () => {
    const out = await parseBudgetWorkbook(await opexBook([
      opexRow({ price: [-1, ...Array(11).fill(1)], fields: { 'Ana Kategori': { formula: 'B3' } } }),
    ]));
    expect(out.skipped).toHaveLength(1);
    expect(out.warnings).toEqual([]);
  });

  it('eksik kurlu para birimi hasRate false (nöbetçi sıfır)', async () => {
    const out = await parseBudgetWorkbook(await opexBook([opexRow()], { fx: { USD: FX.USD } }));
    expect(hasRate(out.fx, 'USD')).toBe(true);
    expect(hasRate(out.fx, 'EUR')).toBe(false);
  });
});
