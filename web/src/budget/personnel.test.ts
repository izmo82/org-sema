import { costPeople, rdHeadline, summarize } from '@os/domain';
import { describe, expect, it } from 'vitest';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { smallOrg } from '../chart/testFixtures.ts';
import { TEST_PARAMS } from '../hospitals/testParams.ts';
import { personnelRow } from './personnel.ts';

const rows = (...years: number[]): ParamsRow[] => years.map((year) => ({ year, params: { ...TEST_PARAMS, year } }));
const sumMap = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

describe('personnelRow', () => {
  it('bütçe yılının parametresi varsa artışsız hesaplanır; estimated null', () => {
    const org = smallOrg();
    const r = personnelRow(org, rows(2026, 2027), 2027, 30)!;
    const expected = summarize(org, costPeople(org, TEST_PARAMS)).total.annual;
    expect(r.estimated).toBeNull();
    expect(r.annual).toBe(expected);
    expect(r.annual).toBeGreaterThan(0);
  });

  it('yıl parametresi yoksa en büyük yılın parametresi + artış; estimated dolu', () => {
    const org = smallOrg();
    const r = personnelRow(org, rows(2025, 2026), 2027, 30)!;
    const expected = summarize(org, costPeople(org, TEST_PARAMS, 30)).total.annual;
    expect(r.estimated).toEqual({ fromYear: 2026, raisePct: 30 });
    expect(r.annual).toBe(expected);
    expect(r.annual).toBeGreaterThan(personnelRow(org, rows(2027), 2027, 30)!.annual);
  });

  it('tam yıl yoksa bütçe yılından önceki en yakın yıl esas alınır; sonraki yıl yalnız önceki yoksa (F5)', () => {
    const org = smallOrg();
    const r = personnelRow(org, rows(2026, 2028), 2027, 30)!;
    expect(r.estimated).toEqual({ fromYear: 2026, raisePct: 30 });
    expect(r.annual).toBe(summarize(org, costPeople(org, TEST_PARAMS, 30)).total.annual);
    const later = personnelRow(org, rows(2028, 2029), 2027, 30)!;
    expect(later.estimated).toEqual({ fromYear: 2028, raisePct: 30 });
  });

  it('artış sıfırsa tahmin yine işaretlenir ama tutar artışsızdır', () => {
    const org = smallOrg();
    const r = personnelRow(org, rows(2026), 2027, 0)!;
    expect(r.estimated).toEqual({ fromYear: 2026, raisePct: 0 });
    expect(r.annual).toBe(summarize(org, costPeople(org, TEST_PARAMS)).total.annual);
  });

  it('hiç parametre yoksa null', () => {
    expect(personnelRow(smallOrg(), [], 2027, 30)).toBeNull();
  });

  it('hastane kırılımının toplamı annual\'a eşit; ARGE ve CEO cümlesi özetten gelir', () => {
    const org = smallOrg();
    org.people[0]!.rdBp = 5000;
    for (const r of [personnelRow(org, rows(2027), 2027, 0)!, personnelRow(org, rows(2020), 2027, 12.5)!]) {
      expect(sumMap(r.byHospital)).toBe(r.annual);
      expect([...r.byHospital.keys()].sort()).toEqual(org.hospitals.map((h) => h.id).sort());
      expect(r.rdAnnual).toBeGreaterThan(0);
      expect(r.headline).not.toBeNull();
    }
    const exact = personnelRow(org, rows(2027), 2027, 0)!;
    const sum = summarize(org, costPeople(org, TEST_PARAMS));
    expect(exact.headline).toEqual(rdHeadline(sum));
    expect(exact.rdAnnual).toBe(sum.total.rdAnnual);
  });

  it('ARGE payı girilmemişse headline null', () => {
    expect(personnelRow(smallOrg(), rows(2027), 2027, 0)!.headline).toBeNull();
  });
});
