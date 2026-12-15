// Çıkışta ödenecek yasal haklar (2026-12-15): kıdem tazminatı (1475 s. Kanun m.14), ihbar tazminatı (4857 s. İK m.17),
// kullanılmamış yıllık izin ücreti (4857 s. İK m.53, m.59). Kurallar ve tutarlar yıl başına parametre (`exit_params`);
// gerçek değerler koda gömülmez. Tutarlar brüt, kuruş tamsayı, yarım yukarı. Günlük brüt = aylık brüt / 30.
import { z } from 'zod';
import { isMicroRate, RATE_SCALE } from './money.ts';

export interface ExitParams {
  year: number;
  /** Her tam hizmet yılı için kaç günlük brüt (1475 m.14: 30). */
  severanceDaysPerYear: number;
  /** Kıdeme hak kazanmak için en az tam yıl (1475 m.14: 1). */
  severanceMinYears: number;
  /** Kıdem tavanı dönemleri: `from` (YYYY-MM-DD, yıl içinde, artan) gününden itibaren aylık tavan (kuruş). */
  severanceCeilings: { from: string; amount: number }[];
  /** İhbar: hizmet tam ay ≥ minMonths ise `weeks` hafta (artan; ilki 0 ay). */
  noticeTiers: { minMonths: number; weeks: number }[];
  /** Yıllık izin hakkı: hizmet tam yıl ≥ minYears ise `days` gün (artan). */
  leaveTiers: { minYears: number; days: number }[];
  /** Kullanılmamış izin varsayımı: o yılın hakkının kaç katı (1 = tamamı). */
  unusedLeaveYears: number;
  verified: boolean;
  sourceNote: string;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Geçerli takvim günü → UTC gün sayısı; değilse null. */
function dayNumber(iso: string): number | null {
  const m = ISO.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const probe = new Date(t);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  return t / 86_400_000;
}

const isoDay = z.string().refine((s) => dayNumber(s) !== null, { message: 'Geçerli bir gün olmalı (YYYY-AA-GG)' });
const kurus = z.number().int().positive().refine(Number.isSafeInteger, { message: 'Tutar güvenli tamsayı olmalı' });

export const exitParamsSchema: z.ZodType<ExitParams> = z
  .object({
    year: z.number().int().min(2000).max(2200),
    severanceDaysPerYear: z.number().int().min(1).max(365),
    severanceMinYears: z.number().int().min(0).max(50),
    severanceCeilings: z.array(z.object({ from: isoDay, amount: kurus })).min(1).max(24),
    noticeTiers: z.array(z.object({ minMonths: z.number().int().min(0).max(1200), weeks: z.number().int().min(0).max(104) })).min(1).max(20),
    leaveTiers: z.array(z.object({ minYears: z.number().int().min(0).max(100), days: z.number().int().min(0).max(366) })).min(1).max(20),
    unusedLeaveYears: z.number().min(0).max(10).refine(isMicroRate, { message: 'En çok 6 ondalık basamak' }),
    verified: z.boolean(),
    sourceNote: z.string().max(4000),
  })
  .superRefine((p, ctx) => {
    let prev = -Infinity;
    p.severanceCeilings.forEach((c, i) => {
      if (!c.from.startsWith(`${p.year}-`)) ctx.addIssue({ code: 'custom', path: ['severanceCeilings', i, 'from'], message: 'Tarih parametre yılı içinde olmalı' });
      const n = dayNumber(c.from) ?? -Infinity;
      if (n <= prev) ctx.addIssue({ code: 'custom', path: ['severanceCeilings', i, 'from'], message: 'Dönemler artan tarihli olmalı' });
      prev = n;
    });
    if (p.noticeTiers[0] && p.noticeTiers[0].minMonths !== 0) {
      ctx.addIssue({ code: 'custom', path: ['noticeTiers', 0, 'minMonths'], message: 'İlk basamak 0 ay olmalı' });
    }
    const increasing = <T>(xs: T[], key: (x: T) => number, path: string) => {
      xs.forEach((x, i) => {
        if (i > 0 && key(x) <= key(xs[i - 1]!)) ctx.addIssue({ code: 'custom', path: [path, i], message: 'Basamaklar artan olmalı' });
      });
    };
    increasing(p.noticeTiers, (x) => x.minMonths, 'noticeTiers');
    increasing(p.leaveTiers, (x) => x.minYears, 'leaveTiers');
  });

export interface ServiceSpan {
  /** Tam hizmet yılı (yıldönümü sayısı). */
  years: number;
  /** Son yıldönümünden çıkış gününe kadar gün. */
  remDays: number;
  /** Tam hizmet ayı. */
  months: number;
}

/**
 * Giriş gününden çıkış gününe hizmet süresi. Yıl/ay, başlangıç gününe gelince dolar; 29 Şubat girişin artık olmayan
 * yıldaki yıldönümü 1 Mart'tır. Çıkış girişten önceyse ya da tarih geçersizse null.
 */
export function serviceSpan(start: string, end: string): ServiceSpan | null {
  const s = dayNumber(start);
  const e = dayNumber(end);
  if (s === null || e === null || e < s) return null;
  const [sy, sm, sd] = start.split('-').map(Number) as [number, number, number];
  const [ey, em, ed] = end.split('-').map(Number) as [number, number, number];
  let years = ey - sy;
  if (em < sm || (em === sm && ed < sd)) years -= 1;
  const anniversary = Date.UTC(sy + years, sm - 1, sd) / 86_400_000;
  const months = (ey - sy) * 12 + (em - sm) - (ed < sd ? 1 : 0);
  return { years, remDays: e - anniversary, months };
}

/** Çıkış günündeki kıdem tavanı (son başlamış dönem); ilk dönemden önceyse null. */
export function ceilingAt(p: ExitParams, date: string): number | null {
  const d = dayNumber(date);
  if (d === null) return null;
  let found: number | null = null;
  for (const c of p.severanceCeilings) {
    const f = dayNumber(c.from);
    if (f !== null && f <= d) found = c.amount;
  }
  return found;
}

export type ExitReason = 'noStartDate' | 'startAfterExit' | 'noGross' | 'yearMismatch' | 'noCeiling';

export type ExitEntitlements =
  | {
      ok: true;
      years: number;
      months: number;
      remDays: number;
      noticeWeeks: number;
      /** Ücreti ödenecek kullanılmamış izin günü (çarpanla ya da girilen; ondalık olabilir). */
      leaveDays: number;
      /** İzin günü yönetimde girilen kalan günden mi, parametre varsayımından mı. */
      leaveSource: 'entered' | 'assumed';
      severance: number;
      notice: number;
      leave: number;
      total: number;
      /** Kıdemde aylık brüt yerine tavan kullanıldı. */
      ceilingApplied: boolean;
    }
  | { ok: false; reason: ExitReason };

/** Yarım yukarı a × b / c (tam aritmetik). */
function mulDiv(a: number, b: bigint, c: bigint): number {
  const n = BigInt(a) * b;
  return Number((2n * n + c) / (2n * c));
}

/** Ertesi gün (ISO). Çıkış günü hizmete dahil sayılır: süre ertesi güne kadar ölçülür. */
function nextDay(iso: string): string | null {
  const d = dayNumber(iso);
  return d === null ? null : new Date((d + 1) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * `from` (hariç) ile `to` (dahil) arasında işe giriş yıldönümü var mı. Yıldönümü `serviceSpan` kuralıyla: 29 Şubat
 * girişin artık olmayan yıldaki yıldönümü 1 Mart. Geçersiz tarih ya da `to` < `from`: false.
 */
export function anniversaryBetween(start: string, from: string, to: string): boolean {
  const f = dayNumber(from);
  const t = dayNumber(to);
  if (dayNumber(start) === null || f === null || t === null || t < f) return false;
  const yearsAt = (d: string) => serviceSpan(start, d)?.years ?? -1;
  return yearsAt(to) > yearsAt(from);
}

export function exitEntitlements(
  /** unusedLeaveDays: yönetimde girilen kalan izin günü (verilirse varsayımın yerine; olduğu gibi kullanılır). */
  input: { grossMonthly: number | null; startDate: string | null; exitDate: string; unusedLeaveDays?: number | null },
  p: ExitParams,
): ExitEntitlements {
  if (!input.startDate) return { ok: false, reason: 'noStartDate' };
  if (!input.exitDate.startsWith(`${p.year}-`)) return { ok: false, reason: 'yearMismatch' };
  // Çıkış tarihi son çalışılan gündür (SGK çıkış tarihi) ve hizmete dahildir: giriş 21.04 → çıkış 20.04 = 1 tam yıl.
  const end = nextDay(input.exitDate);
  const span = end && serviceSpan(input.startDate, input.exitDate) ? serviceSpan(input.startDate, end) : null;
  if (!span) return { ok: false, reason: 'startAfterExit' };
  const gross = input.grossMonthly;
  if (gross === null || !Number.isSafeInteger(gross) || gross < 0) return { ok: false, reason: 'noGross' };
  const ceiling = ceilingAt(p, input.exitDate);
  if (ceiling === null) return { ok: false, reason: 'noCeiling' };

  const eligible = span.years >= p.severanceMinYears && span.years + span.remDays > 0;
  const base = Math.min(gross, ceiling);
  const severance = eligible
    ? mulDiv(base, BigInt(p.severanceDaysPerYear) * BigInt(span.years * 365 + span.remDays), 30n * 365n)
    : 0;

  let noticeWeeks = 0;
  for (const tier of p.noticeTiers) if (span.months >= tier.minMonths) noticeWeeks = tier.weeks;
  const notice = mulDiv(gross, BigInt(noticeWeeks * 7), 30n);

  let leave: number;
  let leaveDays: number;
  const entered = input.unusedLeaveDays;
  const leaveSource = typeof entered === 'number' && Number.isFinite(entered) && entered >= 0 ? 'entered' : 'assumed';
  if (leaveSource === 'entered') {
    // Yarım gün adımlı: brüt × (2 × gün) / 60 (tam aritmetik, yarım yukarı).
    const halves = Math.round((entered as number) * 2);
    leave = mulDiv(gross, BigInt(halves), 60n);
    leaveDays = halves / 2;
  } else {
    let tierDays = 0;
    for (const tier of p.leaveTiers) if (span.years >= tier.minYears) tierDays = tier.days;
    const micro = Math.round(p.unusedLeaveYears * RATE_SCALE);
    leave = mulDiv(gross, BigInt(tierDays) * BigInt(micro), 30n * BigInt(RATE_SCALE));
    leaveDays = (tierDays * micro) / RATE_SCALE;
  }

  return {
    ok: true,
    years: span.years,
    months: span.months,
    remDays: span.remDays,
    noticeWeeks,
    leaveDays,
    leaveSource,
    severance,
    notice,
    leave,
    total: severance + notice + leave,
    ceilingApplied: eligible && gross > ceiling,
  };
}
