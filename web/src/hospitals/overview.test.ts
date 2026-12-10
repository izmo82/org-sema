import { applyOps, costPeople, summarize, zeroedCosts, type OrgState } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { largeOrg, smallOrg } from '../chart/testFixtures.ts';
import { buildOverview, cellKey, matchesPick, overviewDelta } from './overview.ts';
import { TEST_PARAMS } from './testParams.ts';

const withEmptyHospital = (): OrgState => {
  const s = smallOrg();
  s.hospitals.push({ id: 'h3', code: 'BOS', name: 'Boş Hastane', isDistributor: false, sortOrder: 3 });
  return s;
};

describe('buildOverview: kadro yeri × hizmet verilen hastane', () => {
  it('satır toplamı = byPayrollHospital, sütun toplamı = byEffortHospital, köşe = toplam (kuruş kaybı yok)', () => {
    const s = largeOrg();
    const costs = costPeople(s, TEST_PARAMS);
    const sum = summarize(s, costs);
    const m = buildOverview(s, costs);
    expect(m.hospitals.map((h) => h.id)).toEqual(s.hospitals.map((h) => h.id));
    for (const h of s.hospitals) {
      expect(m.row.get(h.id)!.annual).toBe(sum.byPayrollHospital.get(h.id)?.annual ?? 0);
      expect(m.col.get(h.id)!.annual).toBe(sum.byEffortHospital.get(h.id)?.annual ?? 0);
      const rowCells = s.hospitals.reduce((a, c) => a + (m.cells.get(cellKey(h.id, c.id))!.annual ?? 0), 0);
      expect(rowCells).toBe(m.row.get(h.id)!.annual);
      const colCells = s.hospitals.reduce((a, r) => a + (m.cells.get(cellKey(r.id, h.id))!.annual ?? 0), 0);
      expect(colCells).toBe(m.col.get(h.id)!.annual);
    }
    expect(m.total.annual).toBe(sum.total.annual);
    expect(m.total.people).toBe(s.people.filter((p) => p.active).length);
  });

  it('kişi sayıları: satır = kadrodaki aktif kişi, sütun ve hücre = o hastanede eforu olan kişi; ayrılmış kişi yok', () => {
    const s = smallOrg();
    const m = buildOverview(s, costPeople(s, TEST_PARAMS));
    expect(m.row.get('h1')!.people).toBe(7);
    expect(m.row.get('h2')!.people).toBe(2);
    expect(m.col.get('h1')!.people).toBe(8); // p8 h1'e %60
    expect(m.col.get('h2')!.people).toBe(2);
    expect(m.cells.get(cellKey('h2', 'h1'))!.people).toBe(1);
    expect(m.cells.get(cellKey('h1', 'h2'))!.people).toBe(0);
  });

  it('kadrosu olmayan satır ve efor almayan sütun da listede, 0 kişi ve 0 tutar', () => {
    const s = withEmptyHospital();
    const m = buildOverview(s, costPeople(s, TEST_PARAMS));
    expect(m.hospitals.map((h) => h.id)).toEqual(['h1', 'h2', 'h3']);
    expect(m.row.get('h3')).toEqual({ annual: 0, people: 0 });
    expect(m.col.get('h3')).toEqual({ annual: 0, people: 0 });
    expect(m.cells.get(cellKey('h3', 'h1'))).toEqual({ annual: 0, people: 0 });
  });

  it('costs null: tutarlar null, kişi sayıları dolu', () => {
    const m = buildOverview(smallOrg(), null);
    expect(m.total).toEqual({ annual: null, people: 9 });
    expect(m.row.get('h1')).toEqual({ annual: null, people: 7 });
    expect(m.cells.get(cellKey('h2', 'h1'))).toEqual({ annual: null, people: 1 });
  });
});

describe('buildOverview: ARGE payı (hizmet verilen hastaneye efora göre bölünmüş ARGE maliyeti)', () => {
  it('sütun başına ARGE payı = byEffortHospital.rdAnnual; toplam = ARGE toplamı; maliyet sütunları değişmez', () => {
    const base = largeOrg();
    const s: OrgState = { ...base, people: base.people.map((p, i) => (i % 3 === 0 ? { ...p, rdBp: 1000 + (i % 7) * 1250 } : p)) };
    const costs = costPeople(s, TEST_PARAMS);
    const sum = summarize(s, costs);
    const m = buildOverview(s, costs);
    for (const h of s.hospitals) expect(m.rd.get(h.id)).toBe(sum.byEffortHospital.get(h.id)?.rdAnnual ?? 0);
    expect(m.rdTotal).toBe(sum.total.rdAnnual);
    expect(m.rdBp).toBe(sum.total.rdBp);
    const plain = buildOverview(base, costPeople(base, TEST_PARAMS));
    expect(m.total).toEqual(plain.total);
    for (const h of s.hospitals) expect(m.col.get(h.id)).toEqual(plain.col.get(h.id));
  });
  it('ARGE yoksa rdBp 0; maliyet yoksa ARGE tutarları null, oran yine dolu', () => {
    const s = smallOrg();
    expect(buildOverview(s, costPeople(s, TEST_PARAMS)).rdBp).toBe(0);
    s.people = s.people.map((p) => (p.id === 'p8' ? { ...p, rdBp: 5000 } : p));
    const m = buildOverview(s, null);
    expect(m.rdBp).toBe(5000);
    expect(m.rdTotal).toBeNull();
    expect(m.rd.get('h1')).toBeNull();
  });
});

describe('overviewDelta', () => {
  it('kadro değişikliği iki satırı zıt yönde değiştirir; sütunlar ve toplam değişmez; sıfır farklar yazılmaz', () => {
    const live = smallOrg();
    // p8'in eforu dağıtılmış: kadro taşınınca efor korunur → yalnız satırlar değişir.
    const view = applyOps(live, [{ id: 'o1', createdAt: '2026-12-09T00:00:00Z', createdBy: 'u', body: { kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' } }]).state;
    const a = buildOverview(live, costPeople(live, TEST_PARAMS));
    const b = buildOverview(view, costPeople(view, TEST_PARAMS));
    const d = overviewDelta(a, b)!;
    expect(d.total).toBe(0);
    expect(d.col.size).toBe(0);
    expect(d.row.get('h1')! + d.row.get('h2')!).toBe(0);
    expect(d.row.get('h1')!).toBeGreaterThan(0);
    expect(d.cells.get(cellKey('h1', 'h1'))!).toBeGreaterThan(0);
    expect(d.cells.get(cellKey('h2', 'h1'))!).toBeLessThan(0);
    expect(d.cells.has(cellKey('h1', 'h2'))).toBe(true);
  });
  it('bir tarafın tutarı yoksa null', () => {
    const s = smallOrg();
    expect(overviewDelta(buildOverview(s, null), buildOverview(s, costPeople(s, TEST_PARAMS)))).toBeNull();
  });
});

describe('matchesPick', () => {
  const s = smallOrg();
  const p = (id: string) => s.people.find((x) => x.id === id)!;
  it('cell = kadro eşit VE o hastanede efor > 0; row = kadro; col = efor > 0; null herkesi geçirir', () => {
    expect(matchesPick(p('p8'), { kind: 'cell', payrollId: 'h2', servedId: 'h1' })).toBe(true);
    expect(matchesPick(p('p6'), { kind: 'cell', payrollId: 'h2', servedId: 'h1' })).toBe(false);
    expect(matchesPick(p('p8'), { kind: 'row', payrollId: 'h2' })).toBe(true);
    expect(matchesPick(p('p1'), { kind: 'row', payrollId: 'h2' })).toBe(false);
    expect(matchesPick(p('p8'), { kind: 'col', servedId: 'h1' })).toBe(true);
    expect(matchesPick(p('p6'), { kind: 'col', servedId: 'h1' })).toBe(false);
    expect(matchesPick(p('p6'), null)).toBe(true);
  });
});

describe('buildOverview: sıfırlanan maliyet (senaryoda çıkış)', () => {
  const flagged = (ids: string[]) => {
    const s = smallOrg();
    for (const id of ids) s.people.find((p) => p.id === id)!.costZeroed = true;
    return s;
  };
  it('bayraklı kişi yoksa ya da zeroed verilmediyse null (satır gösterilmez)', () => {
    const s = smallOrg();
    expect(buildOverview(s, costPeople(s, TEST_PARAMS)).zeroed).toBeNull();
    expect(buildOverview(s, costPeople(s, TEST_PARAMS), zeroedCosts(s, TEST_PARAMS)).zeroed).toBeNull();
    expect(buildOverview(s, null).zeroed).toBeNull();
  });
  it('hastane başına tutar efor bölüşümüyle, toplam ve kişi sayısı; summarize ile birebir', () => {
    const s = flagged(['p8', 'p3']); // p8: h1 %60 / h2 %40
    const costs = costPeople(s, TEST_PARAMS);
    const z = zeroedCosts(s, TEST_PARAMS);
    const sum = summarize(s, costs, z);
    const m = buildOverview(s, costs, z);
    expect(m.zeroed).not.toBeNull();
    expect(m.zeroed!.people).toBe(2);
    expect(m.zeroed!.total).toBe(sum.zeroedTotal);
    for (const h of s.hospitals) expect(m.zeroed!.byHospital.get(h.id) ?? 0).toBe(sum.zeroedByHospital.get(h.id) ?? 0);
    expect([...m.zeroed!.byHospital.values()].reduce((a, b) => a + b, 0)).toBe(m.zeroed!.total);
  });
  it('toplamlara sıfırlanan girmez; kişi sayıları aynı kalır (kişi onaya dek çalışıyor)', () => {
    const base = smallOrg();
    const b = buildOverview(base, costPeople(base, TEST_PARAMS));
    const s = flagged(['p3']);
    const m = buildOverview(s, costPeople(s, TEST_PARAMS), zeroedCosts(s, TEST_PARAMS));
    expect(m.total.people).toBe(b.total.people);
    expect(m.total.annual).toBe(b.total.annual! - m.zeroed!.total);
    expect(m.row.get('h1')!.people).toBe(b.row.get('h1')!.people);
  });
  it('aktif olmayan bayraklı kişi sayılmaz', () => {
    const s = flagged(['p3']);
    s.people.find((p) => p.id === 'p3')!.active = false;
    expect(buildOverview(s, costPeople(s, TEST_PARAMS), zeroedCosts(s, TEST_PARAMS)).zeroed).toBeNull();
  });
});
