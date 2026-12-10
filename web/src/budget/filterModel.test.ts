import { viewRows, type BudgetItem } from '@os/domain';
import { describe, expect, it } from 'vitest';
import {
  activeFilterCount, emptyFilter, excludedRows, facetOptions, filteredTotal, listRows, matchItem, sortRows, vendorCounts, visibleSelection,
  type BudgetFilter,
} from './filterModel.ts';

const flat = (v: number): number[] => Array.from({ length: 12 }, () => v);
/** Test kalemi (web testleri etki alanı paketinin test yardımcısına bağlanmaz). */
function item(over: Partial<BudgetItem> = {}): BudgetItem {
  const monthly = over.monthly ?? flat(10_000);
  return {
    id: 'i1', kind: 'opex', hospitalId: 'A', subLabel: null, sheetGroup: 'G', costCenter: 'CC', name: 'Kalem',
    tip1: 'T1', tip2: 'T2', vendor: 'Firma', priority: null, runGrow: null, currency: 'TRY',
    monthly, amountSource: 'computed', allocation: null, saving: null,
    details: {}, tip1Source: 'T1', tip2Source: 'T2', vendorSource: 'Firma',
    monthlyOrig: monthly, monthlyComputed: monthly, excelMonthly: null, manual: null, decidedVersionId: null,
    ...over,
  };
}

const f = (over: Partial<BudgetFilter> = {}): BudgetFilter => ({ ...emptyFilter(), ...over });
const rowsOf = (items: BudgetItem[], hospitals: string[] = []) => listRows(items, 'opex', hospitals);
const ids = (rows: { item: { id: string } }[]) => rows.map((r) => r.item.id);

const A = item({ id: 'a', name: 'Güvenlik duvarı', tip1: 'Yazılım', tip2: 'Güvenlik', vendor: 'Turkcell', priority: '1.', runGrow: 'Run', currency: 'TRY' });
const B = item({ id: 'b', name: 'Lisans yenileme', tip1: 'Yazılım', tip2: 'Ofis', vendor: 'Microsoft', priority: '2.', runGrow: 'Grow', currency: 'USD', details: { 'Ürün Adı': 'Office 365', Açıklama: 'Yıllık' } });
const C = item({ id: 'c', name: 'Sunucu', tip1: 'Donanım', tip2: 'Güvenlik', vendor: null, priority: '1.', currency: 'EUR', allocation: [{ hospitalId: 'A', bp: 5000 }, { hospitalId: 'B', bp: 5000 }], saving: { mode: 'percent', value: 1000 } });
const X = item({ id: 'x', name: 'Çıkarılan', amountSource: 'excluded', monthly: flat(0), vendor: 'Turkcell' });

describe('matchItem', () => {
  const rows = rowsOf([A, B, C, X]);
  const pick = (flt: BudgetFilter) => ids(rows.filter((r) => matchItem(flt, r)));

  it('boş süzgeç çıkarılanlar dışında hepsini alır', () => {
    expect(pick(f())).toEqual(['a', 'b', 'c']);
  });
  it('kategori içi birleşir', () => {
    expect(pick(f({ tip2: ['Güvenlik', 'Ofis'] }))).toEqual(['a', 'b', 'c']);
    expect(pick(f({ vendor: ['Turkcell', 'Microsoft'] }))).toEqual(['a', 'b']);
  });
  it('kategoriler kesişir', () => {
    expect(pick(f({ tip1: ['Yazılım'], tip2: ['Güvenlik'] }))).toEqual(['a']);
    expect(pick(f({ currency: ['USD'], runGrow: ['Run'] }))).toEqual([]);
    expect(pick(f({ priority: ['1.'], currency: ['EUR'] }))).toEqual(['c']);
  });
  it('noVendor firması olmayanları getirir', () => {
    expect(pick(f({ flags: ['noVendor'] }))).toEqual(['c']);
  });
  it('allocated ve saving bayrakları', () => {
    expect(pick(f({ flags: ['allocated'] }))).toEqual(['c']);
    expect(pick(f({ flags: ['saving'] }))).toEqual(['c']);
    expect(pick(f({ flags: ['saving', 'noVendor'] }))).toEqual(['c']);
    expect(pick(f({ flags: ['saving'], tip1: ['Yazılım'] }))).toEqual([]);
  });
  it('excluded bayrağı yalnız çıkarılanları gösterir; yoksa gizler', () => {
    expect(pick(f({ flags: ['excluded'] }))).toEqual(['x']);
    expect(pick(f())).not.toContain('x');
    expect(pick(f({ flags: ['excluded'], vendor: ['Microsoft'] }))).toEqual([]);
    expect(pick(f({ flags: ['excluded'], vendor: ['Turkcell'] }))).toEqual(['x']);
  });
  it('arama Türkçe katlamalı: ad, firma ve ürün', () => {
    expect(pick(f({ q: 'GUVENLIK' }))).toEqual(['a']);
    expect(pick(f({ q: 'güvenlik duvari' }))).toEqual(['a']);
    expect(pick(f({ q: 'turkcell' }))).toEqual(['a']);
    expect(pick(f({ q: 'office' }))).toEqual(['b']);
    expect(pick(f({ q: 'ISIK' }))).toEqual([]);
  });
  it('arama ürün dışı ayrıntıya (açıklama) bakmaz', () => {
    expect(pick(f({ q: 'yillik' }))).toEqual([]);
  });
  it('arama ile İ/ı katlanır', () => {
    const r = rowsOf([item({ id: 'k', name: 'IŞIK Sistemi' })]);
    expect(matchItem(f({ q: 'isik sistemi' }), r[0]!)).toBe(true);
    expect(matchItem(f({ q: 'ışık' }), r[0]!)).toBe(true);
  });
});

describe('listRows', () => {
  it('yalnız istenen türü alır; çıkarılanlar eklenir', () => {
    const cap = item({ id: 'cap', kind: 'capex' });
    const rows = listRows([A, cap, X], 'opex', []);
    expect(ids(rows).sort()).toEqual(['a', 'x']);
  });
  it('çıkarılan satır tutarı 0, gelen değil', () => {
    const [r] = excludedRows([X], 'opex', []);
    expect(r!.monthly.every((m) => m === 0)).toBe(true);
    expect(r!.incoming).toBe(false);
  });
  it('hastane seçimi çıkarılanı kaynak hastaneye göre süzer', () => {
    expect(excludedRows([X], 'opex', ['B'])).toEqual([]);
    expect(excludedRows([X], 'opex', ['A'])).toHaveLength(1);
  });
  it('dağıtımdan gelen satır seçimde incoming ve pay tutarıyla gelir', () => {
    const rows = listRows([C], 'opex', ['B']);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.incoming).toBe(true);
    expect(rows[0]!.shareBp).toBe(5000);
  });
  it('tasarruf kapalı: tutar tasarruf öncesi', () => {
    const [r] = listRows([C], 'opex', []);
    expect(r!.monthly).toEqual(C.monthly);
    expect(r!.saving).toBeGreaterThan(0);
  });
});

describe('facetOptions', () => {
  const rows = rowsOf([A, B, C]);
  it('değer ve adet; firmasız ve boş değerler yok', () => {
    expect(facetOptions(rows, 'vendor')).toEqual([{ value: 'Microsoft', n: 1 }, { value: 'Turkcell', n: 1 }]);
    expect(facetOptions(rows, 'tip1')).toEqual([{ value: 'Donanım', n: 1 }, { value: 'Yazılım', n: 2 }]);
    expect(facetOptions(rows, 'currency')).toEqual([{ value: 'EUR', n: 1 }, { value: 'TRY', n: 1 }, { value: 'USD', n: 1 }]);
  });
  it('süzgeç verilince diğer kategorilere göre sayar, kendi kategorisini yok sayar', () => {
    const flt = f({ tip1: ['Donanım'], tip2: ['Ofis'] });
    // tip1 seçenekleri: yalnız tip2=Ofis olan satırlar (B)
    expect(facetOptions(rows, 'tip1', flt)).toEqual([{ value: 'Donanım', n: 0 }, { value: 'Yazılım', n: 1 }]);
  });
  it('seçili değer sıfır adetle bile listede kalır', () => {
    const flt = f({ vendor: ['Yok Ltd'] });
    expect(facetOptions(rows, 'vendor', flt).find((o) => o.value === 'Yok Ltd')).toEqual({ value: 'Yok Ltd', n: 0 });
  });
  it('çıkarılanlar sayıma girmez (bayrak yokken)', () => {
    const r = rowsOf([A, X]);
    expect(facetOptions(r, 'vendor', f())).toEqual([{ value: 'Turkcell', n: 1 }]);
  });
});

describe('filteredTotal', () => {
  it('görünen satırların adedi ve yıllık toplamı (pay tutarıyla)', () => {
    const rows = rowsOf([A, C], ['A']);
    // A: 12 × 10_000; C: A hastanesine %50 pay
    const t = filteredTotal(rows);
    expect(t.count).toBe(2);
    expect(t.annual).toBe(120_000 + 60_000);
  });
  it('görünenle birebir: süzülmüş satırlar', () => {
    const rows = rowsOf([A, B, C]);
    const shown = rows.filter((r) => matchItem(f({ tip1: ['Yazılım'] }), r));
    expect(filteredTotal(shown)).toEqual({ count: 2, annual: 240_000 });
  });
  it('çıkarılanlar yalnız adet', () => {
    expect(filteredTotal(excludedRows([X], 'opex', []))).toEqual({ count: 1, annual: 0 });
  });
  it('seçimsiz Tümü toplamı dağıtımsız genel toplamla aynı (çift sayım yok)', () => {
    const all = filteredTotal(rowsOf([A, C]));
    expect(all.annual).toBe(240_000);
    const a = filteredTotal(rowsOf([A, C], ['A']));
    const b = filteredTotal(rowsOf([A, C], ['B']));
    // A kalemi yalnız A'da; C yarı yarıya: toplam seçimlerin toplamı
    expect(a.annual + b.annual).toBe(240_000);
  });
});

describe('sortRows', () => {
  const rows = rowsOf([A, B, C]);
  const lbl = { hospital: (id: string) => id, vendor: 'Firma belirtilmemiş' };
  it('ada göre Türkçe sıra', () => {
    const r = sortRows(rowsOf([item({ id: '1', name: 'Zeki' }), item({ id: '2', name: 'Çam' }), item({ id: '3', name: 'Ada' })]), { key: 'name', dir: 'asc' }, lbl);
    expect(ids(r)).toEqual(['3', '2', '1']);
  });
  it('yıllık tutara göre azalan; eşitte ad', () => {
    const r = sortRows(rowsOf([
      item({ id: '1', name: 'B', monthly: flat(5) }), item({ id: '2', name: 'A', monthly: flat(5) }), item({ id: '3', name: 'C', monthly: flat(9) }),
    ]), { key: 'annual', dir: 'desc' }, lbl);
    expect(ids(r)).toEqual(['3', '2', '1']);
  });
  it('firmasız satır etiketiyle sıralanır, girdiyi değiştirmez', () => {
    const copy = [...rows];
    const r = sortRows(rows, { key: 'vendor', dir: 'asc' }, lbl);
    expect(rows).toEqual(copy);
    expect(ids(r)).toEqual(['c', 'b', 'a']);
  });
  it('öncelik doğal sayı sırası', () => {
    const r = sortRows(rowsOf([item({ id: '1', priority: '10.' }), item({ id: '2', priority: '2.' })]), { key: 'priority', dir: 'asc' }, lbl);
    expect(ids(r)).toEqual(['2', '1']);
  });
});

describe('visibleSelection', () => {
  it('seçimi görünen satırlarla kesiştirir; çıkarılanlar seçilemez', () => {
    const rows = [...rowsOf([A, B]), ...excludedRows([X], 'opex', [])];
    expect(visibleSelection(new Set(['a', 'zzz', 'x']), rows)).toEqual(['a']);
  });
});

describe('activeFilterCount', () => {
  it('seçili değer sayısı + arama', () => {
    expect(activeFilterCount(f())).toBe(0);
    expect(activeFilterCount(f({ tip1: ['a', 'b'], flags: ['saving'], q: 'x' }))).toBe(4);
  });
});

describe('viewRows ile uyum', () => {
  it('listRows kalem sayısı = viewRows + çıkarılanlar', () => {
    const items = [A, B, C, X];
    expect(listRows(items, 'opex', []).length).toBe(viewRows(items, [], false).length + 1);
  });
});

describe('vendorCounts', () => {
  it('yılın bütün kalemlerinde (iki tür) firma adetleri; firmasız ve çıkarılan yok', () => {
    const cap = item({ id: 'cap', kind: 'capex', vendor: 'Turkcell' });
    expect(vendorCounts([A, B, C, X, cap])).toEqual([{ value: 'Microsoft', n: 1 }, { value: 'Turkcell', n: 2 }]);
  });
});

describe('KUH alt etiketi', () => {
  const k1 = item({ id: 'k1', subLabel: 'KUH Hastane' });
  const k2 = item({ id: 'k2', subLabel: 'KUH Eğitim' });
  const n = item({ id: 'n', subLabel: null });
  const rows = rowsOf([k1, k2, n]);
  it('subLabel süzgeci kategori içi birleşir, etiketsiz kalem elenir', () => {
    expect(ids(rows.filter((r) => matchItem(f({ subLabel: ['KUH Eğitim'] }), r)))).toEqual(['k2']);
    expect(ids(rows.filter((r) => matchItem(f({ subLabel: ['KUH Eğitim', 'KUH Hastane'] }), r))).sort()).toEqual(['k1', 'k2']);
  });
  it('facet seçenekleri etiketsizi saymaz ve süzgeçle kesişir', () => {
    expect(facetOptions(rows, 'subLabel')).toEqual([{ value: 'KUH Eğitim', n: 1 }, { value: 'KUH Hastane', n: 1 }]);
  });
  it('etkin süzgeç sayısına girer', () => {
    expect(activeFilterCount(f({ subLabel: ['KUH Hastane'] }))).toBe(1);
  });
});
