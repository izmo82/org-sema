import { annual, dashboard, viewRows, type BudgetItem } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { drillTo, hospitalBars, personnelPart, tiles, unknownVendorSplit, vendorTab } from './dashboardModel.ts';
import type { PersonnelRow } from './personnel.ts';
import { parseBudgetUrl } from './urlState.ts';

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

const HOSPITALS = [{ id: 'A', name: 'Ankara' }, { id: 'B', name: 'Bursa' }, { id: 'T', name: 'Teknopark' }];
const personnelRowOf = (byHospital: Record<string, number>, rdAnnual = 0): PersonnelRow => {
  const map = new Map(Object.entries(byHospital));
  return { annual: [...map.values()].reduce((a, b) => a + b, 0), rdAnnual, byHospital: map, estimated: null, headline: null };
};

const ITEMS = [
  item({ id: 'o1', name: 'Bakım', tip1: 'Bakım', vendor: 'Turkcell', monthly: flat(10_000), hospitalId: 'A' }),
  item({ id: 'o2', name: 'Lisans', tip1: 'Yazılım', vendor: null, monthly: flat(5_000), hospitalId: 'B', saving: { mode: 'percent', value: 2000 } }),
  item({ id: 'c1', kind: 'capex', name: 'Sunucu', tip2: 'Donanım', vendor: 'Turkcell', monthly: flat(30_000), hospitalId: 'A',
    allocation: [{ hospitalId: 'A', bp: 5000 }, { hospitalId: 'T', bp: 5000 }] }),
  item({ id: 'c2', kind: 'capex', name: 'Ağ', tip2: 'Ağ', vendor: 'Cisco', monthly: flat(1_000), hospitalId: 'B' }),
];

describe('tiles', () => {
  const rows = viewRows(ITEMS, [], false);
  const d = dashboard(rows, { topN: 10, vendorTopN: 10 });
  const byId = (ts: ReturnType<typeof tiles>) => Object.fromEntries(ts.map((x) => [x.id, x]));

  it('toplam = OPEX + CAPEX + Personel; Personel içinde ARGE', () => {
    const ts = byId(tiles(d, { annual: 7_000_000, rdAnnual: 1_000_000 }, false));
    expect(ts.opex!.value).toBe(180_000);
    expect(ts.capex!.value).toBe(360_000 + 12_000);
    expect(ts.personnel!.value).toBe(7_000_000);
    expect(ts.personnel!.sub).toBe(1_000_000);
    expect(ts.total!.value).toBe(180_000 + 372_000 + 7_000_000);
    expect(ts.total!.note).toBeNull();
    expect(ts.allocated!.value).toBe(360_000);
  });

  it('personel yok: kutu "—" (null) ve toplam "personel hariç" notuyla', () => {
    const ts = byId(tiles(d, null, false));
    expect(ts.personnel!.value).toBeNull();
    expect(ts.total!.value).toBe(180_000 + 372_000);
    expect(ts.total!.note).toBe('excludesPersonnel');
  });

  it('tasarruf kutusu hedef yoksa yok; varsa hedef ve tasarruflu toplam', () => {
    const none = viewRows(ITEMS.filter((i) => i.saving === null), [], false);
    const dNone = dashboard(none, { topN: 10, vendorTopN: 10 });
    expect(tiles(dNone, null, false).some((x) => x.id === 'saving')).toBe(false);
    const off = byId(tiles(d, { annual: 100, rdAnnual: 0 }, false));
    expect(off.saving!.value).toBe(12_000);
    expect(off.saving!.sub).toBe(off.total!.value! - 12_000);
    // anahtar açıkken kutular zaten tasarruflu; tasarruflu toplam = görünen toplam
    const dOn = dashboard(viewRows(ITEMS, [], true), { topN: 10, vendorTopN: 10 });
    const on = byId(tiles(dOn, { annual: 100, rdAnnual: 0 }, true));
    expect(on.opex!.value).toBe(180_000 - 12_000);
    expect(on.saving!.value).toBe(12_000);
    expect(on.saving!.sub).toBe(on.total!.value);
  });
});

describe('personnelPart', () => {
  const p = personnelRowOf({ A: 100, B: 200 }, 50);
  it('seçim yoksa toplam ve ARGE; seçim varsa seçili hastaneler, ARGE bilinmez', () => {
    expect(personnelPart(p, [])).toEqual({ annual: 300, rdAnnual: 50 });
    expect(personnelPart(p, ['B'])).toEqual({ annual: 200, rdAnnual: null });
    expect(personnelPart(null, [])).toBeNull();
  });
});

describe('drillTo', () => {
  it('OPEX Tip 1 -> opex sekmesi, tip1 süzgeci', () => {
    const s = parseBudgetUrl(drillTo('tip1', 'Bakım & Yazılım', { hospitalIds: [] }));
    expect(s.tab).toBe('opex');
    expect(s.filter.tip1).toEqual(['Bakım & Yazılım']);
  });
  it('CAPEX Tip 2 -> capex sekmesi, tip2 süzgeci', () => {
    const s = parseBudgetUrl(drillTo('tip2', 'Donanım', { hospitalIds: [] }));
    expect(s.tab).toBe('capex');
    expect(s.filter.tip2).toEqual(['Donanım']);
  });
  it('firma -> verilen türün sekmesi, firma süzgeci; firması belirsiz -> noVendor bayrağı', () => {
    const v = parseBudgetUrl(drillTo('vendor', 'Turkcell', { hospitalIds: [], tab: 'capex' }));
    expect(v.tab).toBe('capex');
    expect(v.filter.vendor).toEqual(['Turkcell']);
    const n = parseBudgetUrl(drillTo('vendor', null, { hospitalIds: [], tab: 'opex' }));
    expect(n.tab).toBe('opex');
    expect(n.filter.flags).toEqual(['noVendor']);
    expect(n.filter.vendor).toEqual([]);
  });
  it('kalem -> kalemin türünün sekmesi ve kalem kimliği', () => {
    const s = parseBudgetUrl(drillTo('item', 'c1', { hospitalIds: [], tab: 'capex' }));
    expect(s.tab).toBe('capex');
    expect(s.itemId).toBe('c1');
  });
  it('sayfanın hastane seçimi her adreste korunur; adreste tutar yok', () => {
    for (const [k, v] of [['tip1', 'Bakım'], ['tip2', 'Donanım'], ['vendor', 'Turkcell'], ['item', 'c1']] as const) {
      const url = drillTo(k, v, { hospitalIds: ['A', 'B'], tab: 'opex' });
      expect(parseBudgetUrl(url).hospitalIds).toEqual(['A', 'B']);
      expect(url).not.toMatch(/\d{4,}/);
    }
  });
});

describe('firma sekmesi', () => {
  it('firmanın en çok harcanan türü; eşitlikte OPEX', () => {
    const rows = viewRows(ITEMS, [], false);
    expect(vendorTab(rows, 'Turkcell')).toBe('capex');
    expect(vendorTab(rows, 'Cisco')).toBe('capex');
    expect(vendorTab(rows, 'Yok')).toBe('opex');
    expect(vendorTab(rows, null)).toBe('opex');
  });
  it('firması belirsiz tutar türlere ayrılır', () => {
    const rows = viewRows([...ITEMS, item({ id: 'c3', kind: 'capex', vendor: null, monthly: flat(9_000) })], [], false);
    expect(unknownVendorSplit(rows)).toEqual({ opex: 60_000, capex: 108_000 });
    expect(vendorTab(rows, null)).toBe('capex');
  });
});

describe('hospitalBars', () => {
  const personnel = personnelRowOf({ A: 1_000_000, B: 500_000 });

  it('dağıtım parayı taşır, yaratmaz: çubukların toplamı = OPEX + CAPEX + Personel (tasarruf kapalı ve açık)', () => {
    for (const on of [false, true]) {
      const d = dashboard(viewRows(ITEMS, [], on), { topN: 10, vendorTopN: 10 });
      const bars = hospitalBars(ITEMS, HOSPITALS, personnel, on);
      const sum = bars.reduce((s, b) => s + b.total, 0);
      expect(sum).toBe(d.opex + d.capex + personnel.annual);
    }
  });

  it('dağıtımdan gelen kısım türüne göre ayrı; Teknopark yalnız pay aldığı için görünür; toplamı 0 olan düşer', () => {
    const bars = hospitalBars(ITEMS, [...HOSPITALS, { id: 'Z', name: 'Boş' }], personnel, false);
    expect(bars.map((b) => b.id)).not.toContain('Z');
    const t = bars.find((b) => b.id === 'T')!;
    expect(t.capex).toEqual({ own: 0, incoming: 180_000 });
    expect(t.opex).toEqual({ own: 0, incoming: 0 });
    expect(t.total).toBe(180_000);
    const a = bars.find((b) => b.id === 'A')!;
    // A: OPEX 120.000 (Bakım) kendi; CAPEX Sunucu 360.000 - 180.000 giden = 180.000 kendi; personel 1.000.000
    expect(a.opex).toEqual({ own: 120_000, incoming: 0 });
    expect(a.capex).toEqual({ own: 180_000, incoming: 0 });
    expect(a.personnel).toBe(1_000_000);
  });

  it('personel yoksa personel 0; sıralama toplamdan büyükten küçüğe', () => {
    const bars = hospitalBars(ITEMS, HOSPITALS, null, false);
    expect(bars.every((b) => b.personnel === 0)).toBe(true);
    const totals = bars.map((b) => b.total);
    expect(totals).toEqual([...totals].sort((x, y) => y - x));
  });

  it('dışlanan kalem sayılmaz', () => {
    const items = [...ITEMS, item({ id: 'x', amountSource: 'excluded', hospitalId: 'A', monthly: flat(99_999) })];
    expect(hospitalBars(items, HOSPITALS, null, false).reduce((s, b) => s + b.total, 0))
      .toBe(ITEMS.reduce((s, i) => s + annual(i.monthly), 0));
  });
});
