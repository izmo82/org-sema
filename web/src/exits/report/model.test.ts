import type { ExitParams, PayrollParams } from '@os/cost';
import { applyOps, costPeople, zeroedCosts, type OrgState, type ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { smallOrg } from '../../chart/testFixtures.ts';
import { fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';
import { buildExitPay, ruleLines, type ExitPayView } from '../entitlements.ts';
import { buildExitView, type ExitSource, type ExitView } from '../model.ts';
import { buildExitReport, reportFileName } from './model.ts';

// Sentetik parametreler (entitlements.test.ts ile aynı; gerçek yıl değeri değil).
const P: PayrollParams = {
  year: 2099,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2075, incentivePoints: 0.05, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0,
  incomeTaxBrackets: [{ upTo: 10_000_000, rate: 0.15 }, { upTo: null, rate: 0.2 }],
  minWageExemption: false,
  verified: false,
  sourceNote: 'test: sentetik',
};
const E: ExitParams = {
  year: 2099,
  severanceDaysPerYear: 30,
  severanceMinYears: 1,
  severanceCeilings: [{ from: '2099-01-01', amount: 6_000_000 }],
  noticeTiers: [{ minMonths: 0, weeks: 2 }, { minMonths: 6, weeks: 4 }],
  leaveTiers: [{ minYears: 1, days: 14 }],
  unusedLeaveYears: 1,
  verified: true,
  sourceNote: '',
};

const live: OrgState = (() => {
  const s = smallOrg();
  s.people = s.people.map((p) => (p.id === 'p4' ? { ...p, startDate: '2090-01-15' } : p.id === 'p5' ? { ...p, startDate: '2095-03-01' } : p.id === 'p2' ? { ...p, startDate: null } : p));
  return s;
})();
const op = (personId: string): ScenarioOp => ({ id: `o${personId}`, createdAt: '', createdBy: '', body: { kind: 'setCostZero', personId, on: true } });
function source(id: string, name: string, ids: string[]): ExitSource {
  const { state } = applyOps(live, ids.map(op));
  return { id, name, raisePct: 0, side: { state, zeroed: zeroedCosts(state, P) } };
}
function views(ids: string[], selected: string | null = null, second: string[] = []): ExitView {
  const sources = [source('s1', 'Şubat Planı', ids), ...(second.length ? [source('s2', 'Mart Planı', second)] : [])];
  return buildExitView({ live, liveCosts: costPeople(live, P), sources, selected });
}
const pay = (v: ExitView, exitRows = [{ year: 2099, revision: 1, params: E }]) =>
  buildExitPay({ view: v, exitDate: '2099-06-30', payrollRows: [{ year: 2099, params: P }], exitRows });
const NOW = new Date('2099-07-01T09:05:00Z'); // İstanbul 12:05
const build = (v: ExitView, p: ExitPayView | null) => buildExitReport({ view: v, pay: p, preparedBy: 'Ayşe Yılmaz', now: NOW });
const allText = (r: ReturnType<typeof build>) => JSON.stringify(r);

describe('buildExitReport', () => {
  // p4 hesaplanır; p2 giriş tarihi yok; p9 doğrudan maliyet (hesaplanamaz)
  const v = views(['p4', 'p2', 'p9']);
  const p = pay(v);

  it('hastane tablosu ekrandaki satırlarla ve toplamla aynı tutarları verir', () => {
    const r = build(v, p);
    const h = r.tables[0]!;
    expect(h.title).toBe(t('exits.pay.table'));
    expect(h.columns.map((c) => c.label)).toEqual([
      t('exits.pay.col.hospital'), t('exits.pay.col.people'), t('exits.pay.col.missing'), t('exits.pay.col.saving'),
      t('exits.pay.col.severance'), t('exits.pay.col.notice'), t('exits.pay.col.leave'), t('exits.pay.col.total'),
      t('exits.pay.col.net'), t('exits.pay.col.payback'),
    ]);
    p.rows.forEach((row, i) => {
      expect(h.rows[i]![0]).toBe(row.hospital.name);
      expect(h.rows[i]![3]).toBe(row.annual === null ? t('fmt.empty') : fmt.money(row.annual));
    });
    expect(h.total![0]).toBe(t('exits.pay.totalRow'));
    expect(h.total![7]).toBe(fmt.money(p.total.total));
  });

  it('kartlar: kişi sayısı, yıllık tasarruf = total.annual; ödeme/net/geri dönüş hesaplananlar üzerinden ve notu', () => {
    const r = build(v, p);
    expect(r.kpis.map((k) => k.label)).toEqual([
      t('exits.figPeople'), t('exits.report.kpi.saving'), t('exits.report.kpi.pay'), t('exits.report.kpi.net'), t('exits.report.kpi.payback'),
    ]);
    expect(r.kpis[0]!.value).toBe(t('exits.people', { n: '3' }));
    expect(r.kpis[1]!.value).toBe(fmt.money(p.total.annual!));
    expect(r.kpis[2]!.value).toBe(fmt.money(p.total.total));
    expect(r.kpis[3]!.value).toBe(fmt.money(p.total.net!));
    const note = t('exits.report.kpi.basis', { k: '1', n: '3' });
    expect(note).toBe('Hakları hesaplanan 1 / 3 kişi üzerinden');
    expect([r.kpis[2]!.note, r.kpis[3]!.note, r.kpis[4]!.note]).toEqual([note, note, note]);
    expect(r.kpis[0]!.note).toBeNull();
    expect(r.kpis[1]!.note).toBeNull();
  });

  it('sonuç cümlesi hesaplanan sayıyla', () => {
    const r = build(v, p);
    expect(r.sentence.startsWith('Hakları hesaplanan 1 kişinin çıkışı için ')).toBe(true);
    expect(r.sentence).toContain(fmt.money(p.total.total));
    expect(r.sentence).toContain(fmt.money(p.total.computedAnnual!));
  });

  it('herkes hesaplanınca cümle doğrudan kişi sayısıyla ve kartlarda not yok', () => {
    const v2 = views(['p4']);
    const r = build(v2, pay(v2));
    expect(r.sentence.startsWith('1 kişinin çıkışı için ')).toBe(true);
    expect(r.kpis.every((k) => k.note === null)).toBe(true);
  });

  it('tasarruf bilinmiyorsa kart "—" ve cümle "Tasarruf hesaplanamadı"; hiçbir yerde ₺0,00 yok', () => {
    const p2: ExitPayView = { ...p, total: { ...p.total, annual: null, computedAnnual: null, net: null, paybackMonths: null } };
    const r = build(v, p2);
    expect(r.kpis[1]!.value).toBe(t('fmt.empty'));
    expect(r.kpis[3]!.value).toBe(t('fmt.empty'));
    expect(r.kpis[4]!.value).toBe(t('fmt.empty'));
    expect(r.sentence).toBe(t('exits.report.noSaving'));
    expect(allText(r)).not.toContain(fmt.money(0));
  });

  it('hiç hesaplanamıyorsa (parametre yok) üç kart "—", uyarıda parametre yok metni, rapor üretilir', () => {
    const p0 = pay(v, []);
    const r = build(v, p0);
    expect([r.kpis[2]!.value, r.kpis[3]!.value, r.kpis[4]!.value]).toEqual([t('fmt.empty'), t('fmt.empty'), t('fmt.empty')]);
    expect(r.warnings).toContain(t('exits.pay.noParams', { year: 2099 }));
    expect(r.sentence).toBe(t('exits.report.noRights'));
    expect(r.rules).toEqual([]);
    expect(r.groups.flatMap((g) => g.people)).toHaveLength(3);
  });

  it('pay null iken uyarı exits.pay.loadError; kişiler ve hastane tasarrufu yine var', () => {
    const r = build(v, null);
    expect(r.warnings).toContain(t('exits.pay.loadError'));
    expect(r.sentence).toBe(t('exits.report.noRights'));
    expect(r.groups.flatMap((g) => g.people)).toHaveLength(3);
    expect(r.tables[0]!.rows.length).toBe(v.byHospital.length);
    expect(r.tables[0]!.rows[0]![3]).toBe(fmt.money(v.byHospital[0]!.annual!));
    expect(r.tables[0]!.rows[0]![7]).toBe(t('fmt.empty'));
    expect(allText(r)).not.toContain(fmt.money(0));
  });

  it('senaryo tablosu yalnız bütün taslaklarda; tek senaryoda yok ve kişilerde senaryo listesi boş', () => {
    const all = views(['p4'], null, ['p5']);
    const rAll = build(all, pay(all));
    expect(rAll.tables.map((x) => x.title)).toEqual([t('exits.pay.table'), t('exits.byScenario'), t('exits.report.byDepartment')]);
    expect(rAll.tables[1]!.rows.map((r) => r[0])).toEqual(['Şubat Planı', 'Mart Planı']);
    expect(rAll.scope).toBe(t('exits.report.scopeAll', { n: '2' }));
    expect(rAll.groups.flatMap((g) => g.people).every((x) => x.scenarios.length === 1)).toBe(true);
    const one = views(['p4'], 's1', ['p5']);
    const rOne = build(one, pay(one));
    expect(rOne.tables.map((x) => x.title)).toEqual([t('exits.pay.table'), t('exits.report.byDepartment')]);
    expect(rOne.scope).toBe('Şubat Planı');
    expect(rOne.groups.flatMap((g) => g.people).every((x) => x.scenarios.length === 0)).toBe(true);
  });

  it('departman tablosu: kişi, yıllık maliyet, ödenecek toplam (yalnız hesaplananlar); toplam satırı kartla aynı', () => {
    const v3 = views(['p4', 'p2', 'p7']);
    const p3 = pay(v3);
    const r = build(v3, p3);
    const d = r.tables.at(-1)!;
    expect(d.columns.map((c) => c.label)).toEqual([t('exits.report.col.department'), t('exits.pay.col.people'), t('exits.pay.col.missing'), t('exits.figAnnual'), t('exits.pay.col.total')]);
    expect(d.rows.map((x) => x[0])).toEqual(v3.groups.map((g) => g.department.name));
    expect(d.total![1]).toBe(fmt.count(v3.count));
    expect(d.total![4]).toBe(fmt.money(p3.total.total));
    expect(d.total![4]).toBe(r.kpis[2]!.value);
  });

  it('kişi sırası ve grupları ekrandakiyle aynı; hesaplanamayanda neden dolu, haklar boş', () => {
    const r = build(v, p);
    expect(r.groups.map((g) => g.department)).toEqual(v.groups.map((g) => g.department.name));
    expect(r.groups.flatMap((g) => g.people.map((x) => x.id))).toEqual(v.groups.flatMap((g) => g.people.map((c) => c.person.id)));
    const people = new Map(r.groups.flatMap((g) => g.people).map((x) => [x.id, x]));
    expect(people.get('p2')!.missingReason).toBe(t('exits.pay.reason.noStartDate'));
    expect(people.get('p2')!.rights).toEqual([]);
    const p4 = people.get('p4')!;
    expect(p4.missingReason).toBeNull();
    expect(p4.rights.at(-1)).toMatchObject({ label: t('exits.card.total'), total: true });
    expect(p4.service).toMatch(/^Hizmet: 9 yıl \d+ ay$/);
    expect(p4.initials).toMatch(/^\p{Lu}{2}$/u);
  });

  it('meta: çıkış tarihi pay.exitDate, hazırlanma saati İstanbul, hazırlayan', () => {
    const r = build(v, p);
    const meta = Object.fromEntries(r.meta.map((m) => [m.label, m.value]));
    expect(meta[t('exits.pay.date')]).toBe(fmt.date('2099-06-30'));
    expect(meta[t('exits.report.meta.prepared')]).toBe(fmt.dateTime(NOW.toISOString()));
    expect(meta[t('exits.report.meta.prepared')]).toContain('12:05');
    expect(meta[t('exits.report.meta.preparedBy')]).toBe('Ayşe Yılmaz');
    expect(r.title).toBe(t('exits.report.title'));
    expect(r.confidential).toBe(t('exits.report.confidential'));
  });

  it('kurallar ekrandakiyle aynı ve not var; eksikler listesi adla', () => {
    const r = build(v, p);
    expect(r.rules).toEqual(ruleLines(p));
    expect(r.note).toBe(t('exits.pay.note'));
    expect(r.missing).toHaveLength(2);
  });

  it('rowCount === view.count', () => {
    expect(build(v, p).rowCount).toBe(3);
  });
});

describe('ruleLines', () => {
  it('ekrandaki dört madde aynı sırayla; tavan tutarı çıkış tarihindeki', () => {
    const v = views(['p4']);
    const lines = ruleLines(pay(v));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(t('exits.pay.ruleSeverance', { min: 1, days: 30, ceiling: fmt.money(6_000_000) }));
    expect(lines[3]).toBe(t('exits.rules.leaveEntered'));
  });
  it('tavan dönemi yoksa "tanımsız"; parametre yoksa boş', () => {
    const v = views(['p4']);
    const noCeil = pay(v, [{ year: 2099, revision: 1, params: { ...E, severanceCeilings: [] } }]);
    expect(ruleLines(noCeil)[0]).toContain(t('exits.pay.noCeiling'));
    expect(ruleLines(pay(v, []))).toEqual([]);
  });
});

describe('reportFileName', () => {
  const day = new Date('2026-12-22T08:00:00Z');
  it('bütün taslaklar', () => {
    expect(reportFileName(views(['p4']), day)).toBe('cikis-plani-2026-12-22.pdf');
  });
  it('Türkçe senaryo adı sadeleşir', () => {
    const v = views(['p4'], 's1');
    expect(reportFileName({ ...v, selected: { ...v.selected!, name: 'Şubat İşten Çıkış / Öneri' } }, day)).toBe('cikis-plani-subat-isten-cikis-oneri-2026-12-22.pdf');
  });
  it('yalnız simgeden oluşan ad yok sayılır', () => {
    const v = views(['p4'], 's1');
    expect(reportFileName({ ...v, selected: { ...v.selected!, name: '!!! ///' } }, day)).toBe('cikis-plani-2026-12-22.pdf');
  });
  it('gün İstanbul saatine göre (UTC 22:30 → ertesi gün)', () => {
    expect(reportFileName(views(['p4']), new Date('2026-12-22T22:30:00Z'))).toBe('cikis-plani-2026-12-23.pdf');
  });
});
