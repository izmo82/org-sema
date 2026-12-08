import { describe, expect, it } from 'vitest';
import { person } from './chart/testFixtures.ts';
import { EMPTY_FILTER, activeFilterCount, filterToSearch, inlineChips, isEmptyFilter, matchPerson, searchToFilter, withFilter, type OrgFilter } from './filter.ts';

const f = (over: Partial<OrgFilter>): OrgFilter => ({ ...EMPTY_FILTER, ...over });

describe('matchPerson: q (Türkçe büyük-küçük ve aksan duyarsız)', () => {
  const sukru = person({ id: 'p1', firstName: 'Şükrü', lastName: 'Çağlar', title: 'Departman Müdürü' });
  const isik = person({ id: 'p2', firstName: 'Ayşe', lastName: 'ışık', title: 'Hemşire', employeeNo: 'S-0042' });
  const ilker = person({ id: 'p3', firstName: 'İlker', lastName: 'Güler', title: 'Öğretmen' });

  it("q:'sukru' Şükrü'yü bulur", () => {
    expect(matchPerson(f({ q: 'sukru' }), sukru)).toBe(true);
    expect(matchPerson(f({ q: 'sukru' }), isik)).toBe(false);
  });
  it("q:'IŞIK' ışık'ı bulur", () => {
    expect(matchPerson(f({ q: 'IŞIK' }), isik)).toBe(true);
    expect(matchPerson(f({ q: 'IŞIK' }), sukru)).toBe(false);
  });
  it('İ, i̇ (birleşik nokta), ğ, ö, ç katlanır; görev ve sicilde de arar; sözcükler kesişir', () => {
    expect(matchPerson(f({ q: 'ilker' }), ilker)).toBe(true);
    expect(matchPerson(f({ q: 'i̇lker' }), ilker)).toBe(true);
    expect(matchPerson(f({ q: 'ogretmen guler' }), ilker)).toBe(true);
    expect(matchPerson(f({ q: 'caglar mudur' }), sukru)).toBe(true);
    expect(matchPerson(f({ q: 's-0042' }), isik)).toBe(true);
    expect(matchPerson(f({ q: 'caglar hemsire' }), sukru)).toBe(false);
  });
  it('boş filtre herkesi geçirir', () => {
    expect(matchPerson(EMPTY_FILTER, sukru)).toBe(true);
    expect(matchPerson(f({ q: '   ' }), sukru)).toBe(true);
  });
});

describe('matchPerson: kategoriler', () => {
  const a = person({ id: 'a', departmentId: 'd1', unitId: 'u1', payrollHospitalId: 'h1' });
  const b = person({ id: 'b', departmentId: 'd1', unitId: 'u2', payrollHospitalId: 'h2' });
  const c = person({ id: 'c', departmentId: 'd2', unitId: 'u3', payrollHospitalId: 'h1', payType: 'gross' });

  it('birim + hastane filtresi kesişimdir (kategori içinde "ya da")', () => {
    const g = f({ unitIds: ['u1', 'u2'], hospitalIds: ['h2'] });
    expect([a, b, c].filter((p) => matchPerson(g, p)).map((p) => p.id)).toEqual(['b']);
    const h = f({ unitIds: ['u1', 'u3'], hospitalIds: ['h1'] });
    expect([a, b, c].filter((p) => matchPerson(h, p)).map((p) => p.id)).toEqual(['a', 'c']);
  });
  it('departman ve ücret tipi', () => {
    expect([a, b, c].filter((p) => matchPerson(f({ departmentIds: ['d1'] }), p)).map((p) => p.id)).toEqual(['a', 'b']);
    expect([a, b, c].filter((p) => matchPerson(f({ payTypes: ['gross'] }), p)).map((p) => p.id)).toEqual(['c']);
    expect([a, b, c].filter((p) => matchPerson(f({ departmentIds: ['d1'], payTypes: ['gross'] }), p))).toEqual([]);
  });
  it('servesHospitalIds efor > 0 olanları alır (kadro hastanesinden bağımsız)', () => {
    const split = person({ id: 's', payrollHospitalId: 'h1', effort: [{ hospitalId: 'h1', bp: 6000 }, { hospitalId: 'h2', bp: 4000 }] });
    const zero = person({ id: 'z', payrollHospitalId: 'h2', effort: [{ hospitalId: 'h1', bp: 10000 }, { hospitalId: 'h2', bp: 0 }] });
    const only = person({ id: 'o', payrollHospitalId: 'h1', effort: [{ hospitalId: 'h1', bp: 10000 }] });
    const g = f({ servesHospitalIds: ['h2'] });
    expect([split, zero, only].filter((p) => matchPerson(g, p)).map((p) => p.id)).toEqual(['s']);
  });
});

describe('URL', () => {
  const full: OrgFilter = {
    departmentIds: ['d1', 'd2'],
    unitIds: ['u1'],
    hospitalIds: ['h1'],
    servesHospitalIds: ['h2', 'h3'],
    payTypes: ['net', 'direct'],
    q: 'Şükrü Çağ',
  };

  it('searchToFilter(filterToSearch(f)) = f', () => {
    expect(searchToFilter(filterToSearch(full))).toEqual(full);
    expect(searchToFilter(filterToSearch(EMPTY_FILTER))).toEqual(EMPTY_FILTER);
    expect(searchToFilter(filterToSearch(f({ q: 'a&b=c, d' })))).toEqual(f({ q: 'a&b=c, d' }));
  });
  it('boş filtre boş dize; yalnız dolu alanlar yazılır', () => {
    expect(filterToSearch(EMPTY_FILTER)).toBe('');
    expect(filterToSearch(f({ unitIds: ['u9'] }))).toBe('birim=u9');
  });
  it('URL yalnız kimlik ve arama metni taşır (maaş/maliyet alanı yok)', () => {
    const keys = [...new URLSearchParams(filterToSearch(full)).keys()].sort();
    expect(keys).toEqual(['birim', 'departman', 'hizmet', 'kadro', 'q', 'ucret']);
  });
  it('başka parametrelerle (senaryo) bir arada; bilinmeyen ücret tipi ve boş öğeler atılır', () => {
    expect(searchToFilter('?senaryo=abc&departman=d1&ucret=net,maas,gross&birim=,u1,')).toEqual(
      f({ departmentIds: ['d1'], unitIds: ['u1'], payTypes: ['net', 'gross'] }),
    );
  });
  it('withFilter senaryo parametresini korur, eski filtre anahtarlarını siler', () => {
    const cur = new URLSearchParams('senaryo=s1&birim=u1&q=eski');
    expect(withFilter(cur, f({ departmentIds: ['d2'] })).toString()).toBe('senaryo=s1&departman=d2');
    expect(withFilter(cur, EMPTY_FILTER).toString()).toBe('senaryo=s1');
  });
  it('etkin filtre sayısı ve boşluk', () => {
    expect(isEmptyFilter(EMPTY_FILTER)).toBe(true);
    expect(isEmptyFilter(f({ q: '  ' }))).toBe(true);
    expect(activeFilterCount(full)).toBe(9);
    expect(activeFilterCount(f({ q: 'x' }))).toBe(1);
  });
});

describe('inlineChips (şemada tek satır etiketler, taşan "+n")', () => {
  // etiketler 100, 120, 90; aralık 8; "+n" 50; "Filtreyi temizle" 110
  it('hepsi ve temizle düğmesi sığıyorsa hepsi satırda', () => {
    expect(inlineChips([100, 120], 350, 8, 50, 110)).toEqual({ shown: 2, clear: true });
  });
  it('sığmıyorsa sığanlar + "+n" (temizle "+n" açılır kutusunda)', () => {
    // 100 + 8 + 50 = 158 ≤ 200; 100 + 8 + 120 + 8 + 50 = 286 > 200
    expect(inlineChips([100, 120, 90], 200, 8, 50, 110)).toEqual({ shown: 1, clear: false });
    expect(inlineChips([100, 120, 90], 300, 8, 50, 110)).toEqual({ shown: 2, clear: false });
  });
  it('etiketler sığıp temizle sığmıyorsa en az biri "+n"e geçer (temizle her zaman bir dokunuşta)', () => {
    // 100 + 8 + 120 = 228 ≤ 240 ama + 8 + 110 sığmaz
    expect(inlineChips([100, 120], 240, 8, 50, 110)).toEqual({ shown: 1, clear: false });
  });
  it('hiçbiri sığmıyorsa yalnız "+n"', () => {
    expect(inlineChips([200, 120], 150, 8, 50, 110)).toEqual({ shown: 0, clear: false });
    expect(inlineChips([], 150, 8, 50, 110)).toEqual({ shown: 0, clear: true });
  });
});
