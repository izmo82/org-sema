import type { OrgState, Person } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { applyBulk, buildRows, counts, dirtyCount, filterRows, toRequest, validate, type Draft, type LeaveBalance } from './leaveForm.ts';

const person = (id: string, over: Partial<Person> = {}): Person => ({
  id, employeeNo: `S-${id}`, firstName: 'Ad', lastName: 'Soyad', title: 'Uzman', payType: 'net', payAmount: 5_000_000,
  sgkIncentive: false, specialCase: null, departmentId: 'd1', unitId: null, managerId: null, payrollHospitalId: 'h1',
  startDate: null, hasPhoto: false, active: true, effort: [], rdBp: 0, ...over,
});
const org = (people: Person[]): OrgState => ({ hospitals: [], departments: [], units: [], people } as unknown as OrgState);
const bal = (personId: string, days: number, asOf = '2026-12-01', updatedAt = '2026-12-01T10:00:00.000Z'): LeaveBalance =>
  ({ personId, days, asOf, updatedAt });
const TODAY = '2026-12-15';

const A = person('a', { firstName: 'Şule', lastName: 'Işık', startDate: '2015-03-01' });
const B = person('b', { firstName: 'İlker', lastName: 'Yılmaz', departmentId: 'd2' });
const C = person('c', { firstName: 'Can', lastName: 'Ak', startDate: '2020-01-01' });
const GONE = person('g', { active: false });
const ROWS = buildRows(org([A, B, C, GONE]), [bal('a', 12.5), bal('g', 3)]);
const draft = (o: Record<string, { startText?: string; daysText?: string; asOfText?: string }>): Draft => new Map(Object.entries(o));

describe('buildRows / filterRows / counts', () => {
  it('yalnız etkin kişiler, soyada göre Türkçe sıra, kayıtlar eşlenir', () => {
    expect(ROWS.map((r) => r.person.id)).toEqual(['c', 'a', 'b']);
    expect(ROWS.find((r) => r.person.id === 'a')!.leave).toEqual(bal('a', 12.5));
    expect(ROWS.find((r) => r.person.id === 'b')!.leave).toBeNull();
  });
  it('counts iki eksik sayısını ayrı verir', () => {
    expect(counts(ROWS)).toEqual({ total: 3, missingStart: 1, missingLeave: 2 });
  });
  it('yalnız eksikler: giriş tarihi ya da kalan gün eksik', () => {
    expect(filterRows(ROWS, { q: '', departmentId: null, onlyMissing: true }).map((r) => r.person.id)).toEqual(['c', 'b']);
  });
  it('arama Türkçe harfleri eşler (İ/i, Ş/ş, ı/I); departman süzgeci', () => {
    expect(filterRows(ROWS, { q: 'sule isik', departmentId: null, onlyMissing: false }).map((r) => r.person.id)).toEqual(['a']);
    expect(filterRows(ROWS, { q: 'ilker', departmentId: null, onlyMissing: false }).map((r) => r.person.id)).toEqual(['b']);
    expect(filterRows(ROWS, { q: 'S-c', departmentId: null, onlyMissing: false }).map((r) => r.person.id)).toEqual(['c']);
    expect(filterRows(ROWS, { q: '', departmentId: 'd2', onlyMissing: false }).map((r) => r.person.id)).toEqual(['b']);
  });
});

describe('validate', () => {
  it('"12,5" ve "12.5" kabul; "12,3" / "-1" / "366" / "abc" hata', () => {
    for (const ok of ['12,5', '12.5', '0', '365', ' 7 ']) expect(validate(ROWS, draft({ b: { daysText: ok } })).size, ok).toBe(0);
    for (const bad of ['12,3', '-1', '366', 'abc', '1,25']) {
      expect(validate(ROWS, draft({ b: { daysText: bad } })).get('b'), bad).toEqual({ days: 'izin.err.days' });
    }
  });
  it('geçersiz giriş tarihi ve itibarıyla tarihi hata; boş giriş tarihi geçerli (temizleme)', () => {
    expect(validate(ROWS, draft({ a: { startText: '31.02.2015' } })).get('a')).toEqual({ start: 'izin.err.date' });
    expect(validate(ROWS, draft({ a: { startText: '' } })).size).toBe(0);
    expect(validate(ROWS, draft({ b: { daysText: '3', asOfText: '15/13/2026' } })).get('b')).toEqual({ asOf: 'izin.err.date' });
  });
});

describe('toRequest', () => {
  it('boşaltılan gün kaydı siler (value null); kaydı olmayan kişide boş hücre istek üretmez', () => {
    expect(toRequest(ROWS, draft({ a: { daysText: '' } }), TODAY)).toEqual([
      { personId: 'a', leave: { value: null, expectedUpdatedAt: '2026-12-01T10:00:00.000Z' } },
    ]);
    expect(toRequest(ROWS, draft({ b: { daysText: '', asOfText: '01.12.2026' } }), TODAY)).toEqual([]);
  });
  it('gün yazılıp tarih boşsa bugünle dolar; expected değerleri okunan değerden', () => {
    expect(toRequest(ROWS, draft({ b: { daysText: '10' } }), TODAY)).toEqual([
      { personId: 'b', leave: { value: { days: 10, asOf: TODAY }, expectedUpdatedAt: null } },
    ]);
    expect(toRequest(ROWS, draft({ a: { startText: '02.03.2015' } }), TODAY)).toEqual([
      { personId: 'a', startDate: { value: '2015-03-02', expected: '2015-03-01' } },
    ]);
  });
  it('okunan değerle aynı metin değişiklik sayılmaz', () => {
    expect(toRequest(ROWS, draft({ a: { startText: '01.03.2015', daysText: '12,5', asOfText: '01.12.2026' } }), TODAY)).toEqual([]);
  });
  it('giriş tarihi temizlenir (value null); aynı satırda iki alan tek istek satırı', () => {
    expect(toRequest(ROWS, draft({ c: { startText: '', daysText: '4', asOfText: '10.12.2026' } }), TODAY)).toEqual([
      { personId: 'c', startDate: { value: null, expected: '2020-01-01' }, leave: { value: { days: 4, asOf: '2026-12-10' }, expectedUpdatedAt: null } },
    ]);
  });
});

describe('applyBulk', () => {
  it('seçili satırlara uygular, mevcut taslağın üzerine yazar, verilmeyen alana dokunmaz', () => {
    const d0 = draft({ a: { daysText: '1', startText: '01.01.2001' } });
    const d1 = applyBulk(d0, ['a', 'b'], { daysText: '10', asOfText: '15.12.2026' });
    expect(d1.get('a')).toEqual({ daysText: '10', asOfText: '15.12.2026', startText: '01.01.2001' });
    expect(d1.get('b')).toEqual({ daysText: '10', asOfText: '15.12.2026' });
    expect(d0.get('a')).toEqual({ daysText: '1', startText: '01.01.2001' });
  });
});

describe('dirtyCount', () => {
  it('metni okunan değerden farklı hücreler; geçersiz yazım da sayılır; gün ve tarihi tek hücre', () => {
    expect(dirtyCount(ROWS, draft({}))).toBe(0);
    expect(dirtyCount(ROWS, draft({ a: { startText: '01.03.2015', daysText: '12,5' } }))).toBe(0);
    expect(dirtyCount(ROWS, draft({ b: { daysText: '12,3' } }))).toBe(1);
    expect(dirtyCount(ROWS, draft({ a: { daysText: '1', asOfText: '02.12.2026' }, c: { startText: '' } }))).toBe(2);
  });
});
