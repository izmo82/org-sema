// Çıkışlar ekranı: kişi başına yasal haklar (kıdem, ihbar, kullanılmamış izin ücreti) ve kadro hastanesine göre
// maliyet–fayda tablosu (2026-12-15). Saf görünüm modeli; hesap @os/cost exitEntitlements. Tutarlar brüt, kuruş.
// Hesaplanamayan kişi toplamlara girmez, nedeniyle ayrıca listelenir (yanlış toplam gösterilmez, eksik söylenir).
import { annualCost, anniversaryBetween, exitEntitlements, type ExitEntitlements, type ExitParams, type ExitReason, type PayrollParams } from '@os/cost';
import type { Hospital, Id, Person } from '@os/domain';
import type { LeaveBalance } from '../admin/leaveForm.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { ExitCard, ExitView } from './model.ts';

export type PayReason = ExitReason | 'directPay' | 'noPayrollParams' | 'noExitParams' | 'noDate';

/** Kişinin hakları (ok) ya da neden hesaplanamadığı; `gross`: kullanılan aylık brüt. */
export type PersonPay = (Extract<ExitEntitlements, { ok: true }> & { gross: number }) | { ok: false; reason: PayReason };

export interface PayRow {
  count: number;
  /** Hesaplanamayan kişi sayısı (toplamlara dahil değil). */
  missing: number;
  /** Yıllık maliyet tasarrufu (12 ay), bütün çıkanlar; bilinmiyorsa null. */
  annual: number | null;
  /** Yalnız hakları hesaplanan kişilerin yıllık tasarrufu; net fayda ve geri dönüş bununla (eksik kişi iki yandan da çıkar). */
  computedAnnual: number | null;
  severance: number;
  notice: number;
  leave: number;
  total: number;
  /** İlk yıl net fayda = hesaplananların tasarrufu − ödeme; tasarruf bilinmiyorsa null. */
  net: number | null;
  /** Ödemenin kaç aylık tasarrufla karşılandığı; tasarruf yok/bilinmiyorsa null. */
  paybackMonths: number | null;
}

export interface ExitPayView {
  exitDate: string;
  /** Çıkış tarihinin yılı; tarih geçersizse null. */
  year: number | null;
  /** O yılın çıkış hakları parametresi; yoksa null. */
  params: ExitParams | null;
  byPerson: Map<Id, PersonPay>;
  rows: (PayRow & { hospital: Hospital })[];
  total: PayRow;
  missing: { card: ExitCard; reason: PayReason }[];
  /**
   * Kalan günü girilmiş ve girildiği tarihten çıkış gününe kadar işe giriş yıldönümü geçen kişiler (2026-12-15).
   * Girilen gün olduğu gibi kullanılır (yeni hak eklenmez); kartta uyarı, özette sayaç.
   */
  staleLeave: Set<Id>;
  staleLeaveCount: number;
}

const ISO = /^(\d{4})-\d{2}-\d{2}$/;

/** Çıkış ayındaki aylık brüt (seçili senaryoda artışla); doğrudan maliyette bilinemez. */
function grossAt(p: Person, params: PayrollParams, month: number, raisePct: number | undefined): number | null {
  if (p.payType === 'direct') return null;
  const c = annualCost({ payType: p.payType, amount: p.payAmount, incentive: p.sgkIncentive }, params, raisePct || undefined);
  return c.months?.[month - 1]?.gross ?? null;
}

function emptyRow(count: number, annual: number | null): PayRow {
  return { count, missing: 0, annual, computedAnnual: 0, severance: 0, notice: 0, leave: 0, total: 0, net: null, paybackMonths: null };
}

function finish(r: PayRow): PayRow {
  r.net = r.computedAnnual === null ? null : r.computedAnnual - r.total;
  r.paybackMonths = r.computedAnnual !== null && r.computedAnnual > 0 ? (r.total * 12) / r.computedAnnual : null;
  return r;
}

export function buildExitPay(o: {
  view: ExitView;
  exitDate: string;
  payrollRows: readonly { year: number; params: PayrollParams }[] | undefined;
  exitRows: readonly { year: number; params: ExitParams }[] | undefined;
  /** Seçili senaryonun ücret artışı (yüzde); bütün taslaklarda yok (bugünkü ücret). */
  raisePct?: number;
  /** Yönetim > İzinler'de girilen kalan izin günleri; girilmeyen kişide son yılın hakkı varsayılır. */
  leaveRows?: readonly LeaveBalance[] | undefined;
}): ExitPayView {
  const m = ISO.exec(o.exitDate);
  const year = m ? Number(m[1]) : null;
  const month = m ? Number(o.exitDate.slice(5, 7)) : 0;
  const params = year === null ? null : (o.exitRows ?? []).find((r) => r.year === year)?.params ?? null;
  let payroll: PayrollParams | null = null;
  if (year !== null) {
    for (const r of o.payrollRows ?? []) if (r.year <= year && (!payroll || r.year > payroll.year)) payroll = r.params;
  }

  const balances = new Map((o.leaveRows ?? []).map((b) => [b.personId, b]));
  const byPerson = new Map<Id, PersonPay>();
  const staleLeave = new Set<Id>();
  const missing: ExitPayView['missing'] = [];
  const cards = o.view.groups.flatMap((g) => g.people);
  for (const c of cards) {
    const p = c.person;
    let pay: PersonPay;
    if (year === null) pay = { ok: false, reason: 'noDate' };
    else if (!params) pay = { ok: false, reason: 'noExitParams' };
    else if (!p.startDate) pay = { ok: false, reason: 'noStartDate' };
    else if (p.payType === 'direct') pay = { ok: false, reason: 'directPay' };
    else if (!payroll) pay = { ok: false, reason: 'noPayrollParams' };
    else {
      const gross = grossAt(p, payroll, month, o.raisePct);
      const bal = balances.get(p.id);
      const r = exitEntitlements(
        bal ? { grossMonthly: gross, startDate: p.startDate, exitDate: o.exitDate, unusedLeaveDays: bal.days }
          : { grossMonthly: gross, startDate: p.startDate, exitDate: o.exitDate },
        params,
      );
      pay = r.ok ? { ...r, gross: gross! } : r;
      if (r.ok && bal && anniversaryBetween(p.startDate, bal.asOf, o.exitDate)) staleLeave.add(p.id);
    }
    byPerson.set(p.id, pay);
    if (!pay.ok) missing.push({ card: c, reason: pay.reason });
  }

  const add = (row: PayRow, pay: PersonPay, annual: number | null) => {
    if (!pay.ok) { row.missing += 1; return; }
    row.computedAnnual = row.computedAnnual === null || annual === null ? null : row.computedAnnual + annual;
    row.severance += pay.severance;
    row.notice += pay.notice;
    row.leave += pay.leave;
    row.total += pay.total;
  };
  const total = emptyRow(o.view.count, o.view.annual);
  for (const c of cards) add(total, byPerson.get(c.person.id)!, c.annual);
  const rows = o.view.byHospital.map((h) => {
    const row = emptyRow(h.count, h.annual);
    for (const c of cards) if (c.hospital?.id === h.hospital.id) add(row, byPerson.get(c.person.id)!, c.annual);
    return { hospital: h.hospital, ...finish(row) };
  });

  return { exitDate: o.exitDate, year, params, byPerson, rows, total: finish(total), missing, staleLeave, staleLeaveCount: staleLeave.size };
}

const oneDecimal = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

/**
 * "Uygulanan kurallar" maddeleri (ekran ve PDF raporu aynı metni kullanır, 2026-12-22): kıdem (çıkış tarihindeki
 * tavanla), ihbar, izin ve girilen izin günü notu. Parametre yoksa boş.
 */
export function ruleLines(pay: ExitPayView): string[] {
  const p = pay.params;
  if (!p) return [];
  const ceiling = pay.year !== null ? p.severanceCeilings.filter((c) => c.from <= pay.exitDate).at(-1) ?? null : null;
  return [
    t('exits.pay.ruleSeverance', { min: p.severanceMinYears, days: p.severanceDaysPerYear, ceiling: ceiling ? fmt.money(ceiling.amount) : t('exits.pay.noCeiling') }),
    t('exits.pay.ruleNotice', { list: p.noticeTiers.map((x) => t('exits.pay.ruleNoticeItem', { m: x.minMonths, w: x.weeks })).join('; ') }),
    t('exits.pay.ruleLeave', { list: p.leaveTiers.map((x) => t('exits.pay.ruleLeaveItem', { y: x.minYears, d: x.days })).join('; '), x: oneDecimal.format(p.unusedLeaveYears) }),
    t('exits.rules.leaveEntered'),
  ];
}
