import type { PayrollParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n/tr.ts';
import { bandText, costYears, unverifiedYears } from './paramsBand.ts';

const p = (year: number, verified: boolean) => ({ year, params: { year, verified } as PayrollParams });
const now = new Date('2026-06-01T12:00:00Z');

describe('doğrulanmamış parametre bandı', () => {
  it('canlıda maliyetin yılı: bu yıl, yoksa önceki en son yıl', () => {
    expect(costYears([p(2025, true), p(2026, false)], null, now)).toEqual([2026]);
    expect(costYears([p(2025, false), p(2027, false)], null, now)).toEqual([2025]);
    expect(costYears([], null, now)).toEqual([]);
  });
  it('senaryoda iki taraf: senaryonun yılı ve karşılaştırılan canlının yılı (tekil, sıralı)', () => {
    expect(costYears([p(2025, true), p(2026, false)], { paramsYear: 2025 }, now)).toEqual([2025, 2026]);
    expect(costYears([p(2026, false)], { paramsYear: 2026 }, now)).toEqual([2026]);
  });
  it('yalnız kullanılan ve doğrulanmamış yıllar; tanımsız yıl (parametre yok) bant değil, ayrı uyarı', () => {
    const rows = [p(2025, true), p(2026, false)];
    expect(unverifiedYears(rows, [2026])).toEqual([2026]);
    expect(unverifiedYears(rows, [2025])).toEqual([]);
    expect(unverifiedYears(rows, [2024])).toEqual([]);
    expect(unverifiedYears([p(2025, false), p(2026, false)], [2025, 2026])).toEqual([2025, 2026]);
    expect(unverifiedYears(undefined, [2026])).toEqual([]);
  });
  it('metin yılı söyler (iki yıl "ve" ile)', () => {
    expect(bandText([2026])).toBe(t('paramsBand.text', { years: '2026' }));
    expect(bandText([2025, 2026])).toBe(t('paramsBand.text', { years: t('paramsBand.and', { a: '2025', b: '2026' }) }));
  });
});
