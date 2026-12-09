import { costPeople, type EffortShare } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { person, smallOrg } from '../chart/testFixtures.ts';
import { changedFields, DEFAULT_QUERY, draftEffort, gridFooter, frozenOrder, gridRows, hasFilter, nextGridSort, sameEffort } from './effortGrid.ts';
import { TEST_PARAMS } from './testParams.ts';

describe('gridRows', () => {
  it('varsayılan sıra Hastaneler panosu/liste ile aynı: departman sırası, birimsizler önce, birimler ada göre; ayrılmış yok', () => {
    const s = smallOrg();
    const ids = gridRows(s, null, DEFAULT_QUERY).map((r) => r.person.id);
    // d1: birimsiz p1; Bütçe (u2): p4 p5 p9; Muhasebe (u1): p2 p3 — d2: birimsiz p6; Lojistik (u3): p7 p8
    expect(ids).toEqual(['p1', 'p4', 'p5', 'p9', 'p2', 'p3', 'p6', 'p7', 'p8']);
  });
  it('satır: birim adı, hastane başına bp, yıllık maliyet ve hastane payları', () => {
    const s = smallOrg();
    const costs = costPeople(s, TEST_PARAMS);
    const r = gridRows(s, costs, DEFAULT_QUERY).find((x) => x.person.id === 'p8')!;
    expect(r.unitName).toBe('Lojistik');
    expect([...r.bp.entries()]).toEqual([['h1', 6000], ['h2', 4000]]);
    expect(r.annual).toBe(costs.get('p8')!.annual);
    expect(r.split.get('h1')! + r.split.get('h2')!).toBe(r.annual);
    expect(gridRows(s, null, DEFAULT_QUERY).find((x) => x.person.id === 'p8')!.annual).toBeNull();
  });
  it('ad araması Türkçe küçük harfle (Ş/ş, İ/i); birim, birimsiz ve kadro süzgeci; matris seçimi', () => {
    const s = smallOrg();
    const q = (o: Partial<typeof DEFAULT_QUERY>) => gridRows(s, null, { ...DEFAULT_QUERY, ...o }).map((r) => r.person.id);
    expect(q({ text: 'şükrü' })).toEqual(['p1']);
    expect(q({ text: 'ÇAĞLAR' })).toEqual(['p1']);
    expect(q({ unitId: 'u3' })).toEqual(['p7', 'p8']);
    expect(q({ unitId: 'none' })).toEqual(['p1', 'p6']);
    expect(q({ payrollId: 'h2' })).toEqual(['p6', 'p8']);
    expect(q({ pick: { kind: 'col', servedId: 'h1' } })).not.toContain('p6');
  });
  it('sıralama: yıllık maliyete göre azalan; eşitlikte varsayılan sıra korunur', () => {
    const s = smallOrg();
    const costs = costPeople(s, TEST_PARAMS);
    const rows = gridRows(s, costs, { ...DEFAULT_QUERY, sort: 'annual', dir: 'desc' });
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.annual!).toBeGreaterThanOrEqual(rows[i]!.annual!);
  });
});

describe('gridFooter', () => {
  it('süzülen satırların hastane payları toplamı; costs null → null', () => {
    const s = smallOrg();
    const costs = costPeople(s, TEST_PARAMS);
    const rows = gridRows(s, costs, { ...DEFAULT_QUERY, unitId: 'u3' });
    const f = gridFooter(rows, s.hospitals);
    expect(f.get('h1')).toBe(rows.reduce((a, r) => a + (r.split.get('h1') ?? 0), 0));
    expect(f.get('h2')).toBe(rows.reduce((a, r) => a + (r.split.get('h2') ?? 0), 0));
    expect(gridFooter(gridRows(s, null, DEFAULT_QUERY), s.hospitals).get('h1')).toBeNull();
  });
});

describe('draftEffort: satır taslağı', () => {
  const hospitals = [{ id: 'h1' }, { id: 'h2' }, { id: 'h3' }] as never;
  const p = person({ id: 'x', effort: [{ hospitalId: 'h1', bp: 6000 }, { hospitalId: 'h2', bp: 4000 }] });
  const d = (texts: Record<string, string>) => ({ personId: 'x', texts: new Map(Object.entries(texts)) });
  it('dokunulmamış hücre korunur; geçerli toplam sıfırları atar, hastane sırasıyla döner', () => {
    expect(draftEffort(p, d({ h1: '50', h3: '10' }), hospitals)).toEqual({
      effort: [{ hospitalId: 'h1', bp: 5000 }, { hospitalId: 'h2', bp: 4000 }, { hospitalId: 'h3', bp: 1000 }], totalBp: 10000,
    });
    expect(draftEffort(p, d({ h1: '', h2: '100' }), hospitals)).toEqual({ effort: [{ hospitalId: 'h2', bp: 10000 }], totalBp: 10000 });
    expect(draftEffort(p, d({ h1: '33,33', h2: '33,33', h3: '33,34' }), hospitals).effort).toHaveLength(3);
  });
  it('toplam %100 değilse problem total ve toplam; biçimsizse format', () => {
    expect(draftEffort(p, d({ h1: '55' }), hospitals)).toEqual({ effort: null, totalBp: 9500, problem: 'total' });
    expect(draftEffort(p, d({ h1: 'abc' }), hospitals)).toEqual({ effort: null, totalBp: null, problem: 'format' });
  });
});

describe('sameEffort ve changedFields', () => {
  const e = (...x: [string, number][]): EffortShare[] => x.map(([hospitalId, bp]) => ({ hospitalId, bp }));
  it('sameEffort sıradan bağımsız', () => {
    expect(sameEffort(e(['h1', 6000], ['h2', 4000]), e(['h2', 4000], ['h1', 6000]))).toBe(true);
    expect(sameEffort(e(['h1', 6000], ['h2', 4000]), e(['h1', 10000]))).toBe(false);
  });
  it('changedFields: kadro ve değişen bp hastaneleri; canlıda olmayan kişide boş', () => {
    const live = person({ id: 'x', effort: e(['h1', 10000]) });
    const view = { ...live, payrollHospitalId: 'h2', effort: e(['h1', 5000], ['h2', 5000]) };
    expect(changedFields(live, view)).toEqual(new Set(['payroll', 'h1', 'h2']));
    expect(changedFields(live, live)).toEqual(new Set());
    expect(changedFields(undefined, view)).toEqual(new Set());
  });
});

describe('nextGridSort: başlık tıklaması', () => {
  it('ilk tık sütunun ilk yönü, ikinci tık ters yön, üçüncü tık varsayılan sıra', () => {
    const q1 = nextGridSort(DEFAULT_QUERY, 'annual');
    expect([q1.sort, q1.dir]).toEqual(['annual', 'desc']);
    const q2 = nextGridSort(q1, 'annual');
    expect([q2.sort, q2.dir]).toEqual(['annual', 'asc']);
    const q3 = nextGridSort(q2, 'annual');
    expect([q3.sort, q3.dir]).toEqual(['default', 'asc']);
    const n = nextGridSort(q2, 'name');
    expect([n.sort, n.dir]).toEqual(['name', 'asc']);
  });
  it('süzgeçleri korur', () => {
    expect(nextGridSort({ ...DEFAULT_QUERY, text: 'ali', unitId: 'u1' }, 'name')).toMatchObject({ text: 'ali', unitId: 'u1' });
  });
});

describe('hasFilter', () => {
  it('sıralama süzgeç sayılmaz; metin, birim, kadro ve matris seçimi sayılır', () => {
    expect(hasFilter({ ...DEFAULT_QUERY, sort: 'name' })).toBe(false);
    expect(hasFilter({ ...DEFAULT_QUERY, text: ' ' })).toBe(false);
    expect(hasFilter({ ...DEFAULT_QUERY, text: 'a' })).toBe(true);
    expect(hasFilter({ ...DEFAULT_QUERY, unitId: 'none' })).toBe(true);
    expect(hasFilter({ ...DEFAULT_QUERY, payrollId: 'h1' })).toBe(true);
    expect(hasFilter({ ...DEFAULT_QUERY, pick: { kind: 'row', payrollId: 'h1' } })).toBe(true);
  });
});

describe('frozenOrder', () => {
  const r = (...ids: string[]) => ids.map((id) => ({ person: { id } }) as never);
  it('frozenOrder: sorgu değişmedikçe sıra korunur; yeni kişi sona, giden çıkar; sorgu değişince yeni sıra', () => {
    expect(frozenOrder(null, r('a', 'b', 'c'), false)).toEqual(['a', 'b', 'c']);
    expect(frozenOrder(['a', 'b', 'c'], r('c', 'a', 'b'), false)).toEqual(['a', 'b', 'c']);
    expect(frozenOrder(['a', 'b', 'c'], r('c', 'a', 'd'), false)).toEqual(['a', 'c', 'd']);
    expect(frozenOrder(['a', 'b', 'c'], r('c', 'a', 'b'), true)).toEqual(['c', 'a', 'b']);
  });
});
