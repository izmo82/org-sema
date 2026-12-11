import { allocate, applyOps, costPeople, type OrgState, type ScenarioOp } from '@os/domain';
import type { PayrollParams } from '@os/cost';
import { describe, expect, it } from 'vitest';
import { largeOrg } from '../chart/testFixtures.ts';
import type { ParamsRow } from '../chart/payrollYear.ts';
import { approveSummary, approvedCostDiffers, liveSide, scenarioSide } from './data.ts';

const P: PayrollParams = {
  year: 2026,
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
const rows: ParamsRow[] = [{ year: 2026, params: P }];
/** Başka bir yılın parametreleri (asgari ücret farklı): onaylı senaryo bu yılı seçmiş olabilir. */
const P25: PayrollParams = { ...P, year: 2025, minWageGross: 800_000 };
const rows2: ParamsRow[] = [{ year: 2025, params: P25 }, { year: 2026, params: P }];

/** Bir kişinin kadro hastanesini değiştiren işlem (onaydan sonra canlıda zaten uygulanmış). */
function moveOp(s: OrgState): { op: ScenarioOp; approvedLive: OrgState } {
  const p = s.people.find((x) => x.active)!;
  const to = s.hospitals.find((h) => h.id !== p.payrollHospitalId)!;
  const op: ScenarioOp = { id: 'op1', createdAt: '2026-12-08T00:00:00Z', createdBy: 'u1', body: { kind: 'setPayrollHospital', personIds: [p.id], hospitalId: to.id } };
  return { op, approvedLive: applyOps(s, [op]).state };
}

describe('scenarioSide: onaylanmış senaryo = canlı durum, senaryonun kendi maliyet girdileriyle (fix 1 D3, fix 2 A)', () => {
  // Fix 1'deki "raisePct 0" beklentisi yanlıştı: sunucu onaylı senaryoyu senaryonun parametre yılı ve artışıyla dışa
  // aktarır (excel.ts costSource); ekran artışı düşürünce ekran ≠ dosya oluyordu. Beklenen artık sunucuyla aynı girdiler.
  it('onaylanmış: işlemler yeniden uygulanmaz; artışsız ve aynı yılda maliyet canlıyla aynı, işlem sonucu yok', () => {
    const { op, approvedLive } = moveOp(largeOrg());
    const side = scenarioSide(approvedLive, rows, { paramsYear: 2026, raisePct: 0, status: 'approved' }, [op]);
    const live = liveSide(approvedLive, rows);
    expect(side.state).toBe(approvedLive);
    expect(side.results).toEqual([]);
    expect(side.summary).toEqual(live.summary);
    expect(side.raisePct).toBe(0);
  });
  it('onaylanmış + %10 artış + başka parametre yılı: maliyetler sunucunun costSource girdileriyle (canlı durum, senaryo yılı, senaryo artışı) bire bir', () => {
    const { op, approvedLive } = moveOp(largeOrg());
    const meta = { paramsYear: 2025, raisePct: 10, status: 'approved' as const };
    const side = scenarioSide(approvedLive, rows2, meta, [op]);
    // sunucu: state = live (onaylı), params = pick(m.paramsYear), costPeople(state, params, m.raisePct)
    const server = costPeople(approvedLive, P25, 10);
    expect(side.state).toBe(approvedLive);
    expect(side.results).toEqual([]);
    expect(side.paramsYear).toBe(2025);
    expect(side.raisePct).toBe(10);
    expect([...side.costs!.entries()]).toEqual([...server.entries()]);
    const src = approvedLive.hospitals[0]!.id;
    expect(allocate(side.state, side.costs!, src, {})).toEqual(allocate(approvedLive, server, src, {}));
    // ve canlı görünümden farklıdır (artış gerçekten yansır)
    expect(side.summary!.total).not.toEqual(liveSide(approvedLive, rows2).summary!.total);
  });
  it('approvedCostDiffers: artış ya da seçili yıldan başka parametre yılı', () => {
    expect(approvedCostDiffers(rows2, { paramsYear: 2026, raisePct: 0 })).toBe(false);
    expect(approvedCostDiffers(rows2, { paramsYear: 2026, raisePct: 5 })).toBe(true);
    expect(approvedCostDiffers(rows2, { paramsYear: 2025, raisePct: 0 })).toBe(true);
  });
  it('taslak ve arşivlenmiş: işlemler güncel canlıya uygulanır (önceki davranış)', () => {
    const base = largeOrg();
    const { op } = moveOp(base);
    for (const status of ['draft', 'archived'] as const) {
      const side = scenarioSide(base, rows, { paramsYear: 2026, raisePct: 0, status }, [op]);
      expect(side.results.map((r) => r.ok)).toEqual([true]);
      expect(side.state).toEqual(applyOps(base, [op]).state);
    }
  });
});

describe('approveSummary: onayın canlıya yazdığı (artışsız) ve yazmadığı (artış öngörüsü) ayrı (Task 17 fix round 2, F1)', () => {
  // Spec §2 madde 8: ücret artışı senaryo parametresidir; canlı artışsızdır ("Artışlı görünüm" anahtarı). Onay iletişim
  // kutusu artışlı farkı canlı değişiklik gibi gösteriyordu; onaydan sonra canlı fark yalnız yapısal fark kadardı.
  function ops(s: OrgState): ScenarioOp[] {
    const heads = new Set([...s.departments.map((d) => d.headPersonId), ...s.units.map((u) => u.headPersonId)]);
    const leaf = s.people.find((p) => p.active && !heads.has(p.id) && !s.people.some((q) => q.managerId === p.id))!;
    const { op } = moveOp(s);
    const rm: ScenarioOp = { id: 'op2', createdAt: '2026-12-08T00:00:00Z', createdBy: 'u1', body: { kind: 'removePerson', personId: leaf.id } };
    return [op, rm];
  }
  it('%10 artışlı taslak: uygulanan fark = onaydan sonraki canlı − önceki canlı (artışsız); öngörü ayrı', () => {
    const live = largeOrg();
    const o = ops(live);
    const meta = { paramsYear: 2026, raisePct: 10, status: 'draft' as const };
    const a = approveSummary(live, rows, meta, o)!;
    const after = liveSide(applyOps(live, o).state, rows).summary!;
    const before = liveSide(live, rows).summary!;
    expect(a.applied.total.diff).toBe(after.total.annual - before.total.annual);
    expect(a.applied.headcount.diff).toBe(-1);
    // ekranın (senaryo tarafının) toplam farkı = uygulanan + öngörü; öngörü canlıya yazılmaz
    const scen = scenarioSide(live, rows, meta, o).summary!;
    expect(a.projection).not.toBeNull();
    expect(a.projection!.raisePct).toBe(10);
    expect(a.projection!.diff).toBe(scen.total.annual - after.total.annual);
    expect(a.projection!.diff).toBeGreaterThan(0);
    expect(a.applied.total.diff + a.projection!.diff).toBe(scen.total.annual - before.total.annual);
  });
  it('artışsız ve aynı parametre yılı: öngörü yok, uygulanan fark ekrandaki farkla aynı', () => {
    const live = largeOrg();
    const o = ops(live);
    const meta = { paramsYear: 2026, raisePct: 0, status: 'draft' as const };
    const a = approveSummary(live, rows, meta, o)!;
    expect(a.projection).toBeNull();
    const scen = scenarioSide(live, rows, meta, o).summary!;
    expect(a.applied.total.after).toBe(scen.total.annual);
  });
  it('başka parametre yılı (artışsız): canlı kendi yılıyla hesaplanır; yıl farkı öngörüde', () => {
    const live = largeOrg();
    const o = ops(live);
    const meta = { paramsYear: 2025, raisePct: 0, status: 'draft' as const };
    const a = approveSummary(live, rows2, meta, o)!;
    const after = liveSide(applyOps(live, o).state, rows2).summary!;
    expect(a.applied.total.after).toBe(after.total.annual);
    expect(a.projection).not.toBeNull();
    expect(a.projection!.raisePct).toBe(0);
    expect(a.projection!.paramsYear).toBe(2025);
  });
  it('parametre yoksa null (tutar uydurulmaz)', () => {
    const live = largeOrg();
    expect(approveSummary(live, undefined, { paramsYear: 2026, raisePct: 10, status: 'draft' }, ops(live))).toBeNull();
  });
});

describe('scenarioSide / approveSummary: maliyeti sıfırla', () => {
  const flagged = () => {
    const live = largeOrg();
    const p = live.people.find((x) => x.active && x.rdBp === 0)!;
    const o: ScenarioOp[] = [{ id: 'z1', createdAt: '2026-12-10T00:00:00Z', createdBy: 'u1', body: { kind: 'setCostZero', personId: p.id, on: true } }];
    return { live, o, p };
  };
  const meta = { paramsYear: 2026, raisePct: 0, status: 'draft' as const };
  it('senaryo tarafı: kişi 0, zeroedTotal özgün maliyet, toplam o kadar düşer', () => {
    const { live, o } = flagged();
    const before = liveSide(live, rows).summary!;
    const side = scenarioSide(live, rows, meta, o).summary!;
    expect(side.zeroedTotal).toBeGreaterThan(0);
    expect(side.total.annual).toBe(before.total.annual - side.zeroedTotal);
    expect(side.total.headcount).toBe(before.total.headcount);
  });
  it('onay özeti: kişi çıkmış sayılır (kadro -1), toplam özgün maliyet kadar düşer', () => {
    const { live, o } = flagged();
    const a = approveSummary(live, rows, meta, o)!;
    const side = scenarioSide(live, rows, meta, o).summary!;
    expect(a.applied.headcount.diff).toBe(-1);
    expect(a.applied.total.diff).toBe(-side.zeroedTotal);
  });
  it('Side.zeroed: yalnız bayraklı kişilerin özgün tutarı (ekranda "sıfırlandı" notu); bayrak yoksa boş', () => {
    const { live, o, p } = flagged();
    const side = scenarioSide(live, rows, meta, o);
    expect(side.costs!.get(p.id)!.annual).toBe(0);
    expect(side.zeroed!.size).toBe(1);
    expect(side.zeroed!.get(p.id)!.annual).toBe(side.summary!.zeroedTotal);
    expect(liveSide(live, rows).zeroed!.size).toBe(0);
    expect(liveSide(live, undefined).zeroed).toBeNull();
  });
});

describe('scenarioSide / approveSummary: departmanlarla sınırlı kullanıcı (sunucunun süzdüğü sonuç, 2026-12-11)', () => {
  it('sunucu `scoped` gönderdiyse işlemler yeniden uygulanmaz; durum ve sonuçlar sunucudan', () => {
    const live = largeOrg();
    const scopedState: OrgState = { ...live, people: live.people.slice(0, 2) };
    const op: ScenarioOp = { id: 'o1', createdAt: '', createdBy: '', body: { kind: 'setPay', personId: 'yok', payType: 'net', payAmount: 1 } };
    const side = scenarioSide(live, rows, { paramsYear: 2026, raisePct: 0, status: 'draft', scoped: { state: scopedState, results: [] } }, [op]);
    expect(side.state).toBe(scopedState);
    expect(side.results).toEqual([]);
  });
  it('sınırlı kullanıcı onaylayamaz: onay özeti hesaplanmaz', () => {
    const live = largeOrg();
    expect(approveSummary(live, rows, { paramsYear: 2026, raisePct: 0, status: 'draft', scoped: { state: live, results: [] } }, [])).toBeNull();
  });
});
