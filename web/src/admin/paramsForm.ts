// Bordro parametreleri formu (saf, React'siz, testli). Oranlar yüzde olarak ("21,75"), tutarlar Türkçe ₺ olarak
// ("33.030,00") düzenlenir; kayıtta oran ondalık kesir (en çok 6 basamak = yüzdede 4), tutar kuruş tamsayıdır
// (packages/cost/src/params.ts şeması). Hata alanı → tr.ts anahtarı; değer hiçbir hata metnine yazılmaz.
import type { PayrollParams } from '@os/cost';
import { parseMoneyTR } from '../format.ts';
import type { TrKey } from '../i18n/tr.ts';

export interface BracketRow { upTo: string; rate: string }

export interface ParamsForm {
  minWageGross: string;
  multiplier: string;
  employeeSgk: string;
  employeeUnemployment: string;
  employerSgk: string;
  incentivePoints: string;
  employerUnemployment: string;
  sgdpEmployee: string;
  sgdpEmployer: string;
  stampTaxRate: string;
  brackets: BracketRow[];
  minWageExemption: boolean;
  verified: boolean;
  sourceNote: string;
}

type ScalarField = Exclude<keyof ParamsForm, 'brackets' | 'minWageExemption' | 'verified'>;
export type BracketError = { upTo?: TrKey; rate?: TrKey } | undefined;
export type FormErrors = Partial<Record<ScalarField, TrKey>> & { brackets?: BracketError[] };

export const NOTE_MAX = 4000;
const MICRO = 1_000_000;

const PCT_INPUT = /^(\d{1,3})(?:,(\d{1,4}))?$/;

/** "21,75" / "%21,75" / "21,75 %" → 0.2175. Aralık %0–100, yüzdede en çok 4 ondalık (oranda 6). Geçersizse null. */
export function parseRatePctTR(input: string): number | null {
  const s = input.trim().replace(/^%\s*/, '').replace(/\s*%$/, '');
  const m = PCT_INPUT.exec(s);
  if (!m) return null;
  // yüzdenin on binde biri = oranın milyonda biri: tamsayı aritmetiği, kayan nokta artığı yok
  const micro = Number(m[1]) * 10_000 + Number((m[2] ?? '').padEnd(4, '0'));
  if (micro > MICRO) return null;
  return micro / MICRO;
}

/** 0.2175 → "21,75"; 0.00759 → "0,759"; 0.14 → "14". */
export function formatRatePctTR(rate: number): string {
  const micro = Math.round(rate * MICRO);
  const whole = Math.floor(micro / 10_000);
  const frac = String(micro % 10_000).padStart(4, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

const DEC_INPUT = /^(\d{1,4})(?:,(\d{1,6}))?$/;

/** Çarpan gibi düz ondalık: "7,5" → 7.5 (en çok 6 ondalık, negatif yok). Geçersizse null. */
export function parseDecimalTR(input: string): number | null {
  const m = DEC_INPUT.exec(input.trim());
  if (!m) return null;
  const micro = Number(m[1]) * MICRO + Number((m[2] ?? '').padEnd(6, '0'));
  return micro / MICRO;
}

export function formatDecimalTR(v: number): string {
  const micro = Math.round(v * MICRO);
  const frac = String(micro % MICRO).padStart(6, '0').replace(/0+$/, '');
  return frac ? `${Math.floor(micro / MICRO)},${frac}` : String(Math.floor(micro / MICRO));
}

const moneyInput = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Kuruş → tutar alanı metni (₺ işareti alanın yanında): 3_303_000 → "33.030,00". */
export function moneyInputTR(kurus: number): string {
  return moneyInput.format(kurus / 100);
}

export function toForm(p: PayrollParams): ParamsForm {
  const last = p.incomeTaxBrackets.length - 1;
  return {
    minWageGross: moneyInputTR(p.minWageGross),
    multiplier: formatDecimalTR(p.sgkCeilingMultiplier),
    employeeSgk: formatRatePctTR(p.employee.sgk),
    employeeUnemployment: formatRatePctTR(p.employee.unemployment),
    employerSgk: formatRatePctTR(p.employer.sgk),
    incentivePoints: formatRatePctTR(p.employer.incentivePoints),
    employerUnemployment: formatRatePctTR(p.employer.unemployment),
    sgdpEmployee: formatRatePctTR(p.sgdp.employee),
    sgdpEmployer: formatRatePctTR(p.sgdp.employer),
    stampTaxRate: formatRatePctTR(p.stampTaxRate),
    brackets: p.incomeTaxBrackets.map((b, i) => ({ upTo: i === last || b.upTo === null ? '' : moneyInputTR(b.upTo), rate: formatRatePctTR(b.rate) })),
    minWageExemption: p.minWageExemption,
    verified: p.verified,
    sourceNote: p.sourceNote,
  };
}

/** Sınırsız son dilimin önüne boş satır. */
export function addBracket(rows: readonly BracketRow[]): BracketRow[] {
  return [...rows.slice(0, -1), { upTo: '', rate: '' }, rows[rows.length - 1]!];
}

/** Satır siler; son (sınırsız) satır silinmez, tablo en az bir satır kalır. */
export function removeBracket(rows: readonly BracketRow[], i: number): BracketRow[] {
  if (i < 0 || i >= rows.length - 1) return [...rows];
  return rows.filter((_, j) => j !== i);
}

/** Pozitif tutar (kuruş) ya da null. */
function money(s: string): number | null {
  const v = parseMoneyTR(s);
  return v !== null && v > 0 ? v : null;
}

export type FromForm = { ok: true; params: PayrollParams } | { ok: false; errors: FormErrors };

/** Form → parametre (sunucu şemasıyla aynı kurallar) ya da alan bazında hata anahtarları. */
export function fromForm(f: ParamsForm, year: number): FromForm {
  const errors: FormErrors = {};
  const rate = (k: ScalarField): number => {
    const v = parseRatePctTR(f[k]);
    if (v === null) errors[k] = 'params.err.rate';
    return v ?? 0;
  };
  const minWageGross = money(f.minWageGross);
  if (minWageGross === null) errors.minWageGross = 'params.err.money';
  const multiplier = parseDecimalTR(f.multiplier);
  if (multiplier === null || multiplier <= 0 || multiplier > 1000) errors.multiplier = 'params.err.multiplier';
  const employee = { sgk: rate('employeeSgk'), unemployment: rate('employeeUnemployment') };
  const employer = { sgk: rate('employerSgk'), incentivePoints: rate('incentivePoints'), unemployment: rate('employerUnemployment') };
  const sgdp = { employee: rate('sgdpEmployee'), employer: rate('sgdpEmployer') };
  const stampTaxRate = rate('stampTaxRate');
  if (!errors.employeeSgk && !errors.employeeUnemployment && Math.round((employee.sgk + employee.unemployment) * MICRO) > MICRO) {
    errors.employeeUnemployment = 'params.err.employeeTotal';
  }
  if (!errors.employerSgk && !errors.incentivePoints && employer.incentivePoints > employer.sgk) errors.incentivePoints = 'params.err.incentive';

  const last = f.brackets.length - 1;
  const bErrors: BracketError[] = [];
  let prev = 0;
  const brackets = f.brackets.map((b, i) => {
    const e: { upTo?: TrKey; rate?: TrKey } = {};
    const r = parseRatePctTR(b.rate);
    if (r === null) e.rate = 'params.err.rate';
    let upTo: number | null = null;
    if (i !== last) {
      upTo = money(b.upTo);
      if (upTo === null) e.upTo = 'params.err.money';
      else if (upTo <= prev) e.upTo = 'params.err.bracketOrder';
      else prev = upTo;
    }
    bErrors.push(e.upTo || e.rate ? e : undefined);
    return { upTo, rate: r ?? 0 };
  });
  if (f.brackets.length === 0) errors.brackets = [];
  else if (bErrors.some(Boolean)) errors.brackets = bErrors;

  const sourceNote = f.sourceNote.trim();
  if (sourceNote.length > NOTE_MAX) errors.sourceNote = 'params.err.noteLong';

  if (Object.keys(errors).length > 0 || f.brackets.length === 0) return { ok: false, errors };
  return {
    ok: true,
    params: {
      year,
      minWageGross: minWageGross!,
      sgkCeilingMultiplier: multiplier!,
      employee,
      employer,
      sgdp,
      stampTaxRate,
      incomeTaxBrackets: brackets,
      minWageExemption: f.minWageExemption,
      verified: f.verified,
      sourceNote,
    },
  };
}

/** Hata var mı (ilk hatalı alana odak için sıra). */
export const FIELD_ORDER: readonly ScalarField[] = [
  'minWageGross', 'multiplier', 'employeeSgk', 'employeeUnemployment', 'employerSgk', 'incentivePoints', 'employerUnemployment',
  'sgdpEmployee', 'sgdpEmployer', 'stampTaxRate', 'sourceNote',
];
