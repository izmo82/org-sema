// Doğrulanmamış bordro parametresi bandının saf mantığı (testli). Maliyet ekranları (şema, liste, hastaneler, dağıtım)
// maliyeti hangi yıl(lar)ın parametresiyle hesaplıyorsa onlardan doğrulanmamış olanlar bantta söylenir.
import { pickPayrollParams, type ParamsRow } from '../chart/payrollYear.ts';
import { t } from '../i18n/tr.ts';

/** Ekranın maliyet için kullandığı yıllar: canlıda seçilen yıl; senaryoda senaryonun yılı ve karşılaştırılan canlının yılı. */
export function costYears(rows: readonly ParamsRow[] | undefined, scenario: { paramsYear: number } | null, now: Date = new Date()): number[] {
  const out = new Set<number>();
  const picked = rows ? pickPayrollParams(rows, now) : null;
  if (picked) out.add(picked.year);
  if (scenario) out.add(scenario.paramsYear);
  return [...out].sort((a, b) => a - b);
}

/** Kullanılan yıllardan parametresi tanımlı ve doğrulanmamış olanlar (tanımsız yıl için ekranlarda ayrı uyarı var). */
export function unverifiedYears(rows: readonly ParamsRow[] | undefined, years: readonly number[]): number[] {
  if (!rows) return [];
  return years.filter((y) => rows.some((r) => r.year === y && !r.params.verified));
}

export function bandText(years: readonly number[]): string {
  const ys = years.map(String);
  const list = ys.length === 1 ? ys[0]! : t('paramsBand.and', { a: ys.slice(0, -1).join(', '), b: ys[ys.length - 1]! });
  return t('paramsBand.text', { years: list });
}
