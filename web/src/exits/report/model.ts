// Çıkışlar PDF karar raporunun saf modeli (2026-12-22; docs/superpowers/specs/2026-12-22-cikis-pdf-raporu-design.md).
// Ekranın görünüm modellerinden (ExitView, ExitPayView) rapordaki bütün metni ve biçimlenmiş sayıları hazırlar; PDF
// üreticisi (doc.ts) yalnız düzen kurar. Sayılar ekrandaki biçimleyicilerle; tutar yalnız bu nesnede ve PDF'te yaşar.
// Rakam tabanı ekranla aynı: yıllık tasarruf bütün çıkanların; ödeme, net fayda ve geri dönüş yalnız hakları
// hesaplananların. Hesaplanamayan varsa taban kartlarda açıkça yazılır.
import { fmt } from '../../format.ts';
import { t, type TrKey } from '../../i18n/tr.ts';
import type { ExitPayView, PayReason, PayRow, PersonPay } from '../entitlements.ts';
import { ruleLines } from '../entitlements.ts';
import type { ExitCard, ExitView } from '../model.ts';

export interface ReportKpi { label: string; value: string; note: string | null }
export interface ReportTable { title: string; columns: { label: string; numeric: boolean }[]; rows: string[][]; total: string[] | null }
export interface ReportPerson {
  id: string;
  name: string;
  initials: string;
  title: string | null;
  unit: string;
  hospital: string | null;
  hasPhoto: boolean;
  annual: string;
  service: string | null;
  rights: { label: string; value: string; total: boolean }[];
  missingReason: string | null;
  /** Girilen izin bakiyesinden sonra yıldönümü (ekrandaki kart uyarısı). */
  note: string | null;
  scenarios: string[];
}
export interface ExitReport {
  title: string;
  scope: string;
  meta: { label: string; value: string }[];
  confidential: string;
  /** Tam 5: kişi, yıllık tasarruf, ödenecek toplam, ilk yıl net fayda, geri dönüş. */
  kpis: ReportKpi[];
  sentence: string;
  warnings: string[];
  /** Hastane (her zaman), senaryo (yalnız bütün taslaklarda), departman. */
  tables: ReportTable[];
  groups: { department: string; summary: string; people: ReportPerson[] }[];
  rules: string[];
  note: string;
  missing: string[];
  /** Denetim kaydı için kişi sayısı (= view.count). */
  rowCount: number;
}

const EMPTY = () => t('fmt.empty');
const oneDecimal = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const money = (v: number | null) => (v === null ? EMPTY() : fmt.money(v));
const reasonText = (r: PayReason) => t(`exits.pay.reason.${r}` as TrKey);
const months = (m: number | null) => (m === null ? EMPTY() : t('exits.pay.months', { n: oneDecimal.format(m) }));
const fullName = (c: ExitCard) => `${c.person.firstName} ${c.person.lastName}`;
const initials = (c: ExitCard) => `${c.person.firstName.trim().charAt(0)}${c.person.lastName.trim().charAt(0)}`.toLocaleUpperCase('tr');

/** Ekrandaki maliyet–fayda satırı: kimse hesaplanamadıysa ödeme sütunları "—" (₺0,00 yanlış "ödeme yok" izlenimi verir). */
function payCells(r: PayRow): string[] {
  const none = r.count > 0 && r.missing === r.count;
  const cell = (v: number) => (none ? EMPTY() : fmt.money(v));
  return [
    fmt.count(r.count),
    r.missing ? fmt.count(r.missing) : EMPTY(),
    money(r.annual),
    cell(r.severance),
    cell(r.notice),
    cell(r.leave),
    cell(r.total),
    none ? EMPTY() : money(r.net),
    none ? EMPTY() : months(r.paybackMonths),
  ];
}

function hospitalTable(view: ExitView, pay: ExitPayView | null): ReportTable {
  const columns = (['hospital', 'people', 'missing', 'saving', 'severance', 'notice', 'leave', 'total', 'net', 'payback'] as const)
    .map((k, i) => ({ label: t(`exits.pay.col.${k}`), numeric: i > 0 }));
  if (pay) {
    return {
      title: t('exits.pay.table'),
      columns,
      rows: pay.rows.map((r) => [r.hospital.name, ...payCells(r)]),
      total: [t('exits.pay.totalRow'), ...payCells(pay.total)],
    };
  }
  // haklar yüklenemedi: kişi ve tasarruf ekrandaki kırılımdan, ödeme sütunları "—"
  const dash = Array.from({ length: 6 }, EMPTY);
  return {
    title: t('exits.pay.table'),
    columns,
    rows: view.byHospital.map((h) => [h.hospital.name, fmt.count(h.count), EMPTY(), money(h.annual), ...dash]),
    total: [t('exits.pay.totalRow'), fmt.count(view.count), EMPTY(), money(view.annual), ...dash],
  };
}

function personPay(pay: ExitPayView | null, id: string): PersonPay | null {
  return pay?.byPerson.get(id) ?? null;
}

function departmentTable(view: ExitView, pay: ExitPayView | null): ReportTable {
  const payOf = (cards: readonly ExitCard[]): { total: string; missing: number } => {
    if (!pay) return { total: EMPTY(), missing: 0 };
    let sum = 0;
    let ok = 0;
    for (const c of cards) {
      const p = personPay(pay, c.person.id);
      if (p?.ok) { sum += p.total; ok += 1; }
    }
    return { total: ok === 0 ? EMPTY() : fmt.money(sum), missing: cards.length - ok };
  };
  const rows = view.groups.map((g) => {
    const p = payOf(g.people);
    return [g.department.name, fmt.count(g.count), p.missing ? fmt.count(p.missing) : EMPTY(), money(g.annual), p.total];
  });
  const totalMissing = pay ? pay.total.missing : 0;
  const totalPay = !pay || (pay.total.count > 0 && pay.total.missing === pay.total.count) ? EMPTY() : fmt.money(pay.total.total);
  return {
    title: t('exits.report.byDepartment'),
    columns: [t('exits.report.col.department'), t('exits.pay.col.people'), t('exits.pay.col.missing'), t('exits.figAnnual'), t('exits.pay.col.total')]
      .map((label, i) => ({ label, numeric: i > 0 })),
    rows,
    total: [t('exits.pay.totalRow'), fmt.count(view.count), totalMissing ? fmt.count(totalMissing) : EMPTY(), money(view.annual), totalPay],
  };
}

function person(c: ExitCard, pay: ExitPayView | null, showScenarios: boolean): ReportPerson {
  const p = personPay(pay, c.person.id);
  const rights: ReportPerson['rights'] = [];
  let service: string | null = null;
  let missingReason: string | null = null;
  if (p?.ok) {
    service = t('exits.card.service', { y: p.years, m: p.months % 12 });
    rights.push(
      { label: t(p.ceilingApplied ? 'exits.card.severanceCeiling' : 'exits.card.severance'), value: fmt.money(p.severance), total: false },
      { label: t('exits.card.notice', { w: p.noticeWeeks }), value: fmt.money(p.notice), total: false },
      { label: t(p.leaveSource === 'entered' ? 'exits.card.leaveEntered' : 'exits.card.leaveAssumed', { d: oneDecimal.format(p.leaveDays) }), value: fmt.money(p.leave), total: false },
      { label: t('exits.card.total'), value: fmt.money(p.total), total: true },
    );
  } else if (p) {
    missingReason = reasonText(p.reason);
  }
  return {
    id: c.person.id,
    name: fullName(c),
    initials: initials(c),
    title: c.person.title || null,
    unit: c.unit?.name ?? t('list.noUnit'),
    hospital: c.hospital ? t('exits.payroll', { name: c.hospital.name }) : null,
    hasPhoto: c.person.hasPhoto,
    annual: money(c.annual),
    service,
    rights,
    missingReason,
    note: pay?.staleLeave.has(c.person.id) ? t('exits.card.leaveStale') : null,
    scenarios: showScenarios ? c.scenarios.map((s) => s.name) : [],
  };
}

function kpisAndSentence(view: ExitView, pay: ExitPayView | null): { kpis: ReportKpi[]; sentence: string } {
  const people: ReportKpi = { label: t('exits.figPeople'), value: t('exits.people', { n: fmt.count(view.count) }), note: null };
  const tot = pay?.total ?? null;
  const computed = tot ? tot.count - tot.missing : 0;
  const saving: ReportKpi = { label: t('exits.report.kpi.saving'), value: money(tot ? tot.annual : view.annual), note: null };
  const dash = (label: string): ReportKpi => ({ label, value: EMPTY(), note: null });
  const labels = [t('exits.report.kpi.pay'), t('exits.report.kpi.net'), t('exits.report.kpi.payback')];
  if (!tot || computed === 0) {
    return { kpis: [people, saving, ...labels.map(dash)], sentence: t('exits.report.noRights') };
  }
  const note = tot.missing > 0 ? t('exits.report.kpi.basis', { k: fmt.count(computed), n: fmt.count(tot.count) }) : null;
  const kpis: ReportKpi[] = [
    people,
    saving,
    { label: labels[0]!, value: fmt.money(tot.total), note },
    { label: labels[1]!, value: money(tot.net), note },
    { label: labels[2]!, value: months(tot.paybackMonths), note },
  ];
  if (tot.computedAnnual === null) return { kpis, sentence: t('exits.report.noSaving') };
  const vars = { k: fmt.count(computed), pay: fmt.money(tot.total), saving: fmt.money(tot.computedAnnual) };
  const prefix = tot.missing > 0 ? 'exits.report.sentencePartial' : 'exits.report.sentenceAll';
  const sentence = tot.paybackMonths === null
    ? t(`${prefix}NoPayback` as TrKey, vars)
    : t(prefix as TrKey, { ...vars, months: oneDecimal.format(tot.paybackMonths) });
  return { kpis, sentence };
}

function warnings(view: ExitView, pay: ExitPayView | null): string[] {
  const out: string[] = [];
  if (!pay) return [t('exits.pay.loadError')];
  if (pay.year !== null && (!pay.params || !pay.params.verified)) out.push(t(pay.params ? 'exits.pay.unverified' : 'exits.pay.noParams', { year: pay.year }));
  if (pay.total.missing > 0) out.push(t('exits.pay.partial', { n: fmt.count(pay.total.missing) }));
  if (pay.staleLeaveCount > 0) out.push(t('exits.pay.leaveStaleNote', { n: fmt.count(pay.staleLeaveCount) }));
  if (view.selected && view.selected.raisePct !== 0) out.push(t('exits.report.raise', { pct: String(view.selected.raisePct).replace('.', ',') }));
  return out;
}

const istanbulDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

export function buildExitReport(o: { view: ExitView; pay: ExitPayView | null; preparedBy: string; now: Date }): ExitReport {
  const { view, pay } = o;
  const showScenarios = view.selected === null;
  const tables = [hospitalTable(view, pay)];
  if (showScenarios) {
    tables.push({
      title: t('exits.byScenario'),
      columns: [t('exits.report.col.scenario'), t('exits.pay.col.people'), t('exits.figAnnual')].map((label, i) => ({ label, numeric: i > 0 })),
      rows: view.scenarios.map((s) => [s.name, fmt.count(s.count), money(s.annual)]),
      total: null,
    });
  }
  tables.push(departmentTable(view, pay));
  const { kpis, sentence } = kpisAndSentence(view, pay);
  return {
    title: t('exits.report.title'),
    scope: view.selected ? view.selected.name : t('exits.report.scopeAll', { n: fmt.count(view.scenarios.length) }),
    meta: [
      { label: t('exits.pay.date'), value: pay ? fmt.date(pay.exitDate) : EMPTY() },
      { label: t('exits.report.meta.basis'), value: t(view.basis === 'live' ? 'exits.basisLive' : 'exits.basisScenario') },
      { label: t('exits.report.meta.prepared'), value: fmt.dateTime(o.now.toISOString()) },
      { label: t('exits.report.meta.preparedBy'), value: o.preparedBy },
    ],
    confidential: t('exits.report.confidential'),
    kpis,
    sentence,
    warnings: warnings(view, pay),
    tables,
    groups: view.groups.map((g) => ({
      department: g.department.name,
      summary: `${t('exits.people', { n: fmt.count(g.count) })} · ${money(g.annual)}`,
      people: g.people.map((c) => person(c, pay, showScenarios)),
    })),
    rules: pay ? ruleLines(pay) : [],
    note: t('exits.pay.note'),
    missing: pay ? pay.missing.map((m) => t('exits.pay.missingItem', { name: fullName(m.card), reason: reasonText(m.reason) })) : [],
    rowCount: view.count,
  };
}

const TR_ASCII: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i̇: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** `cikis-plani-<yyyy-aa-gg>.pdf`; tek senaryoda adı sadeleştirilip araya girer. Gün İstanbul saatine göre. Tutar yok. */
export function reportFileName(view: ExitView, now: Date): string {
  const slug = (view.selected?.name ?? '')
    .toLocaleLowerCase('tr')
    .replace(/i̇|[çğıöşüâîû]/g, (ch) => TR_ASCII[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `cikis-plani-${slug ? `${slug}-` : ''}${istanbulDay(now)}.pdf`;
}
