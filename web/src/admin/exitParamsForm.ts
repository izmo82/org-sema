// Çıkış hakları parametre formu (2026-12-15; saf, React'siz, testli). Tutarlar Türkçe ₺ ("73.729,87"), günler ISO
// (DayInput), sayılar düz metin. Kurallar sunucu şemasıyla aynı (packages/cost/src/exitPay.ts exitParamsSchema).
// Hata alanı → tr.ts anahtarı; değer hiçbir hata metnine yazılmaz.
import type { ExitParams } from '@os/cost';
import { parseMoneyTR } from '../format.ts';
import type { TrKey } from '../i18n/tr.ts';
import { formatDecimalTR, moneyInputTR, NOTE_MAX, parseDecimalTR } from './paramsForm.ts';

export interface CeilingRow { from: string; amount: string }
export interface NoticeRow { minMonths: string; weeks: string }
export interface LeaveRow { minYears: string; days: string }

export interface ExitParamsForm {
  severanceDaysPerYear: string;
  severanceMinYears: string;
  unusedLeaveYears: string;
  ceilings: CeilingRow[];
  noticeTiers: NoticeRow[];
  leaveTiers: LeaveRow[];
  verified: boolean;
  sourceNote: string;
}

export type ExitScalar = 'severanceDaysPerYear' | 'severanceMinYears' | 'unusedLeaveYears' | 'sourceNote';
type RowErr<R> = Partial<Record<keyof R, TrKey>> | undefined;
export interface ExitFormErrors {
  scalar: Partial<Record<ExitScalar, TrKey>>;
  ceilings: RowErr<CeilingRow>[];
  noticeTiers: RowErr<NoticeRow>[];
  leaveTiers: RowErr<LeaveRow>[];
  /** Tablo düzeyi (ör. en az bir satır). */
  tables: Partial<Record<'ceilings' | 'noticeTiers' | 'leaveTiers', TrKey>>;
}

export const EXIT_FIELD_ORDER: readonly ExitScalar[] = ['severanceDaysPerYear', 'severanceMinYears', 'unusedLeaveYears', 'sourceNote'];

export function toExitForm(p: ExitParams): ExitParamsForm {
  return {
    severanceDaysPerYear: String(p.severanceDaysPerYear),
    severanceMinYears: String(p.severanceMinYears),
    unusedLeaveYears: formatDecimalTR(p.unusedLeaveYears),
    ceilings: p.severanceCeilings.map((c) => ({ from: c.from, amount: moneyInputTR(c.amount) })),
    noticeTiers: p.noticeTiers.map((x) => ({ minMonths: String(x.minMonths), weeks: String(x.weeks) })),
    leaveTiers: p.leaveTiers.map((x) => ({ minYears: String(x.minYears), days: String(x.days) })),
    verified: p.verified,
    sourceNote: p.sourceNote,
  };
}

/** Boş yıl: yasal kurallar (yürürlükteki metin) önden dolu, tavan boş; doğrulanmamış. */
export function emptyExitForm(year: number): ExitParamsForm {
  return {
    severanceDaysPerYear: '30',
    severanceMinYears: '1',
    unusedLeaveYears: '1',
    ceilings: [{ from: `${year}-01-01`, amount: '' }],
    noticeTiers: [{ minMonths: '0', weeks: '2' }, { minMonths: '6', weeks: '4' }, { minMonths: '18', weeks: '6' }, { minMonths: '36', weeks: '8' }],
    leaveTiers: [{ minYears: '1', days: '14' }, { minYears: '6', days: '20' }, { minYears: '15', days: '26' }],
    verified: false,
    sourceNote: '',
  };
}

/**
 * Yeni yıl taslağı önceki yıldan: kurallar kopyalanır, tavan dönemleri yeni yılın aynı günlerine taşınır (tutarlar
 * yönetici yeni genelgeyle değiştirene dek önceki yılınki), doğrulama ve kaynak notu sıfırlanır.
 */
export function copyExitFormForYear(f: ExitParamsForm, year: number): ExitParamsForm {
  return {
    ...structuredClone(f),
    ceilings: f.ceilings.map((c) => ({ from: /^\d{4}-/.test(c.from) ? `${year}${c.from.slice(4)}` : '', amount: c.amount })),
    verified: false,
    sourceNote: '',
  };
}

function int(s: string, min: number, max: number): number | null {
  const v = s.trim();
  if (!/^\d{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export type FromExitForm = { ok: true; params: ExitParams } | { ok: false; errors: ExitFormErrors };

export function fromExitForm(f: ExitParamsForm, year: number): FromExitForm {
  const e: ExitFormErrors = { scalar: {}, ceilings: [], noticeTiers: [], leaveTiers: [], tables: {} };
  let bad = false;
  const fail = () => { bad = true; };

  const severanceDaysPerYear = int(f.severanceDaysPerYear, 1, 365);
  if (severanceDaysPerYear === null) { e.scalar.severanceDaysPerYear = 'exitParams.err.int'; fail(); }
  const severanceMinYears = int(f.severanceMinYears, 0, 50);
  if (severanceMinYears === null) { e.scalar.severanceMinYears = 'exitParams.err.int'; fail(); }
  const unusedLeaveYears = parseDecimalTR(f.unusedLeaveYears);
  if (unusedLeaveYears === null || unusedLeaveYears > 10) { e.scalar.unusedLeaveYears = 'exitParams.err.decimal'; fail(); }
  const sourceNote = f.sourceNote.trim();
  if (sourceNote.length > NOTE_MAX) { e.scalar.sourceNote = 'params.err.noteLong'; fail(); }

  let prevDay = '';
  const ceilings = f.ceilings.map((c) => {
    const r: RowErr<CeilingRow> = {};
    if (!ISO.test(c.from)) r.from = 'exitParams.err.day';
    else if (!c.from.startsWith(`${year}-`)) r.from = 'exitParams.err.dayYear';
    else if (prevDay && c.from <= prevDay) r.from = 'exitParams.err.order';
    if (!r.from) prevDay = c.from;
    const amount = parseMoneyTR(c.amount);
    if (amount === null || amount <= 0) r.amount = 'params.err.money';
    e.ceilings.push(r.from || r.amount ? r : undefined);
    return { from: c.from, amount: amount ?? 0 };
  });
  if (f.ceilings.length === 0) e.tables.ceilings = 'exitParams.err.rowsMin';

  let prevM = -1;
  const noticeTiers = f.noticeTiers.map((x, i) => {
    const r: RowErr<NoticeRow> = {};
    const minMonths = int(x.minMonths, 0, 1200);
    if (minMonths === null) r.minMonths = 'exitParams.err.int';
    else if (i === 0 && minMonths !== 0) r.minMonths = 'exitParams.err.firstZero';
    else if (minMonths <= prevM) r.minMonths = 'exitParams.err.order';
    if (minMonths !== null && !r.minMonths) prevM = minMonths;
    const weeks = int(x.weeks, 0, 104);
    if (weeks === null) r.weeks = 'exitParams.err.int';
    e.noticeTiers.push(r.minMonths || r.weeks ? r : undefined);
    return { minMonths: minMonths ?? 0, weeks: weeks ?? 0 };
  });
  if (f.noticeTiers.length === 0) e.tables.noticeTiers = 'exitParams.err.rowsMin';

  let prevY = -1;
  const leaveTiers = f.leaveTiers.map((x) => {
    const r: RowErr<LeaveRow> = {};
    const minYears = int(x.minYears, 0, 100);
    if (minYears === null) r.minYears = 'exitParams.err.int';
    else if (minYears <= prevY) r.minYears = 'exitParams.err.order';
    if (minYears !== null && !r.minYears) prevY = minYears;
    const days = int(x.days, 0, 366);
    if (days === null) r.days = 'exitParams.err.int';
    e.leaveTiers.push(r.minYears || r.days ? r : undefined);
    return { minYears: minYears ?? 0, days: days ?? 0 };
  });
  if (f.leaveTiers.length === 0) e.tables.leaveTiers = 'exitParams.err.rowsMin';

  if (bad || Object.keys(e.tables).length > 0 || [e.ceilings, e.noticeTiers, e.leaveTiers].some((rs) => rs.some(Boolean))) {
    return { ok: false, errors: e };
  }
  return {
    ok: true,
    params: {
      year,
      severanceDaysPerYear: severanceDaysPerYear!,
      severanceMinYears: severanceMinYears!,
      severanceCeilings: ceilings,
      noticeTiers,
      leaveTiers,
      unusedLeaveYears: unusedLeaveYears!,
      verified: f.verified,
      sourceNote,
    },
  };
}
